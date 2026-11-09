// Part 1 of the November UI audit: numbers you can trust (one streak, one run, open positions without a stop)
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanStreakOf, closedAt, newestFirst, noStopOf, resultRunOf } from "../../src/lib/trades.js";
import { logEdit, withStop } from "../../src/lib/plans.js";

const tr = (id, exitDate, entryTime, pnl, flags = []) => ({
  id, status: "Closed", source: "manual", platform: "Kite", direction: "Long", market: "Stock Futures", stockName: "X", segment: "FO",
  entry: "100", exitPrice: String(100 + pnl), qty: "1", multiplier: 1, pnl, date: exitDate, exitDate, entryTime, behaviourFlags: flags,
});

test("DB3: the clean streak reads the same however same-day trades arrive", () => {
  // Two trades closed the same day: the later one (11:00) is clean, the earlier (09:30) is flagged
  const a = tr("a", "2026-11-05", "09:30", 50, ["Revenge trade"]), b = tr("b", "2026-11-05", "11:00", 50), c = tr("c", "2026-11-04", "10:00", 50);
  for (const order of [[a, b, c], [b, a, c], [c, a, b], [c, b, a]]) {
    assert.equal(cleanStreakOf(order), 1, `the latest trade is clean, the one before isn't: 1 (${order.map(t => t.id)})`);
    assert.deepEqual(newestFirst(order).map(t => t.id), ["b", "a", "c"], "newest first: by close date, then entry time");
  }
  assert.equal(cleanStreakOf([]), 0);
  // Overlapping trades: in at 09:20 and out at 15:00 (flagged) is newer than in at 10:00 and out at 10:30
  const long = { ...tr("l", "2026-11-05", "09:20", -50, ["SL not followed"]), exitTime: "15:00" }, quick = { ...tr("q", "2026-11-05", "10:00", 50), exitTime: "10:30" };
  assert.equal(cleanStreakOf([quick, long]), 0, "the last to close was flagged: no clean streak");
  assert.deepEqual(newestFirst([quick, long]).map(t => t.id), ["l", "q"], "ordered by when they closed");
  assert.equal(cleanStreakOf([b, c]), 2, "both clean");
  // Kite trades carry their exit times in their exit orders
  const kite = { ...tr("k", "2026-11-05", "09:15", -40, ["Cut before stop"]), exitLegs: [{ qty: 1, price: 99, time: "11:10" }, { qty: 1, price: 98, time: "14:40" }] };
  assert.equal(closedAt(kite), "14:40", "the last exit order's time");
  assert.equal(closedAt({ entryTime: "00:00" }), "", "00:00 is a time not known");
  assert.deepEqual(newestFirst([kite, quick]).map(t => t.id), ["k", "q"], "a Kite trade out at 14:40 is newer than one out at 10:30");
  assert.equal(cleanStreakOf([quick, kite]), 0);
});

test("DB9: the last result and its run", () => {
  assert.equal(resultRunOf([]), null, "no trades: nothing to say");
  assert.deepEqual(resultRunOf([tr("w", "2026-11-05", "10:00", 40)]), { win: true, n: 1 }, "one win: a run of one");
  const l1 = tr("l1", "2026-11-05", "12:00", -30), l2 = tr("l2", "2026-11-05", "13:00", -10), w = tr("w", "2026-11-04", "10:00", 40);
  assert.deepEqual(resultRunOf([w, l2, l1]), { win: false, n: 2 }, "two losses after a win: 2 losses in a row, in any order");
  assert.deepEqual(resultRunOf([l1, w, l2]), { win: false, n: 2 });
});

test("LG1: an open position without a stop is unknown risk, not zero", () => {
  const open = [{ id: "o1", stopLoss: "" }, { id: "o2", stopLoss: "0" }, { id: "o3", stopLoss: "71900" }, { id: "o4" }];
  assert.deepEqual(noStopOf(open).map(t => t.id), ["o1", "o2", "o4"], "blank, zero or missing: no stop");
  assert.deepEqual(noStopOf([]), []);
});

test("LG1: a stop added to an open position; on a planned trade it's logged with its time", () => {
  const t = { id: "k1", status: "Open", stopLoss: "" };
  assert.deepEqual(withStop(t, "71900"), { id: "k1", status: "Open", stopLoss: "71900" }, "no plan: just the stop");
  const p = { id: "k2", status: "Open", planId: "p1", stopLoss: "", edits: [{ at: 1000, f: "target", v: "73000" }] };
  const n = withStop(p, "71900");
  assert.equal(n.stopLoss, "71900");
  assert.equal(n.edits.length, 2, "the change is added to the plan's history");
  assert.deepEqual({ f: n.edits[1].f, v: n.edits[1].v }, { f: "stopLoss", v: "71900" });
  assert.equal(t.stopLoss, "", "the trade passed in isn't changed");
  // quick edits within a minute count as one
  assert.deepEqual(logEdit([{ at: 0, f: "stopLoss", v: "1" }], "stopLoss", "2", 30e3), [{ at: 0, f: "stopLoss", v: "2" }]);
  assert.equal(logEdit([{ at: 0, f: "stopLoss", v: "1" }], "stopLoss", "2", 90e3).length, 2, "a minute later: a new entry");
});
