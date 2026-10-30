// MTF (margin trading facility): shares bought partly with Zerodha's money. You put up the margin; Zerodha lends the
// rest and charges 0.04% a day on it (₹40 a lakh), every day from the day after you buy (T+1) until you sell.
// From Kite's holdings: the MTF quantity, its average price and the margin you put up (initial_margin), so
// borrowed = quantity × average − margin. Kite doesn't say what interest it has charged, so it's added up here: each
// sync records the borrowed amounts when they change (settings.mtfLog, by day), and every day counts at the amount
// last recorded. Before a holding's first record, it counts from the day after you bought it (the MTF buy in your Kite
// fills, or the date you set: settings.mtf[sym].since) at its first recorded amount.
import { addDays, cmp, today } from "./dates.js";

export const MTF_RATE = 0.0004;
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d);
const weekday = (d) => new Date(d + "T00:00:00Z").getUTCDay();
/** The day after a buy that interest starts: the next trading day (T+1; weekends skipped) */
export const interestFrom = (buyDay) => { let d = addDays(buyDay, 1); while (weekday(d) === 0 || weekday(d) === 6) d = addDays(d, 1); return d; };

/** Today's MTF holdings: [{ sym, qty, avg, cost, margin, borrowed, value, perDay, lev }]; borrowed is null when Kite
 *  didn't say the margin and no leverage is set for it (settings.mtf[sym].lev) */
export const mtfHoldings = (kiteLive, settings) => (Array.isArray(kiteLive?.holdings) ? kiteLive.holdings : [])
  .filter(h => h && h.sym && +h.mtf > 0).map(h => {
    const qty = +h.mtf, avg = +h.mtfAvg || +h.avg || 0, cost = qty * avg;
    const lev = +settings?.mtf?.[h.sym]?.lev || 0;
    const margin = +h.mtfMargin > 0 ? Math.min(+h.mtfMargin, cost) : lev > 1 ? cost / lev : null;
    const borrowed = margin == null ? null : Math.max(0, cost - margin);
    return { sym: h.sym, qty, avg, cost, margin, borrowed, value: qty * (+h.last || +h.close || 0), fromKite: +h.mtfMargin > 0,
      perDay: borrowed == null ? null : borrowed * MTF_RATE, lev: margin > 0 ? cost / margin : null };
  });

const logDays = (settings) => {
  const log = settings?.mtfLog;
  return log && typeof log === "object" && !Array.isArray(log) ? Object.keys(log).filter(d => isDay(d) && log[d] && typeof log[d] === "object").sort(cmp) : [];
};
const sameSnap = (a, b) => { const ka = Object.keys(a), kb = Object.keys(b); return ka.length === kb.length && ka.every(k => a[k] === b[k]); };

/** settings with today's borrowed amounts recorded, or the same settings when nothing changed. A holding whose amount
 *  isn't known this time keeps its last one (not read as sold). */
export const withMtfLog = (settings, day, list) => {
  const days = logDays(settings), last = days.length ? settings.mtfLog[days[days.length - 1]] : {};
  const snap = {};
  for (const p of list || []) {
    if (p.borrowed != null) snap[p.sym] = Math.round(p.borrowed);
    else if (last[p.sym] != null) snap[p.sym] = last[p.sym];
  }
  if (sameSnap(snap, last)) return settings; // also: no record yet and nothing on MTF
  return { ...settings, mtfLog: { ...(settings.mtfLog || {}), [day]: snap } };
};

/** Interest on MTF, worked out day by day: { start, total, month, today, days, bySym: { [sym]: { bought, start } } }
 *  (₹). `fills`: your Kite fills, for when each holding was bought. */
export const mtfInterest = (settings, fills = [], upTo = today()) => {
  const days = logDays(settings);
  const none = { start: null, total: 0, month: 0, today: 0, days: 0, bySym: {} };
  if (!days.length) return none;
  const log = settings.mtfLog;
  // each holding's first record, and from when it counts before that
  const first = new Map();
  days.forEach((d, i) => Object.keys(log[d]).forEach(s => { if (!first.has(s)) first.set(s, { day: d, amt: +log[d][s] || 0, prev: i > 0 ? days[i - 1] : "" }); }));
  const buys = (Array.isArray(fills) ? fills : []).filter(f => f && f.source === "kite" && f.side === "buy" && String(f.product || "").toUpperCase() === "MTF" && isDay(f.date));
  for (const [s, f] of first) {
    const since = settings?.mtf?.[s]?.since;
    const bought = isDay(since) ? since : buys.filter(b => b.sym === s && b.date <= f.day && b.date > f.prev).map(b => b.date).sort(cmp)[0];
    f.bought = bought || null; f.start = bought ? interestFrom(bought) : f.day;
  }
  const starts = [...first.values()].map(f => f.start).sort(cmp);
  const start = starts[0] < days[0] ? starts[0] : days[0];
  const month = upTo.slice(0, 7);
  let total = 0, inMonth = 0, last = 0, n = 0, rec = -1;
  for (let d = start; d <= upTo; d = addDays(d, 1)) {
    while (rec + 1 < days.length && days[rec + 1] <= d) rec++;
    let amt = 0;
    for (const [s, f] of first) {
      if (d < f.day) { if (d >= f.start) amt += f.amt; }
      else amt += +(rec >= 0 ? log[days[rec]][s] : 0) || 0;
    }
    const i = amt * MTF_RATE;
    total += i; if (d.slice(0, 7) === month) inMonth += i;
    last = i; n++;
    if (n > 3660) break; // ten years: a damaged record never loops for long
  }
  const bySym = Object.fromEntries([...first].map(([s, f]) => [s, { bought: f.bought, start: f.start }]));
  return { start, total, month: inMonth, today: last, days: n, bySym };
};
