import { test } from "node:test";
import assert from "node:assert/strict";
import { biasFor, biasInstruments, biasWeekToSet, copyLastWeek, instrumentOf, sidesWith, withBias } from "../../src/lib/bias.js";
import { setOwnUsdAccounts } from "../../src/lib/trades.js";

setOwnUsdAccounts([]);

test("instruments are named without the contract or the broker's suffix", () => {
  assert.equal(instrumentOf({ platform: "Kite", stockName: "CRUDEOIL26NOVFUT" }), "CRUDEOIL");
  assert.equal(instrumentOf({ platform: "Kite", stockName: "NIFTY26NOV25000CE" }), "NIFTY");
  assert.equal(instrumentOf({ platform: "FundingPips", cur: "$", stockName: "XAUUSD.r" }), "XAUUSD");
  assert.equal(instrumentOf({ platform: "FundingPips", cur: "$", stockName: "EURUSDm" }), "EURUSD");
});

test("Sunday's review sets next week; any other day, this week", () => {
  assert.equal(biasWeekToSet("2026-11-01", 0), "2026-11-02", "Sunday 1 Nov → the week of Mon 2 Nov");
  assert.equal(biasWeekToSet("2026-10-29", 4), "2026-10-26", "Thursday → this week (Mon 26 Oct)");
  assert.equal(biasWeekToSet("2026-11-02", 1), "2026-11-02");
});

test("macro carries forward until changed; weekly is that week's only", () => {
  let s = {};
  s = withBias(s, "2026-10-26", "XAUUSD", { macro: "Bullish", macroNote: "rates falling", weekly: "Bearish" });
  s = withBias(s, "2026-11-02", "XAUUSD", { weekly: "Bullish" });
  const b1 = biasFor(s, "XAUUSD", "2026-10-29");
  assert.deepEqual([b1.macro, b1.weekly, b1.macroNote], ["Bullish", "Bearish", "rates falling"]);
  const b2 = biasFor(s, "XAUUSD", "2026-11-04");
  assert.deepEqual([b2.macro, b2.macroWeek, b2.weekly], ["Bullish", "2026-10-26", "Bullish"], "last week's macro, this week's weekly");
  const b3 = biasFor(s, "XAUUSD", "2026-11-10");
  assert.deepEqual([b3.macro, b3.weekly], ["Bullish", null], "a week with nothing set: macro still carried, no weekly");
  assert.equal(biasFor(s, "XAUUSD", "2026-10-20"), null, "nothing before the first week you set");
  assert.equal(biasFor(s, "EURUSD", "2026-10-29"), null);
  s = withBias(s, "2026-11-09", "XAUUSD", { macro: "Bearish" });
  assert.equal(biasFor(s, "XAUUSD", "2026-11-10").macro, "Bearish", "a new macro replaces the old one from that week");
  assert.equal(biasFor(s, "XAUUSD", "2026-11-04").macro, "Bullish", "and earlier weeks keep theirs");
});

test("clearing a bias removes it; an emptied week goes", () => {
  let s = withBias({}, "2026-10-26", "XAUUSD", { weekly: "Bearish" });
  s = withBias(s, "2026-10-26", "XAUUSD", { weekly: null });
  assert.deepEqual(s.bias, {});
});

test("with or against the trade", () => {
  assert.equal(sidesWith("Bullish", "Long"), true);
  assert.equal(sidesWith("Bearish", "Long"), false);
  assert.equal(sidesWith("Bearish", "Short"), true);
  assert.equal(sidesWith("Neutral", "Short"), null);
  assert.equal(sidesWith(null, "Short"), null);
  assert.equal(sidesWith("Bullish", ""), null, "a P&L-only entry has no side");
});

test("the instruments to ask about: what you set, then what you traded, most traded first", () => {
  const T = (sym, date, plat = "FundingPips") => ({ platform: plat, cur: plat === "Kite" ? undefined : "$", stockName: sym, direction: "Long", date });
  const trades = [T("XAUUSD", "2026-10-20"), T("XAUUSD.r", "2026-10-21"), T("EURUSD", "2026-10-22"), T("CRUDEOIL26NOVFUT", "2026-10-23", "Kite"), T("GBPUSD", "2026-09-01"),
    { ...T("XAUUSD", "2026-10-24"), source: "plan" }];
  const s = withBias({}, "2026-10-26", "GBPCHF", { weekly: "Bearish" });
  assert.deepEqual(biasInstruments(s, trades, "2026-11-02"), ["GBPCHF", "XAUUSD", "CRUDEOIL", "EURUSD"], "last week's set first; GBPUSD traded too long ago");
});

test("same as last week fills only what this week hasn't set", () => {
  let s = withBias({}, "2026-10-26", "XAUUSD", { macro: "Bullish", weekly: "Bearish", weeklyNote: "into the low" });
  s = withBias(s, "2026-10-26", "EURUSD", { weekly: "Bullish" });
  s = withBias(s, "2026-11-02", "EURUSD", { weekly: "Neutral" });
  s = copyLastWeek(s, "2026-11-02");
  assert.deepEqual(s.bias["2026-11-02"].XAUUSD, { macro: "Bullish", weekly: "Bearish", weeklyNote: "into the low" });
  assert.equal(s.bias["2026-11-02"].EURUSD.weekly, "Neutral", "this week's own pick stays");
});
