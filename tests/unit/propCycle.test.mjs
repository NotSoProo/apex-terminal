// FundedNext funded accounts settle by cycle (#78): a profitable cycle pays out and resets the account to its size; one
// that isn't in profit runs on, the balance carried. Made-up trades only. No browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { accountsOf, } from "../../src/lib/accounts.js";
import { ledgerOf, payoutRate, propMoney } from "../../src/lib/capital.js";
import { matchPayouts } from "../../src/lib/mt5.js";
import { accountState, rulesOf } from "../../src/lib/prop.js";

const near = (a, b, tol = 0.01, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ""} ${a} ≠ ${b}`);
const acctOf = (o = {}) => accountsOf({ accounts: { fn: { name: "FN 100K Funded", kind: "prop", cur: "$", firm: "FundedNext", program: "fn-2step", phase: "funded", size: 100000, start: "2026-09-01", split: 80, ...o } } }).find(a => a.id === "fn");
let k = 0;
const T = (day, pnl) => ({ id: `t${++k}`, platform: "fn", cur: "$", status: "Closed", date: day, exitDate: day, srvOpen: `${day} 08:00:00`, srvClose: `${day} 09:00:00`, pnl, commission: 0, swap: 0 });
const at = (day) => Date.parse(`${day}T12:00:00Z`); // midday on the firm's clock that day

test("a profitable cycle pays out and resets to the size; the next cycle is 14 days and starts the day after", () => {
  const acct = acctOf();
  assert.equal(rulesOf(acct).settle, "cycle");
  // first funded trade 1 Sep: the first cycle is 1–21 Sep (21 days)
  const trades = [T("2026-09-01", 2000), T("2026-09-10", 1000), T("2026-09-21", 500), T("2026-09-23", 300)];
  const mid = accountState(acct, trades.slice(0, 3), [], {}, at("2026-09-21"));
  assert.deepEqual([mid.cycle.start, mid.cycle.end, mid.settlements.length], ["2026-09-01", "2026-09-21", 0], "the last day of the cycle: not settled yet");
  near(mid.balance, 103500); near(mid.unpaid, 3500);
  const st = accountState(acct, trades, [], {}, at("2026-09-24"));
  assert.deepEqual(st.settlements.map(s => [s.day, s.usd]), [["2026-09-21", 3500]]);
  assert.deepEqual([st.cycle.n, st.cycle.start, st.cycle.end], [1, "2026-09-22", "2026-10-05"], "then 14 days");
  near(st.balance, 100300, 0.01, "reset to the size, plus the new cycle's trade"); near(st.unpaid, 300); near(st.pnl, 3800, 0.01, "all it ever made");
  assert.equal(st.lastPayout, "2026-09-21");
  assert.equal(st.nextPayout, null, "nothing to ask for: the cycle settles itself");
  // the day after the settlement starts at the size: the daily limit measures from there
  const next = accountState(acct, [...trades.slice(0, 3), T("2026-09-22", -4000)], [], {}, at("2026-09-22"));
  near(next.dayStart, 100000); near(next.roomToday, 5000 - 4000);
});

test("a cycle that isn't in profit runs on by its own length, the balance carried; then settles once it is", () => {
  const acct = acctOf();
  const trades = [T("2026-09-01", -1000), T("2026-09-30", 1500)];
  const st = accountState(acct, trades.slice(0, 1), [], {}, at("2026-09-25"));
  assert.deepEqual([st.cycle.n, st.cycle.end, st.cycle.extended, st.settlements.length], [0, "2026-10-12", 1, 0], "21 more days");
  near(st.balance, 99000, 0.01, "carried");
  const later = accountState(acct, trades, [], {}, at("2026-10-13"));
  assert.deepEqual(later.settlements.map(s => [s.day, s.usd]), [["2026-10-12", 500]]);
  near(later.balance, 100000);
  assert.deepEqual([later.cycle.n, later.cycle.start, later.cycle.end], [1, "2026-10-13", "2026-10-26"]);
});

test("Stellar 1-Step: 5 business days; Lite from 12 Oct 2026: 10; Instant isn't a cycle account", () => {
  const one = acctOf({ program: "fn-1step" });
  const st = accountState(one, [T("2026-11-06", 800)], [], {}, at("2026-11-13")); // Fri 6 Nov: day 1 → Thu 12 Nov
  assert.deepEqual(st.settlements.map(s => s.day), ["2026-11-12"]);
  assert.equal(st.cycle.end, "2026-11-19", "Fri 13 → Thu 19");
  const lite = accountState(acctOf({ program: "fn-lite", bought: "2026-10-20" }), [T("2026-11-02", 800)], [], {}, at("2026-11-10"));
  assert.equal(lite.cycle.end, "2026-11-13", "Mon 2 Nov + 10 business days");
  assert.equal(rulesOf(acctOf({ program: "fn-instant" })).settle, null);
  assert.equal(rulesOf(acctOf({ phase: "p2" })).settle, null, "only funded");
});

test("the firm's record of a settlement is that settlement: a payout or MT5's reset after it, never twice", () => {
  const acct = acctOf();
  const trades = [T("2026-09-01", 2000), T("2026-09-24", 100)];
  // MT5's reset, a day after the cycle's end, for slightly less than NSF² worked out (a swap): the firm's figure
  const led = ledgerOf({ ledger: { l_mt5_1_9: { type: "payout", account: "fn", date: "2026-09-22", amount: 0, usd: 1990 } } });
  const st = accountState(acct, trades, led, {}, at("2026-09-25"));
  assert.deepEqual(st.settlements.map(s => [s.day, s.usd, s.by]), [["2026-09-21", 1990, "l_mt5_1_9"]]);
  near(st.balance, 100100, 0.01, "once, back at the size exactly (the $1,990 is the firm's figure for it)");
  // an old payout typed with no $, the day the money came: the same settlement
  const old = ledgerOf({ ledger: { l_a: { type: "payout", account: "fn", date: "2026-09-26", amount: 150000 } } });
  const o = accountState(acct, trades, old, {}, at("2026-09-27"));
  assert.equal(o.settlements.length, 1); near(o.balance, 100100);
  // "Payout received" never moves the balance
  const rec = ledgerOf({ ledger: { l_r: { type: "payout", account: "fn", date: "2026-09-29", amount: 150000, usd: 1600, received: true } } });
  const r = accountState(acct, trades, rec, {}, at("2026-09-30"));
  near(r.balance, 100100); assert.equal(r.settlements.length, 1);
  // a payout dated inside a cycle (before cycles were worked out): the cycle settled on it, the next starts after it
  const early = ledgerOf({ ledger: { l_e: { type: "payout", account: "fn", date: "2026-09-15", amount: 150000 } } });
  const e = accountState(acct, [T("2026-09-01", 2000)], early, {}, at("2026-09-16"));
  assert.deepEqual([e.settlements.map(s => s.day), e.cycle.start, e.cycle.n], [["2026-09-15"], "2026-09-16", 1]);
  near(e.balance, 100000);
});

test("an MT5 balance operation that's a payout you typed, or a settlement NSF² made, is matched, not added", () => {
  const report = { login: "77", withdrawals: [{ id: "9", t: "2026.09.15 10:00:00", amount: -2500, comment: "Withdrawal" }] };
  // FundingPips: you typed the payout with its $, three days before the report's
  const typed = { l_h: { type: "payout", account: "fp", date: "2026-09-18", amount: 190000, usd: 2500.4 } };
  const m = matchPayouts(report, "fp", { ledger: typed });
  assert.deepEqual([Object.keys(m.add).length, m.matched, m.patch.l_h.mt5], [0, 1, "l_mt5_77_9"]);
  // matched once: a re-import doesn't add it either
  assert.equal(Object.keys(matchPayouts(report, "fp", { ledger: { ...typed, ...m.patch } }).add).length, 0);
  // typed without its $: the report's fills it in
  const blind = matchPayouts(report, "fp", { ledger: { l_h: { type: "payout", account: "fp", date: "2026-09-16", amount: 190000 } } });
  assert.equal(blind.patch.l_h.usd, 2500);
  // too far apart, another account, or a different $: added
  assert.equal(Object.keys(matchPayouts(report, "fp", { ledger: { l_h: { ...typed.l_h, date: "2026-09-20" } } }).add).length, 1);
  assert.equal(Object.keys(matchPayouts(report, "fp", { ledger: { l_h: { ...typed.l_h, account: "x" } } }).add).length, 1);
  assert.equal(Object.keys(matchPayouts(report, "fp", { ledger: { l_h: { ...typed.l_h, usd: 2400 } } }).add).length, 1);
  // a cycle account: the report's reset at the cycle's end is the settlement NSF² already made
  const reset = { login: "88", withdrawals: [{ id: "5", t: "2026.09.21 23:59:00", amount: -3500.2 }] };
  const c = matchPayouts(reset, "fn", {}, "ny", [{ day: "2026-09-21", usd: 3500 }]);
  assert.deepEqual([Object.keys(c.add).length, c.matched], [0, 1]);
});

test("money: a cycle account's profit waiting is this cycle's; the ₹ rate reads a received payout's $ as what you got", () => {
  const settings = { accounts: { fn: { name: "FN", kind: "prop", cur: "$", firm: "FundedNext", program: "fn-2step", phase: "funded", size: 100000, start: "2026-09-01", split: 80 } },
    ledger: { l_r: { type: "payout", account: "fn", date: "2026-09-25", amount: 152000, usd: 1600, received: true } } };
  const trades = [T("2026-09-01", 2000), T("2026-09-24", 100)];
  const pm = propMoney(settings, trades, { now: at("2026-09-25") });
  near(pm.accounts.find(a => a.id === "fn").unpaid, 100, 0.01, "the new cycle's"); assert.equal(pm.payouts, 152000);
  near(payoutRate(settings), 95, 0.01, "₹152,000 for the $1,600 you got");
});

test("after a cycle settles, NSF² asks for the ₹ once, until a payout with rupees is in; the bell says so", async () => {
  const { needsYouItems } = await import("../../src/lib/needs.js");
  const acct = acctOf();
  const trades = [T("2026-09-01", 2000)];
  const st = accountState(acct, trades, [], {}, at("2026-09-23"));
  assert.deepEqual([st.awaiting?.day, st.awaiting?.usd], ["2026-09-21", 2000]);
  const items = needsYouItems({ trades: [], kiteLive: null, reviews: null, propStates: [{ acct, st }] });
  assert.ok(items.some(i => i.account === "fn" && /cycle settled: add the ₹/.test(i.text)));
  const paid = ledgerOf({ ledger: { l_r: { type: "payout", account: "fn", date: "2026-09-24", amount: 152000, received: true } } });
  assert.equal(accountState(acct, trades, paid, {}, at("2026-09-25")).awaiting, null);
  // MT5's reset already recorded (its own "add the ₹" asks): not asked twice
  const mt5 = ledgerOf({ ledger: { l_mt5_1_2: { type: "payout", account: "fn", date: "2026-09-22", amount: 0, usd: 2000 } } });
  assert.equal(accountState(acct, trades, mt5, {}, at("2026-09-23")).awaiting, null);
});

test("review cases: late records, two records, a bad rule, a payout before the first trade, a failed account", () => {
  const acct = acctOf();
  const trades = [T("2026-09-01", 3000), T("2026-09-25", 1200)];
  // an old payout typed when the ₹ came, ten days after the cycle's end, with its $: that settlement's, not a second
  const late = ledgerOf({ ledger: { l_a: { type: "payout", account: "fn", date: "2026-10-01", amount: 250000, usd: 3000 } } });
  const a = accountState(acct, trades, late, {}, at("2026-10-02"));
  assert.deepEqual(a.settlements.map(s => [s.day, s.by]), [["2026-09-21", "l_a"]]); near(a.balance, 101200);
  // without its $: the same, never the next cycle's $1,200
  const blind = ledgerOf({ ledger: { l_a: { type: "payout", account: "fn", date: "2026-10-01", amount: 250000 } } });
  near(accountState(acct, trades, blind, {}, at("2026-10-02")).balance, 101200);
  // two records of one settlement (one typed, MT5's reset): one settlement
  const two = ledgerOf({ ledger: { l_a: { type: "payout", account: "fn", date: "2026-09-24", amount: 250000, usd: 2400 }, l_mt5_1_1: { type: "payout", account: "fn", date: "2026-09-22", amount: 0, usd: 3000 } } });
  const t = accountState(acct, trades, two, {}, at("2026-10-02"));
  assert.equal(t.settlements.length, 1); near(t.balance, 101200); assert.equal(t.cycle.start, "2026-09-22");
  // a cycle length typed as 0.5 or −3: never hangs
  const odd = accountState(acctOf({ rules: { payoutDays: 0.5 } }), trades, [], {}, at("2026-10-02"));
  assert.ok(odd.cycle.end >= "2026-10-02");
  assert.ok(accountState(acctOf({ rules: { payoutDays: -3 } }), trades, [], {}, at("2026-10-02")).cycle.end);
  // a payout dated before the first funded trade: not a settlement
  const before = ledgerOf({ ledger: { l_b: { type: "payout", account: "fn", date: "2026-08-30", amount: 1000, usd: 10 } } });
  const b = accountState(acct, trades.slice(0, 1), before, {}, at("2026-09-10"));
  assert.deepEqual([b.settlements.length, b.cycle.start, b.cycle.end], [0, "2026-09-01", "2026-09-21"]); near(b.balance, 103000);
  // a failed account: no settlement made up for it
  assert.equal(accountState(acctOf({ status: "failed" }), trades, [], {}, at("2026-10-02")).settlements.length, 0);
});

test("the ₹ for an earlier cycle typed late doesn't stand for this one; from the prompt it's the cycle it was saved for", () => {
  const acct = acctOf();
  const trades = [T("2026-09-01", 3000), T("2026-09-25", 1200)];   // settles 21 Sep and 5 Oct
  const st = accountState(acct, trades, [], {}, at("2026-10-07"));
  assert.deepEqual(st.settlements.map(s => s.day), ["2026-09-21", "2026-10-05"]);
  // saved from the prompt for 21 Sep's, on 7 Oct: 5 Oct's still asked
  const forSep = ledgerOf({ ledger: { l_r: { type: "payout", account: "fn", date: "2026-10-07", amount: 230000, received: true, settles: "2026-09-21" } } });
  assert.equal(accountState(acct, trades, forSep, {}, at("2026-10-08")).awaiting?.day, "2026-10-05");
  // one with no cycle named: the latest one before it
  const plain = ledgerOf({ ledger: { l_r: { type: "payout", account: "fn", date: "2026-10-07", amount: 90000, received: true } } });
  assert.equal(accountState(acct, trades, plain, {}, at("2026-10-08")).awaiting, null);
});
