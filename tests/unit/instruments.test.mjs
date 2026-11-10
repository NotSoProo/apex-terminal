// Part 2 of the November UI audit: one name per market (JR1), with the weekly bias following it
import { test } from "node:test";
import assert from "node:assert/strict";
import { codeOf, contractOf, instrumentKey, instrumentName, keyOfName, labelOf, marketOf } from "../../src/lib/instruments.js";
import { biasFor, biasInstruments, copyLastWeek, entryOf, withBias } from "../../src/lib/bias.js";

const kite = (stockName, k = {}) => ({ id: stockName, platform: "Kite", market: "MCX", stockName, direction: "Long", status: "Closed", ...k });
const offline = (stockName, market, k = {}) => ({ id: stockName + market, platform: "Offline", market, stockName, direction: "Long", status: "Closed", ...k });

test("JR1: a Kite contract and a hand-logged trade on the same market share one key", () => {
  for (const t of [kite("SILVERM26NOVFUT"), offline("Silver Mini", "MCX Silver Mini"), offline("", "MCX Silver Mini"), offline("SILVER MINI", ""), offline("silverm", "")])
    assert.equal(instrumentKey(t), "SILVERM", `${t.stockName || t.market}`);
  assert.equal(instrumentKey(kite("GOLDM26DECFUT")), "GOLDM");
  assert.equal(instrumentKey(offline("Gold Mini", "MCX Gold Mini")), "GOLDM");
  assert.equal(instrumentKey(offline("Crude Oil", "MCX Crude Oil")), "CRUDEOIL");
  assert.equal(instrumentKey(kite("CRUDEOIL26NOVFUT")), "CRUDEOIL");
  assert.equal(instrumentKey(offline("MCX Silver", "MCX Silver")), "SILVER", "the past-P&L file's names");
  assert.equal(instrumentKey(kite("NIFTY26NOV25000CE", { market: "Nifty Options" })), "NIFTY");
  assert.equal(instrumentKey(kite("NIFTY26N1825000CE", { market: "Nifty Options" })), "NIFTY", "a weekly option");
  assert.equal(instrumentKey(offline("", "Nifty 50")), "NIFTY");
  assert.notEqual(instrumentKey(kite("GOLDM26DECFUT")), instrumentKey(kite("GOLD26DECFUT")), "Gold and Gold Mini stay apart");
  assert.notEqual(instrumentKey(kite("SILVERMIC26NOVFUT")), instrumentKey(kite("SILVERM26NOVFUT")), "Silver Micro and Silver Mini stay apart");
});

test("JR1: the options calculator's names, market-only trades and spaced names find their market", () => {
  // optionName writes "NIFTY 25000 CE": one key for every strike, the same as Kite's NIFTY26N1825000CE
  const calc = (stockName, market) => offline(stockName, market, { platform: "Kite", isOption: true });
  assert.equal(instrumentKey(calc("NIFTY 25000 CE", "Nifty Options")), "NIFTY");
  assert.equal(instrumentKey(calc("NIFTY 24500 PE", "Nifty Options")), instrumentKey(kite("NIFTY26N1825000CE")));
  assert.equal(labelOf(calc("NIFTY 25000 CE", "Nifty Options")), "Nifty · 25000 CE");
  assert.equal(instrumentKey(calc("CRUDEOILM 5500 PE", "MCX Crude Options")), "CRUDEOILM");
  assert.equal(instrumentKey(calc("GOLDM 75000 CE", "MCX Gold Options")), "GOLDM");
  assert.equal(labelOf(calc("RELIANCE 2900 CE", "Stock Options")), "RELIANCE · 2900 CE");
  // MCX gold and silver strikes are six digits: a strike, never read as Kite's weekly code run together
  assert.equal(labelOf(calc("SILVERM 152500 CE", "MCX Silver Options")), "Silver Mini · 152500 CE");
  assert.equal(labelOf(calc("GOLD 131000 CE", "MCX Gold Options")), "Gold · 131000 CE");
  assert.equal(labelOf(calc("GOLDM 128500 PE", "MCX Gold Options")), "Gold Mini · 128500 PE");
  assert.equal(instrumentKey(calc("SILVERM 152500 CE", "MCX Silver Options")), "SILVERM");
  // a market only: the market, not "NIFTYOPTIONS"
  assert.equal(instrumentKey(offline("", "Nifty Options")), "NIFTY");
  assert.equal(instrumentKey(offline("", "MCX Crude Options")), "CRUDEOIL");
  assert.equal(instrumentKey(offline("", "BankNifty Options")), "BANKNIFTY");
  assert.equal(instrumentKey(offline("", "Stock Futures")), "", "a kind of trade isn't a market");
  // typed by hand
  assert.equal(instrumentKey(offline("Crude Mini", "")), "CRUDEOILM");
  assert.equal(instrumentKey(offline("Nifty Fut", "")), "NIFTY");
  assert.equal(labelOf(offline("Nifty Fut", "")), "Nifty · fut");
  assert.equal(instrumentKey(offline("SILVERM 26 NOV FUT", "")), "SILVERM");
  assert.equal(labelOf(offline("SILVERM 26 NOV FUT", "")), "Silver Mini · Nov fut");
  assert.equal(codeOf(offline("SILVERM 26 NOV FUT", "")), "", "not Kite's code: nothing underneath");
  // stock futures keep their symbol
  assert.equal(instrumentKey(kite("BAJAJ-AUTO26NOVFUT", { market: "Stock Futures" })), instrumentKey(offline("BAJAJ-AUTO 9000 CE", "Stock Options")));
  assert.equal(labelOf(kite("M&M26NOVFUT", { market: "Stock Futures" })), "M&M · Nov fut");
});

test("JR1: prop symbols keep their own name", () => {
  const p = (stockName) => ({ platform: "FundingPips", cur: "$", stockName, market: "EUR/USD", direction: "Long" });
  assert.equal(instrumentKey(p("EURUSD.r")), "EURUSD");
  assert.equal(instrumentKey(p("EURUSDm")), "EURUSD");
  assert.equal(labelOf(p("XAUUSD+")), "XAUUSD");
  assert.equal(keyOfName("XAUUSD"), "XAUUSD", "a prop symbol as a bias key");
  // the weekly bias is one list for both worlds: a prop symbol for a market the exchange list knows folds the same way,
  // so a stored name and the trade it belongs to always agree
  assert.equal(instrumentKey(p("NATGAS.cash")), keyOfName("NATGAS"));
  assert.equal(instrumentKey(p("CRUDE")), keyOfName("CRUDE"));
  assert.equal(labelOf(p("NATGAS.cash")), "NATGAS", "the trade still reads as its symbol");
});

test("JR1: what a contract says, read", () => {
  assert.deepEqual(contractOf("SILVERM26NOVFUT"), { root: "SILVERM", label: "Nov fut" });
  assert.deepEqual(contractOf("NIFTY26NOV25000CE"), { root: "NIFTY", label: "Nov 25000 CE" });
  assert.deepEqual(contractOf("BANKNIFTY26DEC52000.5PE"), { root: "BANKNIFTY", label: "Dec 52000.5 PE" });
  assert.deepEqual(contractOf("NIFTY26N1825000CE"), { root: "NIFTY", label: "18 Nov 25000 CE" }, "weekly: YY, month (1–9, O, N, D), DD");
  assert.deepEqual(contractOf("NIFTY26O0725000PE"), { root: "NIFTY", label: "7 Oct 25000 PE" });
  assert.deepEqual(contractOf("NIFTY2611325000CE"), { root: "NIFTY", label: "13 Jan 25000 CE" });
  assert.equal(contractOf("Silver Mini"), null);
  assert.equal(contractOf("RELIANCE"), null);
  assert.equal(contractOf(""), null);
});

test("JR1: a trade as you'd say it, with the code underneath only when it adds something", () => {
  assert.equal(labelOf(kite("SILVERM26NOVFUT")), "Silver Mini · Nov fut");
  assert.equal(codeOf(kite("SILVERM26NOVFUT")), "SILVERM26NOVFUT");
  assert.equal(labelOf(offline("Silver Mini", "MCX Silver Mini")), "Silver Mini");
  assert.equal(codeOf(offline("Silver Mini", "MCX Silver Mini")), "");
  assert.equal(labelOf(offline("", "MCX Gold Mini")), "Gold Mini", "a market picked from the list");
  assert.equal(labelOf(kite("NIFTY26NOV25000CE")), "Nifty · Nov 25000 CE");
  assert.equal(labelOf(kite("RELIANCE26NOVFUT", { market: "Stock Futures" })), "RELIANCE · Nov fut", "a stock future: its symbol");
  assert.equal(labelOf(offline("Tata Motors", "Stock Futures")), "Tata Motors", "a name you typed stays as you typed it");
  assert.equal(labelOf(offline("PASTPNL", "")), "PASTPNL");
  assert.equal(labelOf(null), "Trade");
  assert.equal(instrumentName("GOLDM"), "Gold Mini");
  assert.equal(instrumentName("RELIANCE"), "RELIANCE");
  // the market part on its own, for the breakdown: as you wrote it when it isn't on the exchange list
  assert.equal(marketOf(offline("Tata Motors", "Stock Futures")), "Tata Motors");
  assert.equal(marketOf(kite("SILVERM26NOVFUT")), "Silver Mini");
  assert.equal(marketOf(offline("", "")), "Trade");
});

test("JR1: a bias set under an older name reaches the market's trades", () => {
  const wk = "2026-11-02";
  // set under the hand-logged name before keys existed
  const settings = { bias: { [wk]: { "CRUDE OIL": { macro: "Bullish", macroNote: "the bigger story" }, "GOLD MINI": { weekly: "Bearish" } } } };
  assert.equal(biasFor(settings, instrumentKey(kite("CRUDEOIL26NOVFUT")), "2026-11-04")?.macro, "Bullish");
  assert.equal(biasFor(settings, instrumentKey(offline("Crude Oil", "MCX Crude Oil")), "2026-11-04")?.macro, "Bullish");
  assert.equal(biasFor(settings, "GOLDM", "2026-11-05")?.weekly, "Bearish");
  // the macro carries into later weeks under the key
  assert.equal(biasFor(settings, "CRUDEOIL", "2026-11-12")?.macro, "Bullish");
  assert.equal(biasFor(settings, "CRUDEOIL", "2026-11-12")?.macroWeek, wk);
  // a change saves under the key and folds the older name into it
  const next = withBias(settings, wk, "CRUDEOIL", { weekly: "Bearish" });
  assert.deepEqual(Object.keys(next.bias[wk]).sort(), ["CRUDEOIL", "GOLD MINI"]);
  assert.deepEqual(next.bias[wk].CRUDEOIL, { macro: "Bullish", macroNote: "the bigger story", weekly: "Bearish" });
  // clearing every field drops it, and an empty week goes
  const cleared = withBias(withBias(next, wk, "CRUDEOIL", { macro: "", macroNote: "", weekly: "" }), wk, "GOLDM", { weekly: null });
  assert.equal(cleared.bias[wk], undefined);
});

test("JR1: the weekly bias asks about each market once", () => {
  const wk = "2026-11-09";
  const settings = { bias: { "2026-11-02": { "SILVER MINI": { weekly: "Bullish" } } } };
  const trades = [kite("SILVERM26NOVFUT", { date: "2026-11-03" }), offline("Silver Mini", "MCX Silver Mini", { date: "2026-11-04" }),
    kite("CRUDEOIL26NOVFUT", { date: "2026-11-04" }), offline("Crude Oil", "MCX Crude Oil", { date: "2026-11-05" }), offline("Crude Oil", "MCX Crude Oil", { date: "2026-11-06", id: "c3" })];
  assert.deepEqual(biasInstruments(settings, trades, wk), ["SILVERM", "CRUDEOIL"], "last week's set first, then the most traded, each once");
  const copied = copyLastWeek(settings, wk);
  assert.deepEqual(copied.bias[wk], { SILVERM: { weekly: "Bullish" } }, "copied under the key");
});

test("JR1: an older name and the key, read together: each pick with its own note, the key's first", () => {
  const week = { "CRUDE OIL": { macro: "Bullish", macroNote: "OPEC cut", weekly: "Bullish", weeklyNote: "into the high" }, CRUDEOIL: { macro: "Bearish" } };
  assert.deepEqual(entryOf(week, "CRUDEOIL"), { macro: "Bearish", weekly: "Bullish", weeklyNote: "into the high" }, "the key's macro, not with the older note");
  assert.deepEqual(entryOf({ "CRUDE OIL": { weekly: "Bearish", weeklyNote: "x" } }, "CRUDEOIL"), { weekly: "Bearish", weeklyNote: "x" }, "only an older name: it counts");
  assert.equal(entryOf({ "GOLD MINI": { macro: "Bullish" } }, "CRUDEOIL"), null);
  assert.equal(entryOf(null, "CRUDEOIL"), null);
  // copying last week takes last week as it reads, the key over the older name
  const last = { "CRUDE OIL": { weekly: "Bullish", weeklyNote: "old" }, CRUDEOIL: { weekly: "Bearish", weeklyNote: "new" } };
  const copied = copyLastWeek({ bias: { "2026-11-02": last } }, "2026-11-09");
  assert.deepEqual(copied.bias["2026-11-09"], { CRUDEOIL: { weekly: "Bearish", weeklyNote: "new" } });
});

test("JR1: a prop symbol's bias isn't lost to the market it shares a name with", () => {
  const wk = "2026-11-09";
  const prop = { platform: "FundingPips", cur: "$", stockName: "NATGAS.cash", market: "", direction: "Long", date: "2026-11-05", status: "Closed" };
  const mcx = kite("NATURALGAS26NOVFUT", { date: "2026-11-06" });
  let settings = withBias({}, wk, instrumentKey(prop), { weekly: "Bearish" });
  assert.deepEqual(biasInstruments(settings, [prop, mcx], wk), ["NATURALGAS"], "one row");
  settings = withBias(settings, wk, "NATURALGAS", { weeklyNote: "storage build" });
  assert.equal(biasFor(settings, instrumentKey(prop), wk)?.weekly, "Bearish", "the prop trade still finds it");
  assert.equal(biasFor(settings, instrumentKey(mcx), wk)?.weeklyNote, "storage build");
});
