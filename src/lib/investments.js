// Your long-term holdings (Kite's demat, from the daily sync) and what pledging them gives you. Read-only: Kite is the
// record. Never part of trading P&L or stats; the margin from pledged holdings counts in risk per trade (Kite and
// Personal), the way you size.
//
// kiteLive.holdings: [{ sym, exchange, qty (incl. pledged, T+1 and MTF), avg, last, close, pnl, dayChange, pledged,
//                      mtf?, mtfAvg?, mtfMargin? (MTF quantity, its average, the margin you put up: lib/mtf.js) }]
// kiteLive.margins:  { cash, collateral (margin from pledged stocks and funds, after the haircut), span, exposure, premium,
//                      liquidCollateral (the part of it from liquid funds), mcx?: { cash, span, exposure, premium }, … }
import { mtfHoldings, mtfInterest } from "./mtf.js";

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
  return {
    holdings: hs, value, invested, pnl: value - invested, pnlPct: invested > 0 ? (value - invested) / invested * 100 : null, today,
    pledgedValue, pledgedCount: hs.filter(h => +h.pledged > 0).length, pledgedMargin: pledgedMarginOf(kiteLive), ...cr,
    interestPerDay: cr.shortfall * DPC_PER_DAY * (1 + GST), extraPerOrder: cr.shortfall > EXTRA_ORDER_ABOVE ? EXTRA_ORDER_FEE : 0, hasMargins: !!m,
    mtf, own: value - mtf.borrowed,
    syncedAt: kiteLive?.syncedAt || null, any: hs.length > 0 || pledgedMarginOf(kiteLive) > 0,
  };
};

// What's on MTF: borrowed from Zerodha, the interest it costs a day, and what it has cost so far (lib/mtf.js)
const mtfOf = (kiteLive, settings, fills) => {
  const list = mtfHoldings(kiteLive, settings);
  const known = list.filter(p => p.borrowed != null);
  return { list, any: list.length > 0, unknown: list.length - known.length, borrowed: known.reduce((s, p) => s + p.borrowed, 0),
    perDay: known.reduce((s, p) => s + p.perDay, 0), paid: mtfInterest(settings, fills) };
};

// Zerodha (from 1 Apr 2026): while the cash shortfall is over ₹5L, each F&O order costs ₹20 more.
export const EXTRA_ORDER_ABOVE = 500000, EXTRA_ORDER_FEE = 20;

// The 50:50 rule. Exchanges want at least half of the F&O margin in use (SPAN + exposure, equity and MCX) in cash or
// liquid funds; pledged stocks may fund the rest. Your money pays first, pledged stocks fund what it doesn't cover,
// and only what they fund beyond the half is a shortfall, paying interest for each night it's held. Never more than
// half the margin. Kite's stock_collateral field is the pledged margin itself, not what's in use, so it isn't read
// here. A commodity segment that only repeats the equity one (one ledger) is counted once.
export const cashRule = (m) => {
  const z = { fo: 0, cash: 0, ownCash: 0, liquid: 0, stockMargin: 0, collateralUsed: 0, cashNeeded: 0, shortfall: 0 };
  if (!m || typeof m !== "object") return z;
  const n = (v) => Math.max(0, +v || 0), same = (a, b) => Math.abs(a - b) < 1;
  const eqFo = n(m.span) + n(m.exposure), x = m.mcx && typeof m.mcx === "object" ? m.mcx : null;
  const mcxFo = x ? n(x.span) + n(x.exposure) : 0;
  const fo = eqFo + (x && !(same(n(x.span), n(m.span)) && same(n(x.exposure), n(m.exposure))) ? mcxFo : 0);
  const ownCash = n(n(m.cash) - n(m.premium)) + (x && !same(n(x.cash), n(m.cash)) ? n(n(x.cash) - n(x.premium)) : 0);
  const pledged = n(m.collateral), liquid = Math.min(pledged, n(m.liquidCollateral ?? m.liquidCollateralUsed));
  const stockMargin = pledged - liquid, cash = ownCash + liquid;
  const collateralUsed = Math.min(stockMargin, n(fo - cash)), cashNeeded = fo / 2;
  return { fo, cash, ownCash, liquid, stockMargin, collateralUsed, cashNeeded, shortfall: n(collateralUsed - cashNeeded) };
};
