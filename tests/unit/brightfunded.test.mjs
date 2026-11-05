// BrightFunded (prop.js programs, the CET clock) and a member's app starting with only their own prop accounts
// (accounts.js setMemberApp). Made-up accounts and trades.
import assert from "node:assert/strict";
import { test } from "node:test";
import { accountsOf, setMemberApp, viewChoices } from "../../src/lib/accounts.js";
import { accountState, defaultProgram, defaultTz, firmCloseDay, firmOf, programsFor, rulesOf, srvOffset, srvToday, utcOfSrv } from "../../src/lib/prop.js";

const near = (a, b, tol = 0.01, msg = "") => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a}`);
const T = (id, day, time, pnl) => ({ id, source: "mt5", platform: "bf", market: "XAUUSD", stockName: "XAUUSD", direction: "Long", entry: "2000", exitPrice: "2001",
  qty: "0.1", status: "Closed", pnl, commission: 0, swap: 0, cur: "$", date: day, exitDate: day, entryTime: time, exitTime: time });

test("BrightFunded is a firm: its name picks it, with 2-Step Bright first and the CET clock", () => {
  assert.equal(firmOf("BrightFunded 10K"), "BrightFunded"); assert.equal(firmOf("bright funded 25k p1"), "BrightFunded");
  assert.equal(firmOf("FundedNext 100K"), "FundedNext", "FundedNext is still FundedNext");
  assert.equal(defaultProgram("BrightFunded"), "bf-2step"); assert.equal(defaultTz("BrightFunded"), "cet"); assert.equal(defaultTz("FundingPips"), "ny");
  assert.deepEqual(programsFor("BrightFunded").map(([id]) => id), ["bf-2step", "bf-1step", "bf-classic", "custom"]);
  const [a] = accountsOf({ accounts: { bf: { name: "BrightFunded 10K", kind: "prop", size: 10000 } } }).filter(x => x.id === "bf");
  assert.deepEqual([a.firm, a.program, a.tz], ["BrightFunded", "bf-2step", "cet"], "an account with no firm set: from its name, with its clock");
  const [fp] = accountsOf({ accounts: { fp: { name: "FP 100K", kind: "prop", firm: "FundingPips" } } }).filter(x => x.id === "fp");
  assert.equal(fp.tz, "ny", "FundingPips keeps its clock");
});

test("its three programs' rules", () => {
  const acct = (program, phase) => ({ firm: "BrightFunded", program, phase, rules: {} });
  let r = rulesOf(acct("bf-2step", "p1"));
  assert.deepEqual([r.target, r.daily, r.dailyBase, r.max, r.trailing, r.minDays, r.weekend], [8, 4, "initial", 8, false, 5, false]);
  assert.equal(rulesOf(acct("bf-2step", "p2")).target, 5);
  r = rulesOf(acct("bf-2step", "funded"));
  assert.deepEqual([r.target, r.minDays, r.payoutFirst, r.payoutDays, r.consistency], [null, 0, 30, 14, null], "funded: first payout after 30 days, then every 14; no consistency rule");
  r = rulesOf(acct("bf-1step", "p1"));
  assert.deepEqual([r.target, r.daily, r.max, r.trailing, r.minDays], [10, 3, 6, true, 5]);
  r = rulesOf(acct("bf-classic", "p1"));
  assert.deepEqual([r.target, r.daily, r.max, r.trailing], [10, 5, 10, false]);
  assert.equal(rulesOf({ ...acct("bf-2step", "p1"), rules: { daily: 5 } }).daily, 5, "an older account's own numbers win");
});

test("the CET clock: UTC+1, +2 in EU summer; the day rolls over at midnight CET", () => {
  assert.equal(srvOffset("cet", Date.parse("2026-12-15T12:00:00Z")), 1);
  assert.equal(srvOffset("cet", Date.parse("2026-07-15T12:00:00Z")), 2);
  assert.equal(srvOffset("cet", Date.parse("2026-03-29T00:59:00Z")), 1, "summer time starts 01:00 UTC on the last Sunday of March");
  assert.equal(srvOffset("cet", Date.parse("2026-03-29T01:00:00Z")), 2);
  assert.equal(srvOffset("cet", Date.parse("2026-10-25T00:59:00Z")), 2, "…and ends 01:00 UTC on the last Sunday of October");
  assert.equal(srvOffset("cet", Date.parse("2026-10-25T01:00:00Z")), 1);
  assert.equal(utcOfSrv("2026.11.05 10:00:00", "cet"), Date.parse("2026-11-05T09:00:00Z"));
  // Winter: midnight CET is 4:30 AM IST, so a loss at 3:30 AM IST still belongs to the day before
  assert.equal(srvToday("cet", Date.parse("2026-11-05T22:59:00Z")), "2026-11-05");
  assert.equal(srvToday("cet", Date.parse("2026-11-05T23:00:00Z")), "2026-11-06");
  assert.equal(firmCloseDay({ exitDate: "2026-11-06", exitTime: "03:30" }, "cet"), "2026-11-05");
  assert.equal(firmCloseDay({ exitDate: "2026-11-06", exitTime: "05:00" }, "cet"), "2026-11-06");
});

test("the cockpit on a $10K 2-Step Bright: 4% of the size a day, 8% to the max line", () => {
  const [acct] = accountsOf({ accounts: { bf: { name: "BrightFunded 10K", kind: "prop", size: 10000, phase: "p1", start: "2026-11-02", risk: 1 } } }).filter(x => x.id === "bf");
  const trades = [T("a", "2026-11-03", "14:00", 250), T("b", "2026-11-04", "14:00", -150), T("c", "2026-11-05", "14:00", 120)];
  const st = accountState(acct, trades, [], {}, Date.parse("2026-11-05T12:00:00Z"));
  near(st.balance, 10220); near(st.progress, 220 / 800, 1e-6, "8% target");
  near(st.dailyAmt, 400, 1e-9, "4% of the starting size, whatever the day began on"); near(st.roomToday, 400 + 120, 1e-9, "a profit booked today widens today's room");
  near(st.maxFloor, 9200); near(st.roomMax, 1020);
  assert.equal(st.tradingDays, 3); assert.ok(!st.ready, "5 trading days first");
  // 1-Step: the max line trails the best balance, and stays at the starting size once 6% up
  const one = { ...acct, program: "bf-1step" };
  near(accountState(one, trades, [], {}, Date.parse("2026-11-05T12:00:00Z")).maxFloor, 10250 - 600, 1e-9, "6% below the best balance so far");
  near(accountState(one, [...trades, T("d", "2026-11-05", "15:00", 800)], [], {}, Date.parse("2026-11-05T16:00:00Z")).maxFloor, 10000, 1e-9, "past +6%: locked at the size");
});

test("a member's app: your FundingPips and FundedNext aren't theirs; theirs show alone", () => {
  const theirs = { accounts: { bf: { name: "BrightFunded 10K", kind: "prop", size: 10000 } } };
  assert.deepEqual(viewChoices(theirs, "prop").map(c => c.id), ["Prop", "FundingPips", "FundedNext", "bf"], "your app: as always (grouped by firm)");
  setMemberApp(true);
  try {
    const by = Object.fromEntries(accountsOf(theirs).map(a => [a.id, a]));
    assert.ok(by.FundingPips.archived && by.FundedNext.archived && !by.bf.archived);
    assert.deepEqual(viewChoices(theirs, "prop").map(c => c.id), ["bf"], "one account: just its chip");
    const two = { accounts: { ...theirs.accounts, bf2: { name: "BrightFunded 25K", kind: "prop", size: 25000 } } };
    assert.deepEqual(viewChoices(two, "prop").map(c => c.id), ["Prop", "bf", "bf2"], "two: All prop and each");
    assert.deepEqual(viewChoices({}, "prop").map(c => c.id), ["Prop"], "none yet: All prop, empty");
    const fp = { accounts: { FundingPips: { size: 50000 } } };
    assert.ok(!accountsOf(fp).find(a => a.id === "FundingPips").archived, "one they set up (or restore) is theirs");
  } finally { setMemberApp(false); }
  assert.ok(!accountsOf(theirs).find(a => a.id === "FundingPips").archived, "and back in your app, yours as ever");
});
