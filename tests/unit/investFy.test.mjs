// Invest's financial year (#84 4e): made-up figures only
import { test } from "node:test";
import assert from "node:assert/strict";
const { investFyOf, investSym, parseHoldingsStatement } = await import("../../src/lib/investFy.js");
const { deliveryChargesOf } = await import("../../src/lib/charges.js");
const { today } = await import("../../src/lib/dates.js");

const F = (key, sym, side, qty, price, date, k = {}) => ({ key, source: "kite", sym, side, qty, price, date, ts: `${date}T10:00:00`, exchange: "NSE", segment: "EQ", ...k });
const FY = "2026-04-01";
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.01, `${msg}: ${a} vs ${b}`);

test("a round trip this year: the sale less what was paid, the oldest shares first", () => {
  const fills = [F("a", "ABC", "buy", 10, 100, "2026-05-01"), F("b", "ABC", "buy", 10, 120, "2026-06-01"), F("c", "ABC", "sell", 15, 130, "2026-07-01")];
  const r = investFyOf({ fills, holdings: [{ sym: "ABC", qty: 5, avg: 120, last: 140 }], fyFrom: FY });
  near(r.realised, 15 * 130 - (10 * 100 + 5 * 120), "15 sold: 10 at 100 and 5 at 120");
  near(r.unrealised, 5 * (140 - 120), "5 left, bought at 120");
  const ch = deliveryChargesOf(1000, 0).total + deliveryChargesOf(1200, 0).total + deliveryChargesOf(0, 1950).total;
  near(r.charges, ch, "each day's charges");
  near(r.net, r.realised + r.unrealised - ch, "after charges");
  assert.equal(r.start, "empty", "everything held was bought this year: nothing held on 1 April");
  assert.equal(r.closed.length, 1); assert.equal(r.closed[0].qty, 15); assert.equal(r.closed[0].from, "2026-05-01");
});

test("held on 1 April: counted from 31 March's close, not what was paid", () => {
  const opening = { asOf: "2026-03-31", lots: { ABC: [10, 50, 90] } };
  const fills = [F("x", "ABC", "buy", 10, 40, "2025-01-10"), F("s", "ABC", "sell", 4, 100, "2026-08-01")];
  const r = investFyOf({ fills, opening, holdings: [{ sym: "ABC", qty: 6, avg: 50, last: 110 }], fyFrom: FY });
  near(r.realised, 4 * (100 - 90), "sold at 100 against 31 March's 90");
  near(r.unrealised, 6 * (110 - 90), "held: from 90");
  assert.equal(r.start, "statement");
  // a statement as on another day isn't the year's start
  const r2 = investFyOf({ fills, opening: { ...opening, asOf: "2026-12-09" }, holdings: [{ sym: "ABC", qty: 6, avg: 50, last: 110 }], fyFrom: FY });
  assert.equal(r2.start, "unknown", "a statement as on today doesn't start the year");
});

test("held from before, no statement: Kite's average stands in, and the year's start is unknown", () => {
  const r = investFyOf({ fills: [F("b", "ABC", "buy", 5, 100, "2026-05-01")], holdings: [{ sym: "ABC", qty: 8, avg: 95, last: 100 }], fyFrom: FY });
  assert.deepEqual(r.odd, [{ sym: "ABC", kite: 8, known: 5 }]); assert.equal(r.start, "unknown");
  near(r.unrealised, 8 * (100 - 95), "Kite's average for all 8");
});

test("sold beyond what's known: that part isn't counted, and it's said", () => {
  const r = investFyOf({ fills: [F("b", "ABC", "buy", 5, 100, "2026-05-01"), F("s", "ABC", "sell", 8, 110, "2026-06-01")], holdings: [], fyFrom: FY });
  near(r.realised, 5 * 10, "only the 5 known");
  assert.deepEqual(r.unmatched, ["ABC"]);
});

test("only investments: journal trades, intraday, F&O and deleted fills stay out", () => {
  const fills = [F("j", "ABC", "buy", 1, 100, "2026-05-01"), F("m", "ABC", "buy", 1, 100, "2026-05-01", { product: "MIS" }),
    F("o", "NIFTY26DECFUT", "buy", 1, 100, "2026-05-01", { exchange: "NFO" }), F("d", "ABC", "buy", 1, 100, "2026-05-01"), F("k", "ABC", "buy", 2, 100, "2026-05-01")];
  const r = investFyOf({ fills, trades: [{ fillKeys: ["j"] }], ignored: ["d"], holdings: [{ sym: "ABC", qty: 2, avg: 100, last: 105 }], fyFrom: FY });
  assert.equal(r.start, "empty", "only the 2 kept fills make up what's held");
  near(r.unrealised, 10, "2 × 5");
});

test("interest comes off; one name for a stock", () => {
  const r = investFyOf({ fills: [F("b", "SILVERBEES", "buy", 10, 100, "2026-05-01")], holdings: [{ sym: "SILVERBEES", qty: 10, avg: 100, last: 100 }], fyFrom: FY, interest: 12.5 });
  near(r.net, -r.charges - 12.5, "flat, less charges and interest");
  assert.equal(investSym("SILVERBEES-E"), "SILVERBEES"); assert.equal(investSym("stylebaaza"), "STYLEBAAZA");
});

test("Console's holdings statement: the day it's as on, each stock's quantity, average and close", () => {
  const rows = [["", "Client ID", "XX0000"], ["", "Equity Holdings Statement as on 2026-03-31"], ["", "Summary"], [],
    ["", "Symbol", "ISIN", "Sector", "Quantity Available", "Quantity Discrepant", "Quantity Long Term", "Quantity Pledged (Margin)", "Quantity Pledged (Loan)", "Average Price", "Previous Closing Price"],
    ["", "ABC", "INE000", "X", "10", "0", "0", "0", "0", "50.5", "90"], ["", "GOLDBEES-E", "INF000", "ETF", "4", "0", "0", "0", "0", "60", "70"],
    ["", "SOME FLEXI CAP FUND - DIRECT PLAN", "INF111", "-", "0.5", "0", "-", "0", "0", "80", "90"], [], ["", "Note"]];
  const p = parseHoldingsStatement(rows);
  assert.equal(p.asOf, "2026-03-31");
  assert.deepEqual(p.lots, { ABC: [10, 50.5, 90], GOLDBEES: [4, 60, 70] });
  assert.ok(parseHoldingsStatement([["Symbol", "Qty"]]).error, "not a holdings statement");
});

test("today's trades: Kite's holdings have today's sales and not today's buys yet", () => {
  const D = today(), opening = { asOf: "2026-03-31", lots: { ABC: [10, 50, 90] } };
  // 5 more bought today at 100: Kite still holds 10 (they settle tomorrow)
  const r = investFyOf({ fills: [F("b", "ABC", "buy", 5, 100, D)], opening, holdings: [{ sym: "ABC", qty: 10, avg: 50, last: 100 }], fyFrom: FY });
  assert.deepEqual(r.odd, []); near(r.unrealised, 10 * (100 - 90) + 5 * 0, "the 10 from 90, the 5 from what they cost");
  // 4 sold today: Kite still holds all 10 until tomorrow, the 4 aren't counted twice
  const s = investFyOf({ fills: [F("s", "ABC", "sell", 4, 100, D)], opening, holdings: [{ sym: "ABC", qty: 10, avg: 50, last: 100 }], fyFrom: FY });
  near(s.realised, 4 * 10, "sold"); near(s.unrealised, 6 * 10, "the 6 left");
  // a new stock bought today: not in Kite's holdings at all yet, held at what was paid
  const n = investFyOf({ fills: [F("x", "NEW", "buy", 3, 70, D)], holdings: [], fyFrom: FY });
  assert.equal(n.held[0].sym, "NEW"); assert.equal(n.start, "empty"); assert.deepEqual(n.odd, []);
});

test("the year's start is unknown with trades from before it and no statement, or sales beyond what's known", () => {
  const pre = investFyOf({ fills: [F("a", "ABC", "buy", 10, 40, "2025-12-01"), F("b", "ABC", "sell", 5, 60, "2026-05-01")], holdings: [{ sym: "ABC", qty: 5, avg: 40, last: 60 }], fyFrom: FY });
  assert.equal(pre.start, "unknown"); assert.equal(pre.preYear, true, "said: these count from what was paid");
  const un = investFyOf({ fills: [F("s", "OLD", "sell", 10, 60, "2026-05-01")], holdings: [], fyFrom: FY });
  assert.equal(un.start, "unknown", "sold what isn't known: not 'nothing held'"); assert.deepEqual(un.unmatched, ["OLD"]);
});

test("a split: Kite's quantity five times what's known is said, not counted from a wrong cost", () => {
  const r = investFyOf({ fills: [F("b", "ABC", "buy", 10, 1000, "2026-05-01")], holdings: [{ sym: "ABC", qty: 50, avg: 200, last: 210 }], fyFrom: FY });
  assert.deepEqual(r.odd, [{ sym: "ABC", kite: 50, known: 10 }]); near(r.unrealised, 50 * 10, "from Kite's average, 200");
});

test("MTF: brokerage of 0.3% or ₹20 an order, the lower, and a pledge on the buy", () => {
  const r = investFyOf({ fills: [F("m", "ABC", "buy", 10, 1000, "2026-05-01", { product: "MTF", orderId: "o1" })], holdings: [{ sym: "ABC", qty: 10, avg: 1000, last: 1000 }], fyFrom: FY });
  near(r.charges, deliveryChargesOf(10000, 0).total + 20 * 1.18 + 15 * 1.18, "the card, ₹20 + GST, ₹15 + GST");
});

test("the statement counts pledged shares as held", () => {
  const rows = [["Equity Holdings Statement as on 2026-03-31"], ["Symbol", "Quantity Available", "Quantity Discrepant", "Quantity Long Term", "Quantity Pledged (Margin)", "Quantity Pledged (Loan)", "Average Price", "Previous Closing Price"],
    ["ABC", "0", "0", "100", "100", "0", "50", "90"]];
  assert.deepEqual(parseHoldingsStatement(rows).lots, { ABC: [100, 50, 90] }, "all 100 pledged: still held; Long Term is part of them");
});

test("only Kite's own fills: a stand-in carried from before isn't a buy", () => {
  const r = investFyOf({ fills: [F("c", "ABC", "buy", 10, 100, "2026-05-01", { source: "kite_carry" })], holdings: [], fyFrom: FY });
  assert.equal(r.any, false);
});

test("Kite's holdings read on an earlier day: the trades since then are what it lags", () => {
  const opening = { asOf: "2026-03-31", lots: { ABC: [10, 50, 90] } };
  // bought on the 10th, the snapshot from the 10th, opened on the 13th
  const r = investFyOf({ fills: [F("b", "ABC", "buy", 5, 100, "2026-11-10"), F("n", "NEW", "buy", 3, 70, "2026-11-10")], opening, holdingsDay: "2026-11-10",
    holdings: [{ sym: "ABC", qty: 10, avg: 50, last: 100 }], fyFrom: FY });
  assert.deepEqual(r.odd, []); near(r.unrealised, 10 * 10, "ABC: 10 from 90, 5 from 100"); assert.equal(r.held.find(h => h.sym === "NEW").qty, 3);
  // Kite that's already taken a day's sale off its quantity: still a match
  const s = investFyOf({ fills: [F("s", "ABC", "sell", 4, 100, "2026-11-10")], opening, holdingsDay: "2026-11-10", holdings: [{ sym: "ABC", qty: 6, avg: 50, last: 100 }], fyFrom: FY });
  assert.deepEqual(s.odd, []); near(s.unrealised, 6 * 10, "the 6 left, from 90");
});

test("no Kite holdings read yet: the year's start can't be called empty", () => {
  const r = investFyOf({ fills: [F("b", "ABC", "buy", 5, 100, "2026-05-01")], holdings: null, fyFrom: FY });
  assert.equal(r.start, "unknown"); assert.equal(r.synced, false);
});
