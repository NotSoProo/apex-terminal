// Your long-term holdings (Kite's demat, from the daily sync) and what pledging them gives you. Read-only: Kite is the
// record. Never part of trading P&L or stats; the margin from pledged holdings counts in risk per trade (Kite and
// Personal), the way you size.
//
// kiteLive.holdings: [{ sym, exchange, qty, avg, last, close, pnl, dayChange, pledged }]
// kiteLive.margins:  { cash, collateral (margin from pledged stocks, after the haircut), span, exposure, stockCollateralUsed, … }
export const DPC_PER_DAY = 0.00035;   // delayed payment charge on a cash shortfall: 0.035% a day (12.775% a year)
export const GST = 0.18;

export const pledgedMarginOf = (kiteLive) => Math.max(0, +kiteLive?.margins?.collateral || 0);

export const investmentsOf = (kiteLive) => {
  const hs = (Array.isArray(kiteLive?.holdings) ? kiteLive.holdings : []).filter(h => h && h.sym && +h.qty > 0)
    .map(h => ({ ...h, value: +h.qty * (+h.last || +h.close || 0), cost: +h.qty * (+h.avg || 0), today: +h.qty * (+h.dayChange || 0) }))
    .sort((a, b) => b.value - a.value);
  const sum = (k) => hs.reduce((s, h) => s + h[k], 0);
  const value = sum("value"), invested = sum("cost"), today = sum("today");
  const m = kiteLive?.margins || null;
  const pledgedValue = hs.reduce((s, h) => s + Math.min(+h.pledged || 0, +h.qty) * (+h.last || +h.close || 0), 0);
  // Exchanges want half the F&O margin in cash; the rest can be collateral. A shortfall pays interest every day.
  const fo = m ? (+m.span || 0) + (+m.exposure || 0) : 0;
  const cashNeeded = fo / 2, cash = m ? +m.cash || 0 : 0;
  const shortfall = m ? Math.max(0, cashNeeded - cash) : 0;
  return {
    holdings: hs, value, invested, pnl: value - invested, pnlPct: invested > 0 ? (value - invested) / invested * 100 : null, today,
    pledgedValue, pledgedCount: hs.filter(h => +h.pledged > 0).length, pledgedMargin: pledgedMarginOf(kiteLive), collateralUsed: m ? +m.stockCollateralUsed || 0 : 0,
    fo, cash, cashNeeded, shortfall, interestPerDay: shortfall * DPC_PER_DAY * (1 + GST), hasMargins: !!m,
    syncedAt: kiteLive?.syncedAt || null, any: hs.length > 0 || pledgedMarginOf(kiteLive) > 0,
  };
};
