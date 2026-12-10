// Your long-term holdings (Kite's demat, from the daily sync) and what pledging them gives you. Read-only: Kite is the
// record. Never part of trading P&L or stats; the margin from pledged holdings counts in risk per trade (Kite and
// Personal), the way you size.
//
// kiteLive.holdings: [{ sym, exchange, qty (incl. pledged, T+1 and MTF), avg, last, close, pnl, dayChange, pledged,
//                      mtf?, mtfAvg?, mtfMargin? (MTF quantity, its average, the margin you put up: lib/mtf.js) }]
// kiteLive.margins:  { cash, collateral (margin from pledged stocks and funds, after the haircut), span, exposure, premium,
//                      liquidCollateral (the part of it from liquid funds), mcx?: { cash, span, exposure, premium }, … }
import { mtfHoldings, mtfInterest } from "./mtf.js";
import { ledgerOf } from "./capital.js";
import { chargeAmt, investmentCharges } from "./kiteBook.js";
import { today as todayOf, istYmd as istDay } from "./dates.js";

export const DPC_PER_DAY = 0.00035;   // delayed payment charge on a cash shortfall: 0.035% a day (12.775% a year)
export const GST = 0.18;

export const pledgedMarginOf = (kiteLive) => Math.max(0, +kiteLive?.margins?.collateral || 0);

export const investmentsOf = (kiteLive, { settings = null, fills = [] } = {}) => {
  const hs = (Array.isArray(kiteLive?.holdings) ? kiteLive.holdings : []).filter(h => h && h.sym && +h.qty > 0)
    .map(h => ({ ...h, value: +h.qty * (+h.last || +h.close || 0), cost: +h.qty * (+h.avg || 0), today: +h.qty * (+h.dayChange || 0) }))
    .sort((a, b) => b.value - a.value);
  const sum = (k) => hs.reduce((s, h) => s + h[k], 0);
  const value = sum("value"), invested = sum("cost"), today = sum("today");
  const m = kiteLive?.margins || null;
  const pledgedValue = hs.reduce((s, h) => s + Math.min(+h.pledged || 0, +h.qty) * (+h.last || +h.close || 0), 0);
  const cr = cashRule(m);
  const mtf = mtfOf(kiteLive, settings, fills);
  // Yours: your equity (#84 3e): what the holdings would leave you if you sold everything today and repaid the MTF loan
  // and the interest still owed on it: accrued but not yet debited. Interest Kite has already debited left your cash
  // then; taking it off again would count it twice. Debited: what the funds statement shows, through its last day;
  // accrued: the estimate since (all of it, before any statement). ownIn: your own money put in, what you paid less
  // what's borrowed; the P&L after interest is on that, since that's the money at work. Exposure: holdings per rupee
  // of yours.
  const owed = mtf.paid.actualThrough ? Math.max(0, mtf.paid.estimatedSince || 0) : mtf.paidNow;
  const yours = value - mtf.borrowed - owed, ownIn = invested - mtf.borrowed, yoursPnl = value - invested - mtf.paidNow;
  return {
    holdings: hs, value, invested, pnl: value - invested, pnlPct: invested > 0 ? (value - invested) / invested * 100 : null, today,
    pledgedValue, pledgedCount: hs.filter(h => +h.pledged > 0).length, pledgedMargin: pledgedMarginOf(kiteLive), ...cr,
    // the part of the shortfall that's a debit is charged its own 0.05% (debitPerDay), not this as well
    interestPerDay: Math.max(0, cr.shortfall - cr.debit) * DPC_PER_DAY * (1 + GST), extraPerOrder: cr.shortfall > EXTRA_ORDER_ABOVE ? EXTRA_ORDER_FEE : 0, hasMargins: !!m,
    mtf, own: value - mtf.borrowed, yours, owed, ownIn, yoursPnl, yoursPct: ownIn > 0 ? yoursPnl / ownIn * 100 : null,
    exposure: mtf.borrowed > 0 && value - mtf.borrowed > 0 ? value / (value - mtf.borrowed) : null,
    syncedAt: kiteLive?.syncedAt || null, any: hs.length > 0 || pledgedMarginOf(kiteLive) > 0,
  };
};

// What's on MTF (lib/mtf.js), per holding and together. On your money: P&L over the margin you put up, which is what
// leverage multiplies. After interest: P&L less the interest this holding has cost. Breakeven: the price that pays the
// interest so far. Margin gone: the price where the loss equals your margin (Zerodha collects losses from your cash
// each day well before that; past it, the loan is bigger than the shares).
const mtfOf = (kiteLive, settings, fills) => {
  const est = mtfInterest(settings, fills);
  // Kite's funds statement (#77) has the interest actually charged: it replaces the estimate up to its last date, and
  // the estimate carries on after it ("actual through Nov · estimate since"). Its DP and pledge charges are listed too.
  const stmt = settings ? investmentCharges(ledgerOf(settings), settings) : null;
  let paid = est;
  if (stmt?.through && stmt.mtf > 0) {
    const thru = stmt.through, m0 = `${todayOf().slice(0, 7)}-01`;
    const since = thru < todayOf() ? Math.max(0, est.total - mtfInterest(settings, fills, thru).total) : 0;
    const actualMonth = stmt.list.filter(e => e.kind === "mtf" && e.date >= m0).reduce((x, e) => x + chargeAmt(e), 0);
    paid = { ...est, total: stmt.mtf + since, month: actualMonth + (thru < m0 ? est.month : since), actualThrough: thru, estimatedSince: since };
  }
  const list = mtfHoldings(kiteLive, settings).map(p => {
    const last = p.qty > 0 ? p.value / p.qty : 0, pnl = p.value - p.cost, i = paid.bySym[p.sym] || null, cost = i ? i.paid : 0;
    const on = (x) => p.margin > 0 ? x / p.margin * 100 : null;
    const goneAt = p.margin != null && p.qty > 0 ? p.avg - p.margin / p.qty : null;
    // Call at (#84 3d): the price at which your equity in the holding (its value less the loan) falls below the stock's
    // MTF margin % of its value. Kite doesn't send that %, and a guess from what you put up can call early or late, so
    // there's no call until you set the stock's % (#84 3e: needsPct asks for it on Invest).
    const set = +settings?.mtf?.[p.sym]?.callPct;
    const req = set > 0 && set < 100 ? set / 100 : null;
    const callAt = req != null && p.borrowed != null && p.qty > 0 ? p.borrowed / (p.qty * (1 - req)) : null;
    // How far the price has come from your buy toward the call: the bar's 100% is the call
    const toCall = callAt == null || last <= 0 ? null : last <= callAt ? 1 : p.avg > callAt ? Math.min(1, Math.max(0, (p.avg - last) / (p.avg - callAt))) : 0;
    // past the call, what this holding needs; whether that's a call depends on the whole account (below)
    const need = callAt != null && last > 0 && last < callAt ? req * p.value - (p.value - p.borrowed) : 0;
    return { ...p, last, pnl, pnlPct: on(pnl), paid: cost, paidMonth: i ? i.month : 0, bought: i?.bought || null, from: i?.start || null,
      net: pnl - cost, netPct: on(pnl - cost), breakeven: p.qty > 0 ? p.avg + cost / p.qty : null,
      goneAt, goneFromHere: goneAt != null && last > 0 ? (goneAt - last) / last * 100 : null,
      callAt, callPct: req != null ? req * 100 : null, callPctSet: req != null, needsPct: req == null && p.borrowed != null,
      callFromHere: callAt != null && last > 0 ? (callAt - last) / last * 100 : null, toCall, pastCall: need > 0, need };
  });
  // The call is the whole account's (#84 3e): what the holdings past their call need, less the margin free in the
  // account (Kite's available net: cash and pledged collateral not in use). Only what that doesn't cover is short.
  // Free margin only from margins read today (an older figure can't say what's free now): else none, and all of it
  // shows as short. A debit (negative net) adds to what's short.
  const at = kiteLive?.marginsAt ?? (typeof kiteLive?.syncedAt === "number" ? kiteLive.syncedAt : Date.parse(kiteLive?.syncedAt));
  const fresh = !!kiteLive?.margins && at > 0 && istDay(at) === todayOf();
  const needs = list.reduce((s, p) => s + p.need, 0);
  const net = fresh ? +kiteLive.margins.net || 0 : 0, free = Math.max(0, net);
  const shortfall = needs > 0 ? Math.max(0, needs - net) : 0;
  list.sort((x, y) => (y.toCall ?? -1) - (x.toCall ?? -1) || (y.callFromHere ?? -Infinity) - (x.callFromHere ?? -Infinity)); // nearest the call (or deepest past it) first
  const known = list.filter(p => p.borrowed != null), sum = (xs, k) => xs.reduce((s, p) => s + (+p[k] || 0), 0);
  const margin = sum(known, "margin"), pnl = sum(known, "pnl"), paidNow = sum(known, "paid"), perDay = sum(known, "perDay");
  return { list, any: list.length > 0, unknown: list.length - known.length, needs, free, shortfall, needPct: list.filter(p => p.needsPct).length,
    value: sum(list, "value"), cost: sum(known, "cost"), margin, borrowed: sum(known, "borrowed"), lev: margin > 0 ? sum(known, "cost") / margin : null,
    pnl, pnlPct: margin > 0 ? pnl / margin * 100 : null, perDay, perYear: perDay * 365, yearPct: margin > 0 ? perDay * 365 / margin * 100 : null,
    paidNow, net: pnl - paidNow, netPct: margin > 0 ? (pnl - paidNow) / margin * 100 : null, paid,
    charges: stmt && (stmt.dp > 0 || stmt.pledge > 0) ? { dp: stmt.dp, pledge: stmt.pledge, through: stmt.through } : null };
};

// Zerodha (from 1 Apr 2026): while the cash shortfall is over ₹5L, each F&O order costs ₹20 more.
export const EXTRA_ORDER_ABOVE = 500000, EXTRA_ORDER_FEE = 20;

// The 50:50 rule. Exchanges want at least half of the F&O margin in use (SPAN + exposure, equity and MCX) in cash or
// liquid funds; pledged stocks may fund the rest. Your money pays first, pledged stocks fund what it doesn't cover,
// and only what they fund beyond the half is a shortfall, paying interest for each night it's held. Never more than
// half the margin. Kite's stock_collateral field is the pledged margin itself, not what's in use, so it isn't read
// here. A commodity segment that only repeats the equity one (one ledger) is counted once.
// A negative cash balance (a debit) is money you owe: it isn't cash covering the half, so the shortfall grows by it,
// and Zerodha charges interest on the debit itself (0.05% a day, no GST; support.zerodha.com, interest charges), shown
// as debitPerDay.
export const DEBIT_RATE = 0.0005;
export const cashRule = (m) => {
  const z = { fo: 0, cash: 0, ownCash: 0, liquid: 0, stockMargin: 0, collateralUsed: 0, cashNeeded: 0, shortfall: 0, debit: 0, debitPerDay: 0 };
  if (!m || typeof m !== "object") return z;
  const n = (v) => Math.max(0, +v || 0), same = (a, b) => Math.abs(a - b) < 1, signed = (v) => Number.isFinite(+v) ? +v : 0;
  const eqFo = n(m.span) + n(m.exposure), x = m.mcx && typeof m.mcx === "object" ? m.mcx : null;
  const mcxFo = x ? n(x.span) + n(x.exposure) : 0;
  const fo = eqFo + (x && !(same(n(x.span), n(m.span)) && same(n(x.exposure), n(m.exposure))) ? mcxFo : 0);
  const ownCash = (signed(m.cash) - n(m.premium)) + (x && !same(signed(x.cash), signed(m.cash)) ? signed(x.cash) - n(x.premium) : 0);
  const pledged = n(m.collateral), liquid = Math.min(pledged, n(m.liquidCollateral ?? m.liquidCollateralUsed));
  const stockMargin = pledged - liquid, cash = ownCash + liquid;
  const collateralUsed = Math.min(stockMargin, n(fo - cash)), cashNeeded = fo / 2;
  const debit = n(-signed(m.cash)) + (x && !same(signed(x.cash), signed(m.cash)) ? n(-signed(x.cash)) : 0);
  // pledged stocks fund the margin your cash doesn't (a debit too); what they fund beyond the half is the shortfall
  return { fo, cash, ownCash, liquid, stockMargin, collateralUsed, cashNeeded, shortfall: n(collateralUsed - cashNeeded), debit, debitPerDay: debit * DEBIT_RATE };
};

// ── Invest history (#84 3e) ──
// One record a day, from the day's first Kite sync that read the holdings: each holding's quantity, last price and
// previous close, what's borrowed on MTF and the MTF interest to date. settings.investLog { [day]: { h: { SYM: [qty,
// last, close] }, loan, int } }: enough to value Invest on any recorded day and to measure its own return later
// (phase 4), without your journal. The day's record is never rewritten by later syncs that day.
export const investLogDays = (settings) => {
  const log = settings?.investLog;
  return log && typeof log === "object" && !Array.isArray(log) ? Object.keys(log).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && log[d] && typeof log[d] === "object").sort() : [];
};
const r2 = (v) => Math.round((+v || 0) * 100) / 100;
/** settings with the day's Invest record, or the same settings when the day has one (or nothing is held) */
export const withInvestLog = (settings, day, kiteLive, fills = []) => {
  if (!Array.isArray(kiteLive?.holdings) || settings?.investLog?.[day]) return settings;
  // only holdings read that day (holdingsAt): a sync that couldn't read them keeps yesterday's, never as today's
  if (!(kiteLive.holdingsAt > 0) || istDay(kiteLive.holdingsAt) !== day) return settings;
  const h = {};
  for (const x of kiteLive.holdings) if (x && x.sym && +x.qty > 0) h[x.sym] = [+x.qty, r2(x.last || x.close), r2(x.close)];
  if (!Object.keys(h).length && !investLogDays(settings).length) return settings;
  const inv = investmentsOf(kiteLive, { settings, fills });
  // a holding whose loan Kite hasn't said: the day's loan isn't known (#84 5: Invest's return says "not computable")
  return { ...settings, investLog: { ...(settings.investLog || {}), [day]: { h, loan: inv.mtf.unknown > 0 ? null : r2(inv.mtf.borrowed), int: r2(inv.mtf.paid.total || 0) } } };
};
/** Invest's value on a recorded day: { value, loan, int, yours } (yours: value less the loan), or null */
export const investOn = (settings, day) => {
  const e = settings?.investLog?.[day];
  if (!e || typeof e !== "object") return null;
  const value = Object.values(e.h || {}).reduce((s, x) => s + (Array.isArray(x) ? (+x[0] || 0) * (+x[1] || 0) : 0), 0);
  const loan = e.loan == null || !Number.isFinite(+e.loan) ? null : +e.loan; // null: a holding's loan wasn't known that day
  return { value, loan, int: +e.int || 0, yours: loan == null ? null : value - loan };
};
