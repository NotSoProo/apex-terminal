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

// ── #51: the markets (seven since #75), changes from a day, the daily per market and day, required on prop ──
import { BIAS_MARKETS, biasLeanOf, leanSides, needsDailyBias, tradeBias } from "../../src/lib/bias.js";
import { reviewGaps } from "../../src/lib/review.js";

const P = (id, sym, dir, extra = {}) => ({ id, platform: "FundedNext", cur: "$", market: sym, stockName: sym, direction: dir, status: "Closed", date: "2026-11-11", ...extra });
const K = (id, sym, dir, extra = {}) => ({ id, platform: "Kite", market: sym, stockName: sym, direction: dir, status: "Closed", date: "2026-11-11", ...extra });

test("seven markets (#75); a trade reads its bias through them", () => {
  assert.deepEqual(BIAS_MARKETS.map(([m]) => m), ["NIFTY", "DXY", "EURUSD", "XAUUSD", "USOIL", "NASSPX", "BTC"]);
  assert.deepEqual(biasLeanOf(P("a", "GBPUSD", "Long")), { market: "DXY", sign: -1 }, "GBPUSD bought: a bet on DXY down");
  assert.deepEqual(biasLeanOf(P("a", "AUDUSD.r", "Short")), { market: "DXY", sign: 1 });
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

test("#75: EURUSD in its own terms; Nasdaq / S&P one row; BTC; no Dow, no other coin", () => {
  assert.deepEqual(biasLeanOf(P("e", "EURUSD", "Long")), { market: "EURUSD", sign: 1 }, "EURUSD up is bullish, not DXY down");
  assert.deepEqual(biasLeanOf(P("e", "EURUSD.r", "Short")), { market: "EURUSD", sign: -1 });
  assert.deepEqual(biasLeanOf(P("e", "EUR/USD", "Long")), { market: "EURUSD", sign: 1 }, "written with a slash");
  for (const sym of ["NAS100", "US100", "USTEC", "US500", "SPX500", "SPX", "NAS100.r", "US100.cash"])
    assert.deepEqual(biasLeanOf(P("i", sym, "Short")), { market: "NASSPX", sign: -1 }, sym);
  assert.equal(biasLeanOf(P("i", "US30", "Long")), null, "no Dow");
  for (const sym of ["BTCUSD", "BTCUSDT", "BTC/USD", "BTCUSD.P"])
    assert.deepEqual(biasLeanOf(P("b", sym, "Long")), { market: "BTC", sign: 1 }, sym);
  // Delta Exchange: perps, and options a call or a put
  const D = (sym, dir) => ({ id: "d", platform: "Delta", cur: "$", market: sym, stockName: sym, direction: dir, status: "Closed", date: "2026-12-02" });
  assert.deepEqual(biasLeanOf(D("BTCUSD", "Short")), { market: "BTC", sign: -1 }, "Delta's BTC perp");
  assert.deepEqual(biasLeanOf(D("C-BTC-95000-051226", "Long")), { market: "BTC", sign: 1 }, "a call bought: up");
  assert.deepEqual(biasLeanOf(D("P-BTC-90000-051226", "Long")), { market: "BTC", sign: -1 }, "a put bought: down");
  assert.deepEqual(biasLeanOf(D("P-BTC-90000-051226", "Short")), { market: "BTC", sign: 1 }, "a put sold: up");
  assert.deepEqual(biasLeanOf(K("b", "BTC 95000 CE", "Short", { isOption: true })), { market: "BTC", sign: -1 }, "logged in ₹ as an option: still BTC, never Nifty");
  for (const sym of ["ETHUSD", "ETHUSDT", "C-ETH-3500-051226", "SOLUSD", "ETHBTC"]) assert.equal(biasLeanOf(D(sym, "Long")), null, `${sym}: no bias`);
});

test("#75's markets count from the day they arrived: older trades keep the market they had", () => {
  const s = { biasMarketsFrom: "2026-12-01" };
  assert.deepEqual(biasLeanOf(P("o", "EURUSD", "Long", { date: "2026-11-30" }), s), { market: "DXY", sign: -1 }, "before: EURUSD on DXY");
  assert.deepEqual(biasLeanOf(P("n", "EURUSD", "Long", { date: "2026-12-01" }), s), { market: "EURUSD", sign: 1 }, "from that day: its own");
  assert.equal(biasLeanOf(P("o", "NAS100", "Long", { date: "2026-11-30" }), s), null, "before: Nasdaq had none");
  assert.equal(biasLeanOf(P("n", "NAS100", "Long", { date: "2026-12-02" }), s).market, "NASSPX");
  // a prop review finished before doesn't reopen: EURUSD with DXY's daily that day
  const done = withBias({ ...s, dailyBiasFrom: "2026-11-01" }, "2026-11-30", "DXY", { daily: "Bearish" });
  assert.equal(needsDailyBias(P("o", "EURUSD", "Long", { date: "2026-11-30" }), done), false);
  assert.equal(needsDailyBias(P("o", "NAS100", "Long", { date: "2026-11-30" }), done), false, "Nasdaq before: nothing to ask");
  assert.equal(needsDailyBias(P("n", "NAS100", "Long", { date: "2026-12-02" }), done), true, "Nasdaq from then: asked on prop");
  assert.equal(needsDailyBias(P("n", "BTCUSD", "Long", { date: "2026-12-02" }), done), true, "BTC too");
  assert.equal(needsDailyBias(P("n", "EURUSD", "Long", { date: "2026-12-02" }), withBias(done, "2026-12-02", "DXY", { daily: "Bearish" })), true, "EURUSD needs EURUSD's daily, not DXY's");
  // the M/W arrows read EURUSD's own
  let w = withBias(s, "2026-11-30", "EURUSD", { macro: "Bullish", weekly: "Bearish" });
  w = withBias(w, "2026-11-30", "DXY", { macro: "Bearish", weekly: "Bearish" });
  const b = tradeBias(w, P("n", "EURUSD", "Long", { date: "2026-12-02" }));
  assert.deepEqual([b.market, b.macro, b.weekly, leanSides(b.weekly, b.sign)], ["EURUSD", "Bullish", "Bearish", false], "EURUSD and DXY can both be down: no warning, each its own");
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
  const wed = P("w", "GBPUSD", "Long", { date: "2026-11-11" });
  assert.equal(tradeBias(f, wed).weekly, "Bullish");
  f = withBias(f, "2026-11-11", "DXY", { weekly: "Bearish" });
  assert.equal(tradeBias(f, wed).weekly, "Bearish"); assert.equal(leanSides(tradeBias(f, wed).weekly, tradeBias(f, wed).sign), true, "GBPUSD bought sides with DXY down");
});

test("the daily: one per market and day, shared by that day's trades; required on prop only", () => {
  setOwnUsdAccounts([]);
  const settings = withBias({ dailyBiasFrom: "2026-11-01" }, "2026-11-11", "DXY", { daily: "Bearish" });
  const a = P("a", "GBPUSD", "Long", { grade: "A", setupTag: "NSS", liquidity: "Yes" }), b = P("b", "USDJPY", "Short", { grade: "A", setupTag: "NSS", liquidity: "Yes" });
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
  const s = withBias({ biasMarketsFrom: "2026-12-01" }, "2026-10-26", "EURUSD", { macro: "Bullish", weekly: "Bearish" });
  const t = P("o", "EURUSD", "Short", { date: "2026-10-28" });
  const b = tradeBias(s, t);
  assert.equal(b.market, "DXY"); assert.equal(b.macro, "Bearish", "EURUSD up is DXY down"); assert.equal(b.weekly, "Bullish");
});

test("the old per-instrument bias fills only the levels the market doesn't have yet", () => {
  let s = withBias({ biasMarketsFrom: "2026-12-01" }, "2026-10-26", "EURUSD", { macro: "Bullish" });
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
    P("a2", "GBPUSD", "Short", { pnl: -500 }),                    // GBPUSD sold is DXY up: all with, −0.5R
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

// ── #75: the Bias card and its reminder ──
import { biasCard, biasCardDay, biasReminder, keepLastMonth, noteOnCard, pickOnCard } from "../../src/lib/bias.js";

test("the card's day: Sunday speaks for next week, any other day for itself", () => {
  assert.equal(biasCardDay("2026-11-29", 0), "2026-11-30");
  assert.equal(biasCardDay("2026-12-02", 3), "2026-12-02");
  const c = biasCard({}, "2026-12-02");
  assert.deepEqual([c.week, c.month, c.set, c.rows.length], ["2026-11-30", "2026-12-01", 0, 7]);
});

test("a late first weekly counts from Monday; a change from its day, trades before keep theirs", () => {
  const thu = "2026-12-03";
  let s = pickOnCard({}, thu, "BTC", "weekly", "Bullish");               // forgot Sunday, set Thursday
  assert.equal(s.bias["2026-11-30"].BTC.weekly, "Bullish", "saved under Monday");
  assert.equal(biasFor(s, "BTC", "2026-11-30").weekly, "Bullish", "Monday's trades get it");
  s = pickOnCard(s, thu, "BTC", "weekly", "Bearish");                     // changed on Thursday
  assert.equal(biasFor(s, "BTC", "2026-12-02").weekly, "Bullish", "Wednesday keeps what it had");
  assert.equal(biasFor(s, "BTC", thu).weekly, "Bearish", "from Thursday: Bearish");
  // back-dated to Tuesday: from Tuesday on, Thursday's change giving way
  s = pickOnCard(s, thu, "BTC", "weekly", "Neutral", "2026-12-01");
  assert.deepEqual(["2026-11-30", "2026-12-01", "2026-12-02", thu].map(d => biasFor(s, "BTC", d).weekly), ["Bullish", "Neutral", "Neutral", "Neutral"]);
  assert.equal(s.bias[thu], undefined, "the later change is gone, not left to override it");
  // never before the week's Monday, never after the card's day
  s = pickOnCard(s, thu, "BTC", "weekly", "Bearish", "2026-11-20");
  assert.equal(biasFor(s, "BTC", "2026-11-30").weekly, "Bearish");
  assert.equal(biasFor(s, "BTC", "2026-11-27"), null, "last week untouched");
  // taking it back: the one before shows again
  let u = pickOnCard({}, thu, "DXY", "weekly", "Bullish");
  u = pickOnCard(u, thu, "DXY", "weekly", "Bearish");
  u = pickOnCard(u, thu, "DXY", "weekly", null);
  assert.equal(biasFor(u, "DXY", thu).weekly, "Bullish");
  assert.equal(biasFor(pickOnCard(u, thu, "DXY", "weekly", null), "DXY", thu), null, "and that one too");
});

test("the monthly: last month's carries over faint until kept or changed; the 1st's first pick counts from the 1st", () => {
  let s = withBias({}, "2026-11-02", "XAUUSD", { macro: "Bullish" });   // November's
  let row = biasCard(s, "2026-12-03").rows.find(r => r.market === "XAUUSD");
  assert.deepEqual([row.macro, row.macroSet, row.macroFrom], ["Bullish", false, "2026-11-02"], "carried, not confirmed");
  assert.deepEqual(biasCard(s, "2026-12-03").monthlyMissing.includes("XAUUSD"), true);
  // kept (tapping November's) on the 3rd: from the 1st
  const kept = pickOnCard(s, "2026-12-03", "XAUUSD", "macro", "Bullish");
  assert.equal(kept.bias["2026-12-01"].XAUUSD.macro, "Bullish");
  row = biasCard(kept, "2026-12-03").rows.find(r => r.market === "XAUUSD");
  assert.equal(row.macroSet, true);
  // changed later in the month: from its day
  const ch = pickOnCard(kept, "2026-12-10", "XAUUSD", "macro", "Bearish");
  assert.deepEqual(["2026-12-09", "2026-12-10"].map(d => biasFor(ch, "XAUUSD", d).macro), ["Bullish", "Bearish"]);
  // a change back-dated past the 1st stays in its month
  const back = pickOnCard(kept, "2026-12-03", "XAUUSD", "macro", "Neutral", "2026-11-30");
  assert.deepEqual([biasFor(back, "XAUUSD", "2026-11-30").macro, biasFor(back, "XAUUSD", "2026-12-01").macro], ["Bullish", "Neutral"]);
  // a first pick, nothing before: from the 1st
  const first = pickOnCard({}, "2026-12-15", "NIFTY", "macro", "Bearish");
  assert.equal(biasFor(first, "NIFTY", "2026-12-01").macro, "Bearish");
  assert.equal(biasFor(first, "NIFTY", "2026-11-30"), null);
  // keep last month's, every row at once
  let m = withBias({}, "2026-11-02", "DXY", { macro: "Bearish" });
  m = withBias(m, "2026-11-02", "BTC", { macro: "Bullish" });
  m = keepLastMonth(m, "2026-12-01");
  assert.deepEqual([m.bias["2026-12-01"].DXY.macro, m.bias["2026-12-01"].BTC.macro], ["Bearish", "Bullish"]);
  assert.deepEqual(biasCard(m, "2026-12-01").monthlyMissing, ["NIFTY", "EURUSD", "XAUUSD", "USOIL", "NASSPX"], "rows with nothing to keep still need one");
});

test("Sunday's card: next week's Monday, and the month that week starts in", () => {
  const sun = "2026-11-29", day = biasCardDay(sun, 0);                    // Monday 30 Nov
  let s = pickOnCard({}, day, "NASSPX", "weekly", "Bullish");
  assert.equal(s.bias["2026-11-30"].NASSPX.weekly, "Bullish");
  assert.equal(biasFor(s, "NASSPX", sun), null, "this Sunday's own week untouched");
  s = pickOnCard(s, day, "NASSPX", "weekly", "Bearish");                  // changed on Sunday: still from Monday
  assert.equal(biasFor(s, "NASSPX", "2026-11-30").weekly, "Bearish");
  const dec = pickOnCard({}, biasCardDay("2026-12-06", 0), "BTC", "macro", "Bullish");
  assert.equal(dec.bias["2026-12-01"].BTC.macro, "Bullish", "a December Sunday sets December's from the 1st");
});

test("neutral counts as set; the note goes with the weekly", () => {
  const d = "2026-12-02";
  let s = noteOnCard({}, d, "USOIL", "OPEC on Thursday");                 // a note before the weekly
  assert.equal(biasCard(s, d).rows.find(r => r.market === "USOIL").note, "OPEC on Thursday");
  s = pickOnCard(s, d, "USOIL", "weekly", "Neutral");
  s = pickOnCard(s, d, "USOIL", "macro", "Neutral");
  const row = biasCard(s, d).rows.find(r => r.market === "USOIL");
  assert.deepEqual([row.weekly, row.macroSet, row.note], ["Neutral", true, "OPEC on Thursday"]);
  assert.equal(biasCard(s, d).set, 1);
  s = pickOnCard(s, "2026-12-03", "USOIL", "weekly", "Bullish");         // a change keeps the note
  assert.equal(biasCard(s, "2026-12-03").rows.find(r => r.market === "USOIL").note, "OPEC on Thursday");
  s = noteOnCard(s, "2026-12-03", "USOIL", "breakout");
  assert.equal(s.bias["2026-12-03"].USOIL.weeklyNote, "breakout", "edited where the weekly now lives");
});

test("the reminder: which markets still need a weekly or this month's monthly, until all seven have them", () => {
  const d = "2026-12-02";
  const r = biasReminder({}, d, 3);
  assert.equal(r.weekly.length, 7); assert.equal(r.monthly.length, 7);
  let s = {};
  for (const [m] of BIAS_MARKETS) if (m !== "NASSPX" && m !== "BTC") s = pickOnCard(pickOnCard(s, d, m, "weekly", "Neutral"), d, m, "macro", "Bullish");
  assert.deepEqual(biasReminder(s, d, 3).weekly, ["Nasdaq / S&P", "BTC"]);
  s = pickOnCard(pickOnCard(s, d, "NASSPX", "weekly", "Bullish"), d, "BTC", "weekly", "Bearish");
  assert.deepEqual(biasReminder(s, d, 3), { day: d, week: "2026-11-30", month: "2026-12-01", weekly: [], monthly: ["Nasdaq / S&P", "BTC"] }, "the monthly still asked");
  s = pickOnCard(pickOnCard(s, d, "NASSPX", "macro", "Bullish"), d, "BTC", "macro", "Bearish");
  assert.equal(biasReminder(s, d, 3), null, "all seven: gone");
  assert.equal(biasReminder(s, "2026-12-06", 0).weekly.length, 7, "from Sunday it asks for next week");
  assert.equal(biasReminder(s, "2026-12-06", 0).monthly.length, 0, "the month is still December's");
  assert.equal(biasReminder(s, "2026-12-27", 0).monthly.length, 0, "Sunday 27 Dec: next week starts in December");
  assert.equal(biasReminder(s, "2027-01-01", 5).monthly.length, 7, "the 1st asks for January's");
});

test("#75 in the new review and in exposure: ReviewV2 reads the new markets; exposure still counts EURUSD on DXY", async () => {
  const { dailyV2, mwV2 } = await import("../../src/lib/reviewV2.js");
  const { leanOf } = await import("../../src/lib/thesis.js");
  let s = withBias({}, "2026-11-30", "NASSPX", { macro: "Bullish", weekly: "Bearish" });
  s = withBias(s, "2026-12-02", "NASSPX", { daily: "Bullish" });
  const nas = P("n", "US500", "Long", { date: "2026-12-02" });
  assert.deepEqual(dailyV2(nas, s), { bias: "Bullish", market: "NASSPX", aligned: true });
  assert.deepEqual(mwV2(nas, s), { macro: "Bullish", weekly: "Bearish", aligned: false });
  const btc = P("b", "BTCUSD", "Long", { date: "2026-12-02", dailyBias: "Bearish" });
  assert.deepEqual(dailyV2(btc, s), { bias: undefined, market: "BTC", aligned: null }, "BTC reads its market's daily, not the trade's old own field");
  const dow = P("d", "US30", "Long", { date: "2026-12-02", dailyBias: "Bullish" });
  assert.deepEqual(dailyV2(dow, s), { bias: "Bullish", market: null, aligned: true }, "the Dow: still the trade's own daily");
  assert.deepEqual(leanOf(P("e", "EURUSD", "Long")), { thesis: "DXY", sign: -1 }, "exposure grouping unchanged");
});

test("tapping the pick already in place never reaches back past the 'from' day", () => {
  const thu = "2026-12-03";
  let s = pickOnCard({}, "2026-11-30", "DXY", "weekly", "Bullish");        // Monday
  assert.deepEqual(pickOnCard(s, thu, "DXY", "weekly", "Bullish"), s, "Thursday, ↑ tapped again: Monday's stays");
  s = pickOnCard(s, "2026-12-02", "DXY", "weekly", "Bearish");               // changed Wednesday
  // Friday: the turn was really Tuesday: ↓ (already picked) from Tuesday moves it back
  const back = pickOnCard(s, "2026-12-04", "DXY", "weekly", "Bearish", "2026-12-01");
  assert.deepEqual(["2026-11-30", "2026-12-01", "2026-12-02"].map(d => biasFor(back, "DXY", d).weekly), ["Bullish", "Bearish", "Bearish"]);
  assert.equal(back.bias["2026-12-02"], undefined);
  // the change made today, tapped again: taken back
  const undo = pickOnCard(s, "2026-12-02", "DXY", "weekly", "Bearish");
  assert.equal(biasFor(undo, "DXY", "2026-12-02").weekly, "Bullish");
  // the monthly the same: kept on the 1st, ↑ tapped again on the 20th changes nothing
  const m = pickOnCard({}, "2026-12-01", "BTC", "macro", "Bullish");
  assert.deepEqual(pickOnCard(m, "2026-12-20", "BTC", "macro", "Bullish"), m);
  // a first pick corrected from its start (the card does this for a pick made in the same visit): replaces it
  const fix = pickOnCard(pickOnCard({}, thu, "BTC", "weekly", "Bullish"), thu, "BTC", "weekly", "Bearish", "2026-11-30");
  assert.deepEqual([biasFor(fix, "BTC", "2026-11-30").weekly, biasFor(fix, "BTC", thu).weekly], ["Bearish", "Bearish"]);
});

test("#75's markets with a broker's lower-case suffix; other coins never on Nifty", () => {
  assert.equal(biasLeanOf(P("e", "EURUSDm", "Long")).market, "EURUSD");
  assert.equal(biasLeanOf(P("e", "EURUSDc", "Long")).market, "EURUSD");
  assert.equal(biasLeanOf(P("e", "US500m", "Long")).market, "NASSPX");
  assert.equal(biasLeanOf(P("e", "BTCUSDm", "Long")).market, "BTC");
  for (const sym of ["C-ETH-3500-051226", "ETHUSD", "SOLUSDT"])
    assert.equal(biasLeanOf(K("c", sym, "Long", { isOption: true, segment: "FO" })), null, `${sym} in ₹: no bias`);
});
