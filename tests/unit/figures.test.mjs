// The money figures every screen shows (#84 phase 3c, src/lib/figures.js), checked directly on made-up data, and the
// books they belong to (src/books/).
import assert from "node:assert/strict";
import { test } from "node:test";
import { accountsOf, hiddenAccountIds, MORE_ACCOUNTS, EXNESS_IDS, viewOf, PERSONAL, PROP } from "../../src/lib/accounts.js";
import { capitalModel } from "../../src/lib/capital.js";
import { today, addDays, monthStart, weekStart } from "../../src/lib/dates.js";
import { netOf } from "../../src/lib/trades.js";
import { atRiskOf, isOwnUsdView, kiteBookStatusOf, personalShellOf, propShellOf, propStatesOf, riskOf, todayOf, viewCapOf, viewCapitalOf, weeklyCeilingOf } from "../../src/lib/figures.js";
import { accountIdsOf, BOOKS, bookById, booksFor, MORE_ACCOUNT_IDS, SWITCHED } from "../../src/books/index.js";

const T = today();
let n = 0;
// A made-up ₹ trade on an MCX contract (its charges come from the charge engine; the sums here use netOf for them)
const tr = (k) => ({ id: `t${++n}`, source: "manual", platform: "Kite", market: "MCX Gold Mini", stockName: "Gold Mini", direction: "Long", entry: "72000",
  exitPrice: "72100", qty: "1", multiplier: 10, pnl: 1000, status: "Closed", date: T, exitDate: T, segment: "COM", entryTime: "10:00", behaviourFlags: [], ...k });
const usd = (k) => tr({ platform: "FundingPips", cur: "$", market: "EURUSD", stockName: "EURUSD", segment: "", multiplier: 100000, entry: "1.1", exitPrice: "1.101", pnl: 100, ...k });
const SET = { totalCapital: 1000000, dailyDDLimit: 3, monthlyDDLimit: 10, weeklyCeilingPct: 2, accounts: { Kite: { startCapital: 1000000 }, Offline: { startCapital: 0 } } };
const sum = (list) => list.reduce((s, t) => s + netOf(t), 0);
const shellOf = (trades, settings = SET, pledgedToday = 0) => {
  const capital = capitalModel(trades, settings);
  const personal = trades.filter(t => t.cur !== "$");
  return { capital, shell: personalShellOf({ personalTrades: personal, viewTrades: personal, shownTrades: trades, settings, capital, pledgedToday }) };
};

test("the shell: today, room today against the daily limit, open trades", () => {
  const trades = [tr({ pnl: -5000, exitPrice: "71500" }), tr({ pnl: 2000, exitPrice: "72200" }), tr({ status: "Open", exitPrice: "", exitDate: "", pnl: 0 }), usd({ pnl: -300 })];
  const { capital, shell } = shellOf(trades);
  const todays = trades.slice(0, 2);
  assert.equal(shell.todayCount, 2, "today's closed ₹ trades (the $ one isn't your ₹)");
  assert.equal(shell.todayNet, sum(todays));
  assert.equal(shell.roomToday, capital.on(T) * 0.03 + Math.min(0, sum(todays)), "3% of the capital at the open, less today's loss");
  assert.equal(shell.dayLimit, 3);
  assert.equal(shell.openCount, 1);
  assert.equal(shell.capitalNow, capital.now());
  // pledged margin adds to the base, as R's does
  assert.equal(shellOf(trades, SET, 200000).shell.roomToday, (capital.on(T) + 200000) * 0.03 + Math.min(0, sum(todays)));
  // a day in profit: the room is the whole limit
  const up = shellOf([tr({ pnl: 4000 })]);
  assert.equal(up.shell.roomToday, up.capital.on(T) * 0.03);
  // no capital: no room figure
  assert.equal(shellOf([tr({})], { ...SET, totalCapital: 0, accounts: { Kite: { startCapital: 0 }, Offline: { startCapital: 0 } } }).shell.roomToday, null);
});

test("the shell: the month's drawdown halves risk past 40% of the monthly limit, quarters it past 70%", () => {
  const S = { ...SET, totalCapital: 100000, accounts: { Kite: { startCapital: 100000 }, Offline: { startCapital: 0 } } };
  const at = (pnl) => shellOf([tr({ pnl, exitPrice: "70000", date: monthStart(), exitDate: monthStart() })], S).shell.ddScale;
  assert.equal(at(-1000), 1, "1% down of a 10% limit: full risk");
  assert.equal(at(-5000), 0.5, "5% down: past 40% of the limit");
  assert.equal(at(-8000), 0.25, "8% down: past 70%");
});

test("the shell: discipline of what's in view, and the last results", () => {
  const trades = [tr({ pnl: 1000, entryTime: "09:00" }), tr({ pnl: 1000, entryTime: "10:00", behaviourFlags: ["Revenge trade"] }), tr({ pnl: -500, exitPrice: "71950", entryTime: "11:00" })];
  const { shell } = shellOf(trades);
  assert.equal(Math.round(shell.adherence), 67, "2 of 3 clean");
  assert.ok(shell.resultRun && shell.resultRun.win === false, "the last trade was a loss");
  assert.equal(shellOf([]).shell.adherence, null, "nothing closed: no figure");
});

test("at risk now: open trades at their stop, breakeven counted out, no stop said apart", () => {
  const open = (k) => tr({ status: "Open", exitPrice: "", exitDate: "", pnl: 0, ...k });
  const r = atRiskOf([open({ entry: "100", stopLoss: "90", qty: "10", multiplier: 1 }), open({ entry: "200", stopLoss: "", qty: "1", multiplier: 1 }),
    open({ entry: "100", stopLoss: "90", stopNow: "100", qty: "5", multiplier: 1 }), tr({ entry: "100", stopLoss: "50" })]);
  assert.deepEqual(r, { amount: 100, noStop: 1, n: 2 }, "(100 − 90) × 10; one without a stop; the one at breakeven and the closed one don't count");
  assert.deepEqual(atRiskOf([]), { amount: 0, noStop: 0, n: 0 });
});

test("today in a view's own money", () => {
  const list = [usd({ pnl: 120 }), usd({ pnl: -20 }), usd({ pnl: 999, date: addDays(T, -1), exitDate: addDays(T, -1) }), usd({ status: "Open", exitDate: "", pnl: 0 })];
  assert.deepEqual(todayOf(list), { net: sum(list.slice(0, 2)), count: 2 });
});

test("the prop accounts together: balance across them, today for what's in view", () => {
  const states = [{ acct: { id: "a" }, st: { balance: 100500, todayPnl: -200, todayCount: 2 } }, { acct: { id: "b" }, st: { balance: 50000, todayPnl: 300, todayCount: 1 } },
    { acct: { id: "c" }, st: null }]; // damaged data: left out
  assert.deepEqual(propShellOf(states, { accounts: [{ id: "a" }, { id: "b" }, { id: "c" }] }), { n: 2, balance: 150500, today: 100, todayCount: 3 });
  assert.deepEqual(propShellOf(states, { accounts: [{ id: "a" }] }), { n: 2, balance: 150500, today: -200, todayCount: 2 }, "one account in view: its today, everyone's balance");
});

test("prop states: every live prop account, archived ones out, damaged data doesn't stop the rest", () => {
  const S = { accounts: { FundingPips: { size: 100000, phase: "p1", start: addDays(T, -10) }, FundedNext: { size: 50000, archived: true }, a_x: { name: "X", kind: "prop", size: 10000, phase: "p1", start: "not-a-date" } } };
  const st = propStatesOf(S, [usd({ pnl: 500 })]);
  const ids = st.map(x => x.acct.id);
  assert.ok(ids.includes("FundingPips") && !ids.includes("FundedNext"), `live only (${ids})`);
  const fp = st.find(x => x.acct.id === "FundingPips").st;
  assert.equal(fp.balance, 100500, "size plus its P&L");
});

test("the weekly ceiling: this week's ₹ against a % of Monday's capital, open Kite positions beside it", () => {
  const ws = weekStart(), capital = capitalModel([], SET);
  const week = [tr({ pnl: -5000, exitPrice: "71500", date: ws, exitDate: ws }), usd({ pnl: -900 })];
  const w = weeklyCeilingOf({ trades: week, settings: SET, capital, kiteLive: null });
  const limit = capital.on(ws) * 0.02, pnl = sum(week.slice(0, 1));
  assert.equal(w.limit, limit);
  assert.equal(w.pnl, pnl, "₹ only");
  assert.equal(w.used, -pnl);
  assert.equal(w.usedPct, -pnl / limit);
  assert.equal(w.room, limit + pnl);
  assert.equal(w.showLive, false, "no Kite sync today: nothing live");
  const live = weeklyCeilingOf({ trades: week, settings: SET, capital, kiteLive: { syncedAt: Date.now(), positions: [{ sym: "X", pnl: -3000 }] } });
  assert.equal(live.floating, -3000);
  assert.equal(live.roomIf, limit + pnl - 3000);
  assert.equal(live.usedIf, (3000 - pnl) / limit);
  assert.ok(live.showLive && live.worst === live.usedIf, "the worse of the two drives the colour");
  assert.equal(weeklyCeilingOf({ trades: week, settings: SET, capital, kiteLive: { syncedAt: Date.now() - 3 * 86400e3, positions: [{ pnl: -3000 }] } }).showLive, false, "an older sync isn't today's");
  assert.equal(weeklyCeilingOf({ trades: week, settings: { ...SET, weeklyCeilingPct: 0 }, capital, kiteLive: null }), null, "no ceiling set");
});

test("risk per trade: each ₹ account's % of its capital at the open, scaled in drawdown; Kite adds pledged margin", () => {
  const S = { ...SET, defaultRiskPct: 1, accounts: { Kite: { startCapital: 1000000, risk: 1, add: 1 }, Offline: { startCapital: 200000, risk: 2 } } };
  const capital = capitalModel([], S), view = viewOf(S, PERSONAL, "personal");
  const r = riskOf({ settings: S, ddScale: 1, viewCapital: capital, capital, view, ownUsdView: false, kiteLive: null });
  assert.equal(r.id, "Kite", "Personal shows Kite");
  assert.equal(r.amount, 10000, "1% of ₹10L");
  assert.equal(r.oneR, 10000);
  assert.deepEqual(r.others.map(o => [o.id, o.pct, o.amount]), [["Offline", 2, 4000]], "Offline's differs, so it's listed");
  const dd = riskOf({ settings: S, ddScale: 0.5, viewCapital: capital, capital, view, ownUsdView: false, kiteLive: null });
  assert.ok(dd.drawdown && dd.pct === 0.5 && dd.amount === 5000, "halved in drawdown");
  const kv = viewOf(S, "Kite", "personal");
  const pledged = riskOf({ settings: S, ddScale: 1, viewCapital: viewCapitalOf(capital, kv, false), capital, view: kv, ownUsdView: false, kiteLive: { margins: { pledged: 500000 } } });
  assert.equal(pledged.account, "Kite", "one account: its name");
  assert.ok(pledged.amount >= 10000, "pledged margin can only add to Kite's base");
});

test("a view's capital and 1R base: one ₹ account's own, Personal's all together, a prop view's sizes", () => {
  const S = { ...SET, accounts: { ...SET.accounts, FundingPips: { size: 100000 }, FundedNext: { size: 50000 } } };
  const capital = capitalModel([], S);
  const all = viewOf(S, PERSONAL, "personal"), kite = viewOf(S, "Kite", "personal"), props = viewOf(S, PROP, "prop");
  assert.equal(viewCapitalOf(capital, all, false), capital, "Personal: every ₹ account");
  assert.equal(viewCapitalOf(capital, kite, false).now(), capital.of("Kite").now(), "Kite: its own");
  assert.equal(viewCapOf({ view: all, viewCapital: capital, ownUsdView: false, pledgedToday: 7000 }), capital.on(T) + 7000, "Personal adds today's pledged margin");
  assert.equal(viewCapOf({ view: props, viewCapital: capital, ownUsdView: false, pledgedToday: 7000 }), 150000, "prop: the accounts' sizes");
  assert.equal(isOwnUsdView(all, "personal"), false);
  assert.equal(isOwnUsdView(viewOf({ accounts: { ExnessUSD: { archived: false } } }, "ExnessUSD", "personal"), "personal"), true, "Exness on its own");
});

test("Kite's own book shows on Personal once Kite is in use, never on Prop or a Prop-only app", () => {
  const capital = capitalModel([], SET), kiteTrade = tr({});
  const base = { world: "personal", propOnly: false, settings: SET, kiteLive: null, tview: [kiteTrade], fills: [], capital };
  assert.equal(kiteBookStatusOf(base).on, true);
  assert.equal(kiteBookStatusOf({ ...base, world: "prop" }).on, false);
  assert.equal(kiteBookStatusOf({ ...base, propOnly: true }).on, false);
  assert.equal(kiteBookStatusOf({ ...base, tview: [] }).on, false, "Kite not used yet");
  assert.equal(kiteBookStatusOf({ ...base, tview: [], kiteLive: { syncedAt: Date.now() } }).on, true, "…a Kite sync counts as use");
  assert.equal(kiteBookStatusOf({ ...base, settings: { ...SET, accounts: { ...SET.accounts, Kite: { archived: true } } } }).on, true, "Kite can't be archived (Zerodha sync lands there)");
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
  assert.deepEqual(booksFor("owner").map(b => b.id), ["invest", "kite", "prop", "offline", "exness"]);
  assert.equal(bookById("nope"), null);
  // what used to be written out in accounts.js, now read from the books: the same lists
  assert.deepEqual(MORE_ACCOUNT_IDS, ["Offline"]);
  assert.deepEqual(MORE_ACCOUNTS, ["Offline"]);
  assert.deepEqual(EXNESS_IDS, ["ExnessUSD", "Exness"]);
  assert.deepEqual(SWITCHED.map(s => [s.book.id, s.account]), [["exness", "ExnessUSD"]]);
  assert.deepEqual(hiddenAccountIds({}), ["ExnessUSD", "Exness"], "Exness archived out of the box");
  assert.deepEqual(hiddenAccountIds({ accounts: { ExnessUSD: { archived: false } } }), []);
});
