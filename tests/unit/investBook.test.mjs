// Invest in full (#84 phase 5): the curve, its return, the year's activity, borrowing, months, stocks and the ledger.
// Made-up figures only, worked by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
const { investFyOf, interestFyWith } = await import("../../src/lib/investFy.js");
const { investPointsOf, investPeriodOf, investActivityOf, borrowingOf, investMonthsOf, investByStockOf, investLedgerOf, mtfLoanOn, leverageSeriesOf, cashShareOf } = await import("../../src/lib/investBook.js");
const { deliveryChargesOf } = await import("../../src/lib/charges.js");
const { mtfInterest } = await import("../../src/lib/mtf.js");

const F = (key, sym, side, qty, price, date, k = {}) => ({ key, source: "kite", sym, side, qty, price, date, ts: `${date}T10:00:00`, exchange: "NSE", segment: "EQ", orderId: `o${key}`, ...k });
const FY = "2026-04-01", NOW = "2026-12-10";
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.01, `${msg}: ${a} vs ${b}`);
const c = (b, s) => deliveryChargesOf(b, s).total;

// ABC: 100 bought at 100 in April, 50 sold at 120 in June; month-end statements for April to June, the daily record in
// December, Kite's holdings now
const fills = [F("1", "ABC", "buy", 100, 100, "2026-04-10"), F("2", "ABC", "sell", 50, 120, "2026-06-15")];
const settings = {
  investStatements: { "2026-04-30": { ABC: [100, 100, 110] }, "2026-05-31": { ABC: [100, 100, 105] }, "2026-06-30": { ABC: [50, 100, 130] } },
  investLog: { "2026-12-01": { h: { ABC: [50, 140, 139] }, loan: 0, int: 0 }, "2026-12-08": { h: { ABC: [50, 145, 144] }, loan: 0, int: 0 } },
};
const holdings = [{ sym: "ABC", qty: 50, avg: 100, last: 150, close: 149 }];
const fy = investFyOf({ fills, holdings, holdingsDay: NOW, fyFrom: FY, interest: 0 });
const inv = { value: 7500, yours: 7500, mtf: { borrowed: 0, list: [] } };
const P = () => investPointsOf({ settings, kiteLive: { holdings }, fills, mtfBuys: [], fy, inv, fyFrom: FY, now: NOW });

test("the curve: the year as it stood at each statement, each recorded day and now", () => {
  const { points, firstDaily } = P();
  const c1 = c(10000, 0), c2 = c(0, 6000);
  assert.deepEqual(points.map(p => p.src), ["open", "statement", "statement", "statement", "log", "log", "now"]);
  near(points[0].v, 0, "31 March: the start");
  near(points[1].v, 100 * 10 - c1, "30 April: 100 at 110, the buy's charges");
  near(points[2].v, 100 * 5 - c1, "31 May: at 105");
  near(points[3].v, 50 * 20 + 50 * 30 - c1 - c2, "30 June: the sale's +1,000 and 50 at 130");
  near(points[4].v, 50 * 20 + 50 * 40 - c1 - c2, "1 December's record: at 140");
  near(points[6].v, fy.net, "now: the headline itself");
  assert.equal(firstDaily, "2026-12-01");
  assert.deepEqual(points.map(p => !!p.daily), [false, false, false, false, false, false, true], "only 8 → 10 Dec runs day by day (a long weekend at most apart; 1 → 8 Dec is a week)");
});

test("each stretch's return: what the year gained on the money at work, chained", () => {
  const { points } = P();
  const c1 = c(10000, 0), c2 = c(0, 6000);
  near(points[1].flowIn, 10000, "April: 10,000 put in");
  near(points[1].r, (1000 - c1) / (0 + 10000 / 2), "on half of it (Dietz), nothing being there on 31 March");
  near(points[2].r, -500 / 11000, "May: on April's 11,000");
  near(points[3].flowIn, -6000, "June: 6,000 back out");
  near(points[3].r, (2000 - c2) / (10500 - 3000), "June: on 10,500 less half of what came out");
  const all = investPeriodOf(points, FY);
  const g = points.slice(1).reduce((x, p) => x * (1 + p.r), 1);
  near(all.twr.pct, (g - 1) * 100, "the year's return: every stretch chained");
  near(all.net, fy.net, "the year: the headline");
  assert.equal(all.since, null);
});

test("a period with no point at its start counts from the nearest before, and says since when", () => {
  const { points } = P();
  const nov = investPeriodOf(points, "2026-11-01");
  assert.equal(nov.base.day, "2026-06-30"); assert.equal(nov.since, "2026-06-30", "November: from 30 June's statement, said");
  near(nov.net, fy.net - points[3].v, "since then");
  const dec = investPeriodOf(points, "2026-12-01");
  assert.equal(dec.base.day, "2026-12-01"); assert.equal(dec.since, null, "December: from 1 December's record, the close before");
  near(dec.net, fy.net - points[4].v, "December");
  const wk = investPeriodOf(points, "2026-12-07");
  assert.equal(wk.base.day, "2026-12-01"); assert.equal(wk.since, "2026-12-01", "this week: from the last record before Monday");
  const peak = investPeriodOf(points, FY);
  assert.equal(peak.peak.i, peak.curve.length - 1, "the peak is now");
  near(peak.belowPeak, 0, "at the peak");
});

test("a loan nothing recorded: that stretch's return isn't computable, and the return says so", () => {
  const f2 = [F("m", "XYZ", "buy", 10, 100, "2026-04-10", { product: "MTF" })];
  const s2 = { investStatements: { "2026-04-30": { XYZ: [10, 100, 110] } } };
  assert.equal(mtfLoanOn(s2, f2, "2026-04-30"), null, "bought on MTF, no MTF record: unknown");
  assert.equal(mtfLoanOn(s2, [], "2026-04-30"), 0, "nothing on MTF: no loan");
  assert.equal(mtfLoanOn({ mtfLog: { "2026-04-11": { XYZ: 600 } } }, f2, "2026-04-30"), 600, "the MTF log's last amount");
  const fy2 = investFyOf({ fills: f2, holdings: [{ sym: "XYZ", qty: 10, avg: 100, last: 120 }], holdingsDay: NOW, fyFrom: FY });
  const { points } = investPointsOf({ settings: s2, kiteLive: null, fills: f2, mtfBuys: f2, fy: fy2, inv: { value: 1200, yours: 800, mtf: { borrowed: 400 } }, fyFrom: FY, now: NOW });
  const p = investPeriodOf(points, FY);
  assert.equal(p.twr.pct, null); assert.ok(p.twr.missing >= 1, "not computable, never quietly left out");
});

test("31 March unknown (held from before, no statement): no return from it", () => {
  const f3 = [F("o", "OLD", "buy", 10, 40, "2025-06-01")];
  const fy3 = investFyOf({ fills: f3, holdings: [{ sym: "OLD", qty: 10, avg: 40, last: 60 }], holdingsDay: NOW, fyFrom: FY });
  assert.equal(fy3.start, "unknown");
  const { points } = investPointsOf({ settings: {}, kiteLive: null, fills: f3, mtfBuys: [], fy: fy3, inv: { value: 600, yours: 600, mtf: { borrowed: 0 } }, fyFrom: FY, now: NOW });
  assert.equal(points[0].e, null);
  assert.equal(investPeriodOf(points, FY).twr.pct, null);
});

test("the year's buys and sales: each with its charges; the sales add up to the year's, the charges too", () => {
  const { eq, est } = P();
  const a = investActivityOf({ eq, est, settings, fyFrom: FY, interestFy: 0, now: NOW });
  assert.deepEqual(a.list.map(x => `${x.side} ${x.sym} ${x.date}`), ["sell ABC 2026-06-15", "buy ABC 2026-04-10"], "newest first");
  const sale = a.list[0];
  near(sale.pnl, 1000, "50 × (120 − 100)");
  near(sale.charges, c(0, 6000), "the sale's own charges");
  near(sale.buyCharges, c(10000, 0) / 2, "half the shares: half the buy's charges");
  near(sale.net, 1000 - c(0, 6000) - c(10000, 0) / 2, "after charges");
  near(a.charges, fy.charges, "every charge once: the year's");
  near(a.sold.pnl, fy.realised, "the sales: the year's sold figure");
  assert.equal(a.sold.n, 1);
});

test("by stock: each one's year after its charges and interest, adding up to the year", () => {
  const f = [...fills, F("3", "XYZ", "buy", 20, 50, "2026-05-05"), F("4", "XYZ", "sell", 20, 45, "2026-07-01")];
  const fyB = investFyOf({ fills: f, holdings, holdingsDay: NOW, fyFrom: FY, interest: 0 });
  const { eq, est } = investPointsOf({ settings, kiteLive: { holdings }, fills: f, mtfBuys: [], fy: fyB, inv, fyFrom: FY, now: NOW });
  const a = investActivityOf({ eq, est, settings, fyFrom: FY, interestFy: 0, now: NOW });
  const b = investByStockOf(fyB, a, est, FY, NOW);
  near(b.rows.reduce((s, r) => s + r.net, 0) - b.rest, fyB.net, "the stocks: the year");
  assert.equal(b.rows[0].sym, "ABC"); assert.ok(b.rows[1].net < 0, "XYZ lost: last");
});

test("MTF: a sale's interest is the stock's so far in the share sold; borrowing paid what the borrowed part made less it", () => {
  const f = [F("m1", "XYZ", "buy", 100, 100, "2026-05-05", { product: "MTF" }), F("m2", "XYZ", "sell", 50, 120, "2026-07-01", { product: "MTF" })];
  const s = { mtfLog: { "2026-05-06": { XYZ: 6000 }, "2026-07-02": { XYZ: 3000 } } };
  const est = (d) => mtfInterest(s, f, d);
  const interestFy = interestFyWith((d) => est(d).total, null, FY, NOW);
  const a = investActivityOf({ eq: f, est, settings: s, fyFrom: FY, interestFy, now: NOW });
  const sale = a.list.find(x => x.side === "sell");
  near(sale.interest, est("2026-07-01").bySym.XYZ.all / 2, "half the shares sold: half of what XYZ had run up by then");
  near(sale.share, 0.6, "6,000 borrowed of the 10,000 the shares cost");
  near(sale.charges, c(0, 6000) + Math.min(6000 * 0.003, 20) * 1.18, "the sale: the rate card and MTF brokerage");
  near(a.charges, c(10000, 0) + 20 * 1.18 + 15 * 1.18 + c(0, 6000) + 18 * 1.18, "the buy's: the rate card, brokerage capped at 20, the pledge");
  const held = { mtf: { unknown: 0, list: [{ sym: "XYZ", borrowed: 3000, cost: 5000, pnl: 1500, paid: 40 }] } };
  const b = borrowingOf(held, a);
  near(b.held[0].earned, 900, "held: 60% of +1,500"); near(b.held[0].net, 860, "less its 40 of interest");
  near(b.sold[0].earned, 600, "sold: 60% of +1,000");
  near(b.net, 860 + 600 - sale.interest, "together");
});

test("the year's interest as of a day: the statements' actual spread over the estimate, meeting today's figure", () => {
  const est = (d) => (Date.parse(d) - Date.parse("2026-03-31")) / 864e5 * 10; // 10 a day
  const stmt = { through: "2026-08-31", mtf: 900, list: [{ kind: "mtf", date: "2026-08-31", amount: 900 }] };
  near(interestFyWith(est, stmt, FY, "2026-06-30"), 91 * 10 * 900 / 1530, "30 June: the actual 900 in the estimate's shape (1,530 by 31 Aug)");
  near(interestFyWith(est, stmt, FY, "2026-08-31"), 900, "where the statements end: the actual");
  near(interestFyWith(est, stmt, FY, NOW), 900 + (est(NOW) - est("2026-08-31")), "now: the actual, then the estimate (as mtfInterestFy always said)");
  near(interestFyWith(est, null, FY, "2026-06-30"), 910, "no statement: the estimate");
  near(interestFyWith(est, stmt, FY, "2026-03-31"), 0, "31 March: last year's");
});

test("month by month: a month recorded near its end is a row; one that isn't joins the next", () => {
  const { points } = P();
  const m = investMonthsOf(points, FY, NOW);
  assert.deepEqual(m.map(r => `${r.from}–${r.to}`), ["2026-12–2026-12", "2026-07–2026-11", "2026-06–2026-06", "2026-05–2026-05", "2026-04–2026-04"], "1 December's record (the start of the day) closes November");
  near(m.reduce((s, r) => s + r.net, 0), fy.net, "the rows: the year");
  near(m[2].net, points[3].v - points[2].v, "June");
});

test("the ledger by month: interest estimated and charged, the rate card, money in and out", () => {
  const { eq, est } = P();
  const a = investActivityOf({ eq, est, settings, fyFrom: FY, interestFy: 0, now: NOW });
  const s = { ...settings, kiteStatementThrough: "2026-06-30", ledger: {
    i1: { type: "investment", date: "2026-04-11", amount: 10000, dir: "out" }, i2: { type: "investment", date: "2026-06-16", amount: 5990, dir: "in" },
    d1: { type: "charge", book: "investments", kind: "dp", date: "2026-06-20", amount: 15.34 } } };
  const l = investLedgerOf({ settings: s, est, activity: a, fyFrom: FY, now: NOW });
  assert.equal(l.rows[0].ym, "2026-12", "newest first");
  const apr = l.rows.find(r => r.ym === "2026-04"), jun = l.rows.find(r => r.ym === "2026-06");
  near(apr.into, 10000, "April: 10,000 into investments"); near(jun.outOf, 5990, "June: back out");
  near(jun.dp, 15.34, "the statement's DP charge"); assert.equal(jun.covered, true); assert.equal(l.rows.find(r => r.ym === "2026-07").covered, false);
  near(l.rows.reduce((x, r) => x + r.rateCard, 0), fy.charges, "the rate card: the year's charges");
  near(jun.sold, a.list[0].net, "June's sale after charges");
});

test("leverage over time, and the 50:50 rule as one bar", () => {
  const lev = leverageSeriesOf([{ src: "log", day: "2026-12-01", value: 1200, e: 1000 }, { src: "statement", day: "2026-06-30", value: 1, e: 1 }, { src: "now", day: NOW, value: 1300, e: 1000 }]);
  assert.deepEqual(lev.map(x => x.lev), [1.2, 1.3], "recorded days and now only");
  assert.equal(cashShareOf({ hasMargins: true, fo: 0 }), null, "no F&O margin: no bar");
  assert.deepEqual(cashShareOf({ hasMargins: true, fo: 1000, cash: 540, shortfall: 0, debit: 0 }), { pct: 0.54, kept: true });
  assert.deepEqual(cashShareOf({ hasMargins: true, fo: 1000, cash: 400, shortfall: 100, debit: 0 }), { pct: 0.4, kept: false });
});

// ── The independent review's cases (#84 5) ──
test("a day's two buys at different prices stay two lots: a sale takes the older first, as the year's figure does", () => {
  const f = [F("a", "ABC", "buy", 10, 100, "2026-05-04"), { ...F("b", "ABC", "buy", 10, 120, "2026-05-04"), ts: "2026-05-04T11:00:00" }, F("c", "ABC", "sell", 10, 130, "2026-06-10")];
  const h = [{ sym: "ABC", qty: 10, avg: 120, last: 125 }];
  const y = investFyOf({ fills: f, holdings: h, holdingsDay: NOW, fyFrom: FY });
  const { eq, est } = investPointsOf({ settings: {}, kiteLive: { holdings: h }, fills: f, mtfBuys: [], fy: y, inv: { value: 1250, yours: 1250, mtf: { borrowed: 0 } }, fyFrom: FY, now: NOW });
  const a = investActivityOf({ eq, est, settings: {}, fyFrom: FY, now: NOW });
  near(a.sold.pnl, 300, "10 × (130 − 100): the 10:00 buy's shares");
  near(a.sold.pnl, y.realised, "the year's");
  near(investByStockOf(y, a, est, FY, NOW).rows.reduce((x, r) => x + r.net, 0), y.net, "by stock: the year");
});

test("a sale before a buy on the same day matches what was held before it, as the year's figure does", () => {
  const f = [F("a", "ABC", "buy", 5, 100, "2026-05-04"), { ...F("s", "ABC", "sell", 10, 110, "2026-06-01"), ts: "2026-06-01T09:30:00" }, { ...F("b", "ABC", "buy", 10, 105, "2026-06-01"), ts: "2026-06-01T14:00:00" }];
  const y = investFyOf({ fills: f, holdings: [], holdingsDay: NOW, fyFrom: FY });
  const { eq, est } = investPointsOf({ settings: {}, kiteLive: null, fills: f, mtfBuys: [], fy: y, inv: null, fyFrom: FY, now: NOW });
  near(investActivityOf({ eq, est, settings: {}, fyFrom: FY, now: NOW }).sold.pnl, y.realised, "only the 5 held then");
});

test("money put in on a recorded day counts in that stretch: the day's first sync is before the day's trades", () => {
  const f = [F("m", "BBB", "buy", 100, 100, "2026-06-01", { product: "MTF" })];
  const s = { investOpening: { asOf: "2026-03-31", lots: { AAA: [100, 100, 100] } },
    investLog: { "2026-06-01": { h: { AAA: [100, 100, 100] }, loan: 0 }, "2026-06-02": { h: { AAA: [100, 100, 100], BBB: [100, 110, 100] }, loan: 8000 } } };
  const y = investFyOf({ fills: f, opening: s.investOpening, holdings: [{ sym: "AAA", qty: 100, avg: 100, last: 100 }, { sym: "BBB", qty: 100, avg: 100, last: 110 }], holdingsDay: NOW, fyFrom: FY });
  const { points } = investPointsOf({ settings: s, kiteLive: null, fills: f, mtfBuys: [], fy: y, inv: { value: 21000, mtf: { borrowed: 8000, unknown: 0 } }, fyFrom: FY, now: NOW });
  const p = points.find(x => x.day === "2026-06-02");
  near(p.flowIn, 10000 - 8000, "the 1 June buy, less the 8,000 borrowed for it");
  near(p.r, (p.v - points.find(x => x.day === "2026-06-01").v) / (10000 + 2000 / 2), "on 10,000 and half the 2,000 put in");
});

test("a loan not known (Kite hasn't said a holding's margin): the return isn't computable", () => {
  const f = [F("m", "XYZ", "buy", 100, 100, "2026-05-04", { product: "MTF" })];
  const h = [{ sym: "XYZ", qty: 100, avg: 100, last: 105 }];
  const y = investFyOf({ fills: f, holdings: h, holdingsDay: NOW, fyFrom: FY });
  const { points } = investPointsOf({ settings: { mtfLog: { "2026-05-05": {} } }, kiteLive: { holdings: h }, fills: f, mtfBuys: [], fy: y, inv: { value: 10500, mtf: { borrowed: 0, unknown: 1 } }, fyFrom: FY, now: NOW });
  assert.equal(points[points.length - 1].e, null);
  assert.equal(investPeriodOf(points, FY).twr.pct, null);
  const logged = investPointsOf({ settings: { investLog: { "2026-11-02": { h: { XYZ: [100, 104, 103] }, loan: null } } }, kiteLive: { holdings: h }, fills: f, mtfBuys: [], fy: y, inv: { value: 10500, mtf: { borrowed: 6000, unknown: 0 } }, fyFrom: FY, now: NOW });
  assert.equal(logged.points.find(p => p.day === "2026-11-02").loan, null, "a day recorded with a loan not known stays unknown, never 0");
});

test("MTF shares held from before the year: a sale's interest is its share of them, not all of it", () => {
  const f = [F("p", "XYZ", "buy", 100, 100, "2026-02-02", { product: "MTF" }), F("s", "XYZ", "sell", 10, 120, "2026-09-01", { product: "MTF" })];
  const s = { investOpening: { asOf: "2026-03-31", lots: { XYZ: [100, 100, 100] } }, mtfLog: { "2026-02-03": { XYZ: 6000 } } };
  const est = (d) => mtfInterest(s, f, d);
  const a = investActivityOf({ eq: f, est, settings: s, opening: s.investOpening, fyFrom: FY, interestFy: interestFyWith((d) => est(d).total, null, FY, NOW), now: NOW });
  const sale = a.list.find(x => x.side === "sell");
  near(sale.interest, (est("2026-09-01").bySym.XYZ.all - est("2026-03-31").bySym.XYZ.all) / 10, "a tenth of what XYZ ran up this year");
});

test("a week that starts on a recorded day counts from that day's record (its first sync: the close before)", () => {
  const { points } = P();
  const wk = investPeriodOf(points, "2026-12-08");
  assert.equal(wk.base.day, "2026-12-08"); assert.equal(wk.since, null);
});

test("a statement that already has the day's buy isn't counted twice", () => {
  const f = [F("a", "ABC", "buy", 10, 100, "2026-05-04"), F("b", "ABC", "buy", 10, 100, "2026-05-29")];
  const y = investFyOf({ fills: f, holdings: [{ sym: "ABC", qty: 20, avg: 100, last: 105 }], holdingsDay: "2026-05-29", fyFrom: FY, holdingsHaveDay: true });
  near(y.unrealised, 20 * 5, "20 shares, not 30"); assert.deepEqual(y.odd, []);
  // Kite's own holdings never have the day's buys: 10 held from before plus 10 bought today is 20, said, not 10 at cost
  const k = investFyOf({ fills: [F("t", "PPP", "buy", 10, 100, NOW)], holdings: [{ sym: "PPP", qty: 10, avg: 90, last: 100 }], holdingsDay: NOW, fyFrom: FY });
  assert.equal(k.start, "unknown"); assert.deepEqual(k.odd, [{ sym: "PPP", kite: 20, known: 10 }]);
});

test("a period that starts on a recorded day agrees with the headline: the record is the start of its day", () => {
  const f = [F("a", "ABC", "buy", 10, 100, "2026-04-01"), F("b", "ABC", "buy", 10, 100, "2026-12-01")];
  const h = [{ sym: "ABC", qty: 20, avg: 100, last: 110 }];
  const s = { investLog: { "2026-04-01": { h: {}, loan: 0 }, "2026-12-01": { h: { ABC: [10, 104, 104] }, loan: 0 } } };
  const y = investFyOf({ fills: f, holdings: h, holdingsDay: NOW, fyFrom: FY });
  const { points } = investPointsOf({ settings: s, kiteLive: { holdings: h }, fills: f, mtfBuys: [], fy: y, inv: { value: 2200, mtf: { borrowed: 0, unknown: 0 } }, fyFrom: FY, now: NOW });
  near(investPeriodOf(points, FY).net, y.net, "the year from 1 April's record: the headline, 1 April's buy charges in it");
  const dec = investPeriodOf(points, "2026-12-01");
  near(dec.net, y.net - (10 * 4 - c(1000, 0)), "December: after 1 December's start, its buy's charges in it");
  near(investMonthsOf(points, FY, NOW)[0].net, dec.net, "Insights' December: the same");
});

test("money put in never counts the fills from before the year (31 March's statement has them)", () => {
  const f = [F("p", "EEE", "buy", 10, 100, "2026-03-31")];
  const s = { investOpening: { asOf: "2026-03-31", lots: { EEE: [10, 100, 100] } } };
  const h = [{ sym: "EEE", qty: 10, avg: 100, last: 110 }];
  const y = investFyOf({ fills: f, opening: s.investOpening, holdings: h, holdingsDay: NOW, fyFrom: FY });
  const { points } = investPointsOf({ settings: s, kiteLive: { holdings: h }, fills: f, mtfBuys: [], fy: y, inv: { value: 1100, mtf: { borrowed: 0, unknown: 0 } }, fyFrom: FY, now: NOW });
  near(points[1].flowIn, 0, "nothing put in this year"); near(investPeriodOf(points, FY).twr.pct, 10, "+10% on the 1,000 held");
});
