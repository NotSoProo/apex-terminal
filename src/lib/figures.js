// The money figures every screen shows, in one place (#84 phase 3c). Each is a plain function of your data, so screens
// only display them and tests check them directly (tests/unit/figures.test.mjs). Moved from src/app/useFigures.js,
// src/app/useNeeds.js and the Dashboard's weekly ceiling as they were: the same sums, the same rules.
import { accountsOf, isOwnUsd, PERSONAL } from "./accounts.js";
import { ledgerOf } from "./capital.js";
import { riskOn } from "./risk.js";
import { today, monthStart, weekStart } from "./dates.js";
import { pledgedMarginOf } from "./investments.js";
import { stopLocked } from "./thesis.js";
import { accountState } from "./prop.js";
import { notSorted, overKite, suggestCapital } from "./kiteBook.js";
import { kiteSyncedToday } from "./needs.js";
import { isUsd, netOf, yourRiskNowOf, closedDate, isClosed, isOpen, activeFlagsOf, platformOf, cleanStreakOf, resultRunOf } from "./trades.js";

// One account's damaged data (a date written some other way) leaves its cockpit empty; it never stops the app
export const safeAccountState = (a, trades, ledger, settings) => {
  try { return accountState(a, trades, ledger, settings); } catch (e) { console.warn("nsf: couldn't work out", a?.id, e); return null; }
};

/** Where every live prop account stands against its rules (prop.js): [{ acct, st }] */
export const propStatesOf = (settings, tview) => {
  const ledger = ledgerOf(settings);
  return accountsOf(settings).filter(a => a.kind === "prop" && !a.archived).map(a => ({ acct: a, st: safeAccountState(a, tview, ledger, settings) }));
};

// One ₹ account (Kite, Offline) once each has its own capital; else, and for Personal, every ₹ account together.
// Exness ($, your own) always has its own, apart from your ₹ capital.
/** Exness on its own: a Personal view of your own $ account */
export const isOwnUsdView = (view, world) => world === "personal" && view.id !== PERSONAL && view.accounts.length === 1 && isOwnUsd(view.accounts[0]);
/** The capital behind a view: one account's own, or every ₹ account's together */
export const viewCapitalOf = (capital, view, ownUsdView) =>
  (view.cur === "₹" || ownUsdView) && view.id !== PERSONAL && view.accounts.length === 1 ? capital.of(view.id) : capital;
/** 1R's base for a view today: 1% of the capital at the open, as each trade's own R is (capital.js tradeCapital), never
 *  "now" (ST3); the Personal and Kite views add today's pledged margin, the base Kite's risk is sized on. A prop view: the
 *  accounts' sizes. */
export const viewCapOf = ({ view, viewCapital, ownUsdView, pledgedToday }) =>
  ownUsdView ? viewCapital.on(today()) : view.cur === "₹" ? viewCapital.on(today()) + (view.id === PERSONAL || view.id === "Kite" ? pledgedToday : 0)
    : view.accounts.filter(a => a.kind === "prop" && (!a.archived || view.accounts.length === 1)).reduce((s, a) => s + (a.size || 0), 0);

/** The shell's figures (your own money: every ₹ account): today, room today, the month's drawdown scale, and the
 *  discipline of what you're looking at */
export const personalShellOf = ({ personalTrades, viewTrades, shownTrades, settings, capital, pledgedToday }) => {
  const closed = personalTrades.filter(isClosed);
  const t = today();
  const todayNet = closed.filter(x => x.exitDate === t).reduce((a, x) => a + netOf(x), 0);
  const todayCount = closed.filter(x => x.exitDate === t).length;
  // Room left today: your daily loss limit less today's losses (PH1), a % of the same base as R (capital at the open
  // plus pledged margin), so a 3% limit is 3R before the day's first loss
  const dayLimit = settings.dailyDDLimit || 3, dayBase = capital.on(t) + pledgedToday;
  const roomToday = dayBase > 0 ? dayBase * dayLimit / 100 + Math.min(0, todayNet) : null;
  const allTimePersonal = closed.reduce((a, x) => a + netOf(x), 0);
  const m0 = monthStart();
  const monthNet = closed.filter(x => closedDate(x) >= m0).reduce((a, x) => a + netOf(x), 0);
  const cap = capital.on(m0);
  const monthPct = cap > 0 ? monthNet / cap * 100 : 0;
  const mLimit = settings.monthlyDDLimit || 10;
  // Drawdown mode scales each account's risk: half after 40% of the monthly limit is gone, a quarter after 70%
  const ddScale = monthPct <= -(mLimit * 0.7) ? 0.25 : monthPct <= -(mLimit * 0.4) ? 0.5 : 1;
  const all = viewTrades.filter(isClosed); // discipline, for what you're looking at: its world, firm or account
  const clean = all.filter(x => activeFlagsOf(x).length === 0).length;
  const streak = cleanStreakOf(all); // the same count as the dashboard's Discipline (DB3)
  return {
    todayNet, todayCount, roomToday, dayLimit, allTimePersonal, ddScale, streak, capitalNow: capital.now(),
    adherence: all.length ? clean / all.length * 100 : null,
    resultRun: resultRunOf(all),
    openCount: shownTrades.filter(isOpen).length,
  };
};

/** At risk now (the phone's strip): what every open trade in view would lose at its stop, your share, a stop at
 *  breakeven or better counted out; open ones without a stop said beside it, not guessed */
export const atRiskOf = (viewTrades) => {
  let amount = 0, noStop = 0, n = 0;
  for (const t of viewTrades) {
    if (!isOpen(t) || stopLocked(t)) continue;
    n++;
    const r = yourRiskNowOf(t); // at the stop where it stands now (trailed or not)
    if (r == null) noStop++; else amount += r;
  }
  return { amount, noStop, n };
};

/** Today's closed trades in a view, in its own money (Exness on its own uses this) */
export const todayOf = (viewTrades) => {
  const td = viewTrades.filter(x => isClosed(x) && x.exitDate === today());
  return { net: td.reduce((a, x) => a + netOf(x), 0), count: td.length };
};

/** Personal: what one trade may risk today, per account — its own risk % (Accounts & capital, lib/risk.js) of its
 *  capital at the start of the day, the base the journal judges each trade on (Kite: plus the margin your pledged
 *  holdings give), halved or quartered in drawdown mode; an add risks its add % on top. On Personal the sidebar shows
 *  Kite, with any account whose risk differs listed under it. */
export const riskOf = ({ settings, ddScale, viewCapital, capital, view, ownUsdView, kiteLive }) => {
  const scale = ddScale, pledgedNow = pledgedMarginOf(kiteLive);
  const lines = accountsOf(settings).filter(a => a.kind === "broker" && a.cur === "₹" && !a.archived).map(a => {
    const { per, add } = riskOn(settings, a);
    const pledged = a.id === "Kite" ? pledgedNow : 0, cap = capital.of(a.id).on(today()) + pledged;
    return { id: a.id, name: a.name, base: per, pct: per * scale, add: add * scale, amount: cap * per * scale / 100, addAmount: cap * add * scale / 100, oneR: cap / 100 };
  });
  if (ownUsdView) {
    const a = view.accounts[0], { per, add } = riskOn(settings, a), cap = viewCapital.on(today());
    return { id: a.id, name: a.name, base: per, pct: per, add, amount: cap * per / 100, addAmount: cap * add / 100, oneR: cap / 100, cur: "$", drawdown: false, others: [], account: a.name,
      capital: viewCapital.now(), pledged: 0, allTime: viewCapital.pnl };
  }
  const single = view.id !== PERSONAL ? lines.find(l => l.id === view.id) : null;
  const main = single || lines.find(l => l.id === "Kite") || lines[0];
  const others = single ? [] : lines.filter(l => l !== main && (l.pct !== main.pct || l.add !== main.add || Math.abs(l.amount - main.amount) >= 1));
  return { ...main, drawdown: scale < 1, others, account: single ? view.label : others.length ? main.name : null, capital: viewCapital.now(),
    pledged: view.id === PERSONAL || view.id === "Kite" ? pledgedNow : 0, allTime: viewCapital !== capital ? viewCapital.pnl : null };
};

/** The prop accounts together, on each firm's clock; today for what you're looking at (all prop, a firm, an account) */
export const propShellOf = (propStates, view) => {
  const live = propStates.filter(x => x.st);
  const seen = live.filter(x => view.accounts.some(a => a.id === x.acct.id));
  return { n: live.length, balance: live.reduce((s, x) => s + x.st.balance, 0), today: seen.reduce((s, x) => s + x.st.todayPnl, 0), todayCount: seen.reduce((s, x) => s + x.st.todayCount, 0) };
};

/** The weekly loss ceiling: your own money (every ₹ account) this week, against a % of your capital as it stood on
 *  Monday; with Kite's open positions at today's last sync, the week as it would stand if they were closed now (shown
 *  beside the realised figures, never mixed into them). null when there's no ceiling to show. */
export const weeklyCeilingOf = ({ trades, settings, capital, kiteLive }) => {
  const pctLimit = +settings.weeklyCeilingPct || 0;
  const ws = weekStart();
  const cap = capital.on(ws);
  if (pctLimit <= 0 || cap <= 0) return null;
  const week = trades.filter(t => isClosed(t) && !isUsd(t) && closedDate(t) >= ws);
  const pnl = week.reduce((s, t) => s + netOf(t), 0);
  const limit = cap * pctLimit / 100;
  const used = Math.max(0, -pnl);
  const usedPct = limit > 0 ? used / limit : 0;
  const room = limit + pnl; // how much more you can lose this week before the ceiling
  const live = kiteSyncedToday(kiteLive) ? (kiteLive.positions || []) : [];
  const floating = live.reduce((s, p) => s + (+p.pnl || 0), 0);
  const ifClosed = pnl + floating, roomIf = limit + ifClosed;
  const usedIf = limit > 0 ? Math.max(0, -ifClosed) / limit : 0;
  const showLive = live.length > 0 && Math.abs(floating) >= 1;
  const worst = Math.max(usedPct, showLive ? usedIf : 0);
  return { pctLimit, cap, pnl, limit, used, usedPct, room, live, floating, ifClosed, roomIf, usedIf, showLive, worst };
};

/** Kite's own book (#77): whether it shows (Personal, Kite on, and Kite in use), the month's trading capital it
 *  suggests, how far the capital you set is over what Kite holds, and the funds-statement lines left to sort */
export const kiteBookStatusOf = ({ world, propOnly, settings, kiteLive, tview, fills, capital }) => {
  const on = world === "personal" && !propOnly && accountsOf(settings).some(a => a.id === "Kite" && !a.archived)
    && (!!kiteLive || tview.some(t => platformOf(t) === "Kite"));
  const ledger = on ? ledgerOf(settings) : null;
  const now = on ? suggestCapital({ settings, ledger, trades: tview, fills, kiteLive, model: capital.account("Kite"), setDate: today() }) : null;
  const overBy = on ? overKite({ capitalNow: capital.account("Kite").now(), suggestion: now, pledged: pledgedMarginOf(kiteLive) }) : 0;
  const unsorted = on ? notSorted(ledger).length : 0;
  return { on, ledger, now, overBy, unsorted };
};
