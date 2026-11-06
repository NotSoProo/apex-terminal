// MTF (margin trading facility): shares bought partly with Zerodha's money. You put up the margin; Zerodha lends the
// rest and charges 0.04% a day on it (₹40 a lakh), every day from the day after you buy (T+1) until you sell.
// From Kite's holdings: the MTF quantity, its average price and the margin you put up (initial_margin), so
// borrowed = quantity × average − margin. Kite doesn't say what interest it has charged, so it's added up here: each
// sync records the borrowed amounts when they change (settings.mtfLog, by day), and every day counts at the amount
// last recorded. Before a holding's first record, it counts from the day after you bought it (the MTF buy in your Kite
// fills, or the date you set: settings.mtf[sym].since) at its first recorded amount.
import { addDays, cmp, isTradingDay, today } from "./dates.js";

export const MTF_RATE = 0.0004;
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d);
/** The day after a buy that interest starts: the next trading day (T+1; weekends and NSE holidays skipped) */
export const interestFrom = (buyDay) => { let d = addDays(buyDay, 1); for (let i = 0; i < 15 && !isTradingDay(d); i++) d = addDays(d, 1); return d; };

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

/** Interest on MTF, worked out day by day (₹): { start, total, month, today, days, bySym }. bySym[sym]: { bought, start,
 *  paid, month, today } for its current holding (since it was last bought), and `all` for every time it was held.
 *  `fills`: your Kite fills, for when each holding was bought. */
export const mtfInterest = (settings, fills = [], upTo = today()) => {
  const days = logDays(settings);
  const none = { start: null, total: 0, month: 0, today: 0, days: 0, bySym: {} };
  if (!days.length) return none;
  const log = settings.mtfLog;
  // Each holding's runs: from a record that has it (after one that didn't) on. A run counts from the day after it was
  // bought: the date you set (for the run it falls in) or its MTF buy in your fills, else from its first record. A buy
  // belongs to the run when it came after the holding was last sold: the first record without it after one with it (a
  // record keeps a holding whose amount isn't known yet, so its absence then means sold), or its last MTF sell in your
  // fills. Records of other holdings in between, or a holding not yet on record, don't push the start later.
  const mtfFills = (Array.isArray(fills) ? fills : []).filter(f => f && f.source === "kite" && String(f.product || "").toUpperCase() === "MTF" && isDay(f.date));
  const runs = new Map(), held = new Set(), soldAt = new Map();
  days.forEach((d, i) => {
    const prev = i > 0 ? days[i - 1] : "";
    for (const s of Object.keys(log[d])) if (!(i > 0 && log[prev][s] != null)) {
      if (!runs.has(s)) runs.set(s, []);
      const sold = mtfFills.filter(f => f.sym === s && f.side === "sell" && f.date < d).map(f => f.date).sort(cmp).pop() || "";
      const after = [soldAt.get(s) || "", sold].sort(cmp).pop();
      runs.get(s).push({ day: d, prev: after, amt: +log[d][s] || 0 });
    }
    for (const s of [...held]) if (log[d][s] == null) { soldAt.set(s, d); held.delete(s); }
    for (const s of Object.keys(log[d])) if (log[d][s] != null) held.add(s);
  });
  const buys = mtfFills.filter(f => f.side === "buy");
  for (const [s, list] of runs) for (const r of list) {
    const since = settings?.mtf?.[s]?.since;
    const bought = isDay(since) && since <= r.day && since > r.prev ? since : buys.filter(b => b.sym === s && b.date <= r.day && b.date > r.prev).map(b => b.date).sort(cmp)[0];
    r.bought = bought || null; r.start = bought ? interestFrom(bought) : r.day;
  }
  const all = [...runs.values()].flat();
  const start = [days[0], ...all.map(r => r.start)].sort(cmp)[0];
  const month = upTo.slice(0, 7);
  const by = new Map([...runs.keys()].map(s => [s, { paid: 0, month: 0, today: 0, all: 0 }]));
  let total = 0, inMonth = 0, last = 0, n = 0, rec = -1;
  for (let d = start; d <= upTo; d = addDays(d, 1)) {
    while (rec + 1 < days.length && days[rec + 1] <= d) rec++;
    let dayTotal = 0;
    for (const [s, list] of runs) {
      const next = list.find(r => d < r.day), cur = list.filter(r => r.day <= d).pop();
      const run = next && d >= next.start ? next : cur; // before a run's first record: at that amount, from the day after the buy
      const amt = run === next ? next.amt : cur && d >= cur.start && rec >= 0 ? +log[days[rec]][s] || 0 : 0;
      if (!amt) continue;
      const i = amt * MTF_RATE, b = by.get(s), current = run === list[list.length - 1];
      dayTotal += i; b.all += i;
      if (current) { b.paid += i; if (d.slice(0, 7) === month) b.month += i; if (d === upTo) b.today = i; }
    }
    total += dayTotal; if (d.slice(0, 7) === month) inMonth += dayTotal;
    last = dayTotal; n++;
    if (n > 3660) break; // ten years: a damaged record never loops for long
  }
  const bySym = Object.fromEntries([...runs].map(([s, list]) => { const r = list[list.length - 1]; return [s, { bought: r.bought, start: r.start, ...by.get(s) }]; }));
  return { start, total, month: inMonth, today: last, days: n, bySym };
};
