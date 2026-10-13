import { handle } from "../../api/_lib/sync.js";
import assert from "node:assert/strict";

const mem = new Map();
let writes = 0;
const store = { read: async p => mem.get(p) ?? null, write: async (p, t) => { writes++; mem.set(p, t); } };
let clock = Date.parse("2026-10-13T04:00:00Z"); // 09:30 IST
const opts = { store, passcode: "Pass$1", denyDelayMs: 0, now: () => clock };
const req = (method, body, pass = "Pass$1") => new Request("http://x/api/data", { method, headers: { "x-nsf-passcode": pass, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
const call = async (...a) => { const r = await handle(req(...a), opts); return [r.status, await r.json()]; };

let [s, j] = await call("GET", null, "nope"); assert.equal(s, 401);
[s, j] = await call("GET"); assert.equal(s, 200); assert.equal(j.data, null);
[s, j] = await call("PUT", { data: { trades: [1] }, baseVersion: null }); assert.equal(s, 200); let v = j.version;
[s, j] = await call("GET"); assert.deepEqual(j.data, { trades: [1] }); assert.equal(j.version, v);
[s, j] = await call("PUT", { data: { trades: [2] }, baseVersion: "stale" }); assert.equal(s, 409); assert.deepEqual(j.data, { trades: [1] });
[s, j] = await call("PUT", { data: { trades: [2] }, baseVersion: "stale", force: true }); assert.equal(s, 200); v = j.version;
[s, j] = await call("PUT", { data: { nope: 1 }, baseVersion: v }); assert.equal(s, 400);
assert.equal((await handle(req("GET"), { ...opts, passcode: "" })).status, 503);

// Writes are metered on Vercel's free plan: same-day uploads cost exactly one write each, no backup copies
writes = 0;
for (let i = 3; i <= 6; i++) { [s, j] = await call("PUT", { data: { trades: [i] }, baseVersion: v }); assert.equal(s, 200); v = j.version; clock += 3600e3; }
assert.equal(writes, 4, "4 same-day uploads → 4 writes");
assert.ok(![...mem.keys()].some(k => k.startsWith("nsf/backups/")), "no backup yet on day one");
// First upload of the next IST day archives the previous day's final state, once
clock = Date.parse("2026-10-13T19:00:00Z"); // 00:30 IST on the 14th
writes = 0;
[s, j] = await call("PUT", { data: { trades: [7] }, baseVersion: v }); assert.equal(s, 200); v = j.version;
assert.equal(writes, 2, "day change → state + one backup");
const backup = JSON.parse(mem.get("nsf/backups/2026-10-13.json"));
assert.deepEqual(backup.data, { trades: [6] }, "the backup holds the 13th's final state");
writes = 0;
[s, j] = await call("PUT", { data: { trades: [8] }, baseVersion: v }); assert.equal(writes, 1, "later uploads that day cost one write");
console.log("sync core: all assertions passed");
