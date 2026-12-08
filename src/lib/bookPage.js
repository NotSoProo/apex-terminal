// The book page (#84 4b): Kite and Offline, one page each, top to bottom Status → Dashboard → Live → Trades → Money.
// What it shows, worked out here so the page only draws it. Every figure is the same sum the app already used (net
// after charges, the weekly ceiling, room, at risk); nothing here changes how money is counted.
import { addDays, cmp, today, weekStart } from "./dates.js";
import { fyRange } from "./periods.js";
import { closedAt, closedDate, costsOf, grossOf, isClosed, netOf } from "./trades.js";
import { leanOf, thesisSide } from "./thesis.js";
import { labelOf } from "./instruments.js";
import { isTradingFlow } from "./kiteBook.js";

/** The dashboard's periods: this week, this month, this financial year (April–March), all time */
export const BOOK_PERIODS = [["week", "Week"], ["month", "Month"], ["fy", "FY"], ["all", "All"]];

/** [from, to] for a book period, on the day given */
export const bookRange = (period, d = today()) => {
  // open-ended, as the dashboard's periods always were: a trade dated later (a typo) still counts
  if (period === "week") return [weekStart(d), "9999"];
  if (period === "fy") { const { from } = fyRange(); return [from, "9999"]; }
  if (period === "all") return ["0000", "9999"];
  return [d.slice(0, 7) + "-01", "9999"];
};

const MONTH = (d) => new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, 1).toLocaleDateString("en-GB", { month: "long" });
/** How the period reads after "Net after charges ·": "this week", "December", "FY 2026–27", "all time" */
export const bookPeriodName = (period, d = today()) => {
  if (period === "week") return "this week";
  if (period === "fy") { const y = +fyRange().from.slice(0, 4); return `FY ${y}–${String(y + 1).slice(2)}`; }
  if (period === "all") return "all time";
  return MONTH(d);
};

const byClose = (a, b) => cmp(closedDate(a), closedDate(b)) || cmp(closedAt(a), closedAt(b));

/**
 * The dashboard for a book's closed trades in [from, to]: net, gross and charges; the curve of the running net with its
 * peak and how far below it the last point is; Won (against the win rate that breaks even at this payoff) and Payoff
 * (average win to average loss). Won is wins ÷ trades, as All insights' win rate (a scratch is a trade, not a win).
 * extra: the book's own costs that aren't a trade's ([{ date, v }]: Kite's account charges, v < 0; a refund > 0), in the
 * net, the charges and the curve on their day, never in Won or Payoff.
 */
export const dashOf = (trades, from, to, extra = []) => {
  const list = trades.filter(t => isClosed(t) && closedDate(t) >= from && closedDate(t) <= to).sort(byClose);
  const others = extra.filter(e => e.date >= from && e.date <= to && Number.isFinite(e.v) && e.v !== 0);
  let net = 0, gross = 0, charges = 0, winSum = 0, lossSum = 0, wins = 0, losses = 0;
  for (const t of list) {
    const n = netOf(t);
    gross += grossOf(t); charges += costsOf(t);
    if (n > 0) { wins++; winSum += n; } else if (n < 0) { losses++; lossSum -= n; }
  }
  for (const e of others) charges -= e.v;
  // the curve: each trade and each charge on its day, in order (a day's charges after its trades)
  const steps = [...list.map(t => ({ date: closedDate(t), v: netOf(t) })), ...others.map(e => ({ date: e.date, v: e.v, extra: true }))]
    .map((s, k) => ({ ...s, k })).sort((a, b) => cmp(a.date, b.date) || (a.extra === b.extra ? a.k - b.k : a.extra ? 1 : -1));
  const curve = [];
  let peak = { v: 0, date: null, i: 0 };
  for (const s of steps) {
    net += s.v;
    curve.push({ date: s.date, v: net });
    if (net > peak.v) peak = { v: net, date: s.date, i: curve.length };
  }
  if (curve.length) curve.unshift({ date: from === "0000" ? steps[0].date : from, v: 0 });
  const avgWin = wins ? winSum / wins : null, avgLoss = losses ? lossSum / losses : null;
  return {
    trades: list, n: list.length, net, gross, charges, wins, losses,
    winRate: list.length ? wins / list.length * 100 : null,
    // the win rate at which this payoff breaks even: avg loss ÷ (avg win + avg loss)
    breakEven: avgWin != null && avgLoss != null ? avgLoss / (avgWin + avgLoss) * 100 : null,
    avgWin, avgLoss, payoff: avgWin != null && avgLoss ? avgWin / avgLoss : null,
    curve, peak, belowPeak: Math.max(0, peak.v - net),
    first: steps.length ? steps[0].date : null, last: steps.length ? steps[steps.length - 1].date : null,
  };
};

/** The latest day a trade closed, for a quiet period's "last on" (DB6) */
export const lastClosedOf = (trades) => trades.reduce((m, t) => isClosed(t) && closedDate(t) > m ? closedDate(t) : m, "") || null;

/** This week's closed trades in a book, by day, newest first: [{ day, net, trades (newest first) }] */
export const weekDaysOf = (trades, d = today()) => {
  const ws = weekStart(d), we = addDays(ws, 7);
  const by = new Map();
  for (const t of trades) {
    if (!isClosed(t)) continue;
    const day = closedDate(t);
    if (day < ws || day >= we) continue;
    if (!by.has(day)) by.set(day, []);
    by.get(day).push(t);
  }
  return [...by.entries()].sort((a, b) => cmp(b[0], a[0]))
    .map(([day, list]) => ({ day, net: list.reduce((s, t) => s + netOf(t), 0), trades: [...list].sort((a, b) => byClose(b, a)) }));
};

/**
 * Open positions grouped by the idea they lean on (lib/thesis.js: gold, oil, Nifty, the dollar), each idea one way:
 * "Gold Long" holds the Mini and the Petal. A position on no idea is its own group. Order: the first position's.
 * [{ key, name, side, trades }]
 */
export const ideasOf = (open) => {
  const groups = new Map();
  for (const t of open) {
    const lean = leanOf(t);
    const side = lean ? (lean.sign > 0 ? "Long" : "Short") : t.direction === "Short" ? "Short" : "Long";
    const key = lean ? `${lean.thesis}|${lean.sign}` : `t|${t.id}`;
    if (!groups.has(key)) groups.set(key, { key, name: lean ? IDEA_NAMES[lean.thesis] || lean.thesis : labelOf(t), side, thesis: lean?.thesis || null, how: lean ? thesisSide(lean.thesis, lean.sign) : "", trades: [] });
    groups.get(key).trades.push(t);
  }
  return [...groups.values()];
};
const IDEA_NAMES = { GOLD: "Gold", OIL: "Crude", NIFTY: "Nifty", DXY: "Dollar" };

/** A book's trading deposits and withdrawals in [from, to] from the ledger, newest first (money marked Investing is
 *  Invest's, not the book's) */
export const flowsOf = (ledger, account, from, to) => ledger
  .filter(e => isTradingFlow(e) && (e.account || "Kite") === account && e.date >= from && e.date <= to && e.amount > 0)
  .map(e => ({ date: e.date, kind: e.type, v: e.type === "deposit" ? e.amount : -e.amount, note: e.note || "" }))
  .sort((a, b) => cmp(b.date, a.date));

/**
 * Prop's accounts (#84 4c), each against the line it's nearest to breaking: the day's (what today's limit leaves, open
 * losses counted, as the cockpit's bar) or the overall (the max-loss line). Active accounts most used first (a broken
 * limit first of all), then those whose size isn't set; ended ones (passed, failed) apart.
 * propStates: [{ acct, st }] (lib/figures.js propStatesOf). → { rows, ended, nearest, nextPayout }
 */
export const propRowsOf = (propStates, d = today()) => {
  const rows = [], ended = [];
  for (const { acct, st } of propStates) {
    if (acct.status && acct.status !== "active") { ended.push({ acct, st }); continue; }
    if (!st) { rows.push({ acct, st: null, used: -1 }); continue; }
    const dailyLim = st.dailyAmt == null ? null : st.dayLine != null && st.dayStart != null && st.dayStart - st.dayLine > 0 ? st.dayStart - st.dayLine : st.dailyAmt;
    const maxLim = st.size * (st.rules?.max || 0) / 100;
    const share = (left, lim) => lim > 0 && left != null ? Math.max(0, Math.min(1, 1 - left / lim)) : null;
    const daily = dailyLim != null && st.roomNow != null ? { left: Math.max(0, st.roomNow), lim: dailyLim, used: share(st.roomNow, dailyLim) } : null;
    const overall = { left: Math.max(0, st.roomMax), lim: maxLim, used: share(st.roomMax, maxLim) };
    // the line that binds: the one with less left
    const binds = daily && daily.left < overall.left ? "daily" : "overall";
    const line = binds === "daily" ? daily : overall;
    const payout = st.funded ? st.cycle?.end || st.nextPayout || null : null;
    // the day's line not known (a position open over the reset, no level typed, #84 3e): said so, never shown as safe
    rows.push({ acct, st, binds, line, daily, overall, used: st.breached ? 2 : line.used ?? 0, payout, dayUnknown: !!st.dayLevelNeeded });
  }
  rows.sort((a, b) => b.used - a.used || (a.line?.left ?? Infinity) - (b.line?.left ?? Infinity));
  const nearest = rows.find(r => r.st) || null;
  // the next payout: one open now first (the earliest opened), else the soonest to come
  const due = rows.filter(r => r.payout).sort((a, b) => cmp(a.payout, b.payout));
  const nextPayout = due.find(r => r.payout <= d) || due[0] || null;
  return { rows, ended, nearest, nextPayout };
};
