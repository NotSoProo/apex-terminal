// BrightFunded (prop.js programs, the CET clock) and a member's app starting with only their own prop accounts
// (accounts.js setMemberApp). Made-up accounts and trades.
import assert from "node:assert/strict";
import { test } from "node:test";
import { accountsOf, setMemberApp, viewChoices } from "../../src/lib/accounts.js";
import { accountState, canonSymbol, defaultProgram, defaultTz, firmCloseDay, firmOf, programsFor, rulesOf, srvOffset, srvToday, utcOfSrv } from "../../src/lib/prop.js";
import { buildPasted, parsePaste } from "../../src/lib/paste.js";
import { buildTrades, mergeMt5 } from "../../src/lib/mt5.js";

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

// Made-up rows in BrightFunded's trade history layout, as copied from its dashboard: the "PNL Card" column copies as
// nothing, then "undefined" on its own line
const BF_TABLE = [
  "Trade\tAction\tSymbol\tVolume\tOpen Time\tClose Time\tOpen Price\tClose Price\tProfit\tPNL Card",
  "#7700003\tSell\tXAU/USD\t10\t04.11.2026 17:52 PM\t04.11.2026 18:02 PM\t$4,000.00\t$4,010.00\t-$100.40\t", "undefined",
  "#7700002\tBuy\tUSD/CAD\t200000\t03.11.2026 22:58 PM\t04.11.2026 02:54 AM\t$1.40000\t$1.40200\t$279.31\t", "undefined",
  "#7700001\tSell\tUSD/JPY\t100000\t03.11.2026 09:05 AM\t03.11.2026 12:00 PM\t¥150.000\t¥150.150\t-$102.90\t", "undefined",
].join("\n");
const IST = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - 5.5 * 3600e3; // the phone it was looked at on: India

test("BrightFunded's dashboard table: units to lots, India time to the firm's clock, commission from the profit", () => {
  assert.equal(canonSymbol("XAU/USD"), "XAUUSD"); assert.equal(canonSymbol("USD/JPY"), "USDJPY"); assert.equal(canonSymbol("EURUSD.r"), "EURUSD");
  const r = parsePaste(BF_TABLE, { tz: "cet", clock: "local", utcOf: IST });
  assert.deepEqual([r.format, r.firm, r.rows, r.positions.length], ["bf-table", "BrightFunded", 3, 3]);
  const by = Object.fromEntries(r.positions.map(p => [p.ticket, p]));
  const g = by["7700003"];
  assert.deepEqual([g.sym, g.side, g.vol, g.openP, g.closeP], ["XAUUSD", "sell", 0.1, 4000, 4010], "10 of gold is 0.1 lots; prices without their $ and commas");
  assert.deepEqual([g.openT, g.closeT], ["2026-11-04 13:22:00", "2026-11-04 13:32:00"], "5:52 PM in India is 1:22 PM in CET (winter)");
  assert.deepEqual([g.profit, g.comm, g.swap], [-100, -0.4, 0], "the price move −$100; the other 40¢ of the −$100.40 is commission");
  const c = by["7700002"];
  assert.equal(c.vol, 2); near(c.profit, 285.31); near(c.comm, -6, 0.011, "$3 a lot");
  assert.deepEqual([c.openT, c.closeT], ["2026-11-03 18:28:00", "2026-11-03 22:24:00"], "02:54 AM is 2:54 at night, the next day in India");
  const j = by["7700001"];
  assert.equal(j.vol, 1); near(j.profit, -99.9); near(j.comm, -3, 0.011, "a yen pair: the move in $ at the close");
  assert.equal(j.openT, "2026-11-03 04:35:00", "09:05 AM");
  assert.ok(r.dmy, "03.11.2026 is 3 November: day first, as BrightFunded shows it");
  // the firm's clock, when the page shows that instead
  assert.equal(parsePaste(BF_TABLE, { tz: "cet", clock: "server" }).positions.find(p => p.ticket === "7700003").openT, "2026-11-04 17:52:00");
  // nothing like it: not read as BrightFunded's
  assert.notEqual(parsePaste("Trade\tAction\nfoo\tbar").format, "bf-table");
});

test("pasted BrightFunded trades: saved once, and the MT5 report finds them by their number whatever the clock", () => {
  const parsed = parsePaste(BF_TABLE, { tz: "cet", clock: "local", utcOf: IST });
  const built = buildPasted(parsed, { account: "bf", tz: "cet" });
  assert.equal(built.length, 3); assert.ok(built.every(t => t.source === "paste" && t.platform === "bf" && t.tickets?.length === 1));
  const gold = built.find(t => t.tickets[0] === "7700003");
  assert.deepEqual([gold.stockName, gold.direction, gold.entryTime, gold.date], ["XAUUSD", "Short", "17:52", "2026-11-04"], "shown in India time");
  near(gold.pnl + gold.commission + gold.swap, -100.4, 0.011, "the net is the dashboard's profit");
  let m = mergeMt5([], built, { account: "bf" });
  assert.equal(m.added, 3);
  assert.equal(mergeMt5(m.trades, buildPasted(parsed, { account: "bf", tz: "cet" }), { account: "bf" }).added, 0, "pasted again: nothing doubled");
  // the report, on a different clock (an hour off): its position 7700003 is the pasted #7700003
  const pos = { id: "7700003", sym: "XAUUSD", side: "sell", vol: 0.1, openT: "2026-11-04 14:22:05", openP: 4000, sl: 4020, tp: null, closeT: "2026-11-04 14:32:10", closeP: 4010, comm: -0.4, fee: 0, swap: 0, profit: -100 };
  const report = buildTrades({ login: "555", positions: [pos], orders: new Map(), deals: [] }, { account: "bf", tz: "cet" });
  const after = mergeMt5(m.trades, report, { account: "bf" });
  assert.deepEqual([after.added, after.matched], [0, 1], "upgraded in place, not added beside it");
  assert.equal(after.trades.filter(t => t.stockName === "XAUUSD").length, 1);
  assert.equal(+after.trades.find(t => t.stockName === "XAUUSD").stopLoss, 4020, "with the stop the report knows");
});
