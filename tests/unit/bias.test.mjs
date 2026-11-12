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
  assert.deepEqual(s.bias["2026-11-02"].XAUUSD, { weekly: "Bearish", weeklyNote: "into the low" }, "the weekly is copied");
  assert.equal(biasFor(s, "XAUUSD", "2026-11-02").macro, "Bullish", "the monthly carries on by itself");
  assert.equal(s.bias["2026-11-02"].EURUSD.weekly, "Neutral", "this week's own pick stays");
  // changed mid-week last week: the weekly as it stood at the end of it
  let m = withBias({}, "2026-10-26", "DXY", { weekly: "Bullish" });
  m = copyLastWeek(withBias(m, "2026-10-29", "DXY", { weekly: "Bearish" }), "2026-11-02");
  assert.equal(m.bias["2026-11-02"].DXY.weekly, "Bearish");
});

// ── #51: four markets, changes from a day, the daily per market and day, required on prop ──
import { BIAS_MARKETS, biasLeanOf, leanSides, needsDailyBias, tradeBias } from "../../src/lib/bias.js";
import { reviewGaps } from "../../src/lib/review.js";

const P = (id, sym, dir, extra = {}) => ({ id, platform: "FundedNext", cur: "$", market: sym, stockName: sym, direction: dir, status: "Closed", date: "2026-11-11", ...extra });
const K = (id, sym, dir, extra = {}) => ({ id, platform: "Kite", market: sym, stockName: sym, direction: dir, status: "Closed", date: "2026-11-11", ...extra });

test("four markets; a trade reads its bias through them", () => {
  assert.deepEqual(BIAS_MARKETS.map(([m]) => m), ["DXY", "XAUUSD", "USOIL", "NIFTY"]);
  assert.deepEqual(biasLeanOf(P("a", "EURUSD", "Long")), { market: "DXY", sign: -1 }, "EURUSD bought: a bet on DXY down");
  assert.deepEqual(biasLeanOf(P("a", "USDJPY", "Long")), { market: "DXY", sign: 1 });
  assert.deepEqual(biasLeanOf(P("a", "XAGUSD", "Short")), { market: "XAUUSD", sign: -1 }, "silver with gold");
  assert.deepEqual(biasLeanOf(K("a", "SILVERM26DECFUT", "Long")), { market: "XAUUSD", sign: 1 }, "MCX silver with gold");
  assert.deepEqual(biasLeanOf(K("a", "CRUDEOIL26NOVFUT", "Short")), { market: "USOIL", sign: -1 });
  assert.deepEqual(biasLeanOf(K("a", "RELIANCE26NOVFUT", "Long", { segment: "FO" })), { market: "NIFTY", sign: 1 }, "an F&O stock follows the Nifty 50");
  assert.deepEqual(biasLeanOf(K("a", "RELIANCE26NOV1300PE", "Long", { segment: "FO" })), { market: "NIFTY", sign: -1 }, "a put bought: down");
  assert.equal(biasLeanOf(K("a", "RELIANCE", "Long", { segment: "EQ" })), null, "shares themselves: no");
  assert.equal(biasLeanOf(K("a", "BANKNIFTY26NOVFUT", "Long")), null, "Bank Nifty: no bias");
  assert.equal(biasLeanOf(K("a", "COPPER26NOVFUT", "Long")), null, "copper: no bias");
  assert.equal(biasLeanOf(P("a", "EURJPY", "Long")), null, "a cross: no bias");
  assert.equal(leanSides("Bearish", -1), true); assert.equal(leanSides("Bullish", -1), false); assert.equal(leanSides("Neutral", 1), null);
});

test("a change mid-week counts from its day; back-dating reaches the trades since", () => {
  let s = withBias({}, "2026-11-09", "DXY", { macro: "Bullish", weekly: "Bullish" });   // Sunday's review, for Mon 9 Nov
  s = withBias(s, "2026-11-11", "DXY", { weekly: "Bearish" });                          // Bearish from Wednesday
  assert.equal(biasFor(s, "DXY", "2026-11-10").weekly, "Bullish", "Tuesday keeps Bullish");
  assert.equal(biasFor(s, "DXY", "2026-11-11").weekly, "Bearish", "from Wednesday: Bearish");
  assert.equal(biasFor(s, "DXY", "2026-11-13").weeklyFrom, "2026-11-11");
  assert.equal(biasFor(s, "DXY", "2026-11-16").weekly, null, "a weekly ends with its week");
  assert.equal(biasFor(s, "DXY", "2026-11-16").macro, "Bullish", "the monthly carries on");
  // forgot until Friday: back-dated to Wednesday, a trade from Wednesday reads it
  let f = withBias({}, "2026-11-09", "DXY", { weekly: "Bullish" });
  const wed = P("w", "EURUSD", "Long", { date: "2026-11-11" });
  assert.equal(tradeBias(f, wed).weekly, "Bullish");
  f = withBias(f, "2026-11-11", "DXY", { weekly: "Bearish" });
  assert.equal(tradeBias(f, wed).weekly, "Bearish"); assert.equal(leanSides(tradeBias(f, wed).weekly, tradeBias(f, wed).sign), true, "EURUSD bought sides with DXY down");
});

test("the daily: one per market and day, shared by that day's trades; required on prop only", () => {
  setOwnUsdAccounts([]);
  const settings = withBias({ dailyBiasFrom: "2026-11-01" }, "2026-11-11", "DXY", { daily: "Bearish" });
  const a = P("a", "EURUSD", "Long", { grade: "A", setupTag: "NSS", liquidity: "Yes" }), b = P("b", "USDJPY", "Short", { grade: "A", setupTag: "NSS", liquidity: "Yes" });
  assert.equal(tradeBias(settings, a).daily, "Bearish"); assert.equal(tradeBias(settings, b).daily, "Bearish", "the other dollar trade that day shares it");
  assert.equal(needsDailyBias(a, settings), false);
  const g = P("g", "XAUUSD", "Long", { grade: "A", setupTag: "NSS", liquidity: "Yes" });
  assert.equal(needsDailyBias(g, settings), true, "gold that day has no daily yet");
  assert.equal(needsDailyBias({ ...g, date: "2026-10-20" }, settings), false, "trades from before it arrived don't reopen");
  assert.equal(needsDailyBias(K("k", "GOLDM26DECFUT", "Long"), settings), false, "Kite: optional");
  assert.equal(needsDailyBias(P("x", "US30", "Long"), settings), false, "no bias market: nothing to ask");
  setOwnUsdAccounts(["ExnessUSD"]);
  assert.equal(needsDailyBias(P("e", "XAUUSD", "Long", { platform: "ExnessUSD" }), settings), false, "Exness: optional");
  setOwnUsdAccounts([]);
});

test("the review's still-needed list asks for the daily bias, via the app's settings", async () => {
  const { setBiasSettings } = await import("../../src/lib/bias.js");
  const g = P("g2", "XAUUSD", "Long", { grade: "A", setupTag: "NSS", liquidity: "Yes" });
  setBiasSettings({ dailyBiasFrom: "2026-11-01" });
  assert.deepEqual(reviewGaps(g), ["daily bias"]);
  setBiasSettings(withBias({ dailyBiasFrom: "2026-11-01" }, "2026-11-11", "XAUUSD", { daily: "Neutral" }));
  assert.deepEqual(reviewGaps(g), [], "neutral is an answer");
  setBiasSettings(null);
});

test("a week saved per instrument before #51 still reads, in the market's terms", () => {
  const s = withBias({}, "2026-10-26", "EURUSD", { macro: "Bullish", weekly: "Bearish" });
  const t = P("o", "EURUSD", "Short", { date: "2026-10-28" });
  const b = tradeBias(s, t);
  assert.equal(b.market, "DXY"); assert.equal(b.macro, "Bearish", "EURUSD up is DXY down"); assert.equal(b.weekly, "Bullish");
});

test("the old per-instrument bias fills only the levels the market doesn't have yet", () => {
  let s = withBias({}, "2026-10-26", "EURUSD", { macro: "Bullish" });
  s = withBias(s, "2026-11-09", "DXY", { weekly: "Bearish" });
  const b = tradeBias(s, P("o2", "EURUSD", "Long", { date: "2026-11-11" }));
  assert.equal(b.weekly, "Bearish", "the market's weekly"); assert.equal(b.macro, "Bearish", "the old EURUSD monthly (up) still stands, as DXY down");
  s = withBias(s, "2026-11-09", "DXY", { macro: "Bullish" });
  assert.equal(tradeBias(s, P("o3", "EURUSD", "Long", { date: "2026-11-11" })).macro, "Bullish", "once the market has its own, that wins");
});

test("NSE currency futures aren't F&O stocks: no bias", () => {
  for (const [s, seg] of [["USDINR26NOVFUT", "CDS"], ["EURINR26NOVFUT", "FO"], ["GBPINR26NOV85CE", undefined]])
    assert.equal(biasLeanOf({ platform: "Kite", market: s, stockName: s, direction: "Long", segment: seg }), null, s);
  assert.equal(biasLeanOf({ platform: "Kite", market: "RELIANCE26NOVFUT", stockName: "RELIANCE26NOVFUT", direction: "Long", segment: "FO" })?.market, "NIFTY");
});

import { biasEdge, BIAS_EDGE_MIN } from "../../src/lib/bias.js";
import { setRUnit } from "../../src/lib/trades.js";

test("bias edge: average R by how a trade sat with the monthly, weekly and daily", () => {
  setRUnit(() => 1000); // 1R = $1,000
  let s = withBias({}, "2026-11-09", "DXY", { macro: "Bullish", weekly: "Bullish" });
  s = withBias(s, "2026-11-11", "DXY", { daily: "Bullish" });
  s = withBias(s, "2026-11-12", "DXY", { daily: "Bearish" });
  s = withBias(s, "2026-11-13", "XAUUSD", { macro: "Bearish", weekly: "Bullish", daily: "Bullish" });
  const trades = [
    P("a1", "USDJPY", "Long", { pnl: 2000 }),                     // DXY up: all three with it, +2R
    P("a2", "EURUSD", "Short", { pnl: -500 }),                    // EURUSD sold is DXY up: all with, −0.5R
    P("x1", "USDJPY", "Long", { date: "2026-11-12", pnl: -1000, ltfBias: "Bullish" }), // the daily says DXY down: against, −1R
    P("m1", "XAUUSD", "Long", { date: "2026-11-13", pnl: 1500, ltfBias: "Bearish" }),  // daily and weekly with, monthly against: mixed
    P("n1", "USDJPY", "Long", { date: "2026-11-10", pnl: 300 }),  // no daily that day
    P("c1", "EURGBP", "Long", { pnl: 900 }),                      // a cross: no bias market
    P("o1", "USDJPY", "Long", { status: "Open" }),
  ];
  const e = biasEdge(s, trades);
  assert.deepEqual([e.all.n, e.mixed.n, e.against.n, e.noDaily], [2, 1, 1, 1]);
  assert.equal(e.all.avgR, 0.75); assert.equal(e.all.win, 0.5);
  assert.equal(e.against.avgR, -1); assert.equal(e.mixed.avgR, 1.5);
  assert.deepEqual(e.markets.map(m => [m.market, m.with.n, m.against.n]), [["DXY", 2, 1], ["XAUUSD", 1, 0]]);
  assert.deepEqual([e.ltf.with.n, e.ltf.against.n], [1, 1], "the LTF: Bullish on a long is with it, Bearish on a long against");
  assert.equal(e.ltf.against.avgR, 1.5);
  assert.equal(BIAS_EDGE_MIN, 20);
  setRUnit(null);
  assert.equal(biasEdge(s, trades).all.n, 0, "no R (no capital): not counted");
});
