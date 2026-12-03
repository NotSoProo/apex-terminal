// Accounts, the capital ledger, prop money, trade plans and exact Kite charges (src/lib, no browser).
import assert from "node:assert/strict";
import { test } from "node:test";
import { accountFees, accountsOf, activeAccounts, hiddenAccountIds, viewChoices, viewOf, PERSONAL, PROP } from "../../src/lib/accounts.js";
import { capitalModel, ledgerOf, propMoney, tradeCapital, accountCapital } from "../../src/lib/capital.js";
import { calcCharges } from "../../src/lib/charges.js";
import { buildKitePositions, carryFills, rebuildKite } from "../../src/lib/kite.js";
import { mergeData } from "../../src/lib/merge.js";
import { amt, fmtAbs } from "../../src/lib/money.js";
import { autoLinkPlans, cancelPlan, editPlan, istStamp, linkPlan, newPlan, planFits, planMatches, plannedBefore, planVsActual, reopenPlan, symbolKey, unlinkPlan } from "../../src/lib/plans.js";
import { chartOf, isUsd, netOf, riskPctOf } from "../../src/lib/trades.js";
import { today, addDays } from "../../src/lib/dates.js";

const near = (a, b, tol = 0.01, msg = "") => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a}`);
const T = (id, o) => ({ id, source: "manual", platform: "Kite", direction: "Long", status: "Closed", qty: "1", multiplier: 1, segment: "COM", market: "MCX Gold Mini", stockName: "Gold Mini", ...o });
const IST = (stamp) => Date.parse(stamp + ":00+05:30"); // "2026-10-13T10:00" in India → ms

test("accounts: the built-in ones, old prop sizes carried over, Kite can't be renamed or archived", () => {
  const s = { propSizes: { FundingPips: 100000, FundedNext: 50000 }, accounts: { Kite: { name: "Zerodha", archived: true }, a_x: { name: "Tradeify", kind: "prop", size: 50000, split: 90, phase: "challenge", order: 10 } } };
  const list = accountsOf(s);
  assert.deepEqual(list.map(a => a.id), ["Kite", "Offline", "ExnessUSD", "FundingPips", "FundedNext", "a_x", "Exness"]);
  const by = Object.fromEntries(list.map(a => [a.id, a]));
  assert.equal(by.Kite.name, "Kite"); assert.equal(by.Kite.archived, false);
  assert.equal(by.FundingPips.size, 100000); assert.equal(by.FundingPips.split, 80); assert.equal(by.FundingPips.cur, "$");
  assert.equal(by.a_x.cur, "$"); assert.equal(by.a_x.split, 90); assert.equal(by.a_x.phase, "p1", "the old \"challenge\" phase reads as Phase 1");
  assert.equal(by.FundingPips.firm, "FundingPips"); assert.equal(by.FundingPips.program, "fp-2step"); assert.equal(by.a_x.program, "custom");
  assert.ok(!activeAccounts(s).some(a => a.id === "Exness"), "the old Exness account is archived");
  assert.equal(by.Exness.name, "Exness (old)");
  assert.deepEqual([by.ExnessUSD.name, by.ExnessUSD.cur, by.ExnessUSD.world, by.ExnessUSD.risk, by.ExnessUSD.tz], ["Exness", "$", "personal", 1, "0"], "Exness: your own $, in Personal, 1% a trade, MT5 on GMT");
  assert.equal(accountsOf(s), accountsOf(s), "remembered per settings object");
});

test("views: two worlds — Personal is every ₹ trade, Prop every prop trade; archived accounts only while looked at", () => {
  const s = { accounts: { a_p: { name: "Tradeify", kind: "prop" }, a_g: { name: "Groww", kind: "broker" } } };
  const trades = [T("k", {}), T("o", { platform: "Offline" }), T("g", { platform: "a_g" }), T("f", { platform: "FundingPips" }), T("t", { platform: "a_p", cur: "$" }), T("e", { platform: "Exness" }), T("x", { platform: "ExnessUSD", cur: "$" })];
  const pick = (v, w) => trades.filter(viewOf(s, v, w).has).map(t => t.id);
  assert.deepEqual(pick(PERSONAL, "personal"), ["k", "o", "g"], "Exness ($, yours) stays out of the ₹ overview");
  assert.deepEqual(pick("ExnessUSD", "personal"), ["x"], "…and has its own view in Personal");
  assert.equal(viewOf(s, "ExnessUSD", "personal").cur, "$");
  assert.deepEqual(pick(PROP, "prop"), ["f", "t"]);
  assert.deepEqual(pick("a_g", "personal"), ["g"]);
  assert.deepEqual(pick("Exness", "prop"), ["e"], "the old $ broker account lives in the Prop world");
  assert.equal(viewOf(s, "nope", "personal").id, PERSONAL, "unknown view falls back to the world's overview");
  assert.equal(viewOf(s, "a_g", "prop").id, PROP, "an account from the other world falls back too");
  assert.equal(viewOf(s, PROP, "prop").cur, "$");
  assert.deepEqual(viewChoices(s, "personal").map(v => v.id), ["All", "Kite", "a_g"], "#84: Offline lives under More and Exness is archived as a book");
  assert.deepEqual(viewChoices(s, "personal", "Offline").map(v => v.id), ["All", "Kite", "Offline", "a_g"], "Offline's chip while you're on it");
  const on = { accounts: { ...s.accounts, ExnessUSD: { archived: false } } };
  assert.deepEqual(viewChoices(on, "personal").map(v => v.id), ["All", "Kite", "ExnessUSD", "a_g"], "Exness restored: its chip is back");
  assert.deepEqual(viewChoices(s, "prop").map(v => v.id), ["Prop", "FundingPips", "FundedNext", "a_p"]);
  assert.ok(viewChoices(s, "prop", "Exness").some(v => v.id === "Exness"), "an archived account has a chip while it's open");
  assert.ok(!viewChoices(s, "prop", null).some(v => v.id === "Exness"), "archived: no chip unless it's the one you're looking at");
  assert.ok(isUsd(trades[4]) && !isUsd(trades[2]), "currency follows the account");
});

test("Exness as a book (#84): archived by default, its trades hidden from every view; restoring it brings them back", () => {
  assert.deepEqual(hiddenAccountIds({}), ["ExnessUSD", "Exness"], "archived out of the box: both Exness accounts' trades are hidden");
  assert.ok(accountsOf({}).find(a => a.id === "ExnessUSD").archived);
  assert.ok(!activeAccounts({}).some(a => a.id === "ExnessUSD"), "not offered when adding a trade");
  assert.deepEqual(hiddenAccountIds({ accounts: { ExnessUSD: { archived: false } } }), [], "restored: nothing hidden");
  assert.deepEqual(hiddenAccountIds({ accounts: { ExnessUSD: { startCapital: 500 } } }), ["ExnessUSD", "Exness"], "its other settings don't turn it back on");
  assert.ok(!hiddenAccountIds({}).includes("Offline") && !hiddenAccountIds({}).includes("Kite"), "never anything but Exness");
});

test("firm views: a firm's accounts together; its chip only while you look at it, as \"All <firm>\"", () => {
  const s = { accounts: {
    FundingPips: { name: "FP 100K", kind: "prop", firm: "FundingPips", size: 100000, status: "passed", archived: true, order: 2 },
    a_p2: { name: "FP 100K P2", kind: "prop", firm: "FundingPips", size: 100000, phase: "p2", order: 10 },
    a_c: { name: "Tradeify", kind: "prop", firm: "", order: 11 },
  } };
  const trades = [T("p1", { platform: "FundingPips", cur: "$" }), T("p2", { platform: "a_p2", cur: "$" }), T("fn", { platform: "FundedNext", cur: "$" })];
  assert.deepEqual(viewChoices(s, "prop", null).map(v => v.id), ["Prop", "FundedNext", "a_p2", "a_c"], "active accounts only: no firm chips, no passed phase");
  const open = viewChoices(s, "prop", "firm:FundingPips");
  assert.deepEqual(open.map(v => v.id), ["Prop", "firm:FundingPips", "FundedNext", "a_p2", "a_c"], "the firm's chip while it's open (from the sidebar)");
  assert.equal(open[1].label, "All FundingPips", "never the same label as an account named after the firm");
  const fp = viewOf(s, "firm:FundingPips", "prop");
  assert.equal(fp.label, "FundingPips"); assert.equal(fp.firm, "FundingPips");
  assert.deepEqual(fp.accounts.map(a => a.id), ["FundingPips", "a_p2"]);
  assert.deepEqual(trades.filter(fp.has).map(t => t.id), ["p1", "p2"], "both phases' trades, not the other firm's");
  assert.equal(viewOf(s, "firm:FundingPips", "personal").id, PERSONAL, "a firm is a Prop view");
  assert.equal(viewOf(s, "firm:Nobody", "prop").id, PROP, "an unknown firm falls back to all prop");
  assert.equal(viewOf(s, "firm:Other", "prop").label, "Other firms");
});

test("capital: starting capital + deposits − withdrawals + net P&L, as it stood on each day", () => {
  const d0 = "2026-01-05", d1 = "2026-02-02", d2 = "2026-03-02";
  const s = { totalCapital: 1_000_000, ledger: {
    a: { type: "deposit", date: d1, amount: 200_000, account: "Kite" },
    b: { type: "withdrawal", date: d2, amount: 50_000, account: "Kite" },
    c: { type: "payout", date: d1, amount: 40_000, account: "FundingPips" }, // prop money isn't personal capital
    bad: { type: "deposit", date: "someday", amount: 5 },
  } };
  const trades = [
    T("w", { pnl: 30_000, date: d0, exitDate: d0, exitPrice: "1", entry: "1", segment: "" , market: "x" }),
    T("l", { pnl: -10_000, date: d1, exitDate: d1, exitPrice: "1", entry: "1", segment: "", market: "x" }),
    T("p", { platform: "FundingPips", pnl: 999, date: d1, exitDate: d1 }),
  ];
  // flat P&L without charges for the arithmetic: use a ₹ trade with no prices (charges 0)
  const m = capitalModel(trades.map(t => ({ ...t, entry: "", exitPrice: "" })), s);
  assert.equal(ledgerOf(s).length, 3, "malformed entries are left out");
  assert.equal(m.on(d0), 1_000_000, "before any P&L");
  assert.equal(m.on(addDays(d0, 1)), 1_030_000, "the day after a win");
  assert.equal(m.on(d1), 1_230_000, "a deposit counts from its own day");
  assert.equal(m.on(addDays(d1, 1)), 1_220_000);
  assert.equal(m.on(d2), 1_170_000);
  assert.equal(m.now(), 1_170_000);
  // Modified Dietz: Feb 2026 (28 days), +2L arriving on the 2nd stays 27 of 28 days
  near(m.periodBase("2026-02-01", "2026-02-28"), 1_030_000 + 200_000 * 27 / 28, 0.01, "February's base");
  // all time up to the end of March: from the first day (5 Jan, 86 days), the deposit stays 58 days, the withdrawal 30
  near(m.periodBase("0000", "2026-03-31"), 1_000_000 + 200_000 * 58 / 86 - 50_000 * 30 / 86, 0.01, "all-time base");
});

test("risk %: of capital on the trade's day for ₹ trades, of the account size for prop trades", () => {
  const s = { totalCapital: 1_000_000, accounts: { FundingPips: { size: 100_000 } }, ledger: { a: { type: "deposit", date: "2026-02-01", amount: 1_000_000 } } };
  const m = capitalModel([], s);
  const capOf = tradeCapital(s, m);
  near(riskPctOf(T("a", { entry: "100", stopLoss: "99", qty: "10000", date: "2026-01-10" }), capOf), 1);
  near(riskPctOf(T("b", { entry: "100", stopLoss: "99", qty: "10000", date: "2026-02-10" }), capOf), 0.5, 0.001, "after the deposit");
  near(riskPctOf(T("c", { platform: "FundingPips", entry: "2650", stopLoss: "2645", qty: "1", multiplier: 100 }), capOf), 0.5);
  assert.deepEqual(accountCapital(s, m, "FundingPips"), { cap: 100_000, dayStart: 100_000, cur: "$" });
  assert.equal(accountCapital(s, m, "Offline").cur, "₹");
});

test("prop money: payouts and fees in rupees; unpaid profit and your split only on funded accounts", () => {
  const s = { accounts: { FundingPips: { size: 100_000, split: 80, phase: "funded" }, FundedNext: { size: 50_000, phase: "challenge" } }, ledger: {
    f1: { type: "fee", date: "2026-03-01", amount: 9_000, account: "FundedNext" },
    p1: { type: "payout", date: "2026-04-10", amount: 160_000, usd: 2_000, account: "FundingPips" },
    d1: { type: "deposit", date: "2026-04-10", amount: 5, account: "Kite" },
  } };
  const trades = [T("a", { platform: "FundingPips", pnl: 3_000 }), T("b", { platform: "FundingPips", pnl: -500 }), T("c", { platform: "FundedNext", pnl: 1_000 })];
  const pm = propMoney(s, trades);
  assert.equal(pm.payouts, 160_000); assert.equal(pm.fees, 9_000); assert.equal(pm.net, 151_000);
  const fp = pm.accounts.find(a => a.id === "FundingPips"), fn = pm.accounts.find(a => a.id === "FundedNext");
  assert.equal(fp.pnl, 2_500); assert.equal(fp.withdrawn, 2_000); assert.equal(fp.unpaid, 500); assert.equal(fp.share, 400);
  assert.equal(fn.unpaid, 0, "a challenge pays nothing out");
  assert.equal(propMoney(s, trades, { from: "2026-04-01", to: "2026-04-30" }).fees, 0, "dates pick the period");
  assert.equal(propMoney(s, trades, { ids: ["FundedNext"] }).payouts, 0);
  assert.equal(netOf(trades[0]), 3_000, "prop P&L stays in dollars, no charges");
});

test("money: dollars in K and M; amounts in the view's own currency", () => {
  assert.equal(fmtAbs(1500, "$"), "$1.5K"); assert.equal(fmtAbs(1_250_000, "$"), "$1.25M"); assert.equal(fmtAbs(42.5, "$"), "$42.50");
  assert.equal(fmtAbs(150000, "₹"), "₹1.50L");
  // R is your unit, 1% of the capital behind what's shown: $2K on a $100K account is 2R
  const d = { mode: "R", cur: "$", cap: 100_000 };
  assert.equal(amt(2_000, d, { signed: true }), "+2.00R");
  assert.equal(amt(-25_000, { mode: "R", cur: "₹", cap: 1_000_000 }), "−2.50R");
  assert.equal(amt(2_000, { mode: "pct", cur: "$", cap: 100_000 }, { signed: true }), "+2.00R", "the old % mode reads as R");
  assert.equal(amt(2_000, { mode: "numbers", cur: "$" }, { signed: true }), "+$2.0K");
});

test("chart links: https only, and TradingView snapshots show their picture", () => {
  assert.deepEqual(chartOf("https://www.tradingview.com/x/AbC12345/"), { href: "https://www.tradingview.com/x/AbC12345/", img: "https://s3.tradingview.com/snapshots/a/AbC12345.png" });
  assert.equal(chartOf("https://example.com/chart.png").img, null);
  assert.equal(chartOf("javascript:alert(1)"), null);
  assert.equal(chartOf("http://www.tradingview.com/x/AbC12345/"), null);
  assert.equal(chartOf("https://x.com/a\" onerror=1"), null);
});

// ── plans ──
const plan = (o = {}, at = IST("2026-10-13T10:00")) => newPlan({ platform: "Kite", market: "MCX Gold Mini", stockName: "MCX Gold Mini", multiplier: 10, direction: "Long", entry: "72000", stopLoss: "71800", target: "72800", qty: "2", confidence: 4, ...o }, at);
const kite = (id, o) => T(id, { source: "kite_import", market: "GOLDM26DECFUT", stockName: "GOLDM26DECFUT", multiplier: 1, qty: "20", entry: "72010", exitPrice: "72500", date: "2026-10-13", exitDate: "2026-10-13", entryTime: "10:20", pnl: 9800, ...o });

test("plans: every change is kept with its time; no change, no new record", () => {
  const p = plan();
  assert.equal(p.status, "Planned"); assert.equal(p.history.length, 1); assert.equal(p.confidence, 4); assert.equal(p.date, "2026-10-13");
  assert.equal(editPlan(p, { entry: "72000" }, IST("2026-10-13T10:05")), p, "same numbers → same plan");
  const e = editPlan(p, { stopLoss: "71850", confidence: "9" }, IST("2026-10-13T10:05"));
  assert.equal(e.history.length, 2); assert.equal(e.history[1].stopLoss, "71850"); assert.equal(e.confidence, "", "confidence outside 1–5 is dropped");
  const c = cancelPlan(e, "Hesitated", IST("2026-10-13T15:00"));
  assert.equal(c.status, "Cancelled"); assert.equal(c.cancelReason, "Hesitated");
  const r = reopenPlan(c);
  assert.equal(r.status, "Planned"); assert.ok(!("cancelReason" in r));
});

test("plans: matching a plan to Kite's contract names", () => {
  assert.deepEqual(symbolKey("NIFTY26OCT24000CE"), { root: "NIFTY", strike: 24000, side: "CE" });
  assert.deepEqual(symbolKey("NIFTY2660923900PE"), { root: "NIFTY", strike: 23900, side: "PE" });
  assert.deepEqual(symbolKey("GOLDM26DECFUT"), { root: "GOLDM" });
  const opt = plan({ market: "Nifty 24000 CE", stockName: "Nifty 24000 CE", isOption: true });
  assert.ok(planMatches(opt, kite("o", { stockName: "NIFTY26OCT24000CE" })));
  assert.ok(!planMatches(opt, kite("o", { stockName: "NIFTY26OCT24100CE" })), "another strike");
  assert.ok(!planMatches(opt, kite("o", { stockName: "NIFTY26OCT24000PE" })), "a put");
  assert.ok(planMatches(plan({ market: "Stock Futures", stockName: "Dixon" }), kite("d", { stockName: "DIXON26OCTFUT" })));
  assert.ok(planMatches(plan({ market: "Stocks", stockName: "Tata Motors" }), kite("t", { stockName: "TATAMOTORS" })));
  assert.ok(!planMatches(plan(), kite("s", { direction: "Short" })), "direction must agree");
  assert.ok(!planMatches(plan(), kite("x", { stockName: "SILVERM26DECFUT" })));
  assert.ok(planFits(plan({ platform: "Offline" }), T("m", { platform: "Offline" })), "a manual trade on the same instrument");
});

test("plans: a Kite position links itself to its plan, once, only when it's clear", () => {
  const p = plan();
  const k = kite("k1", {});
  let out = autoLinkPlans([p, k]);
  const lp = out.find(x => x.id === p.id), lk = out.find(x => x.id === "k1");
  assert.equal(lp.status, "Filled"); assert.equal(lp.tradeId, "k1"); assert.equal(lp.filledAt, "2026-10-13T10:20");
  assert.equal(lk.planId, p.id); assert.equal(lk.stopLoss, "71800", "the plan's stop fills an empty one"); assert.equal(lk.target, "72800");
  assert.equal(autoLinkPlans(out), out, "nothing more to do");
  assert.deepEqual(autoLinkPlans([p, k]), out, "the same result on any device");
  // entered before the plan was made → not linked
  const early = kite("k0", { entryTime: "09:30" });
  assert.equal(autoLinkPlans([p, early]).find(x => x.id === "k0").planId, undefined);
  // two plans for one position → left for you to pick
  const p2 = plan({}, IST("2026-10-13T10:01"));
  const amb = autoLinkPlans([p, p2, k]);
  assert.ok(!amb.find(x => x.id === "k1").planId);
  // unlinked by hand → never linked again automatically
  const un = unlinkPlan(out, "k1");
  assert.equal(un.find(x => x.id === p.id).status, "Planned"); assert.equal(un.find(x => x.id === "k1").noPlan, true);
  assert.equal(autoLinkPlans(un), un);
  // a partly closed position: the closed part carries the plan
  const closedPart = kite("kp", {}), openPart = kite("kp_open", { status: "Open", exitPrice: "", exitDate: "" });
  assert.equal(autoLinkPlans([p, openPart, closedPart]).find(x => x.id === "kp").planId, p.id);
  // linking by hand keeps a stop the trade already has
  const own = linkPlan([p, kite("k2", { stopLoss: "71900" })], p.id, "k2").find(x => x.id === "k2");
  assert.equal(own.stopLoss, "71900");
});

test("plans: what the trade did against the plan", () => {
  const p = editPlan(plan(), { target: "72900" }, IST("2026-10-13T11:00")); // after the entry at 10:20
  const t = { ...kite("k1", { stopLoss: "71700", exitPrice: "72500" }), planId: p.id };
  const v = planVsActual(p, t);
  assert.equal(v.before, true);
  assert.equal(v.plan.target, "72800", "plan numbers as they stood at the entry");
  assert.equal(v.editsAfterEntry, 1);
  near(v.slip, 10); near(v.slipMoney, 200, 0.01, "10 points worse on 20 units");
  assert.equal(v.slMove, "wider");
  assert.equal(v.exit, "early"); near(v.leftBeforeTarget, 6000, 0.01, "300 points short of target on 20 units");
  near(v.riskPlanned, 4000); near(v.riskTaken, 4200); near(v.size, 1);
  assert.equal(planVsActual(p, { ...t, exitPrice: "72810" }).exit, "target");
  assert.equal(planVsActual(p, { ...t, exitPrice: "71795" }).exit, "stop");
  const past = planVsActual(p, { ...t, exitPrice: "71500", pnl: -10000 });
  assert.equal(past.exit, "past stop"); near(past.pastStopCost, 6000);
  assert.equal(plannedBefore(p, { ...t, entryTime: "09:00" }), false);
  assert.equal(plannedBefore(p, { ...t, entryTime: "00:00" }), null, "same day, time unknown");
  assert.equal(istStamp(IST("2026-10-13T10:20")), "2026-10-13T10:20");
});

// ── exact charges ──
const fill = (o) => ({ source: "kite", sym: "GOLDM26DECFUT", exchange: "MCX", segment: "COM", date: "2026-10-13", time: "10:00", ts: "2026-10-13T10:00:00", ...o });
const OC = (total) => ({ total, brokerage: 20, stt: total - 40, exchange: 10, sebi: 0.1, gst: 5.4, stamp: 4.5 });
test("exact charges: shared over the positions each order built, by quantity", () => {
  const fills = [
    fill({ key: "b1", orderId: "B", side: "buy", qty: 20, price: 72000, oc: OC(100) }),
    fill({ key: "s1", orderId: "S", side: "sell", qty: 10, price: 72500, ts: "2026-10-13T11:00:00", time: "11:00", oc: OC(60) }),
  ];
  const [closed, open] = buildKitePositions(fills);
  assert.equal(closed.status, "Closed"); assert.equal(open.status, "Open");
  near(closed.exactCharges.total, 50 + 60, 0.001, "half the buy order + the whole sell order");
  assert.equal(open.exactCharges, undefined, "open positions have no charges yet");
  const c = calcCharges(closed);
  assert.equal(c.exact, true); near(c.totalInr, 110);
  // one fill of an order without exact charges → the whole position is estimated
  const mixed = buildKitePositions([...fills.slice(0, 1), fill({ key: "s1", orderId: "S", side: "sell", qty: 10, price: 72500, ts: "2026-10-13T11:00:00", oc: OC(60) }), fill({ key: "s2", orderId: "S", side: "sell", qty: 10, price: 72500, ts: "2026-10-13T11:00:01" })]);
  assert.equal(mixed.length, 1);
  assert.equal(mixed[0].exactCharges, undefined);
  assert.ok(!calcCharges(mixed[0]).exact);
});

// ── sync ──
test("merge: accounts and ledger entries combine one by one; a deleted entry stays deleted", () => {
  const base = { trades: [], fills: [], ignored: [], reviews: {}, settings: { ledger: { a: { type: "deposit", date: "2026-01-01", amount: 1 }, b: { type: "fee", date: "2026-01-02", amount: 2, account: "FundingPips" } }, accounts: { FundingPips: { size: 1 } } } };
  const local = { ...base, settings: { ledger: { a: base.settings.ledger.a, c: { type: "deposit", date: "2026-01-03", amount: 3 } }, accounts: { FundingPips: { size: 1, split: 90 } } } };
  const remote = { ...base, settings: { ledger: { ...base.settings.ledger, d: { type: "payout", date: "2026-01-04", amount: 4, account: "FundingPips" } }, accounts: { FundingPips: { size: 2 }, a_n: { name: "New", kind: "prop" } } } };
  const m = mergeData(base, local, remote).settings;
  assert.deepEqual(Object.keys(m.ledger).sort(), ["a", "c", "d"], "b deleted here, d added there, c added here");
  assert.deepEqual(m.accounts.FundingPips, { size: 2, split: 90 });
  assert.equal(m.accounts.a_n.name, "New");
});

test("plans: a split or flipped Kite position keeps one link, in the plan's direction", () => {
  const p = { ...plan(), status: "Filled" };
  const closedPart = { ...kite("kp", {}), planId: p.id }, openPart = { ...kite("kp_open", { status: "Open", exitPrice: "", exitDate: "" }), planId: p.id };
  const flipped = { ...kite("ks", { direction: "Short", entryTime: "11:00" }), planId: p.id };
  const out = autoLinkPlans([p, openPart, closedPart, flipped]);
  assert.deepEqual(out.filter(t => t.planId).map(t => t.id), ["kp"]);
  assert.equal(autoLinkPlans(out), out, "tidy once, then nothing to do");
});

test("risk limits: your % per trade plus your add % for each add; prop accounts keep their own", async () => {
  const { riskLimits } = await import("../../src/lib/capital.js");
  const s = { defaultRiskPct: 2.5, maxRiskPct: 3, accounts: { FundingPips: { size: 100000, risk: 0.5 } } };
  const lim = riskLimits(s);
  assert.deepEqual(lim(T("a", {})), { def: 2.5, max: 3, adds: 0 });
  const legs = (n) => Array.from({ length: n }, () => ({ qty: 1, price: 1 }));
  assert.deepEqual(lim(T("b", { entryLegs: legs(2) })), { def: 5, max: 5.5, adds: 1 }, "one add: another 2.5%");
  assert.equal(riskLimits({ ...s, addRiskPct: 1 })(T("c", { entryLegs: legs(3) })).def, 4.5, "two adds at 1% each");
  assert.equal(lim(T("b2", { entryLegs: legs(2) })), lim(T("b3", { entryLegs: legs(2) })), "same case, same object (rows don't redraw)");
  assert.equal(lim(T("p", { platform: "FundingPips", cur: "$", entryLegs: legs(3) })).def, 0.5, "prop: the account's own risk, adds ignored");
  assert.equal(riskLimits({ defaultRiskPct: 2.5 })(T("q", { platform: "FundedNext", cur: "$" })).def, 1, "your personal 2.5% never reaches a prop account");
});

test("a position carried in from before your history: a sale closes the long instead of opening a short", () => {
  const sell = { key: "kite:MCX:5001", source: "kite", sym: "GOLDM26NOVFUT", side: "sell", qty: 50, price: 146447, date: "2026-10-14", time: "18:05", ts: "2026-10-14T18:05:10", orderId: "O5", exchange: "MCX", segment: "COM" };
  const carried = carryFills([{ sym: "GOLDM26NOVFUT", exchange: "MCX", segment: "COM", side: "buy", qty: 50, price: 146000, from: "traded" }], "2026-10-14");
  assert.equal(carried[0].key, "carry:MCX:GOLDM26NOVFUT:2026-10-14"); assert.equal(carried[0].source, "kite_carry");
  // the sale alone: a short nobody took
  const alone = rebuildKite([], [sell], [], {}).filter(t => t.source === "kite_import");
  assert.equal(alone[0].direction, "Short"); assert.equal(alone[0].status, "Open");
  // with what Kite said was carried in: a closed long at Kite's price for it
  const fixed = rebuildKite([], [sell, ...carried], [], {}).filter(t => t.source === "kite_import");
  assert.equal(fixed.length, 1);
  const g = fixed[0];
  assert.equal(g.direction, "Long"); assert.equal(g.status, "Closed"); assert.equal(+g.entry, 146000); assert.equal(+g.exitPrice, 146447);
  assert.equal(g.pnl, 22350); assert.equal(g.carriedIn, true); assert.equal(g.entryTime, ""); assert.equal(g.entryLegs[0].carried, true);
  // the tradebook brings the real buy: the stand-in entry goes, grades stay
  const graded = rebuildKite([], [sell, ...carried], [], {}).map(t => t.source === "kite_import" ? { ...t, grade: "A" } : t);
  const buy = { ...sell, key: "kite:MCX:4001", side: "buy", price: 145900, date: "2026-10-10", time: "11:00", ts: "2026-10-10T11:00:00", orderId: "O4" };
  const real = rebuildKite(graded, [buy, sell, ...carried], [], {}).filter(t => t.source === "kite_import");
  assert.equal(real.length, 1); assert.equal(+real[0].entry, 145900); assert.equal(real[0].carriedIn, undefined); assert.equal(real[0].grade, "A"); assert.equal(real[0].date, "2026-10-10");
  // still open across several syncs: one stand-in entry, not one per day
  const open = carryFills([{ sym: "CRUDEOIL26NOVFUT", exchange: "MCX", side: "buy", qty: 1000, price: 8709 }], "2026-10-13")
    .concat(carryFills([{ sym: "CRUDEOIL26NOVFUT", exchange: "MCX", side: "buy", qty: 1000, price: 8709 }], "2026-10-14"));
  const held = rebuildKite([], open, [], {}).filter(t => t.source === "kite_import");
  assert.equal(held.length, 1); assert.equal(held[0].status, "Open"); assert.equal(held[0].direction, "Long"); assert.equal(+held[0].qty, 1000); assert.equal(held[0].date, "2026-10-13");
  // a deleted one stays out
  assert.equal(rebuildKite([], [sell, ...carried], [carried[0].key, sell.key], {}).filter(t => t.source === "kite_import").length, 0);
});

test("Offline: a flat commission per lot (₹5,000 by default) in place of Zerodha's charges", async () => {
  const { chargesOf, chargesInr, lotsOf, netOf, setAccountFees } = await import("../../src/lib/trades.js");
  assert.deepEqual(accountFees({}), { Offline: { perLot: 5000, per: "trade" } }, "Offline: ₹5,000 a lot, once a trade; Kite keeps Zerodha's");
  assert.deepEqual(accountFees({ accounts: { Offline: { lotFee: "" } } }), {}, "emptied: back to the rate card");
  assert.deepEqual(accountFees({ accounts: { Offline: { lotFeePer: "side" }, Kite: { lotFee: 100 }, a_g: { name: "Groww", kind: "broker", lotFee: 50 } } }),
    { Offline: { perLot: 5000, per: "side" }, a_g: { perLot: 50, per: "trade" } }, "never on Kite; any other ₹ broker can have one");
  const gold = { id: "g", platform: "Offline", market: "MCX Gold Mini", direction: "Long", entry: "72000", exitPrice: "72300", qty: "2", multiplier: 10, pnl: 6000, status: "Closed", date: "2026-10-15", exitDate: "2026-10-15", segment: "COM" };
  const units = { ...gold, id: "u", market: "MCX Copper", qty: "2500", multiplier: 1, pnl: 25000 };
  const kite = { ...gold, id: "k", platform: "Kite" };
  assert.equal(lotsOf(gold), 2, "lots as entered"); assert.equal(lotsOf(units), 1, "units over the contract: 2,500 kg of copper is a lot");
  setAccountFees(accountFees({}));
  assert.equal(chargesInr(gold), 10000); assert.equal(chargesOf(gold).flat, true); assert.equal(chargesOf(gold).stt, 0, "no taxes on top");
  assert.equal(netOf(gold), -4000); assert.equal(chargesInr(units), 5000);
  assert.ok(chargesInr(kite) > 0 && chargesInr(kite) < 1000 && !chargesOf(kite).flat, "Kite still on Zerodha's rate card");
  // on each side: double for a round trip, one side while open
  assert.equal(setAccountFees(accountFees({ accounts: { Offline: { lotFeePer: "side" } } })), true);
  assert.equal(chargesInr(gold), 20000, "a change forgets remembered charges");
  assert.equal(chargesInr({ ...gold, status: "Open", exitPrice: "" }), 10000);
  assert.equal(setAccountFees(accountFees({ accounts: { Offline: { lotFeePer: "side" } } })), false, "unchanged: nothing forgotten");
  setAccountFees({});
});

test("Kite and Offline each with its own capital: the total is their sum", async () => {
  const { capitalModel, capitalSplit, startCapitals, withStartCapital } = await import("../../src/lib/capital.js");
  const { setAccountFees } = await import("../../src/lib/trades.js");
  setAccountFees({}); // rate card off the table: no prices, no charges
  const t = (id, platform, pnl, d) => ({ id, source: "manual", platform, market: "Stock Futures", direction: "Long", entry: "", exitPrice: "", qty: "1", multiplier: 1, pnl, status: "Closed", date: d, exitDate: d, segment: "FO" });
  const trades = [t("k", "Kite", 20000, "2026-09-10"), t("o", "Offline", -50000, "2026-10-01")];
  const s0 = { totalCapital: 1000000, ledger: { a: { type: "deposit", date: "2026-09-01", amount: 100000, account: "Offline" }, b: { type: "deposit", date: "2026-09-02", amount: 5000 } } };
  assert.equal(capitalSplit(s0), false);
  assert.deepEqual(startCapitals(s0), { Kite: 1000000, Offline: 0 }, "before any split, the one starting capital is Kite's");
  const m0 = capitalModel(trades, s0);
  assert.equal(m0.now(), 1000000 + 105000 + 20000 - 50000);
  assert.equal(m0.of("Offline"), m0, "not split: an account's capital is all of it");
  assert.equal(m0.account("Offline").now(), 0 + 100000 - 50000, "but each account's own is there to show");
  assert.equal(m0.account("Kite").now(), 1000000 + 5000 + 20000, "a deposit with no account counts as Kite's");
  const s1 = withStartCapital(s0, "Offline", 300000);
  assert.equal(s1.accounts.Offline.startCapital, 300000); assert.equal(s1.accounts.Kite.startCapital, 1000000); assert.equal(s1.totalCapital, 1300000);
  const m1 = capitalModel(trades, s1);
  assert.equal(m1.split, true);
  assert.equal(m1.of("Offline").now(), 300000 + 100000 - 50000);
  assert.equal(m1.of("Kite").now(), 1000000 + 5000 + 20000);
  assert.equal(m1.now(), m1.of("Offline").now() + m1.of("Kite").now(), "personal capital = the accounts' sum");
  assert.equal(m1.of("Offline").on("2026-10-01"), 400000, "as it stood: the loss counts from the next day");
});

test("investments: delivery equity stays out of the journal; holdings and pledged margin", async () => {
  const { investmentsOf, pledgedMarginOf } = await import("../../src/lib/investments.js");
  const f = (key, sym, side, qty, price, ts, extra = {}) => ({ key, source: "kite", sym, side, qty, price, date: ts.slice(0, 10), time: ts.slice(11, 16), ts, orderId: key, exchange: "NSE", segment: "EQ", ...extra });
  const fills = [
    f("kite:NSE:1", "INFY", "buy", 50, 1500, "2026-10-16T10:00:00", { product: "CNC" }),         // bought to hold
    f("kite:NSE:2", "HDFCBANK", "sell", 20, 1700, "2026-10-16T11:00:00"),                        // selling shares held for years
    f("kite:NSE:3", "SBIN", "buy", 100, 800, "2026-10-16T09:20:00"), f("kite:NSE:4", "SBIN", "sell", 100, 806, "2026-10-16T14:00:00"), // a same-day trade
    f("kite:NSE:5", "TATAMOTORS", "buy", 200, 700, "2026-10-16T09:30:00", { product: "MIS" }),   // intraday, still open
    { ...f("kite:NFO:6", "NIFTY26OCTFUT", "buy", 75, 25000, "2026-10-15T10:00:00"), exchange: "NFO", segment: "FO" },             // F&O held overnight
  ];
  const ts = rebuildKite([], fills, [], {}).filter(t => t.source === "kite_import");
  const syms = ts.map(t => t.stockName).sort();
  assert.deepEqual(syms, ["NIFTY26OCTFUT", "SBIN", "TATAMOTORS"], "a delivery buy and a sale of holdings are investments, not trades (no phantom short)");
  assert.equal(ts.find(t => t.stockName === "TATAMOTORS").status, "Open", "an open intraday (MIS) position stays a trade");
  // holdings and what pledging them gives
  const live = { syncedAt: 1, holdings: [{ sym: "INFY", qty: 50, avg: 1500, last: 1600, dayChange: 10, pledged: 30 }, { sym: "ITC", qty: 100, avg: 400, last: 380, dayChange: -2, pledged: 0 }],
    margins: { cash: 20000, collateral: 40000, span: 40000, exposure: 20000, stockCollateral: 40000 } };
  const inv = investmentsOf(live);
  assert.equal(inv.value, 80000 + 38000); assert.equal(inv.invested, 75000 + 40000); assert.equal(inv.pnl, 3000); assert.equal(inv.today, 500 - 200);
  assert.equal(inv.pledgedValue, 30 * 1600); assert.equal(inv.pledgedMargin, 40000); assert.equal(pledgedMarginOf(live), 40000);
  assert.equal(inv.cashNeeded, 30000); assert.equal(inv.collateralUsed, 40000, "₹20,000 cash pays first; pledged stocks fund the other ₹40,000");
  assert.equal(inv.shortfall, 10000, "pledged stocks fund ₹40,000 of ₹60,000 F&O margin: ₹10,000 over the half they may");
  assert.ok(Math.abs(inv.interestPerDay - 10000 * 0.00035 * 1.18) < 1e-9);
  // nothing pledged: nothing to pay, whatever the cash
  const funded = investmentsOf({ ...live, margins: { cash: 0, collateral: 0, span: 500000, exposure: 177000, stockCollateral: 0 } });
  assert.equal(funded.shortfall, 0, "nothing pledged in use: nothing to pay"); assert.equal(funded.collateralUsed, 0);
  assert.equal(investmentsOf({ ...live, margins: { cash: 377000, collateral: 300000, span: 500000, exposure: 177000, stockCollateral: 300000 } }).shortfall, 0, "pledged stocks within half: fine");
  assert.equal(investmentsOf(null).any, false);
});

test("the 50:50 cash rule: what pledged stocks really fund, never more than half the margin", async () => {
  const { cashRule, investmentsOf, EXTRA_ORDER_FEE } = await import("../../src/lib/investments.js");
  // Kite reports stock_collateral as the whole pledged margin (₹12L), even with only ₹6.4L of margin in use
  const kite = (cash, more = {}) => ({ cash, collateral: 1200000, stockCollateral: 1200000, liquidCollateral: 0, span: 500000, exposure: 140000, premium: 0, ...more });
  const ok = cashRule(kite(400000));
  assert.equal(ok.fo, 640000); assert.equal(ok.collateralUsed, 240000, "cash pays first, pledged stocks fund the rest");
  assert.equal(ok.shortfall, 0, "₹4L cash covers more than half of ₹6.4L: no interest, not a shortfall bigger than the margin");
  const none = cashRule(kite(0));
  assert.equal(none.collateralUsed, 640000, "no cash: pledged stocks fund all of the margin, not ₹12L of it");
  assert.equal(none.shortfall, 320000, "short by half the margin, at most");
  assert.equal(cashRule(kite(0, { stockCollateral: 0 })).shortfall, none.shortfall, "Kite's stock_collateral figure doesn't move the answer");
  assert.equal(cashRule(kite(300000, { liquidCollateral: 200000 })).shortfall, 0, "pledged liquid funds count as cash");
  assert.equal(cashRule(kite(330000, { premium: 100000 })).shortfall, 90000, "cash spent on option premium doesn't count");
  // MCX: its margin counts (pledged margin funds it too); a commodity segment repeating the equity one counts once
  const mcx = cashRule(kite(400000, { mcx: { cash: 0, span: 300000, exposure: 60000, premium: 0 } }));
  assert.equal(mcx.fo, 1000000); assert.equal(mcx.shortfall, 100000);
  const mirror = cashRule(kite(400000, { mcx: { cash: 400000, span: 500000, exposure: 140000, premium: 0 } }));
  assert.deepEqual([mirror.fo, mirror.cash], [640000, 400000], "one ledger shown twice: not doubled");
  // what it costs
  const inv = investmentsOf({ holdings: [], margins: kite(0, { span: 1400000, exposure: 0, collateral: 1500000 }) });
  assert.equal(inv.shortfall, 700000); assert.equal(inv.extraPerOrder, EXTRA_ORDER_FEE, "over ₹5L short: ₹20 more per F&O order");
  assert.equal(investmentsOf({ holdings: [], margins: kite(0) }).extraPerOrder, 0);
  for (const bad of [null, {}, { span: "x", cash: "y", mcx: "z" }]) assert.equal(cashRule(bad).shortfall, 0);
  // an older sync (field named …Used) still reads
  assert.equal(cashRule({ cash: 300000, collateral: 1200000, liquidCollateralUsed: 200000, span: 640000, exposure: 0 }).shortfall, 0);
});
