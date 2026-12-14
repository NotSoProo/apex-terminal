// /api/data?cohort, the strategy pool (#84 phase 7), against an in-memory store like Vercel Blob and a fake network between
// the two servers. Rows ride along with each sync (cleaned: no money, no words); NSF² Learn adds everyone up, Atul's
// included (fetched from his server with the shared key); his server only relays the totals; keys and passcodes are
// checked like passcodes; nothing but totals ever comes back. All data made up.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { handle, STATE_PATH, _resetForTests } from "../../api/_lib/sync.js";
import { handleCohort, POOL_FRESH_MS, RELAY_FRESH_MS, _resetCohortForTests } from "../../api/_lib/cohort.js";
import { resetPasscodeLimiter, WRONG_PER_MINUTE } from "../../api/_lib/http.js";
import { bytesToText } from "../../api/_lib/codec.js";

const ADMIN = "learn-admin-passcode-made-up", OWNER = "owner-passcode-made-up", KEY = "cohort-key-made-up-0123456789";
const mkStore = () => {
  const mem = new Map(), ops = { reads: 0, writes: 0 };
  let n = 0;
  return {
    mem, ops,
    async read(p, { ifNoneMatch } = {}) { ops.reads++; const e = mem.get(p); if (!e) return null; if (ifNoneMatch && ifNoneMatch === e.etag) return { status: 304, etag: e.etag }; return { status: 200, bytes: Buffer.from(e.bytes), etag: e.etag }; },
    async write(p, bytes) { ops.writes++; const etag = `"e${++n}"`; mem.set(p, { bytes: Buffer.from(bytes), etag }); return { etag }; },
    async list(prefix) { return [...mem.keys()].filter(k => k.startsWith(prefix)); },
  };
};
let learnStore, ownerStore, clock, net;
const req = (url, { method = "GET", pass, key, body, edition } = {}) => new Request(url, { method, body: body == null ? undefined : JSON.stringify(body),
  headers: { ...(pass != null ? { "x-nsf-passcode": pass } : {}), ...(key != null ? { "x-nsf-cohort-key": key } : {}), ...(edition ? { "x-nsf-edition": edition } : {}) } });
const learnOpts = (o = {}) => ({ store: learnStore, passcode: ADMIN, edition: "student", key: KEY, ownerUrl: "https://owner.test", fetchFn: net, denyDelayMs: 0, now: () => clock, ...o });
const ownerOpts = (o = {}) => ({ store: ownerStore, passcode: OWNER, edition: "owner", key: KEY, learnUrl: "https://learn.test", fetchFn: net, denyDelayMs: 0, now: () => clock, ...o });
// The two servers find each other through `net`, which also counts the calls between them
let calls;
const mkNet = () => async (url, init) => {
  calls.push(url);
  const r = new Request(url, init);
  return url.startsWith("https://owner.test") ? handleCohort(r, ownerOpts()) : handleCohort(r, learnOpts());
};
const sync = (o, pass, strategy, extra = {}) => handle(req("http://x/api/data", { method: "PUT", pass, body: { data: { trades: [] }, baseVersion: null, force: true, ...(strategy !== undefined ? { strategy } : {}), ...extra } }), { store: o.store, passcode: o.passcode, edition: o.edition, denyDelayMs: 0, now: () => clock });
const get = async (o, opts) => { const r = await handleCohort(req("http://x/api/data?cohort", o), opts); return [r.status, await r.json()]; };

const row = (k = {}) => ({ setup: "NSS 4H", month: "2026-12", onTime: true, grade: "A+", r: 1, ob: true, ...k });
const addStudent = (id, i) => handle(req("http://x/api/data?members", { method: "POST", pass: ADMIN, body: { id, passcode: `student-${i}-passcode-made-up` } }),
  { store: learnStore, passcode: ADMIN, edition: "student", denyDelayMs: 0, now: () => clock });

beforeEach(() => {
  learnStore = mkStore(); ownerStore = mkStore(); clock = Date.parse("2026-12-16T06:30:00Z"); calls = []; net = mkNet();
  resetPasscodeLimiter(); _resetForTests(); _resetCohortForTests();
});

test("rows ride along with a sync, cleaned; an app that sends none keeps the last ones; no extra write", async () => {
  const o = { store: ownerStore, passcode: OWNER, edition: "owner" };
  await sync(o, OWNER, [row({ pnl: 999, note: "words", size: 100000 }), { setup: "Gene", month: "2026-12", onTime: true }]);
  const st = JSON.parse(bytesToText(ownerStore.mem.get(STATE_PATH).bytes));
  assert.deepEqual(st.strategy, [{ setup: "NSS 4H", month: "2026-12", onTime: true, grade: "A+", r: 1, ob: true }], "money, words and other setups dropped");
  assert.equal(ownerStore.ops.writes, 1, "one write: the state itself");
  await sync(o, OWNER, undefined);
  assert.equal(JSON.parse(bytesToText(ownerStore.mem.get(STATE_PATH).bytes)).strategy.length, 1, "an older app's sync keeps them");
  await sync(o, OWNER, []);
  assert.deepEqual(JSON.parse(bytesToText(ownerStore.mem.get(STATE_PATH).bytes)).strategy, [], "an empty list empties them");
});

test("NSF² Learn adds up everyone: the admin, each student and Atul (from his server); totals only", async () => {
  await addStudent("bhai", 1); await addStudent("sis", 2);
  const L = { store: learnStore, passcode: ADMIN, edition: "student" };
  await sync(L, ADMIN, [row(), row({ r: -1, ob: false, grade: "B" })]);
  await sync(L, "student-1-passcode-made-up", [row({ r: 2 })]);
  await sync(L, "student-2-passcode-made-up", [row({ onTime: false })]);
  await sync({ store: ownerStore, passcode: OWNER, edition: "owner" }, OWNER, [row({ setup: "NSS 1H", r: 3 })]);
  const [s, body] = await get({ pass: "student-1-passcode-made-up", edition: "student" }, learnOpts());
  assert.equal(s, 200);
  assert.equal(body.people, 4); assert.equal(body.owner, true);
  assert.equal(body.pool.trades, 4); assert.equal(body.pool.left, 1);
  assert.deepEqual(body.pool.setups, { "NSS 4H": { n: 2, wins: 2, sumR: 3, winR: 3, lossR: 0 }, "NSS 1H": { n: 1, wins: 1, sumR: 3, winR: 3, lossR: 0 } });
  assert.deepEqual(body.pool.lines.ob, { yes: { n: 3, sumR: 6 }, no: { n: 1, sumR: -1 } });
  assert.deepEqual(calls, ["https://owner.test/api/data?cohort&rows"], "Learn asked Atul's server once, with the key");
  // nothing in the answer is a row, a name, an amount
  const text = JSON.stringify(body);
  for (const word of ["bhai", "sis", "rows", "pnl", "note", "size", "grade\":"]) assert.ok(!text.includes(word), `no ${word}`);
});

test("Atul's app gets the pool through his own server; cached there 30 minutes and at Learn 6 hours", async () => {
  await sync({ store: learnStore, passcode: ADMIN, edition: "student" }, ADMIN, [row()]);
  await sync({ store: ownerStore, passcode: OWNER, edition: "owner" }, OWNER, [row({ r: 2 })]);
  const [s, body] = await get({ pass: OWNER, edition: "owner" }, ownerOpts());
  assert.equal(s, 200);
  assert.equal(body.people, 2); assert.equal(body.pool.trades, 2); assert.equal(body.pool.setups["NSS 4H"].sumR, 3);
  assert.deepEqual(calls, ["https://learn.test/api/data?cohort", "https://owner.test/api/data?cohort&rows"]);
  // a new trade at Learn: not seen until both caches have run out
  await sync({ store: learnStore, passcode: ADMIN, edition: "student" }, ADMIN, [row(), row()]);
  clock += RELAY_FRESH_MS - 1;
  assert.equal((await get({ pass: OWNER }, ownerOpts()))[1].pool.trades, 2, "his server's copy");
  clock += 2;
  assert.equal((await get({ pass: OWNER }, ownerOpts()))[1].pool.trades, 2, "Learn's copy, still fresh");
  clock += POOL_FRESH_MS;
  assert.equal((await get({ pass: OWNER }, ownerOpts()))[1].pool.trades, 3, "both refreshed");
  // an unchanged journal costs a 304 the second time, not its bytes
  const reads = [], plain = learnStore.read;
  learnStore.read = async (p, o) => { const r = await plain(p, o); reads.push([p, r?.status]); return r; };
  clock += POOL_FRESH_MS + RELAY_FRESH_MS;
  await get({ pass: OWNER }, ownerOpts());
  learnStore.read = plain;
  assert.deepEqual(reads.filter(([p]) => p === STATE_PATH), [[STATE_PATH, 304]], "the admin's unchanged journal: one 304, not its bytes");
});

test("when Learn doesn't answer: the last pool, marked stale; never one before", async () => {
  const down = async () => { throw new Error("offline"); };
  assert.equal((await get({ pass: OWNER }, ownerOpts({ fetchFn: down })))[0], 502);
  await get({ pass: OWNER }, ownerOpts());
  clock += RELAY_FRESH_MS + 1;
  const [s, body] = await get({ pass: OWNER }, ownerOpts({ fetchFn: down }));
  assert.equal(s, 200); assert.equal(body.stale, true);
});

test("Learn without Atul's server: the students' pool alone, owner false", async () => {
  await sync({ store: learnStore, passcode: ADMIN, edition: "student" }, ADMIN, [row()]);
  const [, body] = await get({ pass: ADMIN }, learnOpts({ fetchFn: async () => { throw new Error("down"); } }));
  assert.equal(body.owner, false); assert.equal(body.people, 1);
});

test("who may ask: passcodes and the shared key, each checked like a passcode", async () => {
  await addStudent("bhai", 1);
  assert.equal((await get({ pass: "student-1-passcode-made-up" }, learnOpts()))[0], 200, "a student");
  assert.equal((await get({ pass: "nope" }, learnOpts()))[0], 401, "a wrong passcode");
  assert.equal((await get({ key: "wrong-key" }, learnOpts()))[0], 401, "a wrong key");
  assert.equal((await get({ key: KEY }, learnOpts()))[0], 200, "Atul's server, with the key");
  // Atul's server: his own rows only for the key; the pool only for his passcode
  assert.equal((await get({ pass: OWNER }, { ...ownerOpts() }))[0], 200);
  const rowsReq = (o) => handleCohort(new Request("http://x/api/data?cohort&rows", { headers: o }), ownerOpts());
  assert.equal((await rowsReq({ "x-nsf-passcode": OWNER })).status, 403, "his rows go to Learn alone");
  assert.equal((await rowsReq({ "x-nsf-cohort-key": "guess" })).status, 401);
  assert.equal((await rowsReq({ "x-nsf-cohort-key": KEY })).status, 200);
  assert.equal((await get({ key: KEY }, ownerOpts()))[0], 404, "his server doesn't add up a pool");
  // a student can't ask Learn for anyone's rows
  assert.equal((await handleCohort(new Request("http://x/api/data?cohort&rows", { headers: { "x-nsf-passcode": ADMIN } }), learnOpts())).status, 404);
  // no key set: Atul's app says the pool isn't set up; the wrong edition and other methods are refused
  const [s, b] = await get({ pass: OWNER }, ownerOpts({ key: undefined }));
  assert.equal(s, 503); assert.equal(b.notSetUp, true);
  assert.equal((await get({ pass: OWNER, edition: "student" }, ownerOpts()))[0], 422);
  assert.equal((await handleCohort(new Request("http://x/api/data?cohort", { method: "POST", headers: { "x-nsf-passcode": OWNER } }), ownerOpts())).status, 405);
});

test("a hostile answer from the other server can't put anything but numbers in the pool", async () => {
  const evil = async () => new Response(JSON.stringify({ pool: { trades: 2, setups: { "NSS 4H": { n: "<b>", wins: 1 }, Evil: { n: 1 } }, extra: "x" }, people: "lots", asOf: "x".repeat(200) }), { status: 200 });
  const [, body] = await get({ pass: OWNER }, ownerOpts({ fetchFn: evil }));
  assert.deepEqual(Object.keys(body.pool.setups), ["NSS 4H"]);
  assert.equal(body.pool.setups["NSS 4H"].n, 0); assert.equal(body.people, 0); assert.equal(body.asOf.length, 30);
  assert.equal(body.pool.extra, undefined);
  // and rows Atul's server hands Learn are cleaned there too
  const evilOwner = async () => new Response(JSON.stringify({ rows: [{ setup: "NSS 4H", month: "2026-12", onTime: true, r: 1, pnl: 5000 }] }));
  await sync({ store: learnStore, passcode: ADMIN, edition: "student" }, ADMIN, []);
  const [, pool] = await get({ pass: ADMIN }, learnOpts({ fetchFn: evilOwner }));
  assert.equal(pool.pool.trades, 1); assert.ok(!JSON.stringify(pool).includes("5000"));
});

test("requests arriving together share one adding-up, on Learn and on Atul's server", async () => {
  for (let i = 1; i <= 5; i++) await addStudent(`s${i}`, i);
  const before = learnStore.ops.reads;
  const all = await Promise.all(Array.from({ length: 20 }, () => get({ pass: ADMIN }, learnOpts())));
  assert.ok(all.every(([s]) => s === 200));
  // six journals (the admin and five students) and the member list at most: once, not twenty times
  assert.ok(learnStore.ops.reads - before <= 7, `reads: ${learnStore.ops.reads - before}`);
  assert.equal(calls.filter(u => u.endsWith("&rows")).length, 1, "Atul's server asked once");
  _resetCohortForTests(); calls = [];
  await Promise.all(Array.from({ length: 10 }, () => get({ pass: OWNER }, ownerOpts())));
  assert.equal(calls.filter(u => u === "https://learn.test/api/data?cohort").length, 1, "his server asks Learn once for the burst");
});

test("the pool's reads are counted on the admin's journal, not on whichever student syncs next", async () => {
  await addStudent("bhai", 1);
  const L = { store: learnStore, passcode: ADMIN, edition: "student" };
  await sync(L, ADMIN, [row()]); await sync(L, "student-1-passcode-made-up", [row()]);
  const usage = (path) => Object.values(JSON.parse(bytesToText(learnStore.mem.get(path).bytes)).usage).reduce((a, d) => a + d.r, 0);
  const studentPath = [...learnStore.mem.keys()].find(k => k.startsWith("nsf/members/"));
  const s0 = usage(studentPath), a0 = usage(STATE_PATH);
  await get({ pass: ADMIN }, learnOpts());                  // reads both journals
  await sync(L, "student-1-passcode-made-up", [row()]);    // the student syncs first...
  assert.equal(usage(studentPath) - s0, 1, "...and carries only their own read");
  await sync(L, ADMIN, [row()]);
  assert.ok(usage(STATE_PATH) - a0 >= 3, "the admin's journal carries the pool's two reads besides its own");
});

test("a wrong key counts towards the lockout like a wrong passcode", async () => {
  for (let i = 0; i < WRONG_PER_MINUTE; i++) assert.equal((await get({ key: `guess-${i}` }, learnOpts()))[0], 401);
  assert.equal((await get({ key: KEY }, learnOpts()))[0], 429, "the right key waits out the minute too");
});

test("Learn without a key, as Atul's app sees it: not set up there, not 'didn't answer'", async () => {
  const learnNoKey = async (url, init) => handleCohort(new Request(url, init), learnOpts({ key: undefined }));
  const [s, b] = await get({ pass: OWNER }, ownerOpts({ fetchFn: learnNoKey }));
  assert.equal(s, 503); assert.equal(b.notSetUp, true); assert.match(b.error, /NSF² Learn's COHORT_KEY/);
  const learnOtherKey = async (url, init) => handleCohort(new Request(url, init), learnOpts({ key: "another-key-made-up-000" }));
  _resetCohortForTests();
  const [s2, b2] = await get({ pass: OWNER }, ownerOpts({ fetchFn: learnOtherKey }));
  assert.equal(s2, 502); assert.match(b2.error, /different COHORT_KEY/);
});

test("a read that never comes back lets its waiters go, and the next request starts afresh", async () => {
  await sync({ store: learnStore, passcode: ADMIN, edition: "student" }, ADMIN, [row()]);
  const plain = learnStore.read;
  learnStore.read = (p, o) => p === STATE_PATH ? new Promise(() => {}) : plain(p, o);  // hangs for good
  const [s] = await get({ pass: ADMIN }, learnOpts({ limitMs: 50 }));
  assert.equal(s, 500, "given up on, not hung");
  learnStore.read = plain;                                                          // the store is healthy again
  const [s2, b2] = await get({ pass: ADMIN }, learnOpts({ limitMs: 50 }));
  assert.equal(s2, 200); assert.equal(b2.pool.trades, 1);
  // later, with a pool to fall back on: a hang gives the last pool, said to be stale, not a 500
  clock += POOL_FRESH_MS + 1;
  learnStore.read = (p, o) => p === STATE_PATH ? new Promise(() => {}) : plain(p, o);
  const [s3, b3] = await get({ pass: ADMIN }, learnOpts({ limitMs: 50 }));
  learnStore.read = plain;
  assert.equal(s3, 200); assert.equal(b3.stale, true); assert.equal(b3.pool.trades, 1);
});

test("the pool is served by /api/data's own function (?cohort), so its reads share the sync's meter", async () => {
  const { GET } = await import("../../api/data.js");
  const r = await GET(new Request("http://x/api/data?cohort&rows"));
  assert.equal(r.status, 403, "?cohort goes to the pool (its rows need the key), not to the sync");
  assert.match((await r.json()).error, /Only NSF² Learn/);
});
