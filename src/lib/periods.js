import { today, addDays, weekStart, monthStart } from "./dates.js";

export const PERIODS = [["today", "Today"], ["week", "Week"], ["month", "Month"], ["3m", "3M"], ["ytd", "YTD"], ["all", "All"], ["custom", "Custom"]];
// FY: the Indian financial year so far (April–March), the books' period (#84 4b)
// All insights: the books' four, plus 3M and Custom for a closer look; no Today (one day is Today's page, not a sample)
export const INSIGHT_PERIODS = [["week", "Week"], ["month", "Month"], ["3m", "3M"], ["fy", "FY"], ["all", "All"], ["custom", "Custom"]];
const PERIOD_NAMES = { today: "today", week: "this week", month: "this month", "3m": "last 3 months", ytd: "this year", fy: "this financial year", all: "all time" };
const periodStartOf = (p) => ({ today: today(), week: weekStart(), month: monthStart(), "3m": addDays(today(), -90), ytd: today().slice(0, 4) + "-01-01", fy: fyRange().from, all: "0000" })[p] || monthStart();
// Indian financial year (April–March) containing a date, shifted by `back` years
export const fyRange = (back = 0) => {
  const d = today(), y = +d.slice(0, 4) - (d.slice(5, 7) < "04" ? 1 : 0) - back;
  return { from: `${y}-04-01`, to: `${y + 1}-03-31` };
};
const fmtRangeDay = (d) => new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
// [from, to] for any period; custom ranges are stored as { from, to } and tolerate a reversed pick
export const periodRange = (p, custom) => {
  if (p !== "custom") return [periodStartOf(p), "9999"];
  const a = custom?.from || "0000", b = custom?.to || "9999";
  return a <= b ? [a, b] : [b, a];
};
export const periodName = (p, custom) => {
  if (p !== "custom") return PERIOD_NAMES[p] || PERIOD_NAMES.month;
  const [a, b] = periodRange(p, custom);
  if (a === "0000" && b === "9999") return "all time";
  if (a === "0000") return `up to ${fmtRangeDay(b)}`;
  if (b === "9999") return `since ${fmtRangeDay(a)}`;
  return a === b ? `on ${fmtRangeDay(a)}` : `${fmtRangeDay(a)} – ${fmtRangeDay(b)}`;
};
