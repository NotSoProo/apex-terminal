// NSF² Learn, the students' edition (issue #84): one free cloud allowance split evenly between the students, more than
// four of them, nobody opening another's journal, and no Kite.
import assert from "node:assert/strict";
import { test, beforeEach } from "node:test";
import { evenShare, handle, limitsFor, MAX_MEMBERS, MAX_STUDENTS, WRITES_SLOW, WRITES_STOP, _resetForTests } from "../../api/_lib/sync.js";
import { handleCallback, handleStart, kiteOff, makeSyncHandler } from "../../api/_lib/kite-handlers.js";
import { resetPasscodeLimiter } from "../../api/_lib/http.js";
import { timingFor } from "../../src/lib/cloud.js";
import { EDITION, STUDENT, APP_NAME } from "../../src/lib/edition.js";

const PASS = "an-admin-test-passphrase";
const mkStore = () => {
  const mem = new Map();
  let n = 0;
  return {
    mem,
    async read(p, { ifNoneMatch } = {}) {
      const e = mem.get(p);
      if (!e) return null;
      if (ifNoneMatch && ifNoneMatch === e.etag) return { status: 304, etag: e.etag };
      return { status: 200, bytes: Buffer.from(e.bytes), etag: e.etag };
    },
    async write(p, bytes, { ifMatch } = {}) {
      const e = mem.get(p);
      if (ifMatch && (!e || e.etag !== ifMatch)) { const err = new Error("precondition"); err.precondition = true; throw err; }
      const etag = `"e${++n}"`;
      mem.set(p, { bytes: Buffer.from(bytes), etag });
      return { etag };
    },
    async list(prefix) { return [...mem.keys()].filter(k => k.startsWith(prefix)); },
  };
};
let store, clock;
const learn = () => ({ store, passcode: PASS, edition: "student", denyDelayMs: 0, now: () => clock });
const owner = () => ({ store, passcode: PASS, denyDelayMs: 0, now: () => clock });
const call = (o, method, { query = "", pass = PASS, body } = {}) =>
  handle(new Request(`http://x/api/data${query}`, { method, headers: { "x-nsf-passcode": pass }, ...(body ? { body: JSON.stringify(body) } : {}) }), o);
const addStudent = (o, id, i) => call(o, "POST", { query: "?members", body: { id, passcode: `student-passcode-${i}-made-up` } });
const data = { trades: [], fills: [], ignored: [], settings: {}, reviews: {} };

beforeEach(() => { store = mkStore(); clock = Date.parse("2026-12-02T12:00:00+05:30"); _resetForTests(); resetPasscodeLimiter(); });

test("the build is the owner's unless it says otherwise", () => {
  const set = process.env.NSF_EDITION === "student";
  assert.equal(EDITION, set ? "student" : "owner");
  assert.equal(STUDENT, set);
  assert.equal(APP_NAME, set ? "NSF² Learn" : "NSF²");
});

test("NSF² Learn uploads less often; yours doesn't change", () => {
  assert.equal(timingFor(false).push, 10_000);
  assert.equal(timingFor(false).pushSlow, 120_000);
  assert.equal(timingFor(true).push, 120_000, "two minutes after the last edit");
  assert.equal(timingFor(true).pushSlow, 300_000);
  assert.equal(timingFor(true).pull, timingFor(false).pull, "checks for changes as often as before");
});

test("each of n students gets 1/n of the allowance, the admin included; the owner's app is unchanged", () => {
  assert.deepEqual(evenShare(1), { stop: WRITES_STOP, slow: WRITES_SLOW, readsSlow: 6000 }, "the admin alone has all of it");
  assert.deepEqual(evenShare(5), { stop: 360, slow: 240, readsSlow: 1200 });
  assert.deepEqual(evenShare(0), evenShare(1));
  // five students: the admin plus four
  assert.deepEqual(limitsFor({ role: "owner" }, 4, "student"), evenShare(5));
  assert.deepEqual(limitsFor({ role: "member", id: "a" }, 4, "student"), evenShare(5), "a student gets the same share as the admin");
  assert.equal(limitsFor({ role: "owner" }, 2).stop, 1300, "the owner's edition keeps its own rule");
  assert.equal(limitsFor({ role: "member", id: "a" }, 2).stop, 250);
});

test("NSF² Learn takes up to ten students besides the admin; the owner's app still stops at four members", async () => {
  for (let i = 0; i < MAX_STUDENTS; i++) assert.equal((await addStudent(learn(), `s${i}`, i)).status, 200, `student ${i + 1}`);
  const over = await addStudent(learn(), "s99", 99);
  assert.equal(over.status, 400);
  assert.match((await over.json()).error, /Up to 10 students/);

  store = mkStore(); _resetForTests();
  for (let i = 0; i < MAX_MEMBERS; i++) assert.equal((await addStudent(owner(), `m${i}`, i)).status, 200);
  const r = await addStudent(owner(), "m99", 99);
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /Up to 4 members/);
});

test("in NSF² Learn the allowance shown is everyone's share, and nobody opens another's journal", async () => {
  for (let i = 0; i < 4; i++) await addStudent(learn(), `s${i}`, i);
  const put = await call(learn(), "PUT", { pass: "student-passcode-0-made-up", body: { data, baseVersion: null } });
  assert.equal(put.status, 200);
  assert.equal((await put.json()).usage.allowance, 360, "five people: 1,800 ÷ 5");
  const mine = await call(learn(), "GET");
  assert.equal((await mine.json()).usage.allowance, 360, "the admin's share is the same");

  const look = await call(learn(), "GET", { query: "?member=s0" });
  assert.equal(look.status, 403, "the admin can't open a student's journal");
  const theirs = await call(learn(), "GET", { pass: "student-passcode-1-made-up", query: "?member=s0" });
  assert.equal(theirs.status, 403);

  // the owner's app still lets you look at a member, read-only
  store = mkStore(); _resetForTests();
  await addStudent(owner(), "bhai", 1);
  await call(owner(), "PUT", { pass: "student-passcode-1-made-up", body: { data, baseVersion: null } });
  const view = await call(owner(), "GET", { query: "?member=bhai" });
  assert.equal(view.status, 200);
  assert.equal((await view.json()).readOnly, true);
});

test("Kite isn't part of NSF² Learn: its endpoints answer 404 there, before any passcode or storage work", async () => {
  const env = { NSF_EDITION: "student", APP_PASSCODE: PASS, KITE_API_KEY: "k", KITE_API_SECRET: "s" };
  assert.equal(kiteOff({}), null);
  const kreq = (path) => new Request(`http://x/api/kite/${path}`, { headers: { "x-nsf-passcode": PASS } });
  const touched = { n: 0 };
  const noStore = { read: async () => { touched.n++; return null; }, readText: async () => { touched.n++; return null; }, write: async () => { touched.n++; } };
  const noFetch = async () => { touched.n++; throw new Error("no network in tests"); };
  for (const r of [await handleStart(kreq("start"), { env, denyDelayMs: 0 }),
    await handleCallback(kreq("callback?status=success&request_token=t"), { store: noStore, env, fetchImpl: noFetch }),
    await makeSyncHandler()(kreq("sync"), { store: noStore, env, fetchImpl: noFetch, denyDelayMs: 0 })]) {
    assert.equal(r.status, 404);
    assert.match((await r.json()).error, /Kite isn't part of NSF² Learn/);
  }
  assert.equal(touched.n, 0, "no storage read and no call to Zerodha");
  // the owner's app: start still works
  const ok = await handleStart(kreq("start"), { env: { ...env, NSF_EDITION: undefined }, denyDelayMs: 0 });
  assert.equal(ok.status, 200);
});

test("a student added under a removed student's name starts with an empty journal; New passcode keeps theirs", async () => {
  const studentPass = (i) => `student-passcode-${i}-made-up`;
  await addStudent(learn(), "riya", 1);
  await call(learn(), "PUT", { pass: studentPass(1), body: { data: { ...data, trades: [{ id: "t1" }] }, baseVersion: null } });
  // a new passcode for the same student: same folder, same journal
  await addStudent(learn(), "riya", 2);
  let r = await (await call(learn(), "GET", { pass: studentPass(2) })).json();
  assert.equal(r.data.trades.length, 1, "re-keyed: still her journal");
  // removed, then someone else added under the name
  assert.equal((await call(learn(), "DELETE", { query: "?members=riya" })).status, 200);
  await addStudent(learn(), "riya", 3);
  r = await (await call(learn(), "GET", { pass: studentPass(3) })).json();
  assert.equal(r.data, null, "a new person under the old name starts empty");
  const dirs = new Set([...store.mem.keys()].filter(k => k.startsWith("nsf/members/")).map(k => k.split("/")[2]));
  assert.equal(dirs.size, 1, "the old journal is still stored, in its own folder");
  assert.match([...dirs][0], /^riya-[0-9a-f]{8}$/);
});

test("the app and its server must be the same edition; older apps that don't say still sync", async () => {
  const withEdition = (o, ed) => handle(new Request("http://x/api/data", { headers: { "x-nsf-passcode": PASS, "x-nsf-edition": ed } }), o);
  assert.equal((await withEdition(owner(), "student")).status, 422, "NSF² Learn's app on a server without NSF_EDITION");
  assert.match((await (await withEdition(owner(), "student")).json()).error, /NSF_EDITION=student/);
  assert.equal((await withEdition(learn(), "owner")).status, 422, "your app on NSF² Learn's server");
  assert.equal((await withEdition(learn(), "student")).status, 200);
  assert.equal((await withEdition(owner(), "owner")).status, 200);
  assert.equal((await call(owner(), "GET")).status, 200, "no header: as before");
});
