// A book's page (#84 4b, src/lib/bookPage.js): its periods, the dashboard's figures (net, curve and peak, Won against
// break-even, Payoff), the week's trades by day, positions by idea, and the book's money in and out. The clock is fixed
// at Wednesday 18 Nov 2026, noon in India. Made-up trades with no charges, so every expected figure is worked by hand.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-18T06:30:00Z") });
const { BOOK_PERIODS, bookPeriodName, bookRange, dashOf, flowsOf, ideasOf, weekDaysOf } = await import("../../src/lib/bookPage.js");
const { parsePath, pathOf, tabOf } = await import("../../src/app/routes.js");
const { periodRange, periodName } = await import("../../src/lib/periods.js");

let n = 0;
const tr = (day, pnl, k = {}) => ({ id: `t${++n}`, source: "manual", platform: "Kite", market: "MCX Gold Mini", stockName: "Gold Mini", direction: "Long",
  entry: "72000", exitPrice: "72100", qty: "1", multiplier: 10, pnl, status: "Closed", date: day, exitDate: day, segment: "COM", entryTime: "10:00",
  behaviourFlags: [], combinedCharges: { totalInr: 0 }, ...k });

test("the periods: week from Monday, the month, the financial year from April, all time", () => {
  assert.deepEqual(BOOK_PERIODS.map(([k]) => k), ["week", "month", "fy", "all"]);
  // open-ended, as the dashboard's periods always were: a trade dated later (a typo) still counts
  assert.deepEqual(bookRange("week"), ["2026-11-16", "9999"]);
  assert.deepEqual(bookRange("month"), ["2026-11-01", "9999"]);
  assert.deepEqual(bookRange("fy"), ["2026-04-01", "9999"]);
  assert.deepEqual(bookRange("all"), ["0000", "9999"]);
  assert.deepEqual(bookRange("nonsense"), ["2026-11-01", "9999"], "anything else is the month");
  assert.equal(bookPeriodName("month"), "November");
  assert.equal(bookPeriodName("fy"), "FY 2026–27");
  assert.equal(bookPeriodName("week"), "this week");
  // All insights reads the same FY
  assert.equal(periodRange("fy")[0], "2026-04-01");
  assert.equal(periodName("fy"), "this financial year");
});

test("the dashboard: net, the curve with its peak and how far below it, Won against break-even, Payoff", () => {
  // +6,000, −2,000, +4,000 (peak +8,000), −3,000, 0: net +5,000, 3,000 below the peak
  const list = [tr("2026-11-02", 6000), tr("2026-11-03", -2000), tr("2026-11-05", 4000, { entryTime: "09:00" }), tr("2026-11-05", -3000, { entryTime: "11:00", exitTime: "12:00" }),
    tr("2026-11-10", 0), tr("2026-10-30", 50000), tr("2026-11-11", 900, { status: "Open", exitDate: "" })];
  const d = dashOf(list, "2026-11-01", "2026-11-18");
  assert.equal(d.n, 5, "October's and the open one are out; the scratch is in");
  assert.equal(d.net, 5000);
  assert.equal(d.gross, 5000);
  assert.equal(d.charges, 0);
  assert.deepEqual(d.curve.map(c => c.v), [0, 6000, 4000, 8000, 5000, 5000], "starts at 0 on the period's first day");
  assert.equal(d.curve[0].date, "2026-11-01");
  assert.deepEqual(d.peak, { v: 8000, date: "2026-11-05", i: 3 }, "the peak's index is its point on the curve");
  assert.equal(d.belowPeak, 3000);
  assert.equal(d.wins, 2); assert.equal(d.losses, 2);
  assert.equal(d.winRate, 40, "2 wins of 5 trades: a scratch is a trade, not a win (as All insights counts it)");
  assert.equal(d.avgWin, 5000); assert.equal(d.avgLoss, 2500);
  assert.equal(d.payoff, 2);
  // break-even at a 2 : 1 payoff: 2,500 ÷ (5,000 + 2,500)
  assert.ok(Math.abs(d.breakEven - 100 / 3) < 1e-9);
  assert.equal(d.first, "2026-11-02"); assert.equal(d.last, "2026-11-10");
});

test("Kite's account charges: in the net, the charges and the curve on their day, never in Won or Payoff", () => {
  const list = [tr("2026-11-02", 6000), tr("2026-11-05", -2000)];
  // AMC −1,000 on the 3rd, a refund of 300 on the 5th (after that day's trade), one outside the period
  const d = dashOf(list, "2026-11-01", "9999", [{ date: "2026-11-03", v: -1000 }, { date: "2026-11-05", v: 300 }, { date: "2026-10-30", v: -50 }]);
  assert.equal(d.net, 3300);
  assert.equal(d.charges, 700, "the trades' own (none here) and the account's, less the refund");
  assert.deepEqual(d.curve.map(c => c.v), [0, 6000, 5000, 3000, 3300]);
  assert.equal(d.belowPeak, 2700, "below the peak by the charges too, as the net is");
  assert.equal(d.winRate, 50); assert.equal(d.payoff, 3);
  assert.equal(d.n, 2, "a charge isn't a trade");
  assert.equal(d.last, "2026-11-05");
});

test("the dashboard with nothing closed, only wins, and all time", () => {
  const none = dashOf([tr("2026-10-01", 100)], "2026-11-01", "2026-11-18");
  assert.equal(none.n, 0); assert.equal(none.winRate, null); assert.deepEqual(none.curve, []); assert.equal(none.belowPeak, 0);
  const wins = dashOf([tr("2026-11-02", 100), tr("2026-11-03", 300)], "2026-11-01", "2026-11-18");
  assert.equal(wins.payoff, null, "no loss: no payoff"); assert.equal(wins.breakEven, null); assert.equal(wins.belowPeak, 0);
  const all = dashOf([tr("2026-10-02", -100), tr("2026-11-03", 300)], "0000", "2026-11-18");
  assert.equal(all.curve[0].date, "2026-10-02", "all time starts at the first trade, not year 0");
  assert.deepEqual(all.peak, { v: 200, date: "2026-11-03", i: 2 });
});

test("this week's trades by day, newest first, with each day's net", () => {
  const list = [tr("2026-11-13", 999), tr("2026-11-16", -1000, { entryTime: "09:00" }), tr("2026-11-16", 400, { entryTime: "14:00", exitTime: "15:00" }),
    tr("2026-11-18", 2500), tr("2026-11-17", 0, { status: "Open", exitDate: "" })];
  const days = weekDaysOf(list);
  assert.deepEqual(days.map(x => [x.day, x.net, x.trades.length]), [["2026-11-18", 2500, 1], ["2026-11-16", -600, 2]], "last Friday's and the open one are out");
  assert.equal(days[1].trades[0].entryTime, "14:00", "newest first within the day");
});

test("open positions by the idea they lean on; one on no idea is its own", () => {
  const o = (k) => tr("2026-11-18", 0, { status: "Open", exitDate: "", exitPrice: "", ...k });
  const mini = o({ stockName: "GOLDM26DECFUT", market: "GOLDM26DECFUT" }), petal = o({ stockName: "GOLDPETAL26NOVFUT", market: "GOLDPETAL26NOVFUT" });
  const crude = o({ stockName: "CRUDEOILM26DECFUT", market: "CRUDEOILM26DECFUT", direction: "Short" });
  const put = o({ stockName: "NIFTY26DEC24000PE", market: "NIFTY26DEC24000PE" });
  const odd = o({ stockName: "TATAMOTORS", market: "TATAMOTORS", direction: "Short" });
  const g = ideasOf([mini, crude, petal, put, odd]);
  assert.deepEqual(g.map(x => [x.name, x.side, x.trades.length]), [["Gold", "Long", 2], ["Crude", "Short", 1], ["Nifty", "Short", 1], [g[3].name, "Short", 1]]);
  assert.equal(g[2].thesis, "NIFTY", "a bought put leans the Nifty down");
  assert.equal(g[3].thesis, null);
});

test("a book's money in and out: trading deposits and withdrawals in the period, newest first", () => {
  const L = [{ date: "2026-11-06", type: "deposit", account: "Kite", amount: 100000 }, { date: "2026-11-09", type: "withdrawal", account: "Offline", amount: 20000 },
    { date: "2026-11-10", type: "deposit", account: "Offline", amount: 5000, note: "top-up" }, { date: "2026-10-20", type: "deposit", account: "Offline", amount: 1 },
    { date: "2026-11-11", type: "deposit", account: "Offline", amount: 7000, book: "investing" }, { date: "2026-11-12", type: "charge", account: "Offline", amount: 50 }];
  assert.deepEqual(flowsOf(L, "Offline", "2026-11-01", "2026-11-18"), [
    { date: "2026-11-10", kind: "deposit", v: 5000, note: "top-up" }, { date: "2026-11-09", kind: "withdrawal", v: -20000, note: "" }]);
  assert.deepEqual(flowsOf([{ date: "2026-11-06", type: "deposit", amount: 3 }], "Kite", "2026-11-01", "2026-11-18").map(f => f.v), [3], "no account: Kite's");
});

test("All insights has its own address under each book", () => {
  assert.equal(pathOf({ world: "personal", page: "insights", account: "Kite" }), "/kite/insights");
  assert.equal(pathOf({ world: "personal", page: "insights", account: "Offline" }), "/offline/insights");
  assert.equal(pathOf({ world: "personal", page: "insights", account: "All" }), "/today", "your books together have no All insights: their dashboard");
  assert.equal(parsePath("/today/insights"), null);

  assert.deepEqual(parsePath("/kite/insights"), { world: "personal", page: "insights", account: "Kite" });
  assert.deepEqual(parsePath("/offline/insights"), { world: "personal", page: "insights", account: "Offline" });
  assert.equal(parsePath("/kite/insights/x"), null);
  assert.equal(tabOf({ world: "personal", page: "insights", account: "Kite" }), "review", "Insights is one of Review's tabs (#84 4f)");
});

const { propRowsOf } = await import("../../src/lib/bookPage.js");
test("Prop's accounts: each against the line nearest to breaking, most used first; ended apart; the next payout", () => {
  const st = (k) => ({ size: 100000, rules: { max: 10, daily: 5 }, dailyAmt: 5000, dayLine: null, dayStart: null, roomNow: 5000, roomMax: 10000, balance: 100000, funded: false, ...k });
  const A = (id, k = {}) => ({ id, name: id, status: "active", phase: "p1", size: 100000, ...k });
  const rows = propRowsOf([
    { acct: A("calm"), st: st({ roomNow: 4500, roomMax: 9800 }) },                                   // daily 10% used: binds? 4,500 < 9,800 → daily
    { acct: A("deep"), st: st({ roomNow: 4000, roomMax: 3800 }) },                                   // overall 62% used, binds (3,800 < 4,000)
    { acct: A("hot"), st: st({ roomNow: 2000, roomMax: 9000 }) },                                    // daily 60% used
    { acct: A("broke"), st: st({ roomNow: -100, roomMax: 5000, breached: true }) },                  // a broken limit first of all
    { acct: A("unset"), st: null },
    { acct: A("done", { status: "passed" }), st: st({}) },
    { acct: A("payer", { phase: "funded" }), st: st({ funded: true, nextPayout: "2026-11-24" }) },
    { acct: A("cycler", { phase: "funded" }), st: st({ funded: true, cycle: { end: "2026-12-02" } }) },
  ], "2026-11-18");
  assert.deepEqual(rows.rows.map(r => r.acct.id), ["broke", "deep", "hot", "calm", "payer", "cycler", "unset"]);
  const deep = rows.rows[1];
  assert.equal(deep.binds, "overall"); assert.equal(deep.line.left, 3800); assert.ok(Math.abs(deep.line.used - 0.62) < 1e-9);
  assert.equal(rows.rows[2].binds, "daily"); assert.ok(Math.abs(rows.rows[2].line.used - 0.6) < 1e-9);
  assert.equal(rows.rows[0].line.left, 0, "past the line: nothing left, never negative");
  assert.deepEqual(rows.ended.map(x => x.acct.id), ["done"]);
  assert.equal(rows.nearest.acct.id, "broke");
  assert.equal(rows.nextPayout.acct.id, "payer", "the soonest to come");
  const both = propRowsOf([{ acct: A("later", { phase: "funded" }), st: st({ funded: true, nextPayout: "2026-11-20" }) },
    { acct: A("now", { phase: "funded" }), st: st({ funded: true, nextPayout: "2026-11-10" }) }], "2026-11-18");
  assert.equal(both.nextPayout.acct.id, "now", "one open now comes before one still to come");
  assert.equal(propRowsOf([{ acct: A("u"), st: st({ dayLevelNeeded: true, roomNow: null }) }]).rows[0].dayUnknown, true, "the day's line not known: said");
  assert.equal(propRowsOf([{ acct: A("p", { phase: "funded" }), st: st({ funded: true, nextPayout: "2026-11-01" }) }], "2026-11-18").nextPayout.payout, "2026-11-01", "one open now");
  // a typed daily level (#84 3e): the bar's 100% is what the line leaves below the day's start
  const lv = propRowsOf([{ acct: A("lv"), st: st({ dailyAmt: 5000, dayStart: 101000, dayLine: 97000, roomNow: 1000, roomMax: 9000 }) }]).rows[0];
  assert.equal(lv.line.lim, 4000); assert.ok(Math.abs(lv.line.used - 0.75) < 1e-9);
});

test("All insights on Prop has its address, for all of it and for one account", () => {
  assert.equal(pathOf({ world: "prop", page: "insights", account: "Prop" }), "/prop/insights");
  assert.equal(pathOf({ world: "prop", page: "insights", account: "a_fn" }), "/prop/insights/a_fn");
  assert.deepEqual(parsePath("/prop/insights"), { world: "prop", page: "insights", account: null });
  assert.deepEqual(parsePath("/prop/insights/a_fn"), { world: "prop", page: "insights", account: "a_fn" });
  assert.equal(tabOf({ world: "prop", page: "insights", account: "a_fn" }), "review");
});

const { marketLineAt } = await import("../../src/lib/figures.js");
test("Today's header: what's open, India time", () => {
  const at = (iso) => marketLineAt(Date.parse(iso));
  assert.equal(at("2026-11-18T04:00:00Z"), "NSE open till 15:30 · MCX till 23:55", "Wed 09:30 IST, US winter time");
  assert.equal(at("2026-11-18T03:35:00Z"), "MCX open till 23:55", "09:05: MCX only");
  assert.equal(at("2026-11-18T12:00:00Z"), "MCX open till 23:55", "17:30");
  assert.equal(at("2026-07-15T12:00:00Z"), "MCX open till 23:30", "US summer time");
  assert.equal(at("2026-11-18T18:40:00Z"), "Markets closed", "00:10 Thursday");
  assert.equal(at("2026-11-21T06:00:00Z"), "Markets closed", "a Saturday");
  // NSE holidays: MCX keeps its evening session on most (Guru Nanak Jayanti), none on a few (Christmas)
  assert.equal(at("2026-11-24T05:00:00Z"), "NSE holiday · MCX opens 17:00", "Guru Nanak Jayanti, 10:30: NSE shut, MCX's morning too");
  assert.equal(at("2026-11-24T13:00:00Z"), "MCX open till 23:55", "…18:30: MCX's evening session");
  assert.equal(at("2026-12-25T13:00:00Z"), "Markets closed", "Christmas: MCX shut all day");
  assert.equal(at("2026-01-01T12:00:00Z"), "Markets closed", "New Year's Day, 17:30: MCX has no evening session");
  assert.equal(at("2026-01-01T05:00:00Z"), "NSE open till 15:30 · MCX till 17:00", "…its morning one runs, NSE open");
});

test("NSF² Learn's Today and an account's page (#84 4g); your app's Prop unchanged", async () => {
  const { isBookPage, isLearnToday } = await import("../../src/app/tabs.js");
  const { viewOf } = await import("../../src/lib/accounts.js");
  const { ruleOfDay } = await import("../../src/lib/reviewV2.js");
  const settings = { accounts: {
    fp1: { name: "FP 100K", kind: "prop", firm: "FundingPips", program: "fp-2step", phase: "funded", size: 100000, status: "active" },
    bf1: { name: "BF 50K", kind: "prop", firm: "BrightFunded", program: "bf-2step", phase: "p1", size: 50000, status: "active" } } };
  const at = (propOnly, id, page = "dashboard", inUse = true) => ({ propOnly, world: "prop", page, settings, view: viewOf(settings, id, "prop"), viewTrades: inUse ? [{ id: "x" }] : [], propStates: [] });
  assert.equal(isLearnToday(at(true, "Prop")), true, "Learn: all the accounts are Today");
  assert.equal(isBookPage(at(true, "Prop")), false);
  assert.equal(isLearnToday(at(true, "bf1")), false, "one account: its page");
  assert.equal(isBookPage(at(true, "bf1")), true);
  assert.equal(isBookPage(at(true, "Prop", "insights")), true, "Learn's insights: a book's, by question");
  assert.equal(isLearnToday(at(true, "Prop", "dashboard", false)), false, "nothing set up or traded: the first steps");
  // one live account: the view is that account either way; the pick (Prop or the account) tells Today from its page
  const { setMemberApp } = await import("../../src/lib/accounts.js");
  setMemberApp(true); // as NSF² Learn: no built-in firms
  const one = { accounts: { bf1: settings.accounts.bf1 } };
  const pick = (account) => ({ propOnly: true, world: "prop", page: "dashboard", settings: one, account, view: viewOf(one, account, "prop"), viewTrades: [{ id: "x" }], propStates: [] });
  assert.equal(viewOf(one, "Prop", "prop").id, viewOf(one, "bf1", "prop").id);
  assert.equal(isLearnToday(pick("Prop")), true, "one account: Prop is Today");
  assert.equal(isLearnToday(pick("bf1")), false, "…and the account picked is its page");
  assert.equal(isBookPage(pick("bf1")), true);
  assert.equal(isLearnToday(pick("gone")), true, "a pick for an account that's gone: Today, as the address bar says");
  setMemberApp(false);
  assert.equal(isLearnToday(at(false, "Prop")), false, "your app: Prop's page");
  assert.equal(isBookPage(at(false, "Prop")), true);
  // a rule a day, in turn: the daily bias, then the six checklist lines; the same all day
  const days = ["2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22", "2026-11-23", "2026-11-24", "2026-11-25"].map(d => ruleOfDay(d)[0]);
  assert.equal(new Set(days.slice(0, 7)).size, 7, "seven days, seven rules");
  assert.equal(days[7], days[0], "then round again");
  assert.ok(days.includes("daily") && days.includes("ob"));
});
