// Prop accounts: the MT5 report reader (src/lib/mt5.js) and the rules engine (src/lib/prop.js), on a made-up report
// (tests/fixtures/make_mt5.py writes it). No browser.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { accountsOf, viewChoices, viewOf } from "../../src/lib/accounts.js";
import { ledgerOf } from "../../src/lib/capital.js";
import { buildTrades, mergeMt5, parseReport, payoutsFrom, readHtml, readReportFile, reportCheck } from "../../src/lib/mt5.js";
import { accountState, canonSymbol, firmCloseDay, firmOf, pointValue, rulesOf, runsOf, srvOffset, srvToday, utcOfSrv } from "../../src/lib/prop.js";
import { autoLinkPlans, newPlan } from "../../src/lib/plans.js";
import { netOf } from "../../src/lib/trades.js";

const FX = new URL("../fixtures/", import.meta.url);
const load = async (name) => parseReport(await readReportFile({ name, bytes: new Uint8Array(readFileSync(new URL(name, FX))) }));
test("a report chosen as a File reads, though newer browsers give every File a bytes() method", async () => {
  for (const name of ["mt5_report.xlsx", "mt5_report.html"]) {
    const file = new File([readFileSync(new URL(name, FX))], name);
    assert.equal(typeof file.bytes, "function", "this runtime's File has bytes(), as browsers do now");
    const fromFile = parseReport(await readReportFile(file));
    assert.ok(fromFile.positions.length > 0, `${name}: read, not "damaged"`);
    assert.deepEqual(fromFile.positions, (await load(name)).positions, `${name}: the same as from its bytes`);
  }
});
const near = (a, b, tol = 0.01, msg = "") => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a}`);
const byId = (list) => Object.fromEntries(list.map(t => [t.positions.join("+"), t]));

test("server clock: UTC+3 in US summer, +2 in winter; reset at 2:30 / 3:30 AM IST", () => {
  assert.equal(srvOffset("ny", Date.parse("2026-09-15T12:00:00Z")), 3);
  assert.equal(srvOffset("ny", Date.parse("2026-12-15T12:00:00Z")), 2);
  assert.equal(srvOffset("ny", Date.parse("2026-11-01T05:59:00Z")), 3, "still daylight saving until 2 AM EDT on 1 Nov");
  assert.equal(srvOffset("ny", Date.parse("2026-11-01T06:00:00Z")), 2);
  assert.equal(srvOffset("3", Date.parse("2026-12-15T12:00:00Z")), 3);
  assert.equal(utcOfSrv("2026.09.11 10:12:47"), Date.parse("2026-09-11T07:12:47Z"));
  // 00:00 server (21:00 UTC) is 02:30 IST: a loss at 01:30 IST still belongs to the previous firm day
  assert.equal(srvToday("ny", Date.parse("2026-09-10T20:00:00Z")), "2026-09-10");
  assert.equal(srvToday("ny", Date.parse("2026-09-10T21:00:00Z")), "2026-09-11");
  assert.equal(firmCloseDay({ exitDate: "2026-09-11", exitTime: "01:30" }), "2026-09-10");
  assert.equal(firmCloseDay({ exitDate: "2026-09-11", exitTime: "03:00" }), "2026-09-11");
  assert.equal(firmCloseDay({ exitDate: "2026-09-11" }), "2026-09-11", "no time: the date you gave");
});

test("instruments: broker suffixes, $ per point", () => {
  assert.equal(canonSymbol("EURUSD.r"), "EURUSD"); assert.equal(canonSymbol("EURUSDm"), "EURUSD"); assert.equal(canonSymbol("XAUUSD+"), "XAUUSD");
  assert.equal(pointValue("XAUUSD"), 100); assert.equal(pointValue("EURUSD"), 100000); assert.equal(pointValue("USOIL"), 1000);
  near(pointValue("USDCAD", 1.25), 80000, 1e-6); assert.equal(pointValue("EURJPY", 160), null, "profit in yen: unknown rate");
});

test("reads the .xlsx and the .html report the same way, and it adds up", async () => {
  for (const f of ["mt5_report.xlsx", "mt5_report.html"]) {
    const r = await load(f);
    assert.equal(r.login, "9900123", f); assert.equal(r.company, "FundingPips Corp"); assert.equal(r.server, "FundingPips-SIM1"); assert.ok(r.demo);
    assert.equal(r.positions.length, 9); assert.equal(r.orders.size, 20); assert.equal(r.deposit.amount, 100000);
    assert.deepEqual(r.withdrawals.map(w => w.amount), [-2000]);
    assert.deepEqual(reportCheck(r), { net: 6722.51, expected: 104722.51, balance: 104722.51, matches: true });
  }
  assert.throws(() => parseReport(readHtml("<table><tr><td>Something else</td></tr></table>")), /MT5 trade history report/);
});

test("positions become trades the way you traded them", async () => {
  const r = await load("mt5_report.xlsx");
  const tr = buildTrades(r, { account: "acc" });
  assert.equal(tr.length, 7);
  const t = byId(tr);
  // orders sent together: one trade, one entry, the stop as placed
  const eu = t["1003+1002"] || t["1002+1003"];
  assert.equal(eu.qty, 15); assert.equal(eu.entryLegs.length, 1); assert.equal(eu.stopLoss, 1.101); assert.equal(eu.exitType, undefined);
  assert.equal(eu.autoExit, "Stop"); near(netOf(eu), -1575);
  // added while open: two entries, the stop from the first order (the position's own stop had moved)
  const nz = t["1004+1005"];
  assert.deepEqual(nz.entryLegs.map(l => [l.qty, l.price]), [[5, 0.6], [5, 0.6005]]); assert.equal(nz.stopLoss, 0.599); assert.equal(nz.target, 0.604);
  // USDCAD: profit in CAD at the close price → $ per point per lot = 100000 / 1.3527
  const uc = t["1006"];
  near(uc.multiplier, 100000 / 1.3527, 0.1); near(uc.swap, -12.5); near(netOf(uc), 1933.51);
  assert.equal(uc.date, "2026-09-07"); assert.equal(uc.exitDate, "2026-09-08");
  // closed in two parts, the last at the target
  const xs = t["1007"];
  assert.deepEqual(xs.exitLegs.map(l => [l.qty, l.price]), [[1, 2540], [1, 2530]]); assert.equal(xs.autoExit, "Target"); assert.equal(xs.exitPrice, 2535);
  // 22:30 server time = 01:00 IST the next day; the firm still counts it on the 10th
  const late = t["1008"];
  assert.equal(late.date, "2026-09-11"); assert.equal(late.entryTime, "01:00"); assert.equal(late.srvClose.slice(0, 10), "2026-09-10");
  assert.equal(firmCloseDay(late), "2026-09-10");
  // stable ids: the same report always gives the same trades
  assert.deepEqual(buildTrades(r, { account: "acc" }).map(x => x.id), tr.map(x => x.id));
  assert.ok(tr.every(x => x.id.startsWith("mt5_9900123_") && x.cur === "$" && x.platform === "acc"));
});

test("re-imports update in place, keep your review, and pick up trades you added by hand", async () => {
  const r = await load("mt5_report.xlsx");
  const built = buildTrades(r, { account: "acc" });
  const manual = { id: "m_1", source: "manual", platform: "acc", cur: "$", stockName: "XAUUSD", market: "XAUUSD", direction: "Long", entry: "2501", exitPrice: "2519",
    qty: "1", date: "2026-09-02", entryTime: "12:33", status: "Closed", pnl: 1800, grade: "A", whyEntered: "Break and retest" };
  const first = mergeMt5([manual], built, { account: "acc" });
  assert.equal(first.added, 6); assert.equal(first.matched, 1); assert.equal(first.trades.length, 7);
  const m = first.trades.find(x => x.id === "m_1");
  assert.equal(m.source, "mt5_import"); assert.equal(m.entry, 2500); assert.equal(m.pnl, 2000); assert.equal(m.grade, "A"); assert.equal(m.whyEntered, "Break and retest");
  // your stop edit and grade survive a re-import; nothing doubles
  const edited = first.trades.map(x => x.positions?.includes("1006") ? { ...x, stopLoss: 1.348, grade: "B" } : x);
  const again = mergeMt5(edited, built, { account: "acc" });
  assert.equal(again.added, 0); assert.equal(again.updated, 0); assert.equal(again.unchanged, 7);
  const uc = again.trades.find(x => x.positions?.includes("1006"));
  assert.equal(uc.stopLoss, 1.348); assert.equal(uc.grade, "B");
  // deleted trades stay deleted
  const gone = mergeMt5([], built, { account: "acc", ignored: ["mt5:9900123:1001"] });
  assert.equal(gone.added, 6); assert.equal(gone.skipped, 1);
  // payouts become ledger entries once, waiting for the rupees
  const p = payoutsFrom(r, "acc", {});
  assert.deepEqual(Object.values(p), [{ type: "payout", account: "acc", date: "2026-09-15", amount: 0, usd: 2000, note: "Withdrawal" }]);
  assert.deepEqual(payoutsFrom(r, "acc", { ledger: p }), {});
  assert.equal(ledgerOf({ ledger: p }).length, 1, "kept although the ₹ amount isn't in yet");
});

test("the cockpit: room today and to the max line, in losses at your size", async () => {
  const r = await load("mt5_report.xlsx");
  const trades = buildTrades(r, { account: "acc" });
  const acct = accountsOf({ accounts: { acc: { name: "FP 100K", kind: "prop", firm: "FundingPips", program: "fp-2step", phase: "p1", size: 100000, start: "2026-09-01", risk: 1 } } }).find(a => a.id === "acc");
  const st = accountState(acct, trades, [], {}, Date.parse("2026-09-10T20:30:00Z")); // 23:30 server on the 10th
  near(st.balance, 106722.51);
  near(st.progress, 6722.51 / 8000, 1e-6, "8% target");
  assert.equal(st.today, "2026-09-10"); near(st.todayPnl, -505);
  // FundingPips: 5% of the day's starting balance
  near(st.dailyAmt, 0.05 * 107043.51, 0.01, "the balance when the 10th began"); near(st.roomToday, st.dailyAmt - 505);
  assert.equal(st.lossesToday, Math.floor(st.roomToday / 1000));
  near(st.myAmt, 2500, 1e-9, "your stop: half the firm's 5%"); near(st.myRoom, 1995);
  near(st.maxFloor, 90000); near(st.roomMax, 16722.51); assert.equal(st.lossesMax, 16);
  assert.ok(st.tradingDays >= 3); assert.equal(st.daysLeft, 0); assert.equal(st.ready, false);
  assert.ok(!st.breached);
  // a smaller account breaks its limits on the same trades
  const tight = accountState({ ...acct, size: 20000 }, trades, [], {}, Date.parse("2026-09-10T20:30:00Z"));
  assert.ok(tight.dailyBreach, "−$1,575 on the 3rd is over 5% of $20K");
  // FundedNext: % of the account size, so a day's profit widens the room
  const fn = accountState({ ...acct, firm: "FundedNext", program: "fn-2step" }, trades, [], {}, Date.parse("2026-09-10T20:30:00Z"));
  near(fn.dailyAmt, 5000); near(fn.roomToday, 4495);
});

test("funded accounts: payouts, next payout, weekends and consistency", async () => {
  const r = await load("mt5_report.xlsx");
  const trades = buildTrades(r, { account: "acc" });
  const acct = accountsOf({ accounts: { acc: { name: "FP Funded", kind: "prop", firm: "FundingPips", program: "fp-2step", phase: "funded", size: 100000, start: "2026-09-01", split: 80 } } }).find(a => a.id === "acc");
  const ledger = ledgerOf({ ledger: payoutsFrom(r, "acc", {}) });
  const st = accountState(acct, trades, ledger, {}, Date.parse("2026-09-16T10:00:00Z"));
  near(st.balance, 104722.51, 0.01, "the payout left the account");
  near(st.unpaid, 4722.51); near(st.share, 4722.51 * 0.8);
  assert.equal(st.lastPayout, "2026-09-15"); assert.equal(st.nextPayout, "2026-09-29");
  assert.equal(st.weekendHolds.length, 1, "GBPUSD Friday → Monday");
  assert.equal(st.tgtAmt, null);
  // the 35% best-day rule: On-Demand, and Monthly bought from 15 Aug 2026; not the default Bi-Weekly (nor Weekly)
  assert.equal(rulesOf(acct).consistency, null, "Bi-Weekly (the default plan): no best-day rule");
  assert.equal(rulesOf({ ...acct, payoutPlan: "ondemand" }).consistency, 35);
  assert.equal(rulesOf({ ...acct, payoutPlan: "monthly" }).consistency, 35, "Monthly, bought 1 Sep 2026");
  assert.equal(rulesOf({ ...acct, payoutPlan: "monthly", bought: "2026-08-01" }).consistency, null, "Monthly bought before 15 Aug: none");
  assert.equal(rulesOf({ ...acct, payoutPlan: "weekly" }).split, 60);
});

test("challenges: runs, pass rate and what they cost", () => {
  const accounts = accountsOf({ accounts: {
    a: { name: "FP P1", kind: "prop", firm: "FundingPips", program: "fp-2step", phase: "p1", status: "passed", size: 100000, start: "2026-08-01" },
    b: { name: "FP P2", kind: "prop", firm: "FundingPips", program: "fp-2step", phase: "p2", status: "passed", run: "a", size: 100000, start: "2026-08-20" },
    c: { name: "FP Funded", kind: "prop", firm: "FundingPips", program: "fp-2step", phase: "funded", run: "a", size: 100000, start: "2026-09-05" },
    d: { name: "FN P1", kind: "prop", firm: "FundedNext", program: "fn-lite", phase: "p1", status: "failed", size: 50000, start: "2026-07-01" },
  } });
  const ledger = ledgerOf({ ledger: {
    l1: { type: "fee", account: "a", date: "2026-08-01", amount: 45000 }, l2: { type: "fee", account: "d", date: "2026-07-01", amount: 25000 },
    l3: { type: "payout", account: "c", date: "2026-09-30", amount: 160000, usd: 2000 },
  } });
  const r = runsOf(accounts, ledger);
  const fp = r.runs.find(x => x.id === "a");
  assert.equal(fp.accounts.length, 3); assert.equal(fp.status, "funded"); assert.equal(fp.net, 115000);
  assert.equal(r.runs.find(x => x.id === "d").status, "failed");
  assert.equal(r.passRate, 50); assert.equal(r.costPerFunded, 70000);
});

test("two worlds: views and chips", () => {
  const settings = { accounts: { acc: { name: "FP 100K", kind: "prop", firm: "FundingPips", size: 100000 }, old: { name: "Old", kind: "prop", archived: true } } };
  assert.equal(viewOf(settings, "acc", "personal").id, "All", "a prop account asked for in Personal → Personal");
  assert.equal(viewOf(settings, "Kite", "prop").id, "Prop", "Kite asked for in Prop → All prop");
  assert.deepEqual(viewChoices(settings, "personal").map(c => c.id), ["All", "Kite"], "Offline under More, Exness archived (#84)");
  assert.deepEqual(viewChoices(settings, "prop").map(c => c.id), ["Prop", "FundingPips", "acc", "FundedNext"], "grouped by firm");
  assert.deepEqual(viewChoices({ accounts: { ...settings.accounts, FundingPips: { size: 50000 } } }, "prop").map(c => c.id), ["Prop", "FundingPips", "acc", "FundedNext"], "two FundingPips accounts: still just the accounts, no firm chip");
  // A FundedNext account named "FundedNXT 200K" is FundedNext's, not FundingPips'
  assert.equal(firmOf("FundedNXT 200K"), "FundedNext"); assert.equal(firmOf("FundedNext 100K"), "FundedNext"); assert.equal(firmOf("FundingPips 100K"), "FundingPips");
  assert.ok(viewChoices(settings, "prop", "old").some(c => c.id === "old"), "an archived account shows while you look at it");
  assert.ok(viewOf(settings, "Prop", "prop").has({ platform: "acc", cur: "$" }));
  // the old phase "challenge" reads as Phase 1
  assert.equal(accountsOf({ accounts: { FundingPips: { phase: "challenge" } } }).find(a => a.id === "FundingPips").phase, "p1");
});

test("MT5 trades link themselves to plans on their account", async () => {
  const r = await load("mt5_report.xlsx");
  const trades = buildTrades(r, { account: "acc" });
  const plan = newPlan({ platform: "acc", cur: "$", stockName: "XAUUSD", market: "XAUUSD", direction: "Short", entry: "2550", stopLoss: "2560", target: "2530", qty: "2", multiplier: 100 }, Date.parse("2026-09-09T10:00:00Z"));
  const linked = autoLinkPlans([plan, ...trades]);
  const t = linked.find(x => x.positions?.includes("1007"));
  assert.equal(t.planId, plan.id);
  assert.equal(linked.find(x => x.id === plan.id).status, "Filled");
});

test("pasted from the dashboard: same trades as the report, upgraded in place when the report comes", async () => {
  const { parsePaste, buildPasted } = await import("../../src/lib/paste.js");
  const IST = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - 5.5 * 3600e3;
  const text = readFileSync(new URL("mt5_paste.txt", FX), "utf8");
  const p = parsePaste(text, { utcOf: IST });
  assert.equal(p.rows, 9); assert.equal(p.dmy, false);
  const pasted = buildPasted(p, { account: "acc" });
  const r = await load("mt5_report.xlsx");
  const reported = buildTrades(r, { account: "acc" });
  assert.equal(pasted.length, reported.length, "grouped the same way: 7 trades");
  near(pasted.reduce((s, t) => s + netOf(t), 0), 6722.51, 0.01, "the same net result");
  for (const [a, b] of pasted.map((t, i) => [t, reported[i]])) {
    assert.equal(a.date + a.entryTime + a.stockName + a.direction + a.qty, b.date + b.entryTime + b.stockName + b.direction + b.qty);
    assert.equal(a.srvClose.slice(0, 13), b.srvClose.slice(0, 13), "on the firm's clock");
    assert.ok(a.source === "paste" && a.id.startsWith("paste_acc_"));
  }
  const xs = pasted.find(t => t.stockName === "XAUUSD" && t.direction === "Short");
  assert.equal(xs.exitPrice, 2535, "a partial close shows its last price; the profit gives the real average");
  // paste, then the report: the pasted trades take the report's numbers (and the stop you placed), nothing doubles
  const first = mergeMt5([], pasted, { account: "acc" });
  assert.equal(first.added, 7);
  const graded = first.trades.map(t => t.stockName === "NZDUSD" ? { ...t, grade: "A" } : t);
  const second = mergeMt5(graded, reported, { account: "acc" });
  assert.equal(second.matched, 7); assert.equal(second.added, 0); assert.equal(second.trades.length, 7);
  const nz = second.trades.find(t => t.stockName === "NZDUSD");
  assert.equal(nz.source, "mt5_import"); assert.equal(nz.grade, "A"); assert.equal(nz.stopLoss, 0.599, "the placed stop replaces the table's");
  // pasting again after the report: all known
  const third = mergeMt5(second.trades, pasted, { account: "acc" });
  assert.equal(third.known, 7); assert.equal(third.added, 0); assert.equal(third.trades, second.trades);
  // pasting the same table twice before any report: nothing doubles; deleted ones stay out
  assert.equal(mergeMt5(first.trades, pasted, { account: "acc" }).unchanged, 7);
  const del = pasted[0].positions.map(k => `paste:acc:${k}`);
  assert.equal(mergeMt5([], pasted, { account: "acc", ignored: del }).skipped, 1);
  // day-first tables, AM/PM times, other column orders
  const dm = parsePaste("Symbol\tType\tOpen Date\tOpen\tClosed Date\tClosed\tLots\tSL\tTP\tProfit\tCommission\nXAUUSD\nBuy\t13/10/2026, 06:39 PM\t2500\t13/10/2026, 06:49 PM\t2510\t1\t2490\t2530\t$995.00\t-$5.00", { utcOf: IST });
  assert.equal(dm.dmy, true); assert.equal(dm.positions.length, 1);
  assert.equal(dm.positions[0].openT, "2026-10-13 16:09:00"); assert.equal(dm.positions[0].sl, 2490); assert.equal(dm.positions[0].profit, 1000);
  assert.equal(parsePaste("nothing to see here", { utcOf: IST }).positions.length, 0);
});

test("FundedNext's dashboard: the table by day, trade details with times and IDs, then the report", async () => {
  const { parsePaste, buildPasted } = await import("../../src/lib/paste.js");
  const IST = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - 5.5 * 3600e3;
  const tbl = parsePaste(readFileSync(new URL("fn_paste.txt", FX), "utf8"), { utcOf: IST });
  assert.equal(tbl.format, "fn-table"); assert.equal(tbl.firm, "FundedNext"); assert.equal(tbl.rows, 9);
  const day = buildPasted(tbl, { account: "fn" });
  assert.equal(day.length, 9, "no times: every row its own trade");
  near(day.reduce((s, t) => s + netOf(t), 0), 6722.51, 0.01, "the same net result");
  assert.ok(day.every(t => t.entryTime === "" && t.exitTime === "" && t.srvClose === "" && t.quick === 0), "day only: no times, no quick trades");
  const cad = day.find(t => t.stockName === "USDCAD");
  assert.equal(cad.swap, -12.5, "swap: whatever net has beyond gross and commission");
  assert.equal(day.find(t => t.stockName === "XAUUSD" && t.direction === "Short").exitPrice, 2535, "partial close: the real average exit");
  const late = day.find(t => t.stockName === "XAUUSD" && t.direction === "Long" && t.pnl < 0);
  assert.equal(firmCloseDay(late), "2026-09-10", "the table's day is the firm's day");
  // trade details: to the second on the firm's clock, with the trade ID
  const det = parsePaste(readFileSync(new URL("fn_details.txt", FX), "utf8"), { utcOf: IST });
  assert.equal(det.format, "fn-details"); assert.equal(det.positions.length, 2);
  const withTimes = buildPasted(det, { account: "fn" });
  const g = withTimes.find(t => t.stockName === "XAUUSD");
  assert.equal(g.srvOpen, "2026-09-02 10:00:00"); assert.equal(g.entryTime, "12:30"); assert.deepEqual(g.tickets, ["1001"]);
  const local = buildPasted(parsePaste(readFileSync(new URL("fn_details.txt", FX), "utf8"), { utcOf: IST, clock: "local" }), { account: "fn" });
  assert.equal(local.find(t => t.stockName === "XAUUSD").entryTime, "10:00", "or read as this device's time");
  // table, then details: the details fill in the same trades
  const first = mergeMt5([], day, { account: "fn" });
  const graded = first.trades.map(t => t.stockName === "NZDUSD" && t.entry === 0.6 ? { ...t, grade: "A" } : t);
  const second = mergeMt5(graded, withTimes, { account: "fn" });
  assert.equal(second.updated, 2); assert.equal(second.added, 0); assert.equal(second.trades.length, 9);
  const nz = second.trades.find(t => t.stockName === "NZDUSD" && t.entry === 0.6);
  assert.equal(nz.grade, "A"); assert.equal(nz.entryTime, "11:30"); assert.deepEqual(nz.tickets, ["1004"]);
  // then the report: 9 pasted become its 7 (adds folded by trade ID and by entry price), review work kept
  const reported = buildTrades(await load("mt5_report.xlsx"), { account: "fn" });
  const third = mergeMt5(second.trades, reported, { account: "fn" });
  assert.equal(third.added, 0); assert.equal(third.matched, 7); assert.equal(third.trades.length, 7);
  assert.ok(third.trades.every(t => t.source === "mt5_import"));
  const nz2 = third.trades.find(t => t.stockName === "NZDUSD");
  assert.equal(nz2.grade, "A"); assert.equal(nz2.qty, 10);
  near(third.trades.reduce((s, t) => s + netOf(t), 0), 6722.51, 0.01, "nothing doubled");
  // pasting either again after the report: all known
  assert.equal(mergeMt5(third.trades, day, { account: "fn" }).known, 9);
  assert.equal(mergeMt5(third.trades, withTimes, { account: "fn" }).known, 2);
  // the trade IDs find the report's trade even when the clock was read wrong
  const wrong = mergeMt5([], local, { account: "fn" });
  const fixed = mergeMt5(wrong.trades, reported, { account: "fn" });
  assert.equal(fixed.matched, 2); assert.equal(fixed.trades.length, 7);
  assert.equal(fixed.trades.find(t => t.stockName === "XAUUSD" && t.pnl === 2000).entryTime, "12:30");
});

test("FundedNext's trade details copied on a phone: labels then values, the same trades as on a computer", async () => {
  const { parsePaste, buildPasted } = await import("../../src/lib/paste.js");
  const IST = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - 5.5 * 3600e3;
  const text = readFileSync(new URL("fn_phone.txt", FX), "utf8");
  const ph = parsePaste(text, { utcOf: IST });
  assert.equal(ph.format, "fn-details"); assert.equal(ph.layout, "phone"); assert.equal(ph.firm, "FundedNext");
  assert.equal(ph.rows, 4); assert.equal(ph.positions.length, 4);
  assert.equal(ph.netOff, 4, "the phone's Net PnL adds the commission back on every one");
  // the two the computer's details also have: read exactly the same
  const desk = parsePaste(readFileSync(new URL("fn_details.txt", FX), "utf8"), { utcOf: IST });
  assert.deepEqual(ph.positions.filter(p => ["1001", "1004"].includes(p.ticket)), desk.positions);
  const built = buildPasted(ph, { account: "fn" });
  const g = built.find(t => t.tickets?.[0] === "1001");
  assert.equal(g.srvOpen, "2026-09-02 10:00:00"); assert.equal(g.entryTime, "12:30"); assert.equal(g.pnl, 2000); assert.equal(g.commission, -5);
  const cad = built.find(t => t.tickets?.[0] === "1006");
  assert.equal(cad.pnl, 1996.01, "the top figure, checked against the prices (CAD at the close)"); assert.equal(cad.swap, -12.5); assert.equal(cad.commission, -50);
  near(netOf(cad), 1933.51, 0.001, "net: profit, commission and swap, not the page's Net PnL");
  assert.equal(cad.srvClose, "2026-09-08 10:00:00", "the close date written with dashes");
  const part = built.find(t => t.tickets?.[0] === "1007");
  assert.equal(part.pnl, 3000); assert.equal(part.exitPrice, 2535, "closed in parts: the real average exit, not the last price");
  const local = buildPasted(parsePaste(text, { utcOf: IST, clock: "local" }), { account: "fn" });
  assert.equal(local.find(t => t.tickets?.[0] === "1001").entryTime, "10:00", "the clock switch works the same");
  // the table first, then the phone's details: they fill in the same trades; then the report
  const day = buildPasted(parsePaste(readFileSync(new URL("fn_paste.txt", FX), "utf8"), { utcOf: IST }), { account: "fn" });
  const first = mergeMt5([], day, { account: "fn" });
  const second = mergeMt5(first.trades, built, { account: "fn" });
  assert.equal(second.updated, 4); assert.equal(second.added, 0); assert.equal(second.trades.length, 9);
  assert.equal(second.trades.find(t => t.stockName === "USDCAD").entryTime, "16:30");
  const third = mergeMt5(second.trades, buildTrades(await load("mt5_report.xlsx"), { account: "fn" }), { account: "fn" });
  assert.equal(third.added, 0); assert.equal(third.matched, 7); assert.equal(third.trades.length, 7);
  near(third.trades.reduce((s, t) => s + netOf(t), 0), 6722.51, 0.01, "nothing doubled");
  // row by row (copied from a screenshot): the same trades, keys and all
  const rowsText = readFileSync(new URL("fn_phone_rows.txt", FX), "utf8");
  const rows = parsePaste(rowsText, { utcOf: IST });
  assert.equal(rows.layout, "phone"); assert.equal(rows.rows, 4); assert.equal(rows.netOff, 4);
  assert.deepEqual(rows.positions, ph.positions, "row by row reads exactly as labels-then-values");
  assert.deepEqual(parsePaste(rowsText + text, { utcOf: IST }).positions.map(p => p.ticket), ["1001", "1004", "1006", "1007"], "both orders pasted together: each trade once");
  const rowsDay = mergeMt5(first.trades, buildPasted(rows, { account: "fn" }), { account: "fn" });
  assert.equal(rowsDay.updated, 4); assert.equal(rowsDay.added, 0);
  // a stray value in a row: that trade is left out, not read wrong; a % after the profit is fine
  const rowsBad = parsePaste(rowsText.replace("Lots\n1\n", "Lots\n1\n7\n"), { utcOf: IST });
  assert.equal(rowsBad.rows, 4); assert.equal(rowsBad.positions.length, 3);
  assert.equal(parsePaste(rowsText.replace("+$2,000.00\n+2.00%\n", "+$2,000.00\n"), { utcOf: IST }).positions[0].profit, 2000, "no %: the one amount is the profit");
  assert.equal(parsePaste(rowsText.replace("+$2,000.00\n+2.00%\n", "3\n+$2,000.00\n+2.00%\n"), { utcOf: IST }).positions[0].profit, 2000, "a stray number ahead: the amount before the %");
  assert.equal(parsePaste(rowsText.replace("-5.00 USD\n", "-5.00 USD\n7.00\n"), { utcOf: IST }).positions.filter(p => p.ticket === "1001").length, 0, "a stray after Commission's value: left out, never read as the commission");
  const tableAndRows = parsePaste(readFileSync(new URL("fn_paste.txt", FX), "utf8") + rowsText, { utcOf: IST });
  assert.equal(tableAndRows.rows, 4, "the history table's rows don't count as phone trades"); assert.equal(tableAndRows.positions.length, 4);
  const noId1 = (x) => x.replace(/Trade ID\n1001\n/, "Trade ID\n").replace(/Trade Duration\n1001\n/, "Trade Duration\n");
  const twoOrders = parsePaste(noId1(rowsText.split("Trading Cycle History").slice(0, 2).join("Trading Cycle History")) + noId1(text.split("Trading Cycle History").slice(0, 2).join("Trading Cycle History")), { utcOf: IST });
  assert.equal(twoOrders.positions.length, 1, "one trade copied both ways without its ID: once");
  // a profit read without its $ (or as "S"): still the profit; one that can't be placed counts, never fills the one before
  assert.equal(parsePaste(rowsText.replace("+$1,000.00", "+1,000.00"), { utcOf: IST }).positions.length, 4);
  const garbled = parsePaste(noId1(rowsText).replace("+$1,000.00\n+1.00%", "+S1,000.00\n+1.00%"), { utcOf: IST });
  assert.equal(garbled.rows, 4); assert.equal(garbled.positions.length, 3, "the unreadable one is counted, so the import says so");
  assert.equal(garbled.positions.find(p => p.sym === "XAUUSD").ticket, undefined, "and its ID never lands on the trade before");
  const phoneThenTable = parsePaste(rowsText + readFileSync(new URL("fn_paste.txt", FX), "utf8"), { utcOf: IST });
  assert.equal(phoneThenTable.rows, 4, "the table after the details: its rows still don't count");
  assert.equal(phoneThenTable.positions.length, 4, "and the last trade before it isn't lost");
  assert.equal(parsePaste(text + readFileSync(new URL("fn_paste.txt", FX), "utf8"), { utcOf: IST }).positions.length, 4, "the same after the grouped copy");
  const tableNoPct = readFileSync(new URL("fn_paste.txt", FX), "utf8").replace(/^[+\-\u2212]?\d+(\.\d+)?%\n/gm, "");
  const noPct = parsePaste(rowsText + tableNoPct, { utcOf: IST });
  assert.equal(noPct.rows, 4); assert.equal(noPct.positions.length, 4, "a table without its % column: passed over too");
  // the side before the symbol, row by row: still a start, and never leaks into the trade before
  const sideFirstRows = parsePaste(noId1(rowsText).replace("NZDUSD\nBuy\n", "Buy\nNZDUSD\n"), { utcOf: IST });
  assert.equal(sideFirstRows.positions.length, 4); assert.equal(sideFirstRows.positions.find(p => p.sym === "XAUUSD").ticket, undefined);
  // other ways it can come: no section titles, the side before the labels, "Swap:", a # on the ID, a button's text in
  // between, a JPY pair, a correct Net PnL
  const jpy = parsePaste(["USDJPY", "Sell", "Swap:", "Commission:", "Net PnL:", "$400.80", "+0.20%", "0.00 USD", "-10.00 USD", "$390.80", "Lots", "Open Price", "Close Price",
    "Open Time", "Close Time", "2", "150.00000", "Done", "149.70000", "2026.12.01 10:00:00", "2026-12-01 11:30:00", "Trade ID", "Trade Duration", "#5550001", "1:30:00"].join("\n"), { utcOf: IST });
  assert.equal(jpy.positions.length, 1); assert.equal(jpy.netOff, 0);
  const j = buildPasted(jpy, { account: "fn" })[0];
  assert.equal(j.direction, "Short"); assert.equal(j.qty, 2); assert.equal(j.pnl, 400.8); assert.deepEqual(j.tickets, ["5550001"]);
  near(netOf(j), 390.8, 0.001); assert.equal(j.srvOpen, "2026-12-01 10:00:00");
  // the profit is the top figure as it is, also for a part close whose last fill sits a commission past the average
  const PH = (top, extra = {}) => ["Trading Cycle History", "XAUUSD", "Swap", "Commission", "Net PnL", "Buy", ...(extra.beforeTop || []), top, "+2.00%", ...(extra.afterPct || []), "0.00 USD", "-5.00 USD",
    "$1995.00", ...(extra.afterNet || []), "Trade summary", "Lots", "Open Price", "Close Price", "Open Time", "Close Time", ...(extra.beforeLots || []), "1", "2500.00000", extra.close || "2520.00000",
    "2026.09.02 10:00:00", "2026-09-02 12:00:00", "Trade details", ...(extra.beforeId || []), "Trade ID", "Trade Duration", "1001", "2:00:00"];
  const read = (lines) => parsePaste(lines.join("\n"), { utcOf: IST });
  assert.equal(read(PH("$1995.00")).positions[0].profit, 1995, "no guessing: the top figure is the profit");
  const parts = read(PH("$1505.00", { close: "2515.10000" })).positions[0];
  assert.equal(parts.profit, 1505); assert.equal(parts.closeP, 2515.05, "the average exit from the profit");
  // stray things copied along: a % after the Net PnL, a number ahead of the profit, a button's text, a title missing
  assert.equal(read(PH("$2000.00", { afterNet: ["+2.01%"] })).positions[0].comm, -5);
  assert.equal(read(PH("$2000.00", { beforeTop: ["1"] })).positions[0].profit, 2000, "the profit is the amount right before its %");
  assert.deepEqual(read(PH("$2000.00", { beforeId: ["Copy"] })).positions[0].ticket, "1001", "a button's text doesn't start a trade or lose the ID");
  const own = (id) => PH("$2000.00").map(t => t === "1001" ? id : t);
  const noTitle = read([...own("1"), ...own("2").map(t => t === "Trade summary" ? "Summary" : t), ...own("3")]);
  assert.equal(noTitle.rows, 3); assert.equal(noTitle.positions.length, 3, "a section title copied as \"Summary\" starts no trade of its own");
  // a value the slots can't place: that trade is left out, not read wrong, and rows says so
  const shifted = read(PH("$2000.00", { afterPct: ["$5.00"] }));
  assert.equal(shifted.format, "fn-details"); assert.equal(shifted.rows, 1); assert.equal(shifted.positions.length, 0, "an amount after the % shifts the amounts");
  assert.equal(read(PH("$2000.00", { beforeLots: ["13"] })).positions.length, 0, "a number too many among lots and prices");
  assert.equal(read(PH("$2000.00").map(t => t === "2500.00000" ? "$2500.00" : t)).positions.length, 0, "a price must be a plain number");
  assert.equal(read(PH("$2000.00").map(t => t === "0.00 USD" ? "-" : t)).positions[0].swap, 0, "a dash for no swap");
  // the side ahead of the symbol, for one trade or the next of several
  const sideFirst = read(["Buy", "XAUUSD", "Swap", "Commission", "Net PnL", "$2000.00", "+2.00%", "0.00 USD", "-5.00 USD", "$2005.00", "Lots", "Open Price", "Close Price", "Open Time", "Close Time",
    "1", "2500", "2520", "2026.09.02 10:00:00", "2026.09.02 12:00:00", "Sell", "EURUSD", "Swap", "Commission", "Net PnL", "$500.00", "+0.50%", "0.00 USD", "-25.00 USD", "$525.00",
    "Lots", "Open Price", "Close Price", "Open Time", "Close Time", "5", "1.10100", "1.10000", "2026.09.03 15:00:00", "2026.09.03 15:30:00"]);
  assert.deepEqual(sideFirst.positions.map(p => `${p.sym} ${p.side} ${p.profit}`), ["XAUUSD buy 2000", "EURUSD sell 500"]);
  // the computer's details and the phone's in one paste: all of them, each on its own clock setting
  const both = parsePaste(readFileSync(new URL("fn_details.txt", FX), "utf8") + PH("$1000.00").map(t => ({ XAUUSD: "NZDUSD", "1": "5", "2500.00000": "0.60000", "2520.00000": "0.60200",
    "2026.09.02 10:00:00": "2026.09.05 09:00:00", "2026-09-02 12:00:00": "2026-09-05 11:00:00", "1001": "1010", "-5.00 USD": "-25.00 USD" })[t] || t).join("\n"), { utcOf: IST, phoneClock: "local" });
  assert.equal(both.layout, "both"); assert.equal(both.rows, 3); assert.deepEqual(both.positions.map(p => p.ticket), ["1001", "1004", "1010"]);
  assert.equal(both.positions[0].openT, "2026-09-02 10:00:00", "the computer's on the firm's clock");
  assert.equal(both.positions[2].openT, "2026-09-05 06:30:00", "the phone's read as India time");
  const DESK = readFileSync(new URL("fn_details.txt", FX), "utf8");
  const twice = parsePaste(DESK + text, { utcOf: IST });
  assert.equal(twice.rows, 4); assert.deepEqual(twice.positions.map(p => p.ticket), ["1001", "1004", "1006", "1007"], "the same trade ID on both: once");
  assert.deepEqual(twice.positions.slice(0, 2).map(p => p.id), desk.positions.map(p => p.id), "kept under the key earlier pastes know it by");
  assert.equal(twice.netOff, 4, "the phone's copies are still why the note shows");
  // and saved: nothing doubles, after the computer's details or after the table
  const saveDesk = mergeMt5([], buildPasted(desk, { account: "fn" }), { account: "fn" });
  const thenBoth = mergeMt5(saveDesk.trades, buildPasted(twice, { account: "fn" }), { account: "fn" });
  assert.equal(thenBoth.added, 2); assert.equal(thenBoth.unchanged, 2); assert.equal(thenBoth.trades.length, 4);
  const afterTable = mergeMt5(first.trades, buildPasted(twice, { account: "fn" }), { account: "fn" });
  assert.equal(afterTable.updated, 4); assert.equal(afterTable.added, 0); assert.equal(afterTable.trades.length, 9);
  // the same trade on both without its ID: still once; two alike trades in one layout stay two
  const noIds = (t) => t.replace(/Trade ID\n:\n100[14]\n/g, "").replace(/Trade Duration\n100[14]\n/g, "Trade Duration\n");
  const both2 = parsePaste(noIds(DESK) + noIds(text), { utcOf: IST });
  assert.equal(both2.positions.length, 4); assert.equal(both2.rows, 4); assert.equal(both2.positions.filter(p => p.ticket).length, 2, "the IDs really were taken out");
  assert.equal(parsePaste(noIds(text) + noIds(text), { utcOf: IST }).positions.length, 6, "alike trades in one layout: two each, as before");
  // a copy that couldn't be read doesn't count against a copy of it that could
  const brokenDesk = DESK.replace("Lots\n1\n", "Lots\n");
  const halfBroken = parsePaste(brokenDesk + text, { utcOf: IST });
  assert.equal(halfBroken.positions.length, 4); assert.equal(halfBroken.rows, 4);
  // a duration written another way: the trade and its ID still come in
  const longDur = parsePaste(text.replace("1001\n2:00:00", "1001\n1d 02:00:00"), { utcOf: IST });
  assert.equal(longDur.positions.length, 4); assert.equal(longDur.positions[0].ticket, "1001");
  // another firm's table that happens to look like a phone trade start: its own reader still gets it
  const caps = parsePaste("SYMBOL\tTYPE\tOPEN TIME\tOPEN\tCLOSE TIME\tCLOSE\tTP\tSL\tVOLUME\tCOMMISSION\tPROFIT\nEURUSD\tSell\t9/2/2026, 14:05\t1.10250\t9/2/2026, 14:35\t1.10100\t-\t-\t1\t-$5.00\t$145.00", { utcOf: IST });
  assert.equal(caps.format, "fp-table"); assert.equal(caps.positions.length, 1);
  // no profit at the top: the price move
  assert.equal(parsePaste(["XAUUSD", "Swap", "Commission", "Buy", "0.00 USD", "-5.00 USD", "Lots", "Open Price", "Close Price", "Open Time", "Close Time",
    "1", "2500", "2520", "2026.09.02 10:00:00", "2026.09.02 12:00:00"].join("\n"), { utcOf: IST }).positions[0].profit, 2000);
  // not a trade: nothing
  assert.equal(parsePaste("Open Time\nClose Time\nsomething else", { utcOf: IST }).positions.length, 0);
  assert.equal(parsePaste(text.replace("2026.09.02 10:00:00", "2026.13.02 10:00:00"), { utcOf: IST }).positions.length, 3, "a date that can't be: that trade left out");
});

// ── What's open now (floating P&L) in the daily room ──
import { accountState as stateOf, floatingOf, srvToMs, srvToday as firmToday } from "../../src/lib/prop.js";

test("the report's open positions: their Profit and Swap, at the report's time", async () => {
  const html = new TextDecoder("utf-16").decode(readFileSync(new URL("mt5_report.html", FX)));
  const row = (cells) => `<tr align="right">${cells.map(c => `<td>${c}</td>`).join("")}</tr>`;
  const open = `<tr align="center"><th colspan="13"><div><b>Open Positions</b></div></th></tr>`
    + row(["Time", "Position", "Symbol", "Type", "Volume", "Price", "S / L", "T / P", "Market Price", "Swap", "Profit", "Comment"])
    + row(["2026.09.16 09:10:00", "9001", "XAUUSD", "buy", "1", "2 600.00", "2 590.00", "", "2 596.10", "-1.20", "-390.00", ""])
    + row(["2026.09.16 09:30:00", "9002", "EURUSD", "sell", "1", "1.10000", "", "", "1.09990", "0", "10.00", ""]);
  const r = parseReport(readHtml(html.replace(/<\/table>(?![\s\S]*<\/table>)/, open + "</table>")));
  assert.equal(r.openCount, 2);
  assert.equal(r.floating, -381.2);
  assert.equal(r.floating != null && r.generated, "2026-09-16 10:00");
});

test("an open loss comes off today's room until the firm's day ends; an open profit adds nothing", () => {
  const acct = { id: "FP", kind: "prop", firm: "FundingPips", program: "fp-2step", phase: "p1", size: 100000, start: "2026-11-01", tz: "ny", risk: 1 };
  const now = srvToMs("2026-11-12 10:00:00", "ny");
  const T = (id, net) => ({ id, platform: "FP", cur: "$", status: "Closed", date: "2026-11-12", exitDate: "2026-11-12", srvOpen: "2026-11-12 08:00:00", srvClose: "2026-11-12 09:00:00", pnl: net, commission: 0, swap: 0 });
  const at = (s) => srvToMs(s, "ny");
  const st = (floating) => stateOf(acct, [T("a", -1000)], [], { floating: floating ? { FP: floating } : {} }, now);
  assert.equal(st(null).roomNow, 4000, "$5,000 limit less the $1,000 closed loss");
  const s1 = st({ v: -1500, at: at("2026-11-12 09:55:00") });
  assert.equal(s1.roomNow, 2500); assert.equal(s1.roomToday, 4000, "the closed-only figure stays");
  assert.equal(s1.lossesToday, 2, "two more $1,000 losses fit in $2,500");
  assert.equal(st({ v: 800, at: at("2026-11-12 09:55:00") }).roomNow, 4000, "an open profit isn't room until it's closed");
  assert.equal(st({ v: -1500, at: at("2026-11-11 23:50:00") }).roomNow, 4000, "yesterday's (server day) is gone at the reset");
  assert.equal(floatingOf({ floating: { FP: { v: -1, at: now + 3600e3 } } }, acct, now), null, "not from the future");
  assert.equal(firmToday("ny", at("2026-11-12 00:00:30")), "2026-11-12", "server midnight starts the firm's day");
});

import { reportMs } from "../../src/lib/prop.js";

test("an open figure from before a trade closed is set aside, not counted twice", () => {
  const acct = { id: "FP", kind: "prop", firm: "FundingPips", program: "fp-2step", phase: "funded", size: 100000, start: "2026-11-01", tz: "ny", risk: 1 };
  const now = srvToMs("2026-11-12 13:00:00", "ny");
  const closed = (t) => ({ id: "c", platform: "FP", cur: "$", status: "Closed", date: "2026-11-12", exitDate: "2026-11-12", srvOpen: "2026-11-12 09:00:00", srvClose: `2026-11-12 ${t}`, pnl: -400, commission: 0, swap: 0 });
  const s = { floating: { FP: { v: -400, at: srvToMs("2026-11-12 10:00:00", "ny") } } };
  const after = stateOf(acct, [closed("12:00:00")], [], s, now);
  assert.equal(after.roomNow, 4600, "the −$400 is in today's P&L now, once");
  assert.equal(after.floating, null); assert.equal(after.floatingStale, true);
  const before = stateOf(acct, [closed("09:30:00")], [], s, now);
  assert.equal(before.roomNow, 4200, "a trade closed before the figure: both count");
  assert.equal(before.floatingStale, false);
});

test("a report's time: server time, or the PC's (India) when that reads as the future", () => {
  const now = Date.UTC(2026, 10, 12, 6, 0); // 11:30 IST, 08:00 server (UTC+2)
  assert.equal(reportMs("2026-11-12 07:45:00", "ny", now), Date.UTC(2026, 10, 12, 5, 45), "server time, 15 minutes ago");
  assert.equal(reportMs("2026-11-12 11:20:00", "ny", now), Date.UTC(2026, 10, 12, 5, 50), "11:20 can't be server time yet: it's India's");
  assert.equal(reportMs("2026-11-12 23:00:00", "ny", now), null, "the future either way");
});

test("FundedNext trade details: a copy that lost the space between the date and the time still reads", async () => {
  const { parsePaste: pp } = await import("../../src/lib/paste.js");
  const text = ["Trading Cycle History", "XAGUSD", "Sell", "+$6588.75", "+9.98%", "Swap", "0.00 USD", "Commission", "-1.06 USD", "Net PnL", "+$6589.81",
    "Trade summary", "", "Lots", "0.25", "Open Price", "52.80300", "Close Price", "47.53200", "Open Time", "2026.11.1114:15:54", "Close Time", "2026-11-16 06:19:04",
    "Trade details", "", "Trade ID", "292257101", "Trade Duration", "112:03:10"].join("\n");
  const r = pp(text, {});
  assert.equal(r.positions.length, 1);
  const p = r.positions[0];
  assert.deepEqual([p.side, p.vol, p.openT, p.closeT, p.profit, p.comm, p.ticket], ["sell", 0.25, "2026-11-11 14:15:54", "2026-11-16 06:19:04", 6588.75, -1.06, "292257101"]);
  assert.equal(r.netOff, 1, "the page's Net PnL adds the commission back again");
});

test("FundedNext trade details: every label first, then every value, a heading among the labels", async () => {
  const { parsePaste: pp } = await import("../../src/lib/paste.js");
  const text = ["XAUUSD", "Sell", "+$1234.00", "+0.88%", "Swap", "Commission", "Net PnL", "Trade summary", "Lots", "Open Price", "Close Price", "Open Time", "Close Time",
    "0.00 USD", "-5.85 USD", "+$1239.85", "1", "3,657.64000", "3,645.30000", "2026.11.23 20:01:45", "2026-11-24 09:47:07",
    "Trade details", "Trade ID", "Trade Duration", "123456789", "13:45:22"].join("\n");
  const r = pp(text, {});
  assert.equal(r.positions.length, 1);
  const p = r.positions[0];
  assert.deepEqual([p.side, p.vol, p.openP, p.closeP, p.openT, p.closeT, p.profit, p.comm, p.ticket],
    ["sell", 1, 3657.64, 3645.3, "2026-11-23 20:01:45", "2026-11-24 09:47:07", 1234, -5.85, "123456789"]);
  assert.equal(r.netOff, 1, "the page's Net PnL adds the commission back again");
  // the labels with no values at all: still one trade that couldn't be read, not a wrong one
  const cut = pp(text.split("\n").slice(0, 13).join("\n"), {});
  assert.equal(cut.positions.length, 0); assert.equal(cut.rows, 1);
});

test("FundedNext trade details, every label first: an amount missing leaves the trade unread, never shifted", async () => {
  const { parsePaste: pp } = await import("../../src/lib/paste.js");
  const lines = ["XAUUSD", "Sell", "+$1234.00", "+0.88%", "Swap", "Commission", "Net PnL", "Trade summary", "Lots", "Open Price", "Close Price", "Open Time", "Close Time",
    "0.00 USD", "-5.85 USD", "+$1239.85", "1", "3,657.64000", "3,645.30000", "2026.11.23 20:01:45", "2026-11-24 09:47:07",
    "Trade details", "Trade ID", "Trade Duration", "123456789", "13:45:22"];
  for (const gone of ["0.00 USD", "-5.85 USD", "+$1239.85"]) {
    const r = pp(lines.filter(l => l !== gone).join("\n"), {});
    assert.equal(r.positions.length, 0, `${gone} missing: not read`); assert.equal(r.rows, 1);
  }
  // the grouped copy (labels, then their values, section by section) the same way
  const grouped = ["XAUUSD", "Swap", "Commission", "Net PnL", "Buy", "$2000.00", "+2.00%", "-5.00 USD", "$2005.00", "Trade summary", "Lots", "Open Price", "Close Price",
    "Open Time", "Close Time", "1", "2500.00000", "2520.00000", "2026.09.02 10:00:00", "2026-09-02 12:00:00"];
  assert.equal(pp(grouped.join("\n"), {}).positions.length, 0, "a missing swap value: the profit never taken for it");
  // an amount and the profit's % both lost: the profit ($) still never taken for a swap or commission
  for (const gone of ["0.00 USD", "-5.85 USD"]) {
    const r = pp(lines.filter(l => l !== gone && l !== "+0.88%").join("\n"), {});
    assert.equal(r.positions.length, 0, `${gone} and the % missing: not read`);
  }
  assert.equal(pp(grouped.filter(l => l !== "+2.00%").join("\n"), {}).positions.length, 0);
});
