// "Needs you": the few things worth doing next, each one tap away. The dashboard card and the 🔔 list the same items.
import { addDays, fmtDay, istDayOfMonth, istYmd, shiftMonth, today, weekStart } from "./dates.js";
import { closedDate, isClosed } from "./trades.js";
import { toReview } from "./review.js";

export const kiteSyncedToday = (kiteLive) => {
  const at = kiteLive?.syncedAt, ms = typeof at === "number" ? at : Date.parse(at); // a time stamp, or older data's ISO text
  return ms > 0 && istYmd(ms) === today();
};
// An "open" Kite position that can't really be open: its contract has expired, or today's Kite sync doesn't have it
export const staleOf = (t, kiteLive) => {
  if (t.status !== "Open" || t.source !== "kite_import") return null;
  if (t.expiry && t.expiry < today()) return { kind: "expired", label: `Expired ${fmtDay(t.expiry)}`, date: t.expiry };
  if (kiteSyncedToday(kiteLive) && !(kiteLive.positions || []).some(p => p.sym === t.stockName)) return { kind: "gone", label: "Closed in Kite", date: today() };
  return null;
};

// Stops are nudged for this week and last: an imported history without stops is a backlog, not something for today
export const reviewWindowStart = () => addDays(weekStart(), -7);

/** Closed trades to review, by the day they closed (newest first): [[day, count], ...] */
export const reviewDays = (list) => {
  const by = new Map();
  for (const t of list) by.set(closedDate(t), (by.get(closedDate(t)) || 0) + 1);
  return [...by.entries()].sort((a, b) => b[0].localeCompare(a[0]));
};
export const dayName = (d) => d === today() ? "today" : d === addDays(today(), -1) ? "yesterday" : fmtDay(d);
/** "today 3 · yesterday 4 · 5 older": the two newest days, then the rest together (a long list of dates said little) */
export const reviewDaysText = (days) => {
  const rest = days.slice(2).reduce((s, [, n]) => s + n, 0);
  return [...days.slice(0, 2).map(([d, n]) => `${dayName(d)} ${n}`), ...(rest ? [`${rest} older`] : [])].join(" · ");
};

/**
 * The to-do list for one world. `reviewSince` is where the daily review counts from (null: the reminder is off).
 * Each item: { kind, text, action, level? ("red" | "amber" | "green"), ...what its action needs }
 */
export const needsYouItems = ({ trades, kiteLive, reviews, propStates = [], ledger = [], reviewSince = null, ideas = [] }) => {
  const closed = trades.filter(isClosed);
  const since = reviewWindowStart();
  const recent = closed.filter(t => closedDate(t) >= since);
  const items = [];
  // Prop: limits, a target reached, payouts waiting for the rupees that reached you
  for (const { acct, st } of propStates) {
    if (!st) continue;
    if (st.breached) items.push({ kind: "view", account: acct.id, text: `${acct.name}: a limit was broken by closed trades`, action: "Check", level: "red" });
    else if (st.myRoomNow != null && st.myRoomNow <= 0) items.push({ kind: "view", account: acct.id, text: `${acct.name}: your daily stop is hit`, action: "View", level: "amber" });
    // with what's open (when you've given it): one more loss at your size breaks the firm's daily limit
    else if (st.roomNow != null && st.roomNow < st.riskAmt) items.push({ kind: "view", account: acct.id, text: `${acct.name}: one more loss breaks the daily limit${st.floating && st.floating.v < 0 ? ", with what's open" : ""}`, action: "View", level: "red" });
    else if (st.ready) items.push({ kind: "view", account: acct.id, text: `${acct.name} reached its target`, action: "Pass it", level: "green" });
  }
  // Open trades past your limits on one idea, and prop accounts every open stop would take past the daily limit
  // (thesis.js ideasOver): the Exposure card on the Dashboard
  for (const x of ideas) items.push({ kind: "exposure", key: x.key, text: x.text, action: "View", level: x.level, ...(x.account ? { account: x.account } : {}) });
  const waiting = ledger.filter(e => e.type === "payout" && !e.amount && e.usd > 0);
  for (const e of waiting.slice(0, 3)) items.push({ kind: "ledger", text: `Payout of $${e.usd.toLocaleString("en-US")} on ${fmtDay(e.date)}: add the ₹ received`, action: "Add" });
  const stale = trades.filter(t => staleOf(t, kiteLive)).length;
  if (stale) items.push({ kind: "close", text: `${stale} position${stale !== 1 ? "s" : ""} need${stale === 1 ? "s" : ""} an exit`, action: "Fix", level: "amber" });
  if (reviewSince != null) {
    const due = toReview(closed, reviewSince);
    if (due.length) {
      const days = reviewDays(due);
      items.push({ kind: "review", since: reviewSince, count: due.length, days, level: days.some(([d]) => d < today()) ? "amber" : undefined,
        text: `Review ${due.length} trade${due.length !== 1 ? "s" : ""}${days.length > 1 || days[0][0] !== today() ? ` · ${reviewDaysText(days)}` : " from today"}`, action: "Review" });
    }
  }
  const noStop = recent.filter(t => t.direction && !(+t.stopLoss > 0)).length;
  if (noStop) items.push({ kind: "stops", since, text: `${noStop} recent trade${noStop !== 1 ? "s have" : " has"} no stop`, action: "Add" });
  const lastWeek = addDays(weekStart(), -7);
  if (reviews && !reviews["week_" + lastWeek] && !reviews["week_" + weekStart()] && closed.some(t => closedDate(t) >= lastWeek && closedDate(t) < weekStart())) items.push({ kind: "weekly", text: "Last week's review", action: "Start" });
  const lastMonth = shiftMonth(today().slice(0, 7), -1);
  if (reviews && istDayOfMonth() <= 10 && !reviews[lastMonth] && closed.some(t => closedDate(t).startsWith(lastMonth))) items.push({ kind: "monthly", text: `${new Date(+lastMonth.slice(0, 4), +lastMonth.slice(5) - 1, 1).toLocaleDateString("en-GB", { month: "long" })} review`, action: "Start" });
  return items;
};
