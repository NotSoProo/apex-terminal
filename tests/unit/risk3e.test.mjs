// The money fixes before the new design (#84 phase 3e): a trade's R (Kite and Offline 1% of the day's base, prop the
// risk planned at entry, 1% of the size or yours with no stop), risk per trade from the day's base, Invest's daily
// record and its equity without counting debited interest twice, the checklist's first-saved time kept earliest across
// devices, the checklist's own grade, and each ₹ book's time-weighted return apart. Every expected figure is worked
// out by hand from made-up data. The clock is fixed at Wednesday 18 Nov 2026, noon in India.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
const NOW = Date.parse("2026-11-18T06:30:00Z");
mock.timers.enable({ apis: ["Date"], now: NOW });
const { capitalModel, dayBaseOf, rUnits, tradeCapital } = await import("../../src/lib/capital.js");
const { bookReturnsOf, riskOf } = await import("../../src/lib/figures.js");
const { viewOf, PERSONAL } = await import("../../src/lib/accounts.js");
const { investmentsOf, investOn, withInvestLog } = await import("../../src/lib/investments.js");
const { mergeData } = await import("../../src/lib/merge.js");
const { checklistGradeOf, gradeOf, withCheck } = await import("../../src/lib/reviewV2.js");
const { netOf, plannedRiskOf, rOf, setRUnit, tradeRUnitOf } = await import("../../src/lib/trades.js");

const near = (a, b, msg, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${msg}: expected ${b}, got ${a}`);
let n = 0;
const kite = (day, pnl, k = {}) => ({ id: `k${++n}`, source: "manual", platform: "Kite", market: "MCX Gold Mini", stockName: "Gold Mini", direction: "Long",
  entry: "72000", exitPrice: "72100", qty: "1", multiplier: 10, pnl, status: "Closed", date: day, exitDate: day, segment: "COM", entryTime: "10:00",
  behaviourFlags: [], combinedCharges: { totalInr: 0 }, ...k });
const prop = (k = {}) => ({ id: `p${++n}`, source: "manual", platform: "FundingPips", cur: "$", market: "EURUSD", stockName: "EURUSD", direction: "Long",
  entry: "1.08", stopLoss: "1.079", exitPrice: "1.0815", qty: "2", multiplier: 100000, pnl: 300, status: "Closed", date: "2026-11-18", exitDate: "2026-11-18", ...k });
const S = (ledger = {}, extra = {}) => ({ totalCapital: 1000000, accounts: { Kite: { startCapital: 1000000 }, Offline: { startCapital: 200000 }, FundingPips: { size: 100000, phase: "funded", program: "fp-2step" } }, ledger, ...extra });

test("a prop trade's R: the risk planned at entry; no stop → 1% of the account, or what you set", () => {
  const s = S();
  setRUnit(rUnits(s, capitalModel([], s)));
  try {
    const t = prop(); // 1.08 → 1.079 on 2 × 100,000 = $200 planned; +$300
    const pr = plannedRiskOf(t);
    assert.equal(pr.from, "stop"); near(pr.amount, 200, "1.08 → 1.079 on 200,000", 1e-6);
    near(rOf(t), 1.5, "$300 on $200 planned", 1e-9);
    near(rOf({ ...t, stopNow: "1.0805" }), 1.5, "trailing the stop later never changes it", 1e-9);
    const noStop = prop({ stopLoss: "" });
    assert.deepEqual(plannedRiskOf(noStop), { amount: 1000, from: "default" }, "no stop: 1% of the $100k account");
    near(rOf(noStop), 0.3, "$300 on $1,000");
    const mine = prop({ stopLoss: "", plannedRisk: 500 });
    assert.deepEqual(plannedRiskOf(mine), { amount: 500, from: "set" }, "a planned risk you set wins");
    near(rOf(mine), 0.6, "$300 on your $500");
    const wrongSide = prop({ stopLoss: "1.081" });
    assert.equal(plannedRiskOf(wrongSide).from, "default", "a stop on the wrong side isn't a risk: 1% stands in");
    assert.equal(plannedRiskOf(kite("2026-11-18", 1000)), null, "Kite has no planned risk: its R is 1% of capital");
  } finally { setRUnit(null); }
});

test("a Kite trade's R stays 1% of capital, measured on the day's base: a deposit that day counts from the next", () => {
  // ₹10L Kite; ₹5L deposited on the 18th; a trade entered that day makes ₹10,000 → 1R is ₹10,000 (1% of ₹10L), so +1R
  const t = kite("2026-11-18", 10000);
  const s = S({ d: { type: "deposit", date: "2026-11-18", amount: 500000, account: "Kite" } });
  const m = capitalModel([t], s);
  assert.equal(tradeCapital(s, m)(t), 1000000, "the day's base, without the day's deposit");
  setRUnit(rUnits(s, m));
  try {
    near(tradeRUnitOf(t), 10000, "1R = 1% of ₹10L");
    near(rOf(t), netOf(t) / 10000, "what it made over ₹10,000");
    const next = kite("2026-11-19", 10000);
    near(tradeRUnitOf(next), (1500000 + netOf(t)) / 100, "the next day the deposit counts");
  } finally { setRUnit(null); }
  // risk per trade from the same base
  const r = riskOf({ settings: { ...s, defaultRiskPct: 1 }, ddScale: 1, viewCapital: m.of("Kite"), capital: m, view: viewOf("personal", "Kite", s), ownUsdView: false, kiteLive: null, pledgedToday: 0 });
  near(r.amount, 10000, "1% of ₹10L at the day's start, not of ₹15L");
  near(dayBaseOf(m.of("Kite"), "2026-11-18"), 1000000, "the day's base");
});

test("Invest's day: recorded once, from the day's first sync that read the holdings", () => {
  const live = { syncedAt: NOW, holdingsAt: NOW, holdings: [{ sym: "TCS", qty: 10, last: 3500, close: 3480 }, { sym: "LT", qty: 39, mtf: 39, mtfAvg: 3640, mtfMargin: 46847, last: 3590, close: 3600 }] };
  const s1 = withInvestLog({}, "2026-11-18", live, []);
  assert.deepEqual(s1.investLog["2026-11-18"].h, { TCS: [10, 3500, 3480], LT: [39, 3590, 3600] });
  assert.equal(s1.investLog["2026-11-18"].loan, 95113, "₹1,41,960 − ₹46,847 on MTF");
  const later = { ...live, holdings: [{ sym: "TCS", qty: 10, last: 3600, close: 3480 }] };
  assert.equal(withInvestLog(s1, "2026-11-18", later, []), s1, "a later sync that day leaves the day's record");
  assert.ok(withInvestLog(s1, "2026-11-19", { ...later, holdingsAt: NOW + 86400e3 }, []).investLog["2026-11-19"], "the next day gets its own");
  assert.equal(withInvestLog({}, "2026-11-18", { syncedAt: NOW }, []).investLog, undefined, "a sync that didn't read the holdings records nothing");
  assert.equal(withInvestLog({}, "2026-11-18", { ...live, holdingsAt: NOW - 86400e3 }, []).investLog, undefined, "yesterday's holdings kept by today's sync: never today's record");
  const v = investOn(s1, "2026-11-18");
  assert.deepEqual([v.value, v.loan, v.yours], [35000 + 140010, 95113, 35000 + 140010 - 95113]);
});

test("Invest equity: value − loan − interest accrued but not yet debited (debited interest left your cash already)", () => {
  const holdings = [{ sym: "LT", qty: 39, mtf: 39, mtfAvg: 3640, mtfMargin: 46847, last: 3590 }];
  // 20 days of interest on ₹95,113 since 29 Oct (0.04% a day)
  const base = { mtfLog: { "2026-10-29": { LT: 95113 } }, mtf: { LT: { since: "2026-10-28" } } };
  const est = investmentsOf({ holdings }, { settings: base });
  assert.ok(est.mtf.paidNow > 0);
  near(est.yours, est.value - 95113 - est.mtf.paidNow, "no statement yet: all of it is still owed", 1e-6);
  // a funds statement through 15 Nov with ₹700 of MTF interest debited: only the estimate since is owed
  const stmt = { ...base, kiteStatementThrough: "2026-11-15", ledger: { c1: { type: "charge", book: "investments", kind: "mtf", date: "2026-11-15", amount: 700, account: "Kite" } } };
  const after = investmentsOf({ holdings }, { settings: stmt });
  assert.equal(after.mtf.paid.actualThrough, "2026-11-15");
  near(after.owed, after.mtf.paid.estimatedSince, "only what's accrued since the statement", 1e-6);
  near(after.yours, after.value - 95113 - after.mtf.paid.estimatedSince, "never the ₹700 again", 1e-6);
});

test("the checklist's first save is stamped once; sync keeps the earliest of two devices'", () => {
  const t = { id: "x", platform: "FundingPips", cur: "$", direction: "Long", status: "Closed", date: "2026-11-18", exitDate: "2026-11-18" };
  const a = withCheck(t, "range", true, Date.parse("2026-11-18T10:00:00Z"));
  assert.deepEqual(a, { checks: { range: true }, checklistAt: "2026-11-18T10:00:00.000Z" });
  const t2 = { ...t, ...a };
  assert.deepEqual(withCheck(t2, "smt", false, Date.parse("2026-11-19T10:00:00Z")), { checks: { range: true, smt: false } }, "a later answer keeps the first time");
  const base = { trades: [t], fills: [], ignored: [], settings: {}, reviews: {} };
  const phone = { ...base, trades: [{ ...t, checks: { range: true }, checklistAt: "2026-11-18T10:00:00.000Z" }] };
  const laptop = { ...base, trades: [{ ...t, checks: { ob: true }, checklistAt: "2026-11-18T22:00:00.000Z" }] };
  assert.equal(mergeData(base, laptop, phone).trades[0].checklistAt, "2026-11-18T10:00:00.000Z");
  assert.equal(mergeData(base, phone, laptop).trades[0].checklistAt, "2026-11-18T10:00:00.000Z", "whichever side merges");
});

test("the checklist's own grade, never one you picked", () => {
  const S2 = { reviewV2From: "2026-11-16" };
  const ALL = { range: true, smt: true, keytime: true, ob: true, closing: true, news: true };
  const t = { id: "g", platform: "Copper", market: "MCX Copper", stockName: "Copper", direction: "Long", status: "Closed", date: "2026-11-18", exitDate: "2026-11-18", dailyBias: "Bullish", checks: { ...ALL, smt: false } };
  assert.equal(checklistGradeOf(t, S2), "B", "one of the seven missed");
  const picked = { ...t, grade: "A+", gradeMine: true };
  assert.equal(gradeOf(picked, S2), "A+", "the grade you picked shows on the trade");
  assert.equal(checklistGradeOf(picked, S2), "B", "the Strategy view counts the checklist's");
  assert.equal(checklistGradeOf({ ...t, date: "2026-11-10", exitDate: "2026-11-10" }, S2), null, "before the new review: none");
});

test("each ₹ book's time-weighted return, apart; one figure until the books have their own capital", () => {
  const trades = [kite("2026-11-17", 10000), kite("2026-11-18", -5000), { ...kite("2026-11-18", 2000), platform: "Offline" }];
  const s = S();
  const m = capitalModel(trades, s);
  const [n1, n2, n3] = trades.map(netOf);
  const books = bookReturnsOf({ trades, settings: s, capital: m, from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(books.map(b => b.id), ["Kite", "Offline"]);
  near(books[0].pct, ((1 + n1 / 1000000) * (1 + n2 / (1000000 + n1)) - 1) * 100, "Kite on its own ₹10L");
  near(books[1].pct, n3 / 200000 * 100, "Offline on its own ₹2L");
  const one = { totalCapital: 1200000 };
  const m1 = capitalModel(trades, one);
  const joint = bookReturnsOf({ trades, settings: one, capital: m1, from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(joint.map(b => [b.id, b.name]), [[PERSONAL, "Your ₹ books"]], "no book has its own capital: one figure");
});

test("review fixes: stops against the typed level, the week with what's open, a stop only on the position, joined orders", async () => {
  const { accountState, srvToday } = await import("../../src/lib/prop.js");
  const { dailyIfStopsHit } = await import("../../src/lib/thesis.js");
  const { accountsOf } = await import("../../src/lib/accounts.js");
  const { weeklyCeilingOf } = await import("../../src/lib/figures.js");
  const { groupTrades } = await import("../../src/lib/groups.js");
  const { fillReview } = await import("../../src/lib/trades.js");
  // FundingPips $100k, open over the reset; the firm's level is $96,900 (a +$2k open profit raised the base): $3,100 of
  // room on the $100k balance. An open long risking $4,000 to its stop would break it, though it's under 5% of $102k
  const s = { accounts: { FundingPips: { size: 100000, phase: "funded", start: "2026-11-01", program: "fp-2step" } }, dayLevel: { FundingPips: { v: 96900, day: srvToday("ny", NOW) } } };
  const acct = accountsOf(s).find(a => a.id === "FundingPips");
  const open = [{ id: "o", platform: "FundingPips", cur: "$", status: "Open", direction: "Long", entry: "2000", stopLoss: "1960", qty: "1", multiplier: 100, date: "2026-11-16", entryTime: "10:00", stockName: "XAUUSD", market: "XAUUSD" }];
  const st = accountState(acct, open, [], s, NOW);
  assert.equal(st.roomToday, 3100);
  const d = dailyIfStopsHit(open, st);
  assert.equal(d.of, 3100, "against what the firm's line leaves, not 5% of the higher base");
  assert.ok(d.share > 1, "every stop hitting breaks it");
  const s2 = { ...s, dayLevel: {} };
  const unk = dailyIfStopsHit(open, accountState(acct, open, [], s2, NOW));
  assert.deepEqual([unk.unknown, unk.share, unk.of], [true, null, null], "the line not known yet: unknown, not judged on the balance");
  // the week with what's open: closed −6,000, open +4,000 on a ₹10,000 limit (2% of ₹5L) → still ₹4,000 of room
  const tr = (day, pnl) => ({ id: `w${day}${pnl}`, source: "manual", platform: "Kite", market: "MCX Gold Mini", stockName: "Gold Mini", direction: "Long", entry: "72000", exitPrice: "72100", qty: "1", multiplier: 10, pnl, status: "Closed", date: day, exitDate: day, segment: "COM", combinedCharges: { totalInr: 0 } });
  const trades = [tr("2026-11-17", -6000)], sw = { totalCapital: 500000, weeklyCeilingPct: 2, accounts: { Kite: { startCapital: 500000 }, Offline: { startCapital: 0 } } };
  const w = weeklyCeilingOf({ trades, settings: sw, capital: capitalModel(trades, sw), kiteLive: { syncedAt: NOW, positions: [{ sym: "CRUDEOIL", product: "NRML", pnl: 4000 }] } });
  assert.equal(w.roomIf, 4000, "the open +4,000 adds nothing");
  // MT5: a stop only on the position (none on the opening order) may have moved after the entry: 1% counts until you set one
  setRUnit(rUnits(s, capitalModel([], s)));
  try {
    const t = { id: "m", platform: "FundingPips", cur: "$", status: "Closed", direction: "Long", entry: "2000", stopLoss: "1998", exitPrice: "2010", qty: "1", multiplier: 100, pnl: 1000, imp: { sl: "1998", tp: "", slFrom: "position" } };
    assert.deepEqual(plannedRiskOf(t), { amount: 1000, from: "unsure" }, "not $200 from a stop that was likely trailed");
    assert.equal(plannedRiskOf({ ...t, stopLoss: "1990" }).from, "stop", "a stop you set is yours");
  } finally { setRUnit(null); }
  // joined orders: the earliest checklist time; no one order's planned risk for the whole trade
  const o = (id, at, pr) => ({ id, platform: "FundingPips", cur: "$", status: "Closed", direction: "Long", stockName: "EURUSD", market: "EURUSD", entry: "1.08", exitPrice: "1.081", qty: "1", date: "2026-11-18", exitDate: "2026-11-18", entryTime: "10:00", ...(at ? { checklistAt: at } : {}), ...(pr ? { plannedRisk: pr } : {}) });
  const g = groupTrades([o("a", "2026-11-18T12:00:00.000Z", 300), o("b", "2026-11-18T09:00:00.000Z")], ["a", "b"]);
  const primary = g.find(t => t.groupPrimary);
  assert.deepEqual([primary.checklistAt, primary.plannedRisk], ["2026-11-18T09:00:00.000Z", undefined]);
  const f = fillReview(o("x", "2026-11-18T12:00:00.000Z"), [o("y", "2026-11-18T08:00:00.000Z", 300)]);
  assert.deepEqual([f.checklistAt, f.plannedRisk], ["2026-11-18T08:00:00.000Z", undefined]);
});

test("Invest's day merges whole: a day both devices recorded is one sync's, never mixed", () => {
  const base = { trades: [], fills: [], ignored: [], reviews: {}, settings: { investLog: {} } };
  const a = { ...base, settings: { investLog: { "2026-11-18": { h: { TCS: [10, 3500, 3480] }, loan: 0, int: 0 } } } };
  const b = { ...base, settings: { investLog: { "2026-11-18": { h: { TCS: [10, 3510, 3480], LT: [39, 3590, 3600] }, loan: 95113, int: 120 } } } };
  const m = mergeData(base, a, b).settings.investLog["2026-11-18"];
  assert.deepEqual(m, b.settings.investLog["2026-11-18"]);
});
