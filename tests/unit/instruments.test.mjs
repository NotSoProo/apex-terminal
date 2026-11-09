// Part 2 of the November UI audit: one name per market (JR1), with the weekly bias following it
import { test } from "node:test";
import assert from "node:assert/strict";
import { codeOf, contractOf, instrumentKey, instrumentName, keyOfName, labelOf } from "../../src/lib/instruments.js";
import { biasFor, biasInstruments, copyLastWeek, withBias } from "../../src/lib/bias.js";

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

test("JR1: prop symbols keep their own name", () => {
  const p = (stockName) => ({ platform: "FundingPips", cur: "$", stockName, market: "EUR/USD", direction: "Long" });
  assert.equal(instrumentKey(p("EURUSD.r")), "EURUSD");
  assert.equal(instrumentKey(p("EURUSDm")), "EURUSD");
  assert.equal(labelOf(p("XAUUSD+")), "XAUUSD");
  assert.equal(keyOfName("XAUUSD"), "XAUUSD", "a prop symbol as a bias key");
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
