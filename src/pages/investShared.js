// Invest's shared pieces (#84 5): what the Invest page and the pages a step down from it work out and show alike
import { useMemo } from "react";
import { investYearOf } from "../lib/investFy.js";
import { investActivityOf, investPointsOf } from "../lib/investBook.js";
import { fyRange } from "../lib/periods.js";
import { addDays } from "../lib/dates.js";

export const INVEST_PERIODS = [["week", "Week"], ["month", "Month"], ["fy", "FY"]];

/** Everything Invest shows, worked out once (the page and the pages a step down from it) */
export function useInvestBook({ settings, kiteLive, mtfBuys, fills, trades, ignored }) {
  const { inv, fy } = useMemo(() => investYearOf({ settings, kiteLive, mtfBuys, fills, trades, ignored }), [settings, kiteLive, mtfBuys, fills, trades, ignored]);
  const fyFrom = fyRange().from;
  const book = useMemo(() => {
    const pts = investPointsOf({ settings, kiteLive, fills, trades, ignored, mtfBuys, fy, inv, fyFrom });
    const eve = addDays(fyFrom, -1);
    const opening = settings?.investOpening?.asOf === eve ? settings.investOpening : null;
    const activity = investActivityOf({ eq: pts.eq, est: pts.est, settings, mtfFills: pts.mtfFills, opening, fyFrom, interestFy: fy.interest });
    return { ...pts, activity };
  }, [settings, kiteLive, fills, trades, ignored, mtfBuys, fy, inv, fyFrom]);
  return { inv, fy, fyFrom, ...book };
}

// Prices to the paisa: the interest moves a breakeven by paise, which whole rupees would hide
export const p2 = (v) => v == null || !isFinite(v) ? "—" : (+v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pctText = (p, d = 1) => p == null || !isFinite(p) ? "—" : `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p).toFixed(d)}%`;
export const levText = (x, d = 2) => x == null || !isFinite(x) ? "—" : `${x.toFixed(d)}×`;
/** Holdings per rupee of yours (#84 5: the spec's leverage overall): 1× with nothing borrowed */
export const leverageOf = (inv) => !inv?.any ? null : inv.mtf.borrowed > 0 ? (inv.yours > 0 ? inv.value / inv.yours : null) : 1;
/** Your own leverage line (Settings), or null */
export const levLineOf = (settings) => { const v = +settings?.investLevLine; return v > 1 ? v : null; };

