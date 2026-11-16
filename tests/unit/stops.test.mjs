// The stop where it stands now (#69, #70): the first stop stays what R is measured from; a moved one (trailed, or at
// breakeven) decides what's at risk now. Made-up trades only. No browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rOf, riskNowOf, riskOf, setRUnit, stopNowOf, yourRiskNowOf } from "../../src/lib/trades.js";
import { stopLocked } from "../../src/lib/thesis.js";

const SHORT = { id: "s", platform: "Kite", stockName: "SILVERM26NOVFUT", market: "SILVERM26NOVFUT", direction: "Short", status: "Open", entry: "187533", qty: "25", multiplier: 1, stopLoss: "" };

test("no stop: nothing known at risk", () => {
  assert.equal(stopNowOf(SHORT), "");
  assert.equal(riskNowOf(SHORT), null);
  assert.equal(stopLocked(SHORT), false);
});

test("a short's stop past the entry (below it) locks profit: nothing at risk, counted out", () => {
  const t = { ...SHORT, stopNow: "180000" };
  assert.equal(stopNowOf(t), "180000");
  assert.equal(stopLocked(t), true);
  assert.equal(riskNowOf(t), null);
});

test("breakeven: at the entry, locked", () => {
  assert.equal(stopLocked({ ...SHORT, stopLoss: "190000", stopNow: "187533" }), true);
});

test("trailed but still on the loss side: at risk to the stop now; R stays on the first stop", () => {
  const t = { ...SHORT, stopLoss: "190000", stopNow: "188500" };
  assert.equal(stopLocked(t), false);
  assert.equal(riskNowOf(t), (188500 - 187533) * 25);
  assert.equal(riskOf(t), (190000 - 187533) * 25, "the first stop is still the trade's risk for R");
  assert.equal(yourRiskNowOf(t), (188500 - 187533) * 25);
  setRUnit(() => 1000);
  const closed = { ...t, status: "Closed", exitPrice: "187533", pnl: 0 };
  assert.equal(typeof rOf(closed), "number");
  setRUnit(null);
});

test("review: an exit at the moved stop is the stop hit, not a cut or an early close", async () => {
  const { reflagAll } = await import("../../src/lib/flags.js");
  const base = { platform: "Offline", source: "manual", cur: "₹", direction: "Long", status: "Closed", entry: "100", stopLoss: "90", qty: "10", multiplier: 1,
    date: "2026-11-16", exitDate: "2026-11-16", entryTime: "10:00", exitTime: "11:00" };
  const flagsOf = (t) => (reflagAll([t], {})[0].behaviourFlags || []);
  assert.equal(flagsOf({ id: "a", ...base, exitPrice: "97", pnl: -30 }).includes("Cut before stop"), true, "a cut with no moved stop is still flagged");
  assert.equal(flagsOf({ id: "b", ...base, stopNow: "97", exitPrice: "97", pnl: -30 }).includes("Cut before stop"), false, "out at the trailed stop: the plan");
  assert.equal(flagsOf({ id: "c", ...base, target: "130", stopNow: "105", exitPrice: "105", pnl: 50 }).includes("Closed early"), false, "out at a locked stop: not closed early");
});
