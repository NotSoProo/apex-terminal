// Invest, worked out whole (#84 5, made pure for #84 6): what the Invest page and the pages a step down from it show,
// and what a month's close saves for Invest. One place, so the page and the close never work it out two ways.
import { investYearOf } from "./investFy.js";
import { investActivityOf, investPointsOf } from "./investBook.js";
import { fyRange } from "./periods.js";
import { addDays } from "./dates.js";

/** { inv, fy, fyFrom, ...points (eq, est, mtfFills…), activity } */
export const investBookOf = ({ settings, kiteLive, mtfBuys, fills, trades, ignored }) => {
  const { inv, fy } = investYearOf({ settings, kiteLive, mtfBuys, fills, trades, ignored });
  const fyFrom = fyRange().from;
  const pts = investPointsOf({ settings, kiteLive, fills, trades, ignored, mtfBuys, fy, inv, fyFrom });
  const eve = addDays(fyFrom, -1);
  const opening = settings?.investOpening?.asOf === eve ? settings.investOpening : null;
  const activity = investActivityOf({ eq: pts.eq, est: pts.est, settings, mtfFills: pts.mtfFills, opening, fyFrom, interestFy: fy.interest });
  return { inv, fy, fyFrom, ...pts, activity };
};
