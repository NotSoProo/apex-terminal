// The cloud-sync endpoint against an in-memory store that behaves like Vercel Blob (etags, conditional reads and
// writes). Also checks the free-plan meter: how many reads and writes each action costs.
import assert from "node:assert/strict";
import { test, beforeEach } from "node:test";
import { gzipSync, gunzipSync } from "node:zlib";
import { handle, STATE_PATH, WRITES_SLOW, WRITES_STOP, _resetForTests } from "../../api/_lib/sync.js";
import { resetPasscodeLimiter, WRONG_PER_MINUTE, WRONG_PER_MINUTE_ALL } from "../../api/_lib/http.js";
import { bytesToText } from "../../api/_lib/codec.js";

const PASS = "a-long-test-passphrase";
const mkStore = () => {
  const mem = new Map(), ops = { reads: 0, writes: 0, lists: 0 };
  let n = 0;
  return {
    mem, ops,
    async read(p, { ifNoneMatch } = {}) {
      ops.reads++;
      const e = mem.get(p);
      if (!e) return null;
      if (ifNoneMatch && ifNoneMatch === e.etag) return { status: 304, etag: e.etag };
      return { status: 200, bytes: Buffer.from(e.bytes), etag: e.etag };
    },
    async write(p, bytes, { ifMatch } = {}) {
      ops.writes++;
      const e = mem.get(p);
      if (ifMatch && (!e || e.etag !== ifMatch)) { const err = new Error("precondition"); err.precondition = true; throw err; }
      const etag = `"e${++n}"`;
      mem.set(p, { bytes: Buffer.from(bytes), etag });
      return { etag };
    },
    async list(prefix) { ops.lists++; return [...mem.keys()].filter(k => k.startsWith(prefix)); },
  };
};

let store, clock, edition;
// Members (students) live only in NSF² Learn since #84 phase 2: the tests about them set edition = "student"
const opts = () => ({ store, passcode: PASS, denyDelayMs: 0, now: () => clock, edition });
const req = (method, { body, pass = PASS, gzip = false, etag, query = "" } = {}) => {
  const headers = { "x-nsf-passcode": pass };
  if (etag) headers["x-nsf-etag"] = etag;
  let payload;
  if (body !== undefined) { const text = typeof body === "string" ? body : JSON.stringify(body); payload = gzip ? gzipSync(text) : text; }
  return new Request(`http://x/api/data${query}`, { method, headers, body: payload });
};
const call = async (method, o = {}) => { const r = await handle(req(method, o), { ...opts(), ...(o.opts || {}) }); return [r.status, await r.json()]; };
const put = (data, baseVersion, extra = {}) => call("PUT", { body: { data, baseVersion, ...extra }, ...(extra.req || {}) });
const stored = () => JSON.parse(bytesToText(store.mem.get(STATE_PATH).bytes));

beforeEach(() => { edition = "owner"; store = mkStore(); clock = Date.parse("2026-10-13T04:00:00Z"); resetPasscodeLimiter(); _resetForTests(); });

test("passcode: wrong → 401, missing config → 503, and guessing is rate limited", async () => {
  assert.equal((await call("GET", { pass: "nope" }))[0], 401);
  assert.equal((await handle(req("GET"), { ...opts(), passcode: "" })).status, 503);
  resetPasscodeLimiter();
  for (let i = 0; i < WRONG_PER_MINUTE; i++) assert.equal((await call("GET", { pass: "guess" + i }))[0], 401);
  assert.equal((await call("GET", { pass: "guess-x" }))[0], 429, "the 21st wrong guess in a minute is refused");
  assert.equal((await call("GET"))[0], 429, "that address waits out the minute");
  const fromPhone = new Request("http://x/api/data", { headers: { "x-nsf-passcode": PASS, "x-real-ip": "10.0.0.2" } });
  assert.equal((await handle(fromPhone, opts())).status, 200, "your device on another address isn't locked out");
  clock += 61_000;
  assert.equal((await call("GET"))[0], 200, "a minute later the right passcode works again");
  // many addresses guessing at once: capped overall
  resetPasscodeLimiter();
  for (let i = 0; i < WRONG_PER_MINUTE_ALL; i++) {
    await handle(new Request("http://x/api/data", { headers: { "x-nsf-passcode": "g" + i, "x-forwarded-for": `10.1.${i >> 8}.${i & 255}, 1.1.1.1` } }), opts());
  }
  assert.equal((await handle(fromPhone, opts())).status, 429, "past 200 wrong guesses a minute in total, everyone waits");
});

test("empty cloud, first upload, then a cheap 'unchanged' check", async () => {
  let [s, j] = await call("GET");
  assert.equal(s, 200); assert.equal(j.data, null); assert.equal(j.usage.writes30, 0); assert.equal(j.role, "owner");
  [s, j] = await put({ trades: [1] }, null);
  assert.equal(s, 200); assert.ok(j.version && j.etag); assert.equal(j.usage.writes30, 1);
  const { version, etag } = j;
  [s, j] = await call("GET");
  assert.deepEqual(j.data, { trades: [1] }); assert.equal(j.version, version); assert.equal(j.etag, etag);
  [s, j] = await call("GET", { etag });
  assert.deepEqual(j, { unchanged: true, etag, role: "owner" }, "same etag → nothing downloaded (just whose passcode it is)");
  assert.equal((await handle(req("GET"), { ...opts(), passcode: "123456" })).status, 401);
  const [, short] = await call("GET", { pass: "123456", opts: { passcode: "123456" } });
  assert.equal(short.weakPasscode, undefined, "a short passcode is the owner's choice: nothing is flagged");
});

test("uploads may be gzip; the live copy stays plain JSON so older deployments can read it", async () => {
  store.mem.set(STATE_PATH, { bytes: Buffer.from(JSON.stringify({ data: { trades: ["old"] }, version: "v-old", updatedAt: "2026-10-13T03:00:00Z" })), etag: '"legacy"' });
  let [s, j] = await call("GET");
  assert.deepEqual(j.data, { trades: ["old"] }, "an older plain copy reads");
  [s, j] = await put({ trades: ["new"] }, "v-old", { req: { gzip: true } });
  assert.equal(s, 200);
  const raw = store.mem.get(STATE_PATH).bytes;
  assert.equal(String.fromCharCode(raw[0]), "{", "stored as plain JSON (a rollback can still read it)");
  assert.deepEqual(JSON.parse(raw.toString()).data, { trades: ["new"] });
});

test("big replies are gzip for apps that ask; small ones and older apps get plain JSON", async () => {
  const big = { trades: Array.from({ length: 3000 }, (_, i) => ({ id: "t" + i, notes: "x".repeat(30) })) };
  await put(big, null);
  const asked = await handle(new Request("http://x/api/data", { headers: { "x-nsf-passcode": PASS, "x-nsf-gzip": "1" } }), opts());
  assert.equal(asked.headers.get("x-nsf-encoding"), "gzip");
  assert.equal(asked.headers.get("content-type"), "application/octet-stream");
  const body = Buffer.from(await asked.arrayBuffer());
  assert.equal(JSON.parse(gunzipSync(body).toString()).data.trades.length, 3000);
  assert.ok(body.length < 20_000, `compressed to ${body.length} bytes`);
  const plain = await handle(req("GET"), opts());
  assert.equal(plain.headers.get("content-type"), "application/json", "no header, no gzip");
  const small = await handle(new Request("http://x/api/data?backups", { headers: { "x-nsf-passcode": PASS, "x-nsf-gzip": "1" } }), opts());
  assert.equal(small.headers.get("content-type"), "application/json", "small replies stay plain");
});

test("conflicts: stale base → 409 with the cloud copy; force overrides", async () => {
  let [, j] = await put({ trades: [1] }, null);
  const v1 = j.version;
  let s;
  [s, j] = await put({ trades: [2] }, "stale");
  assert.equal(s, 409); assert.equal(j.error, "conflict"); assert.deepEqual(j.data, { trades: [1] }); assert.equal(j.version, v1);
  [s, j] = await put({ trades: [2] }, "stale", { force: true });
  assert.equal(s, 200);
  assert.deepEqual(stored().data, { trades: [2] });
});

test("two uploads racing: the one that loses gets a conflict, not a silent overwrite", async () => {
  let [, j] = await put({ trades: ["base"] }, null);
  const v = j.version;
  // Another device's upload lands between this request's read and its write
  const realWrite = store.write;
  let raced = false;
  store.write = async (p, bytes, o) => {
    if (!raced && p === STATE_PATH) {
      raced = true;
      await realWrite(p, Buffer.from(JSON.stringify({ data: { trades: ["phone"] }, version: "v-phone", updatedAt: new Date(clock).toISOString() })), {});
    }
    return realWrite(p, bytes, o);
  };
  const [s, c] = await put({ trades: ["computer"] }, v);
  assert.equal(s, 409, "conditional write refused");
  assert.deepEqual(c.data, { trades: ["phone"] }, "and the winner's copy comes back to merge with");
});

test("if the store's conditional write misfires, uploads still go through", async () => {
  let [, j] = await put({ trades: [1] }, null);
  const realWrite = store.write;
  let misfires = 0;
  store.write = async (p, bytes, o) => {
    if (o?.ifMatch) { misfires++; const e = new Error("precondition"); e.precondition = true; throw e; }
    return realWrite(p, bytes, o);
  };
  let s;
  [s, j] = await put({ trades: [2] }, j.version);
  assert.equal(s, 200); assert.deepEqual(stored().data, { trades: [2] });
  [s, j] = await put({ trades: [3] }, j.version);
  assert.equal(s, 200); assert.equal(misfires, 1, "after a misfire, uploads skip the condition for a while");
  clock += 11 * 60e3;
  [s, j] = await put({ trades: [4] }, j.version);
  assert.equal(s, 200); assert.equal(misfires, 2, "and ten minutes later they try conditions again");
});

test("reads are tallied and recorded with the next write", async () => {
  let [, j] = await put({ trades: [1] }, null);
  for (let i = 0; i < 3; i++) await call("GET");
  [, j] = await put({ trades: [2] }, j.version);
  assert.equal(j.usage.reads30, 5, "first upload's read + 3 checks + this upload's read (your app reads no member list)");
  assert.equal(stored().usage["2026-10-13"].r, 5);
  assert.equal(stored().usage["2026-10-13"].w, 2);
});

test("a day's backup is listed only if it was actually written", async () => {
  let [, j] = await put({ trades: ["d13"] }, null);
  const realWrite = store.write;
  store.write = async (p, bytes, o) => { if (p.includes("backups/")) throw new Error("blob down"); return realWrite(p, bytes, o); };
  clock = Date.parse("2026-10-14T05:00:00Z");
  let s;
  [s, j] = await put({ trades: ["d14"] }, j.version);
  assert.equal(s, 200, "the upload itself goes through");
  assert.deepEqual(stored().backups, [], "no listed day without a file");
});

test("free-plan meter: one read + one write per upload, one read per check, a backup once a day", async () => {
  let [, j] = await put({ trades: [0] }, null);
  let v = j.version;
  store.ops.reads = 0; store.ops.writes = 0;
  for (let i = 1; i <= 4; i++) { [, j] = await put({ trades: [i] }, v); v = j.version; clock += 3600e3; }
  assert.deepEqual([store.ops.reads, store.ops.writes, store.ops.lists], [4, 4, 0], "same-day uploads: 1 read + 1 write each");
  assert.ok(![...store.mem.keys()].some(k => k.includes("backups/")), "no backup on day one");
  store.ops.reads = 0;
  await call("GET", { etag: j.etag });
  assert.equal(store.ops.reads, 1);
  clock = Date.parse("2026-10-13T19:00:00Z"); // 00:30 IST on the 14th
  store.ops.writes = 0;
  [, j] = await put({ trades: [5] }, v); v = j.version;
  assert.equal(store.ops.writes, 2, "day change → state + one backup");
  const backup = JSON.parse(gunzipSync(store.mem.get("nsf/backups/2026-10-13.json").bytes).toString());
  assert.deepEqual(backup.data, { trades: [4] }, "the backup holds the 13th's final state");
  assert.equal(j.usage.writes30, 7, "5 uploads + 1 first + 1 backup counted");
  store.ops.writes = 0;
  await put({ trades: [6] }, v);
  assert.equal(store.ops.writes, 1, "later uploads that day cost one write");
});

test("write allowance: slows down at 1,200, stops at 1,800, counts a rolling 30 days", async () => {
  const today = "2026-10-13", old = "2026-09-01";
  const seed = (usage) => store.mem.set(STATE_PATH, { bytes: Buffer.from(JSON.stringify({ data: { trades: [] }, version: "v", updatedAt: "2026-10-13T03:00:00Z", usage, backups: [] })), etag: '"s"' });
  seed({ [today]: WRITES_SLOW - 1, [old]: 5000 });
  let [s, j] = await put({ trades: [1] }, "v");
  assert.equal(s, 200); assert.equal(j.usage.writes30, WRITES_SLOW, "days older than 30 don't count"); assert.equal(j.usage.slow, true);
  assert.ok(!("2026-09-01" in stored().usage), "old days are dropped from the counter");
  seed({ [today]: WRITES_STOP });
  const before = store.ops.writes;
  [s, j] = await put({ trades: [2] }, "v");
  assert.equal(s, 429); assert.equal(j.usage.stopped, true); assert.equal(store.ops.writes, before, "nothing written");
  [s, j] = await call("GET");
  assert.equal(s, 200, "reading still works"); assert.equal(j.usage.stopped, true);
});

test("daily backups: listed newest first without Blob's list call, and readable", async () => {
  let [, j] = await put({ trades: ["d13"] }, null);
  clock = Date.parse("2026-10-14T05:00:00Z"); [, j] = await put({ trades: ["d14"] }, j.version);
  clock = Date.parse("2026-10-15T05:00:00Z"); [, j] = await put({ trades: ["d15"] }, j.version);
  store.ops.lists = 0;
  let s;
  [s, j] = await call("GET", { query: "?backups" });
  assert.deepEqual(j.days, ["2026-10-14", "2026-10-13"]); assert.equal(store.ops.lists, 0);
  [s, j] = await call("GET", { query: "?backup=2026-10-13" });
  assert.equal(s, 200); assert.deepEqual(j.data, { trades: ["d13"] });
  assert.equal((await call("GET", { query: "?backup=2026-01-01" }))[0], 404);
  assert.equal((await call("GET", { query: "?backup=../state" }))[0], 400);
});

test("backups made before the list existed are found once", async () => {
  store.mem.set("nsf/backups/2026-10-01.json", { bytes: Buffer.from(JSON.stringify({ data: { trades: ["oct1"] } })), etag: '"b"' });
  store.mem.set(STATE_PATH, { bytes: Buffer.from(JSON.stringify({ data: { trades: [] }, version: "v", updatedAt: "2026-10-13T03:00:00Z" })), etag: '"s"' });
  let [, j] = await put({ trades: [1] }, "v");
  assert.equal(store.ops.lists, 1);
  assert.deepEqual(stored().backups, ["2026-10-01"]);
  await put({ trades: [2] }, j.version);
  assert.equal(store.ops.lists, 1, "only once");
});

test("bad requests", async () => {
  assert.equal((await put({ nope: 1 }, null))[0], 400);
  assert.equal((await call("PUT", { body: "{not json" }))[0], 400);
  assert.equal((await call("PUT", { body: "x".repeat(4_100_000) }))[0], 413);
  assert.equal((await call("DELETE"))[0], 405);
  assert.equal((await call("PUT"))[0], 400, "empty body");
  const bomb = gzipSync(Buffer.alloc(70_000_000, 32)); // 70 MB of spaces, ~70 KB compressed
  const r = await handle(new Request("http://x/api/data", { method: "PUT", headers: { "x-nsf-passcode": PASS }, body: bomb }), opts());
  assert.equal(r.status, 413, "oversized after decompression → refused");
});

test("wrong or missing passcodes can't run up storage reads", async () => {
  const { MISS_RELOAD_MS } = await import("../../api/_lib/sync.js");
  edition = "student"; // NSF² Learn: a student exists, so the student list is a real file to read
  assert.equal((await call("POST", { query: "?members", body: { id: "bhai", passcode: "brother-passphrase-1" } }))[0], 200);
  _resetForTests(); store.ops.reads = 0;
  // no passcode at all: never reads anything
  for (let i = 0; i < 30; i++) { clock += 31 * 60e3; await handle(new Request("http://x/api/data"), opts()); }
  assert.equal(store.ops.reads, 0, "no passcode: no reads");
  // a wrong guess every 61 seconds for a day stays under the per-address lockout; reads stay near one an hour
  resetPasscodeLimiter();
  for (let i = 0; i < 1416; i++) { clock += 61e3; assert.equal((await call("GET", { pass: "guess-" + i }))[0], 401); }
  const hours = 1416 * 61e3 / 3600e3;
  assert.ok(store.ops.reads <= Math.ceil(hours * 3600e3 / MISS_RELOAD_MS) + 1, `${store.ops.reads} reads over ${hours.toFixed(0)} hours of guessing`);
  // the member still gets in, and a member just added on another instance waits at most an hour
  assert.equal((await call("GET", { pass: "brother-passphrase-1" }))[0], 200);
});

test("a burst of wrong passcodes at a fresh instance reads the student list once (NSF² Learn)", async () => {
  edition = "student";
  assert.equal((await call("POST", { query: "?members", body: { id: "bhai", passcode: "brother-passphrase-1" } }))[0], 200);
  _resetForTests(); resetPasscodeLimiter(); // a new instance: nothing in memory
  const before = store.ops.reads;
  const many = await Promise.all(Array.from({ length: 30 }, (_, i) =>
    handle(new Request("http://x/api/data", { headers: { "x-nsf-passcode": `wrong-guess-${i}`, "x-forwarded-for": `10.0.0.${i}` } }), opts())));
  assert.ok(many.every(r => r.status === 401));
  assert.equal(store.ops.reads - before, 1, "one read shared by all of them");
  const [s] = await call("GET", { pass: "brother-passphrase-1" });
  assert.equal(s, 200, "and the member still gets in");
});

test("a student's upload can't unpack into a huge copy; your own copy has more room", async () => {
  const { MAX_DATA } = await import("../../api/_lib/sync.js");
  edition = "student";
  assert.equal((await call("POST", { query: "?members", body: { id: "bhai", passcode: "brother-passphrase-1" } }))[0], 200);
  const filler = "x".repeat(MAX_DATA.member + 1000);
  const body = gzipSync(JSON.stringify({ data: { trades: [], fills: [], ignored: [], settings: { pad: filler } }, baseVersion: null }));
  assert.ok(body.length < 200_000, "a small upload");
  let r = await handle(new Request("http://x/api/data", { method: "PUT", headers: { "x-nsf-passcode": "brother-passphrase-1" }, body }), opts());
  assert.equal(r.status, 413, "a student's copy: over 16 MB unpacked is refused");
  edition = "owner";
  r = await handle(new Request("http://x/api/data", { method: "PUT", headers: { "x-nsf-passcode": PASS }, body }), opts());
  assert.equal(r.status, 200, "your own copy has more room");
});

test("an upload names whose journal it carries, and lands nowhere else (NSF² Learn: the admin and a student)", async () => {
  edition = "student";
  assert.equal((await call("POST", { query: "?members", body: { id: "bhai", passcode: "brother-passphrase-1" } }))[0], 200);
  const D = (n) => ({ trades: [{ id: "t" + n }], fills: [], ignored: [], settings: {}, reviews: {} });
  const asBhai = (body) => call("PUT", { pass: "brother-passphrase-1", body });
  // the owner's journal on a device that now holds the member's passcode: refused, nothing written
  const before = store.ops.writes;
  let [s, j] = await asBhai({ data: D(1), baseVersion: null, expect: "owner" });
  assert.deepEqual([s, j.role, j.member], [412, "member", "bhai"], "says whose journal the passcode opens");
  assert.equal(store.ops.writes, before, "nothing written");
  assert.ok(![...store.mem.keys()].some(k => k.startsWith("nsf/members/bhai")));
  // checked before the version: a stale or forced upload is refused the same way, and the reply carries no data
  [s, j] = await asBhai({ data: D(1), baseVersion: "stale", force: true, expect: "member:gf" });
  assert.deepEqual([s, j.data], [412, undefined]);
  assert.equal((await put(D(2), null, { expect: "member:bhai" }))[0], 412, "and the other way round");
  // the right journal, or an older app that doesn't say: as before
  assert.equal((await asBhai({ data: D(3), baseVersion: null, expect: "member:bhai" }))[0], 200);
  assert.equal((await put(D(4), null, { expect: "owner" }))[0], 200);
  assert.equal((await put(D(5), null, { force: true }))[0], 200, "no expect: an older app");
});

test("your app has no members (#84): their routes answer 410, the list is never read, the allowance is all yours", async () => {
  const { MEMBERS_PATH } = await import("../../api/_lib/sync.js");
  const D = { trades: [{ id: "t1" }], fills: [], ignored: [], settings: {}, reviews: {} };
  assert.equal((await put(D, null))[0], 200);
  // a members file left from before (made-up passcode hash): ignored, its passcode opens nothing
  const old = await (async () => { edition = "student"; const r = await call("POST", { query: "?members", body: { id: "bhai", passcode: "brother-passphrase-1" } }); edition = "owner"; return r; })();
  assert.equal(old[0], 200);
  assert.ok(store.mem.has(MEMBERS_PATH));
  _resetForTests(); store.ops.reads = 0;
  for (const q of ["?members", "?member=bhai"]) {
    const [s, j] = await call("GET", { query: q });
    assert.deepEqual([s, j.error], [410, "Members have moved to NSF² Learn"], q);
  }
  assert.equal((await call("POST", { query: "?members", body: { id: "gf", passcode: "girlfriend-passphrase" } }))[0], 410, "no adding one");
  assert.equal((await call("DELETE", { query: "?members=bhai" }))[0], 410);
  assert.equal((await call("GET", { pass: "brother-passphrase-1" }))[0], 401, "a former member's passcode opens nothing");
  const [s, j] = await call("GET");
  assert.equal(s, 200);
  assert.ok(!("members" in j) && !("member" in j), "your replies don't list members");
  assert.equal(j.usage.allowance, WRITES_STOP, "the whole free allowance is yours again");
  const reads = store.ops.reads;
  await call("GET", { pass: "wrong-guess-xyz" });
  assert.equal(store.ops.reads, reads, "a wrong passcode reads nothing (no member list to check)");
});

test("NSF² Learn's students: added by the admin, their own passcode and data; nobody opens another's", async () => {
  const { MEMBERS_PATH } = await import("../../api/_lib/sync.js");
  edition = "student";
  const as = (pass, extra = {}) => ({ pass, ...extra });
  const add = (id, passcode, pass = PASS) => call("POST", as(pass, { query: "?members", body: { id, passcode } }));
  const D = (n) => ({ trades: [{ id: "t" + n }], fills: [], ignored: [], settings: {}, reviews: {} });
  assert.deepEqual((await add("Bhai", "brother-passphrase-1"))[1].members.map(m => m.id), ["bhai"]);
  assert.deepEqual((await add("gf", "girlfriend-passphrase"))[1].members.map(m => m.id), ["bhai", "gf"]);
  assert.equal((await add("x y", "a-long-passphrase-x"))[0], 400, "a name with a space");
  assert.equal((await add("short", "123"))[0], 400, "a short passcode");
  assert.equal((await add("me", PASS))[0], 400, "the admin's own passcode");
  assert.equal((await add("twin", "girlfriend-passphrase"))[0], 400, "another student's passcode");
  assert.equal((await add("evil", "evil-passphrase-xx", "girlfriend-passphrase"))[0], 403, "a student can't add students");
  const reg = JSON.parse(bytesToText(store.mem.get(MEMBERS_PATH).bytes));
  assert.ok(!JSON.stringify(reg).includes("brother-passphrase-1") && reg.members.bhai.hash && reg.members.bhai.salt, "passcodes kept only as hashes");
  assert.equal((await put(D(1), null))[0], 200);
  let [s, j] = await call("PUT", as("brother-passphrase-1", { body: { data: D(2), baseVersion: null } }));
  assert.equal(s, 200);
  assert.ok([...store.mem.keys()].some(k => /^nsf\/members\/bhai-[0-9a-f]{8}\/state\.json$/.test(k)), "the student's copy lives apart");
  [s, j] = await call("GET", as("brother-passphrase-1"));
  assert.deepEqual([j.role, j.member, j.data.trades[0].id], ["member", "bhai", "t2"], "a student sees only their own data");
  [s, j] = await call("GET");
  assert.deepEqual([j.role, j.data.trades[0].id, j.members], ["owner", "t1", ["bhai", "gf"]], "the admin's own data, and who the students are");
  const [, same] = await call("GET", { etag: j.etag });
  assert.deepEqual([same.unchanged, same.role, same.members], [true, "owner", ["bhai", "gf"]], "an unchanged check still says whose passcode it is");
  const [, theirs] = await call("GET", as("brother-passphrase-1", { etag: "x" }));
  assert.deepEqual([theirs.role, theirs.member], ["member", "bhai"], "a student's unchanged-or-not check says whose passcode it is");
  assert.equal((await call("GET", as(PASS, { query: "?member=bhai" })))[0], 403, "the admin can't open a student's journal");
  assert.equal((await call("GET", as("girlfriend-passphrase", { query: "?members" })))[0], 403);
  assert.equal((await add("bhai", "brother-passphrase-2"))[0], 200);
  assert.equal((await call("GET", as("brother-passphrase-1")))[0], 401, "the old passcode stops working");
  assert.equal((await call("GET", as("brother-passphrase-2")))[1].data.trades[0].id, "t2", "the new one opens the same data");
  [s, j] = await call("DELETE", as(PASS, { query: "?members=gf" }));
  assert.deepEqual(j.members.map(m => m.id), ["bhai"]);
  assert.equal((await call("GET", as("girlfriend-passphrase")))[0], 401, "removed: can't get in");
  assert.equal((await call("GET", as("wrong-passphrase-x")))[0], 401);
});
