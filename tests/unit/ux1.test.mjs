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

test("quick stops: the stop that risked a % of the capital, and a loser's exit as its stop", async () => {
  const { exitAsStop, riskPctOf, stopForRisk } = await import("../../src/lib/trades.js");
  // a prop pair: 13 lots, $ per point per lot as the import stores it; 1% of 100K is $1,000 at the stop
  const jpy = { cur: "$", platform: "FundedNext", direction: "Long", entry: 158, exitPrice: 157.8, qty: 13, multiplier: 100000 / 157.8 };
  const s = stopForRisk(jpy, 1, 100000);
  assert.ok(Math.abs(riskPctOf({ ...jpy, stopLoss: s }, () => 100000) - 1) < 0.01, `1% of capital, not 1% of the price (${s})`);
  assert.equal(s, 157.879, "to the decimals the market shows");
  assert.ok(stopForRisk({ ...jpy, direction: "Short" }, 0.5, 100000) > 158);
  // rupees: 2 decimals; 100 shares at 500 risking 0.5% of 10L = ₹5,000 = ₹50 a share
  assert.equal(stopForRisk({ direction: "Long", entry: 500, qty: 100, market: "Stocks" }, 0.5, 1000000), 450);
  assert.equal(stopForRisk({ direction: "Long", entry: 500, qty: 100 }, 0.5, 0), null, "no capital known: no button");
  assert.equal(stopForRisk({ direction: "Long", entry: 500, qty: 1 }, 2, 1000000), null, "a stop below zero: none");
  assert.equal(exitAsStop(jpy), 157.8); assert.equal(exitAsStop({ ...jpy, exitPrice: 158.2 }), null, "a winner: not asked");
  assert.equal(exitAsStop({ ...jpy, direction: "Short", exitPrice: 158.2 }), 158.2); assert.equal(exitAsStop({ ...jpy, exitPrice: "" }), null);
  // closed in parts: the worst fill, not the average (half stopped at 98, half out at 99: the stop was 98)
  const parts = { direction: "Long", entry: 100, exitPrice: 98.5, qty: 10, exitLegs: [{ price: 98, qty: 5 }, { price: 99, qty: 5 }] };
  assert.equal(exitAsStop(parts), 98); assert.equal(exitAsStop({ ...parts, direction: "Short", entry: 97, exitLegs: [{ price: 98 }, { price: 99 }] }), 99);
  assert.equal(exitAsStop({ ...parts, exitLegs: [{ price: 98.5, qty: 10 }] }), 98.5, "one fill: the exit");
  const combined = { direction: "Long", entry: 100, exitPrice: 98.5, qty: 10, parts: [{ exitPrice: 98, qty: 5 }, { exitPrice: 99, qty: 5 }] };
  assert.equal(exitAsStop(combined), 98, "orders combined into one trade: the worst of theirs");
  // a $ stop to the entry's decimals: USDJPY at 157.976 → a price it can show
  const jp = { ...jpy, entry: "157.976", multiplier: 100000 / 157.838 };
  assert.equal(stopForRisk(jp, 1, 100000), 157.855);
  assert.ok(Math.abs(riskPctOf({ ...jp, stopLoss: 157.855 }, () => 100000) - 1) < 0.01);
  assert.equal(stopForRisk({ cur: "$", platform: "FundedNext", direction: "Long", entry: 1.1, qty: 5, multiplier: 100000 }, 1, 100000), 1.098, "EURUSD stored as 1.1: still 3 decimals where needed");
});

test("quick-stop presets: an old default list reads as the new one; a list saved since is yours", async () => {
  const { presetsOf } = await import("../../src/lib/trades.js");
  assert.deepEqual(presetsOf({}), [0.25, 0.5, 1, 2]);
  assert.deepEqual(presetsOf({ stopPresets: [0.25, 0.5, 1] }), [0.25, 0.5, 1, 2], "saved when they meant % from entry: today's default");
  assert.deepEqual(presetsOf({ stopPresets: [0.25, 0.5, 1], stopPresetsRisk: true }), [0.25, 0.5, 1], "chosen since: kept");
  assert.deepEqual(presetsOf({ stopPresets: [0.5, 1.5] }), [0.5, 1.5]);
  const { mergeFields } = await import("../../src/lib/merge.js");
  assert.ok(typeof mergeFields === "function");
});

test("over your risk per trade: 20% of room before it's flagged; the max stays a hard line", async () => {
  const { overDefault } = await import("../../src/lib/capital.js");
  const L = (def, max = 2.5) => ({ def, max });
  assert.equal(overDefault(1.14, L(1)), false, "1.14% on a stated 1%: fine");
  assert.equal(overDefault(1.2, L(1)), false, "1.2%: still fine");
  assert.equal(overDefault(1.21, L(1)), true);
  assert.equal(overDefault(0.6, L(0.5)), false); assert.equal(overDefault(0.61, L(0.5)), true, "0.5% allows up to 0.6%");
  assert.equal(overDefault(2.9, L(2.5, 2.5)), true, "the room never stretches past your max");
  assert.equal(overDefault(1.15, L(1, 1.1)), true, "a max under the room still counts");
  assert.equal(overDefault(null, L(1)), false, "no stop: nothing to judge");
});
