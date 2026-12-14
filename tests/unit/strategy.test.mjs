// The strategy pool (#84 phase 7): which trades become rows, what a row may hold (no money, no words), the 24-hour rule,
// the pool's totals and the figures the view shows, all against hand-worked, made-up data. The clock is fixed at
// Wednesday 16 Dec 2026, noon in India.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
const NOW = Date.parse("2026-12-16T06:30:00Z");
mock.timers.enable({ apis: ["Date"], now: NOW });
const { cleanRow, cleanRows, cleanTotals, MIN_TRADES, POOLED, poolFigures, poolTotals, REVIEW_FIELDS } = await import("../../src/lib/strategyPool.js");
const { exitMsOf, inPool, onTimeOf, rowOf, strategyRowsOf } = await import("../../src/lib/strategy.js");
const { setOwnUsdAccounts } = await import("../../src/lib/trades.js");

const near = (a, b, msg, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${msg}: expected ${b}, got ${a}`);
const CHECKS = { range: true, smt: true, keytime: true, ob: true, closing: true, news: true };
let n = 0;
// A made-up prop trade on the Dow (no bias market: its daily bias is its own), fully reviewed on the new review.
// Risk planned at entry: (40,000 − 39,900) × 1 × 1 = $100, so +$200 is +2R.
const prop = (k = {}) => ({ id: `p${++n}`, source: "manual", platform: "FundingPips", cur: "$", market: "US30", stockName: "US30", direction: "Long",
  entry: "40000", stopLoss: "39900", exitPrice: "40200", qty: "1", multiplier: 1, pnl: 200, status: "Closed",
  date: "2026-12-15", exitDate: "2026-12-15", entryTime: "18:30", exitTime: "20:00",
  setupTag: "NSS 4H", dailyBias: "Bullish", checks: { ...CHECKS }, mood: "Calm", exitType: "Target",
  checklistAt: "2026-12-15T15:00:00.000Z", whatLearned: "made-up note", ...k });
const S = { accounts: { FundingPips: { size: 100000, phase: "funded", program: "fp-2step" } } };

test("which trades are in the pool: NSS 4H/1H, closed from 14 Dec, review done", () => {
  setOwnUsdAccounts([]);
  assert.equal(inPool(prop(), S), true);
  assert.equal(inPool(prop({ setupTag: "NSS 1H" }), S), true);
  assert.equal(inPool(prop({ setupTag: "Gene" }), S), false, "Gene's trades aren't the strategy");
  assert.equal(inPool(prop({ setupTag: "NSS Feel" }), S), false, "nor is discretionary");
  assert.equal(inPool(prop({ date: "2026-12-13", exitDate: "2026-12-13" }), S), false, "before the pool's start");
  assert.equal(inPool(prop({ date: "2026-12-13", exitDate: "2026-12-14" }), S), true, "closed on the start day");
  assert.equal(inPool(prop({ status: "Open" }), S), false, "still open");
  assert.equal(inPool(prop({ mood: undefined }), S), false, "review not done");
  assert.equal(inPool(prop({ checks: { ...CHECKS, ob: undefined } }), S), false, "a checklist line not answered");
  assert.equal(inPool(prop({ source: "plan" }), S), false, "a plan");
});

test("a row holds the pooled fields only: no money, no words, no ids", () => {
  const row = rowOf(prop(), S);
  assert.deepEqual(row, { setup: "NSS 4H", book: "prop", phase: "funded", market: "US30", direction: "Long", month: "2026-12",
    daily: true, range: true, smt: true, keytime: true, ob: true, closing: true, news: true, mw: true,
    grade: "A+", onTime: true, exit: "Target", r: 2, hold: 90, hour: 18 });
  for (const k of Object.keys(row)) assert.ok(POOLED.includes(k) || k === "month" || k === "onTime", `${k} is a pooled field`);
  for (const k of ["mood", "fearExit", "mistakes", "details", "lesson"]) assert.equal(REVIEW_FIELDS.find(([f]) => f === k)[1], "personal");
  // the exit is plain: a fear exit and a changed plan are both "Early"; how you entered never travels
  assert.equal(rowOf(prop({ exitType: "Closed early (fear)", pnl: -50 }), S).exit, "Early");
  assert.equal(rowOf(prop({ exitType: "Closed early (plan changed)", pnl: -50 }), S).exit, "Early");
  assert.equal("mood" in rowOf(prop({ mood: "Tilt" }), S), false);
  // a missed line and the grade the checklist gives (B), never the one you picked
  const b = rowOf(prop({ checks: { ...CHECKS, smt: false }, grade: "A+", gradeMine: true }), S);
  assert.equal(b.smt, false); assert.equal(b.grade, "B");
  // the firm's server time: its hour and the exit it closed at
  const srv = rowOf(prop({ srvOpen: "2026-12-15 09:05:00", srvClose: "2026-12-15 11:35:00" }), S);
  assert.equal(srv.hour, 9); assert.equal(srv.hold, 150);
});

test("cleaning a row drops anything that isn't a pooled field of its kind", () => {
  const bad = { setup: "NSS 4H", month: "2026-12", onTime: true, r: 1.234, pnl: 500, net: 480, size: 100000, firm: "FundingPips",
    id: "p1", note: "words", whatLearned: "x", grade: "A++", exit: "Fear", market: "<script>", hour: 30, hold: -5, book: "exness" };
  assert.deepEqual(cleanRow(bad), { setup: "NSS 4H", month: "2026-12", onTime: true, r: 1.23 });
  assert.equal(cleanRow({ setup: "Gene", month: "2026-12", onTime: true }), null, "not the strategy");
  assert.equal(cleanRow({ setup: "NSS 1H", onTime: true }), null, "no month");
  assert.deepEqual(cleanRows("nope"), []);
  assert.equal(cleanRows(Array.from({ length: 6000 }, () => ({ setup: "NSS 1H", month: "2026-12", onTime: true }))).length, 5000);
});

test("the 24-hour rule: the checklist saved before the exit or within 24 hours of it", () => {
  // the exit: 15 Dec 20:00 in India = 14:30 UTC
  assert.equal(exitMsOf(prop(), S), Date.parse("2026-12-15T14:30:00Z"));
  assert.equal(onTimeOf(prop({ checklistAt: "2026-12-15T10:00:00.000Z" }), S), true, "before the exit");
  assert.equal(onTimeOf(prop({ checklistAt: "2026-12-16T14:30:00.000Z" }), S), true, "exactly 24 hours after");
  assert.equal(onTimeOf(prop({ checklistAt: "2026-12-16T14:31:00.000Z" }), S), false, "a minute late");
  assert.equal(onTimeOf(prop({ checklistAt: undefined }), S), false, "no stamp can't be shown");
  // no exit time known: the end of the exit day in India (15 Dec 23:59:59 = 18:29:59 UTC)
  assert.equal(exitMsOf(prop({ exitTime: "", entryTime: "10:00" }), S), Date.parse("2026-12-15T18:29:59Z"));
  // a late one is still a row (counted in "left out"), never dropped silently
  assert.equal(rowOf(prop({ checklistAt: "2026-12-17T00:00:00.000Z" }), S).onTime, false);
});

test("archived books and your own $ account stay out; your Kite and Offline trades are in", () => {
  const withEx = { accounts: { ...S.accounts, ExnessUSD: { archived: true } } };
  assert.equal(inPool(prop({ platform: "ExnessUSD" }), withEx), false);
  const kite = prop({ platform: "Kite", cur: undefined, market: "MCX Gold Mini", stockName: "Gold Mini", multiplier: 10, entry: "72000", stopLoss: "71900", exitPrice: "72100" });
  assert.equal(rowOf(kite, S).book, "kite");
  assert.equal(rowOf({ ...kite, platform: "Offline" }, S).book, "offline");
});

test("totals: sums only; setups on A+ and A; lines aligned vs not; months by the book", () => {
  // made-up rows: four A+ NSS 4H trades (+2, +1, BE −0.05, −1), one B NSS 4H (−1, SMT missed), one late, one C NSS 1H with no R
  const R = (k) => ({ setup: "NSS 4H", month: "2026-12", onTime: true, grade: "A+", daily: true, smt: true, ...k });
  const rows = [R({ r: 2 }), R({ r: 1 }), R({ r: -0.05, exit: "BE" }), R({ r: -1 }), R({ grade: "B", smt: false, r: -1 }),
    R({ onTime: false, r: 5 }), { setup: "NSS 1H", month: "2027-01", onTime: true, grade: "C" }];
  const t = poolTotals(rows);
  assert.equal(t.trades, 6); assert.equal(t.left, 1);
  assert.deepEqual(t.setups["NSS 4H"], { n: 4, wins: 3, sumR: 1.95, winR: 2.95, lossR: -1 });
  assert.equal(t.setups["NSS 1H"], undefined, "a C trade with no R isn't in the setup's figures");
  assert.deepEqual(t.lines.smt, { yes: { n: 4, sumR: 1.95 }, no: { n: 1, sumR: -1 } });
  assert.deepEqual(t.months, { "2026-12": { n: 5, book: 4 }, "2027-01": { n: 1, book: 0 } });
  // under 20 trades: counts, no ratios
  const f = poolFigures(t);
  const s4 = f.setups.find(x => x.setup === "NSS 4H");
  assert.equal(s4.n, 4); assert.equal(s4.exp, null); assert.equal(s4.winRate, null);
  assert.equal(f.months[0].share, null); assert.equal(f.left, 1);
});

test("figures at 20 trades: expectancy, win rate, average win and loss, a line's edge, the month's share", () => {
  // 20 A+ NSS 1H trades: 12 at +2R (aligned on the order block), 8 at −1R (not aligned): 24 − 8 = 16R over 20
  const rows = [...Array.from({ length: 12 }, () => ({ setup: "NSS 1H", month: "2026-12", onTime: true, grade: "A+", r: 2, ob: true })),
    ...Array.from({ length: 8 }, () => ({ setup: "NSS 1H", month: "2026-12", onTime: true, grade: "A", r: -1, ob: false }))];
  // the line needs 20 each side: 8 more aligned at +1R and 12 more not at −0.5R (graded C, out of the setup's figures)
  rows.push(...Array.from({ length: 8 }, () => ({ setup: "NSS 1H", month: "2026-12", onTime: true, grade: "C", r: 1, ob: true })),
    ...Array.from({ length: 12 }, () => ({ setup: "NSS 1H", month: "2026-12", onTime: true, grade: "C", r: -0.5, ob: false })));
  const f = poolFigures(poolTotals(rows));
  const s = f.setups.find(x => x.setup === "NSS 1H");
  assert.equal(s.n, 20); near(s.exp, 0.8, "expectancy"); near(s.winRate, 0.6, "win rate"); near(s.avgWin, 2, "avg win"); near(s.avgLoss, -1, "avg loss");
  const ob = f.lines[0];
  assert.equal(ob.key, "ob", "the line with an edge comes first");
  // aligned: 12 × 2 + 8 × 1 = 32 over 20 = 1.6; not: 8 × −1 + 12 × −0.5 = −14 over 20 = −0.7; edge 2.3
  near(ob.yes.avg, 1.6, "aligned"); near(ob.no.avg, -0.7, "not aligned"); near(ob.edge, 2.3, "edge");
  assert.equal(f.lines.find(x => x.key === "smt").edge, null, "a line nobody answered has no edge");
  // the month: 40 graded, 20 by the book
  assert.equal(f.months[0].n, 40); near(f.months[0].share, 0.5, "by the book");
  assert.equal(MIN_TRADES, 20);
});

test("rows from a journal: only the pool's, and totals made safe to read", () => {
  const trades = [prop(), prop({ setupTag: "Gene" }), prop({ status: "Open" }), prop({ checklistAt: "2026-12-20T00:00:00Z" })];
  const rows = strategyRowsOf(trades, S);
  assert.equal(rows.length, 2);
  const t = poolTotals(rows);
  assert.equal(t.trades, 1); assert.equal(t.left, 1);
  assert.deepEqual(cleanTotals({ ...t, evil: 1, setups: { ...t.setups, Gene: { n: 9 } }, months: { ...t.months, "<x>": { n: 1 } } }), t);
});
