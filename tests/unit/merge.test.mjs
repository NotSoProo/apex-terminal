// Two devices that both changed their data since they last matched: what survives the merge.
import assert from "node:assert/strict";
import { test } from "node:test";
import { deepEqual, mergeData, mergeFields, mergeRecords, mergeSets } from "../../src/lib/merge.js";
import { rebuildKite } from "../../src/lib/kite.js";

const T = (id, o = {}) => ({ id, status: "Closed", platform: "Offline", market: "MCX Gold Mini", stockName: "Gold", direction: "Long", entry: "100", exitPrice: "101", qty: "1", pnl: 1, date: "2026-10-01", exitDate: "2026-10-01", grade: "", notes: "", ...o });
const D = (o = {}) => ({ trades: [], fills: [], ignored: [], settings: { totalCapital: 100 }, reviews: {}, ...o });
const ids = (d) => d.trades.map(t => t.id).sort();
const byId = (d, id) => d.trades.find(t => t.id === id);

test("deepEqual ignores key order and undefined keys", () => {
  assert.ok(deepEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 }));
  assert.ok(deepEqual({ a: 1, x: undefined }, { a: 1 }));
  assert.ok(!deepEqual({ a: 1 }, { a: "1" }));
  assert.ok(!deepEqual([1, 2], [2, 1]));
  assert.ok(!deepEqual({ a: null }, { a: undefined }));
});

test("nothing changed: the result is this device's copy", () => {
  const base = D({ trades: [T("a"), T("b")] });
  const m = mergeData(base, base, base);
  assert.deepEqual(m.trades, base.trades);
});

test("different trades edited on each device: both edits kept", () => {
  const base = D({ trades: [T("a"), T("b")] });
  const local = D({ trades: [T("a", { grade: "A" }), T("b")] });
  const remote = D({ trades: [T("a"), T("b", { notes: "late entry" })] });
  const m = mergeData(base, local, remote);
  assert.equal(byId(m, "a").grade, "A");
  assert.equal(byId(m, "b").notes, "late entry");
});

test("same trade, different fields: both fields kept", () => {
  const base = D({ trades: [T("a")] });
  const m = mergeData(base, D({ trades: [T("a", { grade: "B" })] }), D({ trades: [T("a", { notes: "chased", stopLoss: "99" })] }));
  assert.deepEqual([byId(m, "a").grade, byId(m, "a").notes, byId(m, "a").stopLoss], ["B", "chased", "99"]);
});

test("same field changed on both: this device wins", () => {
  const base = D({ trades: [T("a")] });
  const m = mergeData(base, D({ trades: [T("a", { grade: "A" })] }), D({ trades: [T("a", { grade: "C" })] }));
  assert.equal(byId(m, "a").grade, "A");
});

test("checklists merge item by item", () => {
  const base = D({ trades: [T("a", { checklist: { plan: false, size: false } })] });
  const m = mergeData(base, D({ trades: [T("a", { checklist: { plan: true, size: false } })] }), D({ trades: [T("a", { checklist: { plan: false, size: true } })] }));
  assert.deepEqual(byId(m, "a").checklist, { plan: true, size: true });
});

test("deleted on one device, untouched on the other: deleted", () => {
  const base = D({ trades: [T("a"), T("b"), T("c")] });
  const m = mergeData(base, D({ trades: [T("b"), T("c")] }), D({ trades: [T("a"), T("b")] }));
  assert.deepEqual(ids(m), ["b"]);
});

test("deleted on one device but edited on the other: the edit is kept", () => {
  const base = D({ trades: [T("a")] });
  const m = mergeData(base, D({ trades: [] }), D({ trades: [T("a", { grade: "A" })] }));
  assert.deepEqual(ids(m), ["a"]);
  assert.equal(byId(m, "a").grade, "A");
  const m2 = mergeData(base, D({ trades: [T("a", { notes: "x" })] }), D({ trades: [] }));
  assert.equal(byId(m2, "a").notes, "x");
});

test("added on each device: all kept; the same id added twice fills gaps", () => {
  const base = D({ trades: [T("a")] });
  const m = mergeData(base, D({ trades: [T("a"), T("l1"), T("dup", { grade: "A", notes: "" })] }), D({ trades: [T("a"), T("r1"), T("dup", { grade: "C", notes: "from phone" })] }));
  assert.deepEqual(ids(m), ["a", "dup", "l1", "r1"]);
  assert.deepEqual([byId(m, "dup").grade, byId(m, "dup").notes], ["A", "from phone"]);
});

test("fills: union by key; clearing on one device removes only what that device had seen", () => {
  const f = (k) => ({ key: k, source: "kite", sym: "X", side: "buy", qty: 1, price: 1, date: "2026-10-01", time: "10:00", ts: "2026-10-01T10:00:00", orderId: k });
  const base = D({ fills: [f("k1"), f("k2")] });
  const m = mergeData(base, D({ fills: [] }), D({ fills: [f("k1"), f("k2"), f("k3")] }));
  assert.deepEqual(m.fills.map(x => x.key), ["k3"]);
  const both = mergeData(base, D({ fills: [f("k1"), f("k2"), f("k4")] }), D({ fills: [f("k1"), f("k2"), f("k4"), f("k5")] }));
  assert.deepEqual(both.fills.map(x => x.key).sort(), ["k1", "k2", "k4", "k5"]);
});

test("ignored keys: additions from both sides, removals from either", () => {
  assert.deepEqual(mergeSets(["a", "b"], ["a", "b", "c"], ["a", "b", "d"]).sort(), ["a", "b", "c", "d"]);
  assert.deepEqual(mergeSets(["a", "b"], [], ["a", "b", "d"]).sort(), ["d"], "restore on this device clears what it knew about");
  assert.deepEqual(mergeSets(null, ["a"], ["b"]).sort(), ["a", "b"]);
});

test("settings: field by field, including prop account sizes", () => {
  const base = D({ settings: { totalCapital: 100, weeklyCeilingPct: 2, propSizes: { FundingPips: 10, FundedNext: 5 } } });
  const m = mergeData(base,
    D({ settings: { totalCapital: 150, weeklyCeilingPct: 2, propSizes: { FundingPips: 20, FundedNext: 5 } } }),
    D({ settings: { totalCapital: 100, weeklyCeilingPct: 3, propSizes: { FundingPips: 10, FundedNext: 50 } } }));
  assert.deepEqual(m.settings, { totalCapital: 150, weeklyCeilingPct: 3, propSizes: { FundingPips: 20, FundedNext: 50 } });
});

test("reviews: the more recently completed one wins a clash", () => {
  const base = D({ reviews: { "2026-09": { completedAt: "2026-10-01T10:00:00Z", notes: "old" } } });
  const m = mergeData(base,
    D({ reviews: { "2026-09": { completedAt: "2026-10-02T10:00:00Z", notes: "phone" }, week_a: { completedAt: "x" } } }),
    D({ reviews: { "2026-09": { completedAt: "2026-10-03T10:00:00Z", notes: "computer" }, week_b: { completedAt: "y" } } }));
  assert.equal(m.reviews["2026-09"].notes, "computer");
  assert.deepEqual(Object.keys(m.reviews).sort(), ["2026-09", "week_a", "week_b"]);
});

test("no shared history (first connect with data on both): keep everything, cloud settings", () => {
  const m = mergeData(null,
    D({ trades: [T("a", { grade: "A" }), T("l")], settings: { totalCapital: 1, weeklyCeilingPct: 2 } }),
    D({ trades: [T("a", { notes: "cloud" }), T("r")], settings: { totalCapital: 9 } }));
  assert.deepEqual(ids(m), ["a", "l", "r"]);
  assert.deepEqual([byId(m, "a").grade, byId(m, "a").notes], ["A", "cloud"]);
  assert.deepEqual(m.settings, { totalCapital: 9, weeklyCeilingPct: 2 });
});

test("the newer Kite snapshot is kept", () => {
  const m = mergeData(null, D({ kiteLive: { syncedAt: 5, positions: [1] } }), D({ kiteLive: { syncedAt: 9, positions: [2] } }));
  assert.equal(m.kiteLive.syncedAt, 9);
  assert.equal(mergeData(null, D({ kiteLive: null }), D({ kiteLive: { syncedAt: 1 } })).kiteLive.syncedAt, 1);
});

test("both devices synced the same Kite fills: one position, review work kept", () => {
  const fill = (k, side, px, t) => ({ key: `kite:NFO:${k}`, source: "kite", sym: "INFY26OCTFUT", side, qty: 400, price: px, date: "2026-10-05", time: t, ts: `2026-10-05T${t}:00`, orderId: `o${k}`, exchange: "NFO", segment: "FO" });
  const fills = [fill(1, "buy", 1500, "10:00"), fill(2, "sell", 1510, "11:00")];
  const built = rebuildKite([], fills, [], {});
  const base = D({ fills: [], trades: [] });
  const local = D({ fills, trades: built.map(t => ({ ...t, grade: "A" })) });
  const remote = D({ fills, trades: built.map(t => ({ ...t, notes: "phone" })) });
  const m = mergeData(base, local, remote);
  const trades = rebuildKite(m.trades, m.fills, m.ignored, {});
  assert.equal(m.fills.length, 2);
  assert.equal(trades.length, 1);
  assert.deepEqual([trades[0].grade, trades[0].notes, trades[0].pnl], ["A", "phone", 4000]);
});

test("each device added a different fill to the same position: rebuilt from all fills", () => {
  const fill = (k, side, qty, t) => ({ key: `kite:NFO:${k}`, source: "kite", sym: "TCS26OCTFUT", side, qty, price: 4000, date: "2026-10-06", time: t, ts: `2026-10-06T${t}:00`, orderId: `o${k}`, exchange: "NFO", segment: "FO" });
  const open = [fill(1, "buy", 350, "10:00")];
  const base = D({ fills: open, trades: rebuildKite([], open, [], {}) });
  const lf = [...open, fill(2, "sell", 175, "11:00")], rf = [...open, fill(3, "sell", 175, "12:00")];
  const m = mergeData(base, D({ fills: lf, trades: rebuildKite(base.trades, lf, [], {}) }), D({ fills: rf, trades: rebuildKite(base.trades, rf, [], {}) }));
  const trades = rebuildKite(m.trades, m.fills, m.ignored, {});
  assert.equal(m.fills.length, 3);
  assert.equal(trades.length, 1);
  assert.equal(trades[0].status, "Closed");
});

test("mergeFields keeps keys removed on both sides removed, and removals from one side", () => {
  assert.deepEqual(mergeFields({ a: 1, b: 2 }, { a: 1 }, { a: 1, b: 2 }), { a: 1 });
  assert.deepEqual(mergeRecords([{ id: 1 }], [{ id: 1 }, { id: 1 }], [{ id: 1 }], x => x.id), [{ id: 1 }], "duplicate ids collapse");
});

test("flags the app recomputed don't count as edits: a deletion still goes through", () => {
  const base = D({ trades: [T("a", { behaviourFlags: ["Overtrading (4 trades)"] }), T("b")] });
  const local = D({ trades: [T("b")] });                                                     // phone deleted a
  const remote = D({ trades: [T("a", { behaviourFlags: ["Overtrading (5 trades)"] }), T("b"), T("c")] }); // desktop added c; a's flag changed
  assert.deepEqual(ids(mergeData(base, local, remote)), ["b", "c"]);
  assert.deepEqual(ids(mergeData(base, remote, local)), ["b", "c"], "same from the other side");
  const kite = (o) => T("k", { source: "kite_import", fillKeys: ["kite:NFO:1"], ...o });
  const kb = D({ trades: [kite({ exitPrice: "", status: "Open", pnl: 0 })] });
  assert.deepEqual(ids(mergeData(kb, D({ trades: [] }), D({ trades: [kite({ exitPrice: "101", status: "Closed", pnl: 10 })] }))), [],
    "a Kite position rebuilt with new fills elsewhere is still deleted");
  assert.deepEqual(ids(mergeData(base, local, D({ trades: [T("a", { grade: "C", behaviourFlags: ["x"] }), T("b")] }))), ["a", "b"],
    "a real edit still beats a delete");
});

test("keepLocal: after a rollback past the mirror, a near-empty cloud deletes nothing, but edits still merge", () => {
  const base = D({ trades: [T("t"), T("y")], ignored: ["k1"] });
  const local = D({ trades: [T("t"), T("y")], ignored: ["k1"] });
  const remote = D({ trades: [T("t", { grade: "A" }), T("new")], ignored: [] }); // y and k1 missing upstream
  const m = mergeData(base, local, remote, { keepLocal: true });
  assert.deepEqual(ids(m), ["new", "t", "y"]);
  assert.equal(byId(m, "t").grade, "A", "the other device's edit still applies (base kept)");
  assert.deepEqual(m.ignored, ["k1"]);
  assert.deepEqual(ids(mergeData(base, local, remote)), ["new", "t"], "normally y would be deleted");
});

test("the days a change arrived keep the earliest either device saw (#75)", async () => {
  const { mergeData } = await import("../../src/lib/merge.js");
  const base = { trades: [], settings: {} };
  const out = mergeData(base, { trades: [], settings: { biasMarketsFrom: "2026-12-04", dailyBiasFrom: "2026-11-12" } }, { trades: [], settings: { biasMarketsFrom: "2026-12-02", dailyBiasFrom: "2026-11-14" } });
  assert.equal(out.settings.biasMarketsFrom, "2026-12-02");
  assert.equal(out.settings.dailyBiasFrom, "2026-11-12");
});

test("how far Kite's funds statement reaches: the furthest either device has (#77)", async () => {
  const { mergeData } = await import("../../src/lib/merge.js");
  const out = mergeData({ trades: [], settings: {} }, { trades: [], settings: { kiteStatementThrough: "2026-10-31" } }, { trades: [], settings: { kiteStatementThrough: "2026-11-30" } });
  assert.equal(out.settings.kiteStatementThrough, "2026-11-30");
});
