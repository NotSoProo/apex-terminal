// The money figures every screen shows (#84 phase 3c, src/lib/figures.js), and the books they belong to (src/books/).
// The clock is fixed at Wednesday 18 Nov 2026, noon in India, so the month (from 1 Nov), the week (from Monday 16 Nov)
// and today are three different days, with trades before each. Trades carry no charges here, so every expected figure
// below is a round number worked out by hand, not by the code under test.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-18T06:30:00Z") });
const { accountsOf, hiddenAccountIds, MORE_ACCOUNTS, EXNESS_IDS, viewOf, PERSONAL, PROP } = await import("../../src/lib/accounts.js");
const { capitalModel } = await import("../../src/lib/capital.js");
const { today, weekStart, monthStart } = await import("../../src/lib/dates.js");
const { atRiskOf, isOwnUsdView, kiteBookStatusOf, personalShellOf, propShellOf, propStatesOf, riskOf, todayOf, viewCapOf, viewCapitalOf, weeklyCeilingOf } = await import("../../src/lib/figures.js");
const { accountIdsOf, BOOKS, bookById, booksFor, MORE_ACCOUNT_IDS, SWITCHED } = await import("../../src/books/index.js");

let n = 0;
// A made-up ₹ trade with no charges: its net is its P&L
const tr = (day, pnl, k = {}) => ({ id: `t${++n}`, source: "manual", platform: "Kite", market: "MCX Gold Mini", stockName: "Gold Mini", direction: "Long",
  entry: "72000", exitPrice: "72100", qty: "1", multiplier: 10, pnl, status: "Closed", date: day, exitDate: day, segment: "COM", entryTime: "10:00",
  behaviourFlags: [], combinedCharges: { totalInr: 0 }, ...k });
const open = (k) => tr("2026-11-18", 0, { status: "Open", exitPrice: "", exitDate: "", ...k });
const usd = (day, pnl, k = {}) => tr(day, pnl, { platform: "FundingPips", cur: "$", market: "EURUSD", stockName: "EURUSD", segment: "", combinedCharges: undefined, ...k });

const SET = { totalCapital: 1000000, dailyDDLimit: 3, monthlyDDLimit: 10, weeklyCeilingPct: 2, defaultRiskPct: 1,
  accounts: { Kite: { startCapital: 1000000, risk: 1, add: 1 }, Offline: { startCapital: 0 } } };
// Kite: +1,00,000 in October; −20,000 on 5 Nov; −6,000 Monday; −4,000 Tuesday; −5,000 and +2,000 today; one open
const TRADES = [tr("2026-10-30", 100000), tr("2026-11-05", -20000), tr("2026-11-16", -6000), tr("2026-11-17", -4000),
  tr("2026-11-18", -5000, { entryTime: "10:00" }), tr("2026-11-18", 2000, { entryTime: "11:00" }), open({ entry: "100", stopLoss: "90", qty: "10", multiplier: 1 }),
  usd("2026-11-18", -300)];
const personal = (list) => list.filter(t => t.cur !== "$");
const shellOf = (list, settings = SET, pledgedToday = 0) => {
  const capital = capitalModel(list, settings);
  return { capital, shell: personalShellOf({ personalTrades: personal(list), viewTrades: personal(list), shownTrades: list, settings, capital, pledgedToday }) };
};

test("the fixed clock: the month, the week and today are three days", () => {
  assert.deepEqual([monthStart(), weekStart(), today()], ["2026-11-01", "2026-11-16", "2026-11-18"]);
  const capital = capitalModel(TRADES, SET);
  assert.deepEqual([capital.on("2026-11-01"), capital.on("2026-11-16"), capital.on("2026-11-18"), capital.now()], [1100000, 1080000, 1070000, 1067000],
    "the capital each figure is measured against: at the open of the 1st, of Monday, of today; and now");
});

test("the shell: today, room today against the daily limit, all time, open trades", () => {
  const { shell } = shellOf(TRADES);
  assert.equal(shell.todayNet, -3000, "−5,000 + 2,000 (the $ trade isn't your ₹)");
  assert.equal(shell.todayCount, 2);
  assert.equal(shell.roomToday, 29100, "3% of ₹10.7L at today's open = 32,100, less today's 3,000");
  assert.equal(shellOf(TRADES, SET, 200000).shell.roomToday, 29100, "pledged margin never widens the daily limit (#84 3e): still 3% of ₹10.7L, less 3,000");
  assert.equal(shellOf([...TRADES, tr("2026-11-18", 8000)]).shell.roomToday, 32100, "a day in profit: the whole limit");
  assert.equal(shell.allTimePersonal, 67000);
  assert.equal(shell.dayLimit, 3);
  assert.equal(shell.openCount, 1);
  assert.equal(shell.capitalNow, 1067000);
  assert.equal(shellOf([tr("2026-11-18", 1)], { ...SET, totalCapital: 0, accounts: { Kite: { startCapital: 0 }, Offline: { startCapital: 0 } } }).shell.roomToday, null, "no capital: no room figure");
});

test("the shell: the month's drawdown, against capital on the 1st, halves risk past 40% of the limit, quarters it past 70%", () => {
  // the month so far: −33,000 on ₹11L = −3%: full risk
  assert.equal(shellOf(TRADES).shell.ddScale, 1);
  // −15,000 more (−48,000 = −4.36%): past 4% of a 10% limit
  assert.equal(shellOf([...TRADES, tr("2026-11-06", -15000)]).shell.ddScale, 0.5);
  // −45,000 more (−78,000 = −7.09%): past 7%
  assert.equal(shellOf([...TRADES, tr("2026-11-06", -45000)]).shell.ddScale, 0.25);
  // −41,000 more (−74,000 = −6.73%): only half (a quarter if measured against smaller, later capital or at a 60% line)
  assert.equal(shellOf([...TRADES, tr("2026-11-06", -41000)]).shell.ddScale, 0.5);
  // October's loss isn't this month's: −1,00,000 on 31 Oct leaves November at −3.4% (of ₹10L on the 1st): full risk
  assert.equal(shellOf([...TRADES, tr("2026-10-31", -100000)]).shell.ddScale, 1);
});

test("the shell: discipline of what's in view, and the last results", () => {
  const list = [tr("2026-11-18", 1000, { entryTime: "09:00" }), tr("2026-11-18", 1000, { entryTime: "10:00", behaviourFlags: ["Revenge trade"] }), tr("2026-11-18", -500, { entryTime: "11:00" })];
  const { shell } = shellOf(list);
  assert.equal(Math.round(shell.adherence), 67, "2 of 3 clean");
  assert.deepEqual([shell.resultRun.n, shell.resultRun.win], [1, false], "the last trade, a loss");
  assert.equal(shellOf([]).shell.adherence, null, "nothing closed: no figure");
});

test("at risk now: open trades at their stop, breakeven counted out, no stop said apart", () => {
  const r = atRiskOf([open({ entry: "100", stopLoss: "90", qty: "10", multiplier: 1 }), open({ entry: "200", stopLoss: "", qty: "1", multiplier: 1 }),
    open({ entry: "100", stopLoss: "90", stopNow: "100", qty: "5", multiplier: 1 }), tr("2026-11-18", 0, { entry: "100", stopLoss: "50" })]);
  assert.deepEqual(r, { amount: 100, noStop: 1, n: 2 }, "(100 − 90) × 10; one without a stop; the one at breakeven and the closed one don't count");
  assert.deepEqual(atRiskOf([]), { amount: 0, noStop: 0, n: 0 });
});

test("today in a view's own money", () => {
  assert.deepEqual(todayOf([usd("2026-11-18", 120), usd("2026-11-18", -20), usd("2026-11-17", 999), open({ cur: "$" })]), { net: 100, count: 2 });
});

test("the weekly ceiling: this week's ₹ against 2% of Monday's capital, open Kite positions beside it", () => {
  const capital = capitalModel(TRADES, SET);
  const w = weeklyCeilingOf({ trades: TRADES, settings: SET, capital, kiteLive: null });
  assert.equal(w.cap, 1080000, "Monday's open (not the 1st's, not today's)");
  assert.equal(w.limit, 21600);
  assert.equal(w.pnl, -13000, "Monday to today, ₹ only: −6,000 − 4,000 − 5,000 + 2,000 (not 5 Nov's −20,000)");
  assert.equal(w.used, 13000);
  assert.equal(w.usedPct, 13000 / 21600);
  assert.equal(w.room, 8600);
  assert.equal(w.showLive, false, "no Kite sync today");
  const live = weeklyCeilingOf({ trades: TRADES, settings: SET, capital, kiteLive: { syncedAt: Date.now(), positions: [{ sym: "A", pnl: -2000 }, { sym: "B", pnl: -1000 }] } });
  assert.deepEqual([live.floating, live.ifClosed, live.roomIf], [-3000, -16000, 5600]);
  assert.equal(live.usedIf, 16000 / 21600);
  assert.ok(live.showLive && live.worst === live.usedIf, "the worse of the two drives the colour");
  assert.equal(weeklyCeilingOf({ trades: TRADES, settings: SET, capital, kiteLive: { syncedAt: Date.now(), positions: [{ pnl: 0.5 }] } }).showLive, false, "under a rupee floating: not shown");
  assert.equal(weeklyCeilingOf({ trades: TRADES, settings: SET, capital, kiteLive: { syncedAt: Date.parse("2026-11-17T06:30:00Z"), positions: [{ pnl: -3000 }] } }).showLive, false, "yesterday's sync isn't today's");
  assert.equal(weeklyCeilingOf({ trades: TRADES, settings: { ...SET, weeklyCeilingPct: 0 }, capital, kiteLive: null }), null, "no ceiling set");
});

test("risk per trade: each ₹ account's % of its capital at today's open, Kite plus pledged margin, scaled in drawdown", () => {
  const S = { ...SET, accounts: { Kite: { startCapital: 1000000, risk: 1, add: 1 }, Offline: { startCapital: 200000, risk: 2 } } };
  const capital = capitalModel(TRADES, S), all = viewOf(S, PERSONAL, "personal"), kite = { margins: { collateral: 200000 } };
  const r = riskOf({ settings: S, ddScale: 1, viewCapital: capital, capital, view: all, ownUsdView: false, kiteLive: kite });
  assert.equal(r.id, "Kite", "Personal shows Kite");
  assert.equal(r.amount, 12700, "1% of Kite's ₹10.7L at today's open plus ₹2L pledged");
  assert.equal(r.oneR, 12700);
  assert.equal(r.pledged, 200000);
  assert.deepEqual(r.others.map(o => [o.id, o.pct, o.amount]), [["Offline", 2, 4000]], "Offline: 2% of its own ₹2L, no pledged margin");
  const dd = riskOf({ settings: S, ddScale: 0.5, viewCapital: capital, capital, view: all, ownUsdView: false, kiteLive: kite });
  assert.deepEqual([dd.drawdown, dd.pct, dd.amount, dd.add], [true, 0.5, 6350, 0.5], "halved in drawdown");
  // Exness on its own: 1% of its own $ capital, in $
  const E = { accounts: { ...S.accounts, ExnessUSD: { archived: false, startCapital: 5000, risk: 1 } } };
  const ec = capitalModel([], E), ev = viewOf(E, "ExnessUSD", "personal");
  const er = riskOf({ settings: E, ddScale: 0.5, viewCapital: viewCapitalOf(ec, ev, true), capital: ec, view: ev, ownUsdView: true, kiteLive: kite });
  assert.deepEqual([er.cur, er.amount, er.pct, er.drawdown], ["$", 50, 1, false], "$5,000 × 1%; drawdown is a ₹ rule");
});

test("a view's capital and 1R base", () => {
  const S = { ...SET, accounts: { ...SET.accounts, Offline: { startCapital: 200000 }, FundingPips: { size: 100000 }, FundedNext: { size: 50000 } } };
  const capital = capitalModel(TRADES, S);
  const all = viewOf(S, PERSONAL, "personal"), kite = viewOf(S, "Kite", "personal"), off = viewOf(S, "Offline", "personal"), props = viewOf(S, PROP, "prop");
  assert.equal(viewCapitalOf(capital, all, false), capital, "Personal: every ₹ account");
  assert.equal(viewCapitalOf(capital, off, false).now(), 200000, "Offline: its own ₹2L, not the pool");
  assert.equal(viewCapOf({ view: all, viewCapital: capital, ownUsdView: false, pledgedToday: 7000 }), 1270000 + 7000, "Personal: everyone's open plus pledged");
  assert.equal(viewCapOf({ view: kite, viewCapital: viewCapitalOf(capital, kite, false), ownUsdView: false, pledgedToday: 7000 }), 1077000, "Kite: its open plus pledged");
  assert.equal(viewCapOf({ view: off, viewCapital: viewCapitalOf(capital, off, false), ownUsdView: false, pledgedToday: 7000 }), 200000, "Offline: no pledged margin");
  assert.equal(viewCapOf({ view: props, viewCapital: capital, ownUsdView: false, pledgedToday: 7000 }), 150000, "prop: the accounts' sizes");
  assert.equal(isOwnUsdView(all, "personal"), false);
  assert.equal(isOwnUsdView(viewOf({ accounts: { ExnessUSD: { archived: false } } }, "ExnessUSD", "personal"), "personal"), true, "Exness on its own");
});

test("the prop accounts together: balance across them, today for what's in view", () => {
  const states = [{ acct: { id: "a" }, st: { balance: 100500, todayPnl: -200, todayCount: 2 } }, { acct: { id: "b" }, st: { balance: 50000, todayPnl: 300, todayCount: 1 } },
    { acct: { id: "c" }, st: null }]; // damaged data: left out
  assert.deepEqual(propShellOf(states, { accounts: [{ id: "a" }, { id: "b" }, { id: "c" }] }), { n: 2, balance: 150500, today: 100, todayCount: 3 });
  assert.deepEqual(propShellOf(states, { accounts: [{ id: "a" }] }), { n: 2, balance: 150500, today: -200, todayCount: 2 }, "one account in view: its today, everyone's balance");
});

test("prop states: every live prop account, archived ones out", () => {
  const S = { accounts: { FundingPips: { size: 100000, phase: "p1", start: "2026-11-01" }, FundedNext: { size: 50000, archived: true } } };
  const st = propStatesOf(S, [usd("2026-11-18", 500)]);
  assert.deepEqual(st.map(x => x.acct.id), ["FundingPips"]);
  assert.equal(st[0].st.balance, 100500, "its size plus its P&L");
});

test("Kite's own book: on Personal once Kite is in use, never on Prop or a Prop-only app", () => {
  const capital = capitalModel(TRADES, SET);
  const base = { world: "personal", propOnly: false, settings: SET, kiteLive: null, tview: TRADES, fills: [], capital };
  assert.equal(kiteBookStatusOf(base).on, true);
  assert.equal(kiteBookStatusOf({ ...base, world: "prop" }).on, false);
  assert.equal(kiteBookStatusOf({ ...base, propOnly: true }).on, false);
  assert.equal(kiteBookStatusOf({ ...base, tview: [] }).on, false, "Kite not used yet");
  assert.equal(kiteBookStatusOf({ ...base, tview: [], kiteLive: { syncedAt: Date.now() } }).on, true, "…a Kite sync counts as use");
  const off = kiteBookStatusOf({ ...base, world: "prop" });
  assert.deepEqual([off.ledger, off.now, off.overBy, off.unsorted], [null, null, 0, 0], "off: nothing worked out");
});

test("the books: one file each, plain facts, and what accounts.js derives from them", () => {
  assert.deepEqual(BOOKS.map(b => b.id), ["invest", "kite", "prop", "offline", "exness"]);
  for (const b of BOOKS) {
    for (const k of ["id", "label", "world", "cur", "accent", "accounts", "place", "editions", "sources"]) assert.ok(k in b, `${b.id} has ${k}`);
    assert.ok(["personal", "prop"].includes(b.world) && ["₹", "$"].includes(b.cur) && ["tab", "more"].includes(b.place), b.id);
  }
  const named = BOOKS.flatMap(accountIdsOf);
  assert.equal(new Set(named).size, named.length, "no account in two books");
  for (const id of named) assert.ok(accountsOf({}).some(a => a.id === id), `${id} is a built-in account`);
  assert.deepEqual(booksFor("student").map(b => b.id), ["prop"], "NSF² Learn: Prop only");
  assert.equal(bookById("nope"), null);
  // what used to be written out in accounts.js, now read from the books: the same lists
  assert.deepEqual(MORE_ACCOUNT_IDS, ["Offline"]);
  assert.deepEqual(MORE_ACCOUNTS, ["Offline"]);
  assert.deepEqual(EXNESS_IDS, ["ExnessUSD", "Exness"]);
  assert.deepEqual(SWITCHED.map(s => [s.book.id, s.account]), [["exness", "ExnessUSD"]]);
  assert.deepEqual(hiddenAccountIds({}), ["ExnessUSD", "Exness"], "Exness archived out of the box");
  assert.deepEqual(hiddenAccountIds({ accounts: { ExnessUSD: { archived: false } } }), []);
});

test("Review's Week (#84 4f): the ceiling for any week, the same figures as the live one for this week", async () => {
  const { weekCeilingOf } = await import("../../src/lib/figures.js");
  const { weekIdOf, mondayOfWeekId } = await import("../../src/lib/dates.js");
  const capital = capitalModel(TRADES, SET);
  const w = weeklyCeilingOf({ trades: TRADES, settings: SET, capital, kiteLive: null });
  const c = weekCeilingOf({ trades: TRADES, settings: SET, capital, ws: "2026-11-16", we: "2026-11-22" });
  assert.deepEqual([c.limit, c.net, c.used], [w.limit, w.pnl, w.usedPct], "this week: Monday's capital, the same net, the same share used");
  assert.equal(weekCeilingOf({ trades: TRADES, settings: { ...SET, weeklyCeilingPct: 0 }, capital, ws: "2026-11-16", we: "2026-11-22" }), null);
  assert.equal(weekIdOf("2026-11-18"), "2026-W47");
  assert.equal(weekIdOf("2026-01-01"), "2026-W01", "1 Jan 2026 is a Thursday: week 1");
  assert.equal(weekIdOf("2027-01-01"), "2026-W53", "1 Jan 2027 is a Friday: the last week of 2026");
  assert.equal(mondayOfWeekId("2026-W47"), "2026-11-16");
  assert.equal(mondayOfWeekId("2026-W01"), "2025-12-29");
  assert.equal(mondayOfWeekId(weekIdOf("2027-01-01")), "2026-12-28");
});
