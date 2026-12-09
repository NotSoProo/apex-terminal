// The money figures every screen shows, in one place (#84 phase 3c). Each is a plain function of your data, so screens
// only display them and tests check them directly (tests/unit/figures.test.mjs). Moved from src/app/useFigures.js,
// src/app/useNeeds.js and the Dashboard's weekly ceiling as they were: the same sums, the same rules.
import { accountsOf, isOwnUsd, PERSONAL } from "./accounts.js";
import { dayBaseOf, ledgerOf } from "./capital.js";
import { riskOn } from "./risk.js";
import { cmp, today, weekStart, addDays, istYmd, isTradingDay } from "./dates.js";
import { pledgedMarginOf } from "./investments.js";
import { stopLocked } from "./thesis.js";
import { accountState } from "./prop.js";
import { kiteBookOf, notSorted, overKite, suggestCapital, twrDaily, twrDetailOf } from "./kiteBook.js";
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
  ownUsdView ? dayBaseOf(viewCapital, today()) : view.cur === "₹" ? dayBaseOf(viewCapital, today()) + (view.id === PERSONAL || view.id === "Kite" ? pledgedToday : 0)
    : view.accounts.filter(a => a.kind === "prop" && (!a.archived || view.accounts.length === 1)).reduce((s, a) => s + (a.size || 0), 0);

// The day's base (#84 3d): capital.js, where R's capital is worked out too
export { dayBaseOf };
/** The week's base (#84 3d): capital at Monday's start, less any money taken out since; money put in counts from next
 *  Monday */
export const weekBaseOf = (capital, ws, d = today()) => {
  const start = capital.startOf(ws), flows = (capital.on(d) - capital.pnlBefore(d)) - (start - capital.pnlBefore(ws));
  return start + Math.min(0, flows);
};

/** The month's drawdown cut (#84 3d): this month's loss on your ₹ books against capital on the 1st (no pledged margin).
 *  Past 40% of the monthly limit, risk per trade halves; past 70%, it quarters. Once cut it holds until the month's
 *  loss is back under 25% of the limit (from half) or 55% (from a quarter), or the month ends. A month that closed
 *  past 70% starts the next at half, held until the new month is up 25% of the limit. Worked out day by day from the
 *  1st, so it's the same on every device and never flips back and forth on one trade. */
export const drawdownOf = ({ closed, capital, settings, day = today() }) => {
  const L = +settings.monthlyDDLimit || 10, m0 = `${day.slice(0, 7)}-01`;
  const monthPctOf = (from, to) => {
    const cap = capital.on(from);
    const net = closed.filter(x => { const d = closedDate(x); return d >= from && d <= to; }).reduce((a, x) => a + netOf(x), 0);
    return { pct: cap > 0 ? net / cap * 100 : 0, cap };
  };
  const p0 = addDays(m0, -1), pm0 = `${p0.slice(0, 7)}-01`;
  const carried = monthPctOf(pm0, p0).pct <= -(L * 0.7);
  let scale = carried ? 0.5 : 1, carry = carried;
  const cap = capital.on(m0);
  // Trade by trade in the order they closed, so a loss past the line and a win back the same day still cut
  const month = closed.filter(x => { const d = closedDate(x); return d >= m0 && d <= day; })
    .sort((a, b) => cmp(closedDate(a), closedDate(b)) || cmp(a.exitTime || "99:99", b.exitTime || "99:99") || cmp(String(a.id), String(b.id)));
  let net = 0;
  for (const x of month) {
    net += netOf(x);
    const pct = cap > 0 ? net / cap * 100 : 0;
    if (carry && pct >= L * 0.25) carry = false; // carried from last month: lifted once this month is up 25% of the limit
    const target = pct <= -(L * 0.7) ? 0.25 : pct <= -(L * 0.4) ? 0.5 : 1;
    if (target < scale) { scale = target; continue; }
    let up = scale;
    if (scale === 0.25) up = pct > -(L * 0.25) ? 1 : pct > -(L * 0.55) ? 0.5 : 0.25;
    else if (scale === 0.5 && pct > -(L * 0.25)) up = 1;
    scale = carry ? Math.min(0.5, up) : up;
  }
  const monthPct = cap > 0 ? net / cap * 100 : 0;
  const plain = monthPct <= -(L * 0.7) ? 0.25 : monthPct <= -(L * 0.4) ? 0.5 : 1;
  // held: cut further than the month's loss alone would cut today (still recovering, or carried from last month)
  return { scale, monthPct, limit: L, carried, carry, held: scale < plain };
};

/** The shell's figures (your own money: every ₹ account): today, room today, the month's drawdown scale, and the
 *  discipline of what you're looking at */
export const personalShellOf = ({ personalTrades, viewTrades, shownTrades, settings, capital }) => {
  const closed = personalTrades.filter(isClosed);
  const t = today();
  const todayNet = closed.filter(x => x.exitDate === t).reduce((a, x) => a + netOf(x), 0);
  const todayCount = closed.filter(x => x.exitDate === t).length;
  // Room left today: your daily loss limit less today's losses (PH1), a % of the day's base (#84 3d): a withdrawal today
  // lowers it at once, a deposit today counts from tomorrow, so money put in after a loss never opens room the day
  // didn't have. No pledged margin (#84 3e): borrowed collateral sizes trades but never widens a loss limit.
  const dayLimit = +settings.dailyDDLimit > 0 ? +settings.dailyDDLimit : 3, dayBase = dayBaseOf(capital, t);
  const roomToday = dayBase > 0 ? dayBase * dayLimit / 100 + Math.min(0, todayNet) : null;
  const allTimePersonal = closed.reduce((a, x) => a + netOf(x), 0);
  const dd = drawdownOf({ closed, capital, settings, day: t });
  const ddScale = dd.scale;
  const all = viewTrades.filter(isClosed); // discipline, for what you're looking at: its world, firm or account
  const clean = all.filter(x => activeFlagsOf(x).length === 0).length;
  const streak = cleanStreakOf(all); // the same count as the dashboard's Discipline (DB3)
  return {
    todayNet, todayCount, roomToday, dayLimit, dayLimitAmt: dayBase > 0 ? dayBase * dayLimit / 100 : null, allTimePersonal, ddScale, dd, streak, capitalNow: capital.now(),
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
export const riskOf = ({ settings, ddScale, viewCapital, capital, view, ownUsdView, kiteLive, pledgedToday }) => {
  // the pledged margin recorded at the day's first Kite sync (#84 3d), the same figure the daily limit uses, so sizing
  // doesn't move mid-session with your holdings' prices (the live figure only where no day's figure is passed in)
  const scale = ddScale, pledgedNow = pledgedToday != null ? pledgedToday : pledgedMarginOf(kiteLive);
  const lines = accountsOf(settings).filter(a => a.kind === "broker" && a.cur === "₹" && !a.archived).map(a => {
    const { per, add } = riskOn(settings, a);
    const pledged = a.id === "Kite" ? pledgedNow : 0, cap = dayBaseOf(capital.of(a.id), today()) + pledged;
    return { id: a.id, name: a.name, base: per, pct: per * scale, add: add * scale, amount: cap * per * scale / 100, addAmount: cap * add * scale / 100, oneR: cap / 100 };
  });
  if (ownUsdView) {
    const a = view.accounts[0], { per, add } = riskOn(settings, a), cap = dayBaseOf(viewCapital, today());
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
/** A week's ceiling as it closed (#84 4f, Review's Week): the ₹ books' net that week against 2% (the setting) of the
 *  capital at its Monday, as weeklyCeilingOf has it on the day. { limit, net, used: 0–1+ } or null with no ceiling. */
export const weekCeilingOf = ({ trades, settings, capital, ws, we }) => {
  const pctLimit = +settings?.weeklyCeilingPct || 0;
  const cap = weekBaseOf(capital, ws, we < today() ? we : today());
  if (pctLimit <= 0 || cap <= 0) return null;
  const net = trades.filter(t => isClosed(t) && !isUsd(t) && closedDate(t) >= ws && closedDate(t) <= we).reduce((s, t) => s + netOf(t), 0);
  const limit = cap * pctLimit / 100;
  return { limit, net, used: limit > 0 ? Math.max(0, -net) / limit : 0 };
};
export const weeklyCeilingOf = ({ trades, settings, capital, kiteLive }) => {
  const pctLimit = +settings.weeklyCeilingPct || 0;
  const ws = weekStart();
  const cap = weekBaseOf(capital, ws);
  if (pctLimit <= 0 || cap <= 0) return null;
  const week = trades.filter(t => isClosed(t) && !isUsd(t) && closedDate(t) >= ws);
  const pnl = week.reduce((s, t) => s + netOf(t), 0);
  const limit = cap * pctLimit / 100;
  const used = Math.max(0, -pnl);
  const usedPct = limit > 0 ? used / limit : 0;
  // how much more you can lose this week before the ceiling: a week in profit keeps the whole limit, never more (#84 3d)
  const room = limit + Math.min(0, pnl);
  const live = tradingPositions(kiteLive);
  const floating = live.reduce((s, p) => s + (+p.pnl || 0), 0);
  // with what's open: an open gain never adds room (#84 3e), the same as Room
  const ifClosed = Math.min(0, pnl) + Math.min(0, floating), roomIf = limit + ifClosed;
  const usedIf = limit > 0 ? Math.max(0, -ifClosed) / limit : 0;
  const showLive = live.length > 0 && Math.abs(floating) >= 1;
  const worst = Math.max(usedPct, showLive ? usedIf : 0);
  return { pctLimit, cap, pnl, limit, used, usedPct, room, live, floating, ifClosed, roomIf, usedIf, showLive, worst };
};

// Kite's trading positions at today's last sync: intraday and F&O/commodity carry (MIS, NRML, CO, BO). Delivery and MTF
// (CNC, MTF) are investments and never count against a trading limit.
const INVEST_PRODUCTS = new Set(["CNC", "MTF"]);
export const tradingPositions = (kiteLive) => kiteSyncedToday(kiteLive) ? (kiteLive.positions || []).filter(p => !INVEST_PRODUCTS.has(String(p.product || "").toUpperCase())) : [];

/** Today's move on a Kite position that's still open (#84 3d), apart from anything closed today (in todayNet already).
 *  Untouched today: Kite's m2m. Opened today: its own P&L. Carried and traded today: Kite's m2m would repeat what was
 *  closed, so the open quantity against yesterday's close; added to, the worse of that and its own P&L. */
export const dayMoveOf = (p) => {
  const qty = +p.qty || 0, on = +p.overnight || 0, pnl = +p.pnl || 0;
  if (p.tradedToday === undefined) return +(p.m2m != null && on && on === qty ? p.m2m : pnl) || 0; // an older snapshot
  if (!p.tradedToday) return +(p.m2m ?? pnl) || 0;
  if (!on || Math.sign(on) !== Math.sign(qty) || !(+p.close > 0) || !(+p.last > 0)) return pnl;
  const sinceClose = qty * (+p.last - +p.close);
  return Math.abs(qty) <= Math.abs(on) ? sinceClose : Math.min(sinceClose, pnl);
};

/** Room (#84 3d): how much more you can lose now. The smaller of today's room and the week's, both counting Kite's open
 *  trading positions as if closed now (today's: the move since the last close; the week's: since entry). It names
 *  which one binds and how many full-size losses it covers (risk per trade after any drawdown cut). An open trade with
 *  no stop means the figure can't be trusted: noStop says how many. null when neither limit is set. */
export const roomOf = ({ shell, weekly, kiteLive, atRisk, riskAmount }) => {
  const live = tradingPositions(kiteLive);
  const dayFloat = live.reduce((s, p) => s + dayMoveOf(p), 0);
  // Open gains never add room (#84 3e): limit + min(0, closed) + min(0, open), so a winner still open can't cover a
  // loss already booked, for the day and the week alike
  const day = shell.dayLimitAmt == null ? null : shell.dayLimitAmt + Math.min(0, shell.todayNet) + Math.min(0, dayFloat);
  const week = weekly ? weekly.limit + Math.min(0, weekly.pnl) + Math.min(0, weekly.floating) : null;
  if (day == null && week == null) return null;
  const binds = week != null && (day == null || week < day) ? "week" : "day";
  const amount = binds === "week" ? week : day;
  return { amount, binds, day, week, losses: riskAmount > 0 ? Math.max(0, amount) / riskAmount : null, noStop: atRisk?.noStop || 0 };
};

// Market hours in India (IST): NSE 9:15–15:30, MCX 9:00–23:55, or 23:30 while the US is on summer time (2nd Sunday of
// March to 1st Sunday of November). Outside them a sync can't go stale.
const usSummer = (ymd) => {
  const y = +ymd.slice(0, 4), nthSunday = (m, n) => { const d = new Date(Date.UTC(y, m, 1)); const first = (7 - d.getUTCDay()) % 7 + 1; return `${y}-${String(m + 1).padStart(2, "0")}-${String(first + 7 * (n - 1)).padStart(2, "0")}`; };
  return ymd >= nthSunday(2, 2) && ymd < nthSunday(10, 1);
};
/** What's open now, for Today's header (#84 4d): "NSE and MCX open · NSE till 15:30", "MCX open till 23:55", "Markets
 *  closed" */
// MCX's own holidays where they differ from NSE's (MCX circular MCX/TRD/636/2025, 2026): on most NSE holidays MCX
// closes its morning session only and opens its evening one at 17:00; these it closes all day, or (New Year's Day) only
// in the evening. Add each year's with NSE's.
const MCX_SHUT = new Set(["2026-01-26", "2026-04-03", "2026-10-02", "2026-12-25"]);
const MCX_NO_EVENING = new Set(["2026-01-01"]);
export const marketLineAt = (ms) => {
  const d = istYmd(ms), ist = new Date(ms + 5.5 * 36e5), mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const wd = ist.getUTCDay();
  if (wd === 0 || wd === 6 || MCX_SHUT.has(d)) return "Markets closed";
  const mcxEnd = MCX_NO_EVENING.has(d) ? 17 * 60 : usSummer(d) ? 23 * 60 + 30 : 23 * 60 + 55;
  // an NSE holiday on a weekday: MCX's evening session only
  const mcxStart = isTradingDay(d) ? 9 * 60 : 17 * 60;
  if (mins > mcxEnd) return "Markets closed";
  if (mins < mcxStart) return mcxStart === 9 * 60 ? "Markets closed" : "NSE holiday · MCX opens 17:00";
  if (isTradingDay(d) && mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30) return `NSE open till 15:30 · MCX till ${hhmm(mcxEnd)}`;
  return `MCX open till ${hhmm(mcxEnd)}`;
};
/** A market open now (NSE or MCX), by the same hours as Today's header: a sync can only go stale while one is */
export const marketOpenAt = (ms) => !/closed|opens/.test(marketLineAt(ms));
/** How fresh Kite's figures are (#84 3d): the last sync's time, and stale once 15 minutes pass without one while a market
 *  is open, so Room and At risk never quietly show an old figure */
export const STALE_AFTER_MS = 15 * 60e3;
export const kiteFreshnessOf = (kiteLive, nowMs = Date.now()) => {
  const at = kiteLive?.syncedAt, ms = typeof at === "number" ? at : Date.parse(at);
  if (!(ms > 0)) return { asOf: null, stale: false, minutes: null };
  const minutes = Math.floor((nowMs - ms) / 60e3);
  return { asOf: ms, minutes, stale: nowMs - ms > STALE_AFTER_MS && marketOpenAt(nowMs) };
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

/** Each ₹ book's time-weighted return over [from, to] (#84 3e), kept apart: [{ id, name, pct, days, missing }]. A book
 *  has its own return only once it has its own capital; until then your ₹ books show as one ("Your ₹ books"). Kite's
 *  account charges (AMC, Kite Connect…) are Kite's. Books without a closed trade or charge in the period are left out. */
export const bookReturnsOf = ({ trades, settings, capital, from, to }) => {
  const kiteCharges = kiteBookOf(ledgerOf(settings), from, to).chargeList || [];
  const own = trades.filter(t => isClosed(t) && !isUsd(t) && closedDate(t) >= from && closedDate(t) <= to);
  const row = (id, name, model, list, charges) => {
    if (!list.length && !charges.length) return null;
    return { id, name, ...twrDetailOf(model, twrDaily(list, charges), from, to) };
  };
  if (!capital.split) return [row(PERSONAL, "Your ₹ books", capital, own, kiteCharges)].filter(Boolean);
  return accountsOf(settings).filter(a => a.kind === "broker" && a.cur === "₹")
    .map(a => row(a.id, a.name, capital.account(a.id), own.filter(t => platformOf(t) === a.id), a.id === "Kite" ? kiteCharges : []))
    .filter(Boolean);
};
