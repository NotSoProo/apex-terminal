// Part 2 of the November 2026 audit: charges, sizing, MTF, prop rules and imports that lost review work.
// Made-up accounts, trades and amounts throughout.
import assert from "node:assert/strict";
import { test } from "node:test";
import { calcCharges } from "../../src/lib/charges.js";
import { interestFrom, mtfInterest } from "../../src/lib/mtf.js";
import { accountsOf } from "../../src/lib/accounts.js";
import { ledgerOf, payoutRate, PAYOUT_INR_DEFAULT, propMoney } from "../../src/lib/capital.js";
import { accountState, firmDaysKey, nthBizDay, PROGRAMS, rulesOf } from "../../src/lib/prop.js";
import { accountNetOf, fillReview, netOf, riskOf } from "../../src/lib/trades.js";
import { cashRule } from "../../src/lib/investments.js";
import { fmt, amt } from "../../src/lib/money.js";
import { isTradingDay } from "../../src/lib/dates.js";
import { carryFills, rebuildKite } from "../../src/lib/kite.js";
import { legacyPasteId, mergeMt5 } from "../../src/lib/mt5.js";
import { buildPasted, parsePaste } from "../../src/lib/paste.js";

const near = (a, b, eps = 0.01, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ""} ${a} ≈ ${b}`);

// ── M2 ──
test("MCX options: CTT and MCX's own fee on the premium, not NSE's", () => {
  const T = (o) => ({ isOption: true, direction: "Long", entry: "200", exitPrice: "250", qty: "100", multiplier: 1, date: "2026-11-02", exitDate: "2026-11-02",
    entryLegs: [{ qty: 100, price: 200 }], exitLegs: [{ qty: 100, price: 250 }], ...o });
  const mcx = calcCharges(T({ exchange: "MCX", segment: "FO" })); // how a Kite MCX option arrives
  assert.equal(mcx.seg, "COM_OPT"); near(mcx.totalInr, 82.55, 0.01, "a crude call bought at 200, sold at 250");
  assert.equal(calcCharges(T({ segment: "COM" })).seg, "COM_OPT", "the options calculator (segment COM)");
  assert.equal(calcCharges(T({ exchange: "NFO", segment: "FO" })).seg, "OPT", "an index option is still one");
  near(calcCharges(T({ exchange: "NFO", segment: "FO" })).totalInr, 104.22, 0.01);
  assert.equal(calcCharges(T({ stockName: "CRUDEOIL26NOV5800CE" , segment: "" })).seg, "COM_OPT", "no exchange: the name says MCX");
});

// ── M5 ──
test("MTF interest starts the day after you bought, however the other holdings were logged", () => {
  const log = { "2026-09-01": { AAA: 100000 }, "2026-09-15": { AAA: 100000 }, "2026-09-20": { AAA: 100000, BBB: 200000 } };
  const r = mtfInterest({ mtfLog: log, mtf: { BBB: { since: "2026-09-10" } } }, [], "2026-09-30");
  assert.equal(r.bySym.BBB.start, "2026-09-11");
  near(r.bySym.BBB.paid, 1600, 0.01, "₹2L borrowed, 11–30 Sep (it read ₹880 from the 20th)");
});

test("MTF interest skips NSE holidays as well as weekends", () => {
  assert.equal(interestFrom("2026-10-01"), "2026-10-05", "Thu 1 Oct: 2 Oct is Gandhi Jayanti, then the weekend");
  assert.equal(interestFrom("2026-11-09"), "2026-11-11", "Mon 9 Nov: Diwali on the 10th");
  assert.equal(interestFrom("2026-11-05"), "2026-11-06");
  assert.ok(!isTradingDay("2026-12-25") && !isTradingDay("2026-11-07") && isTradingDay("2026-11-06"));
});

// ── Prop accounts ──
const P = (o = {}) => accountsOf({ accounts: { acc: { name: "Test", kind: "prop", size: 100000, start: "2026-09-01", status: "active", ...o } } }).find(a => a.id === "acc");
const trade = (id, day, pnl, o = {}) => ({ id, source: "manual", platform: "acc", status: "Closed", cur: "$", pnl, date: day, exitDate: day, entryTime: "", exitTime: "",
  srvOpen: `${day} 10:00:00`, srvClose: `${day} 11:00:00`, qty: "1", entry: "1", exitPrice: "1", direction: "Long", ...o });
const at = (iso) => Date.parse(iso);

test("payouts count from the first funded trade, not the day the account was set up (M8)", () => {
  const acct = P({ firm: "FundedNext", program: "fn-2step", phase: "funded" });
  let st = accountState(acct, [], [], {}, at("2026-09-20T12:00:00Z"));
  assert.equal(st.nextPayout, null, "no trade yet: no date (it read 22 Sep)");
  st = accountState(acct, [trade("a", "2026-09-10", 100)], [], {}, at("2026-09-20T12:00:00Z"));
  assert.equal(st.nextPayout, "2026-10-01", "21 days after the first trade on 10 Sep");
});

test("FundedNext 1-Step pays every 5 business days, counting the first trade's day (M10)", () => {
  assert.equal(nthBizDay("2026-11-06", 5), "2026-11-12", "from a Friday: Thursday (it read Wednesday)");
  assert.equal(nthBizDay("2026-08-01", 5), "2026-08-07", "a Saturday start: Mon–Fri");
  const acct = P({ firm: "FundedNext", program: "fn-1step", phase: "funded" });
  const st = accountState(acct, [trade("a", "2026-11-06", 100)], [], {}, at("2026-11-07T12:00:00Z"));
  assert.equal(st.nextPayout, "2026-11-12");
  const after = accountState(acct, [trade("a", "2026-11-06", 100)], ledgerOf({ ledger: { p: { type: "payout", account: "acc", date: "2026-11-12", amount: 8000, usd: 100 } } }), {}, at("2026-11-13T12:00:00Z"));
  assert.equal(after.nextPayout, "2026-11-19", "then 5 business days from the day after the payout");
});

test("Stellar Lite bought from 12 Oct 2026: 2 trading days a phase, 10-business-day payouts (M9)", () => {
  const old = rulesOf(P({ firm: "FundedNext", program: "fn-lite", phase: "p1", start: "2026-10-01" }));
  const now = rulesOf(P({ firm: "FundedNext", program: "fn-lite", phase: "p1", start: "2026-10-20" }));
  assert.deepEqual([old.minDays, now.minDays], [5, 2]);
  const fundedOld = rulesOf(P({ firm: "FundedNext", program: "fn-lite", phase: "funded", start: "2026-11-01", bought: "2026-10-01" }));
  const fundedNew = rulesOf(P({ firm: "FundedNext", program: "fn-lite", phase: "funded", start: "2026-11-01", bought: "2026-10-15" }));
  assert.deepEqual([fundedOld.payoutFirst, fundedOld.payoutBiz], [21, false], "a funded account goes by when its challenge was bought");
  assert.deepEqual([fundedNew.payoutFirst, fundedNew.payoutDays, fundedNew.payoutBiz], [10, 10, true]);
});

test("FundingPips Zero: a 3% cushion, 7 profitable days in 30, biggest loss under the biggest win (M11)", () => {
  const acct = P({ firm: "FundingPips", program: "fp-zero", phase: "funded", split: 95 });
  const days = ["2026-10-01", "2026-10-02", "2026-10-05"].map((d, i) => trade("w" + i, d, 2000));
  let st = accountState(acct, [...days, trade("l", "2026-10-06", -500)], [], {}, at("2026-10-10T12:00:00Z"));
  near(st.unpaid, 5500); near(st.cushion, 3000); near(st.payable, 2500);
  near(st.share, 2500 * 0.95, 0.01, "your 95% of what's over the cushion, not of all $5,500");
  assert.deepEqual([st.profitDays.got, st.profitDays.need], [3, 7]);
  assert.equal(st.lossWin.ok, true);
  st = accountState(acct, [...days, trade("big", "2026-10-06", -2500)], [], {}, at("2026-10-10T12:00:00Z"));
  assert.equal(st.lossWin.ok, false, "a $2,500 loss against a $2,000 best win");
  assert.equal(st.nextPayout, "2026-10-15", "14 days after the first trade");
});

test("a trailing line the firm doesn't reset after a payout is said so (M12)", () => {
  const acct = P({ firm: "FundedNext", program: "fn-instant", phase: "funded", split: 70 });
  const ledger = ledgerOf({ ledger: { p: { type: "payout", account: "acc", date: "2026-10-20", amount: 400000, usd: 7000 } } });
  const st = accountState(acct, [trade("a", "2026-10-01", 7000), trade("b", "2026-10-21", -500)], ledger, {}, at("2026-10-22T12:00:00Z"));
  assert.equal(st.maxFloor, 100000, "the line stayed at the starting size, as FundedNext says it does");
  assert.equal(st.breached, true, "so a $500 loss after taking out all the profit breaks it");
  assert.equal(st.lineAfterPayout, true, "and the cockpit says why");
});

test("FundingPips 2-Step payout plans, and the Flex programs (M17)", () => {
  const acct = (o) => P({ firm: "FundingPips", program: "fp-2step", phase: "funded", ...o });
  assert.equal(rulesOf(acct({})).consistency, null, "Bi-Weekly: no 35% rule");
  assert.deepEqual([rulesOf(acct({ payoutPlan: "ondemand" })).consistency, rulesOf(acct({ payoutPlan: "ondemand" })).onDemand], [35, true]);
  assert.deepEqual([rulesOf(acct({ payoutPlan: "weekly" })).payoutDays, rulesOf(acct({ payoutPlan: "monthly" })).payoutDays], [7, 30]);
  assert.equal(rulesOf(acct({ payoutPlan: "monthly" })).profitDays.need, 7, "Monthly from 15 Aug 2026: 7 profitable days");
  const st = accountState(acct({ payoutPlan: "ondemand", split: 90 }), [trade("a", "2026-10-01", 3000)], [], {}, at("2026-10-02T12:00:00Z"));
  assert.equal(st.nextPayout, null); assert.equal(st.onDemandAmt, 2000, "on demand once 2% of the size is up");
  assert.ok(PROGRAMS["fp-1flex"] && PROGRAMS["fp-2flex"]);
  assert.deepEqual([rulesOf(P({ firm: "FundingPips", program: "fp-2flex", phase: "p2" })).target, rulesOf(P({ firm: "FundingPips", program: "fp-1flex", phase: "p1" })).max], [8, 12]);
});

test("trades are taken in the order they closed on the firm's clock, hand-logged ones too (M14)", () => {
  // a trailing account: imported trades closed 18:00 and 19:00 server time; a hand-logged one at 21:00 in India, which
  // is 18:30 on the server (UTC+3). Taken as 18:00, 18:30, 19:00 the closest call is $1,500 above the line; read as
  // India time against server time it sorted last, and the line looked touched ($0)
  const acct = P({ firm: "FundedNext", program: "fn-instant", phase: "funded", tz: "ny" });
  const manual = { ...trade("m", "2026-10-06", 2000), srvOpen: "", srvClose: "", entryTime: "20:30", exitTime: "21:00" };
  const a = trade("i", "2026-10-06", -1500, { srvOpen: "2026-10-06 17:00:00", srvClose: "2026-10-06 18:00:00" });
  const b = trade("j", "2026-10-06", -4500, { srvOpen: "2026-10-06 18:45:00", srvClose: "2026-10-06 19:00:00" });
  const st = accountState(acct, [b, manual, a], [], {}, at("2026-10-07T12:00:00Z"));
  near(st.closest.room, 1500, 0.01, "the closest call");
});

test("trading days are days a trade opened; BrightFunded counts trades held a minute or more (M18)", () => {
  const acct = P({ firm: "FundingPips", program: "fp-2step", phase: "p1" });
  const overnight = trade("o", "2026-10-07", 100, { date: "2026-10-06", srvOpen: "2026-10-06 22:00:00", srvClose: "2026-10-07 02:00:00" });
  assert.equal(accountState(acct, [overnight], [], {}, at("2026-10-08T12:00:00Z")).tradingDays, 1, "held over two days: one trading day");
  const bf = P({ firm: "BrightFunded", program: "bf-2step", phase: "p1", tz: "cet" });
  const quick = trade("q", "2026-10-08", 50, { srvOpen: "2026-10-08 10:00:00", srvClose: "2026-10-08 10:00:40" });
  assert.equal(accountState(bf, [overnight, quick], [], {}, at("2026-10-09T12:00:00Z")).tradingDays, 1, "the 40-second one doesn't count");
});

test("a payout saved without its $ counts as taking out all the profit (M18)", () => {
  const acct = P({ firm: "FundingPips", program: "fp-2step", phase: "funded", split: 80 });
  const trades = [trade("a", "2026-10-01", 5000), trade("b", "2026-10-20", 1000)];
  const ledger = ledgerOf({ ledger: { p: { type: "payout", account: "acc", date: "2026-10-15", amount: 380000 } } });
  const st = accountState(acct, trades, ledger, {}, at("2026-10-21T12:00:00Z"));
  near(st.unpaid, 1000, 0.01, "only what came after it (it read $6,000 pending)"); assert.equal(st.lastPayout, "2026-10-15", "and it restarts the payout clock");
  const settings = { accounts: { acc: { name: "Test", kind: "prop", size: 100000, phase: "funded", split: 80 } }, ledger: { p: { type: "payout", account: "acc", date: "2026-10-15", amount: 380000 } } };
  near(propMoney(settings, trades).accounts.find(a => a.id === "acc").unpaid, 1000);
});

test("pending prop money converts at the rate your payouts came in, else about ₹95 (M18)", () => {
  const s = (ledger) => ({ accounts: { acc: { name: "Test", kind: "prop", size: 100000, phase: "funded", split: 80 } }, ledger });
  assert.equal(payoutRate(s({})), PAYOUT_INR_DEFAULT);
  near(payoutRate(s({ p: { type: "payout", account: "acc", date: "2026-10-15", amount: 376000, usd: 5000 } })), 94, 0.01, "₹3.76L for your 80% of $5,000");
  assert.equal(payoutRate(s({ p: { type: "payout", account: "acc", date: "2026-10-15", amount: 40, usd: 5000 } })), PAYOUT_INR_DEFAULT, "a typo'd entry doesn't skew it");
});

test("BrightFunded's day rolls an hour after the rest (M13)", () => {
  const before = firmDaysKey(at("2026-11-06T22:30:00Z")), after = firmDaysKey(at("2026-11-06T23:10:00Z"));
  assert.notEqual(before, after, "midnight in Central Europe (23:00 UTC) changes the key on its own");
});

// ── Personal ──
test("a combined trade in a shared account: the account's net is the whole, not your share (M15)", () => {
  const part = (id, pnl) => ({ id, source: "manual", platform: "Kite", status: "Closed", pnl, cur: "₹", qty: "1", entry: "1", exitPrice: "1", share: 50 });
  const combined = { id: "g", parts: [part("a", 10000), part("b", 6000)], pnl: 8000, cur: "₹", status: "Closed", share: 100 };
  assert.equal(accountNetOf(combined), accountNetOf(combined.parts[0]) + accountNetOf(combined.parts[1]));
});

test("a stop on the wrong side of the entry risks nothing (M18)", () => {
  const t = { entry: "100", stopLoss: "105", qty: "10", multiplier: 1, direction: "Long" };
  assert.equal(riskOf(t), null);
  assert.equal(riskOf({ ...t, direction: "Short" }), 50);
  assert.equal(riskOf({ ...t, stopLoss: "95" }), 50);
});

test("a number too big to be one shows a dash, never ₹InfinityCr (M18)", () => {
  assert.equal(fmt(Infinity), "—"); assert.equal(fmt(+"1e400"), "—"); assert.equal(amt(Infinity, { mode: "numbers", cur: "₹" }), "—");
  assert.equal(fmt(150000), "₹1.50L");
});

test("a debit balance adds to the 50:50 shortfall and has its own interest (M16)", () => {
  const r = cashRule({ span: 400000, exposure: 100000, cash: -50000, collateral: 2000000 });
  assert.equal(r.shortfall, 300000, "₹2.5L the half, plus the ₹50K owed (it read ₹2.5L)");
  assert.equal(r.debit, 50000); assert.equal(r.debitPerDay, 25, "0.05% a day");
  assert.equal(cashRule({ span: 400000, exposure: 100000, cash: 300000, collateral: 2000000 }).shortfall, 0);
});

// ── Review work through imports ──
test("a review on the part of a position still open survives when it closes (D5)", () => {
  const F = (key, side, qty, price, date) => ({ key, source: "kite", sym: "CRUDEOIL26NOVFUT", side, qty, price, date, time: "10:00", ts: `${date}T10:00:00`, orderId: key, exchange: "MCX", segment: "COM" });
  const day1 = [F("kite:MCX:1", "buy", 200, 6000, "2026-11-02"), F("kite:MCX:2", "sell", 100, 6050, "2026-11-02")];
  const first = rebuildKite([], day1, [], {});
  const open = first.find(t => t.id.endsWith("_open"));
  assert.ok(open, "the open part is its own row");
  const reviewed = first.map(t => t === open ? { ...t, stopLoss: "6040", exitType: "Trailed", whatLearned: "let the runner run" } : t.status === "Closed" ? { ...t, grade: "A" } : t);
  const after = rebuildKite(reviewed, [...day1, F("kite:MCX:3", "sell", 100, 6100, "2026-11-03")], [], {});
  const closed = after.filter(t => t.source === "kite_import");
  assert.equal(closed.length, 1);
  assert.deepEqual([closed[0].grade, closed[0].stopLoss, closed[0].exitType, closed[0].whatLearned], ["A", "6040", "Trailed", "let the runner run"]);
});

test("a report that joins trades keeps every one's review (D8)", () => {
  const R = (id, positions, o = {}) => ({ id, source: "mt5_import", platform: "fn", login: "777", positions, stockName: "XAUUSD", market: "XAUUSD", direction: "Long", qty: 1,
    entry: 2400, exitPrice: 2410, status: "Closed", pnl: 100, cur: "$", date: "2026-10-05", exitDate: "2026-10-05", srvOpen: "2026-10-05 10:00:00", srvClose: "2026-10-05 12:00:00", ...o });
  const old = [R("A", ["1"]), R("C", ["3"], { grade: "A+", setupTag: "Breakout", whatLearned: "waited for the close" })];
  const joined = R("new", ["1", "2", "3"], { qty: 3 });
  const r = mergeMt5(old, [joined], { account: "fn" });
  assert.equal(r.trades.length, 1);
  const t = r.trades[0];
  assert.deepEqual([t.id, t.grade, t.setupTag, t.whatLearned], ["A", "A+", "Breakout", "waited for the close"], "C's review is kept on the joined trade");
  const both = fillReview({ whatLearned: "first" }, [{ whatLearned: "second" }]);
  assert.equal(both.whatLearned, "first\n\nsecond", "words from both are kept");
});

test("a carried position you deleted stays deleted on the days after (D10)", () => {
  const carried = [{ sym: "CRUDEOIL26NOVFUT", side: "buy", qty: 100, price: 6000, exchange: "MCX", segment: "COM", product: "NRML" }];
  const d1 = carryFills(carried, "2026-11-03"), d2 = carryFills(carried, "2026-11-04");
  const first = rebuildKite([], d1, [], {});
  assert.equal(first.length, 1);
  const ignored = first[0].fillKeys; // deleted
  assert.equal(rebuildKite([], [...d1, ...d2], ignored, {}).length, 0, "the next day's carried record doesn't bring it back");
  const closedLater = { key: "kite:MCX:9", source: "kite", sym: "CRUDEOIL26NOVFUT", side: "sell", qty: 100, price: 6100, date: "2026-11-05", time: "11:00", ts: "2026-11-05T11:00:00", orderId: "9", exchange: "MCX", segment: "COM" };
  assert.equal(rebuildKite([], [...d1, ...d2, closedLater], ignored, {}).length, 0, "nor does selling it (no phantom short)");
});

test("FundedNext rows identical but on different days are two trades; older pastes still match (D11)", () => {
  const page = (day) => ["Overview", day, "• Total Trades : 1", "$1,000.00", "+1.00%", "XAUUSD", "Buy", "1", "2,500.00000", "2,510.00000", "-$5.00", "$995.00"].join("\n");
  const IST = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - 5.5 * 3600e3;
  const a = buildPasted(parsePaste(page("2026-09-02"), { utcOf: IST }), { account: "fn" });
  const b = buildPasted(parsePaste(page("2026-09-10"), { utcOf: IST }), { account: "fn" });
  const first = mergeMt5([], a, { account: "fn" });
  const reviewed = first.trades.map(t => ({ ...t, grade: "A" }));
  const second = mergeMt5(reviewed, b, { account: "fn" });
  assert.deepEqual([second.added, second.updated, second.trades.length], [1, 0, 2], "it read 1 updated, 0 added");
  assert.equal(second.trades.find(t => t.date === "2026-09-02").grade, "A", "the review stays on its own trade");
  // a trade pasted before rows carried their day is matched, not added again
  const legacy = reviewed.map(t => ({ ...t, positions: t.positions.map(legacyPasteId) }));
  assert.ok(!legacy[0].positions[0].includes("@"));
  const again = mergeMt5(legacy, a, { account: "fn" });
  assert.deepEqual([again.added, again.trades.length], [0, 1]);
  const delOld = mergeMt5([], a, { account: "fn", ignored: legacy[0].positions.map(p => `paste:fn:${p}`) });
  assert.equal(delOld.added, 0, "deleted under its old key: still deleted");
  assert.equal(netOf(second.trades[0]) > 0, true);
});
