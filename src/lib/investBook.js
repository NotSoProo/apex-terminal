// Invest in full (#84 phase 5): the figures the Invest page, its Activity, Ledger and Insights show. Never trading
// capital or trading P&L. Every figure here is built from what lib/investFy.js already works out for the year, so the
// curve's last point is the page's headline, the sales add up to "Sold this year", the stocks add up to the year and
// the charges and interest to the year's.
//
// Points: the days Invest's value is known.
//   - 31 March: the year's start (zero).
//   - Console's holdings statements as on a past day (settings.investStatements { day: { SYM: [qty, avg, close] } }),
//     brought in for the months before the daily record began (the day's close).
//   - The daily record (settings.investLog, #84 3e): each day's first Kite sync.
//   - Now: Kite's holdings, as the headline.
// At each point the year so far is investFyOf on the fills up to that day, the holdings that day and the interest to
// that day: what the year would have said on that day. Between points, the money you put in or took out is the buys
// less the sales less the change in what's borrowed on MTF. A stretch's return is what the year gained over it on the
// money at work (your equity at its start plus half that money: Dietz), and the stretches chain into Invest's own
// time-weighted return. Where your equity at a stretch's start isn't known (a loan nothing recorded), the return says
// "not computable" rather than leaving the stretch out.
import { deliveryChargesOf } from "./charges.js";
import { addDays, cmp, today as todayOf } from "./dates.js";
import { interestFyWith, investFyOf, investSym, isInvestFill } from "./investFy.js";
import { ledgerOf } from "./capital.js";
import { chargeAmt, investmentCharges } from "./kiteBook.js";
import { mtfInterest } from "./mtf.js";

const isDayStr = (d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
const r2 = (v) => Math.round(v * 100) / 100;
const obj = (v) => v && typeof v === "object" && !Array.isArray(v) ? v : {};
const monthEnd = (ym) => { const [y, m] = ym.split("-").map(Number); return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`; };
const nextMonth = (ym) => { const [y, m] = ym.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };
// A daily run: the record or now, each within a long weekend of the last (a holiday Friday and the weekend)
const DAILY_GAP = 4;

/** The days Console's holdings statements were brought in for (not 31 March's: that's the year's start) */
export const investStatementDays = (settings) => Object.keys(obj(settings?.investStatements)).filter(d => isDayStr(d) && obj(settings.investStatements[d]) === settings.investStatements[d]).sort();

/** What was borrowed on MTF on a day: the daily record's, else the MTF log's last amounts on or before it; 0 when
 *  nothing had been bought on MTF by then; null when something had and nothing recorded the loan */
export const mtfLoanOn = (settings, mtfFills, day) => {
  const e = settings?.investLog?.[day];
  if (e && typeof e === "object" && Number.isFinite(+e.loan)) return +e.loan;
  const log = obj(settings?.mtfLog), days = Object.keys(log).filter(d => isDayStr(d) && d <= day && log[d] && typeof log[d] === "object").sort();
  if (days.length) return Object.values(log[days[days.length - 1]]).reduce((s, v) => s + (+v || 0), 0);
  return (mtfFills || []).some(f => f && f.side === "buy" && String(f.product || "").toUpperCase() === "MTF" && f.date <= day) ? null : 0;
};

/**
 * The year's points, the curve through them and what each stretch made.
 * ctx: { settings, kiteLive, fills, trades, ignored, mtfBuys, fy (investYearOf's), inv (investYearOf's), fyFrom, now }
 * → { points: [{ day, src, v, e, loan, flowIn, r, daily }], firstDaily, est (interest estimate to a day, memoised),
 *     interestTo (the year's interest to a day), eq (the investment fills, oldest first) }
 * src: "open" (31 March), "statement", "log", "now". v: the year so far. e: your equity (value less the loan), null when
 * the loan isn't known. flowIn: money put in since the point before. r: the stretch's return (null: not computable).
 * daily: the stretch from the point before is part of a daily run.
 */
export const investPointsOf = (ctx) => {
  const { settings, kiteLive, fills = [], trades = [], ignored = [], mtfBuys = [], fy, inv, fyFrom } = ctx;
  const now = ctx.now || todayOf();
  const eve = addDays(fyFrom, -1);
  const inJournal = new Set(trades.flatMap(t => Array.isArray(t.fillKeys) ? t.fillKeys : []));
  const skip = new Set(ignored);
  const eq = fills.filter(f => isInvestFill(f, inJournal) && !skip.has(f.key)).sort((a, b) => cmp(String(a.ts || a.date), String(b.ts || b.date)));
  const mtfFills = fills.filter(f => f && f.source === "kite" && String(f.product || "").toUpperCase() === "MTF");
  // the interest estimate to a day, worked out once a day
  const memo = new Map();
  const est = (d) => { if (!memo.has(d)) memo.set(d, mtfInterest(settings, mtfBuys, d)); return memo.get(d); };
  const stmt = settings ? investmentCharges(ledgerOf(settings), settings) : null;
  const interestTo = (d) => settings ? interestFyWith((x) => est(x).total || 0, stmt, fyFrom, d) : 0;
  const opening = settings?.investOpening && settings.investOpening.asOf === eve ? settings.investOpening : null;
  // a holding whose shares don't match what's known here counts from an average price: that day's statement's, else
  // Kite's now (what the headline uses), else the latest statement's
  const kiteAvg = new Map((Array.isArray(kiteLive?.holdings) ? kiteLive.holdings : []).filter(h => h?.sym).map(h => [investSym(h.sym), +h.avg || 0]));
  const stmtDays = investStatementDays(settings);
  const avgOf = (s, day) => {
    if (kiteAvg.get(s) > 0) return kiteAvg.get(s);
    for (let i = stmtDays.length - 1; i >= 0; i--) { const l = settings.investStatements[stmtDays[i]][s]; if (stmtDays[i] <= day && Array.isArray(l) && +l[1] > 0) return +l[1]; }
    return 0;
  };
  const pts = new Map();
  pts.set(eve, { day: eve, src: "open", h: Object.fromEntries(Object.entries(obj(opening?.lots)).filter(([, l]) => Array.isArray(l)).map(([s, l]) => [investSym(s), [+l[0] || 0, +l[2] || +l[1] || 0, +l[1] || 0]])) });
  for (const d of stmtDays) if (d > eve && d < now)
    pts.set(d, { day: d, src: "statement", h: Object.fromEntries(Object.entries(settings.investStatements[d]).filter(([, l]) => Array.isArray(l)).map(([s, l]) => [investSym(s), [+l[0] || 0, +l[2] || +l[1] || 0, +l[1] || 0]])) });
  const log = obj(settings?.investLog);
  for (const d of Object.keys(log).filter(isDayStr).sort()) if (d > eve && d < now && log[d] && typeof log[d] === "object")
    pts.set(d, { day: d, src: "log", loan: log[d].loan == null || !Number.isFinite(+log[d].loan) ? null : +log[d].loan, h: Object.fromEntries(Object.entries(obj(log[d].h)).filter(([, x]) => Array.isArray(x)).map(([s, x]) => [investSym(s), [+x[0] || 0, +x[1] || 0, null]])) });
  const list = [...pts.values()].sort((a, b) => cmp(a.day, b.day));
  const out = list.map(p => {
    const value = Object.values(p.h).reduce((s, [q, px]) => s + q * px, 0);
    const loan = p.src === "log" ? p.loan : mtfLoanOn(settings, mtfFills, p.day);
    // 31 March: your equity then is known from its statement, or as nothing when the year's trades make up all you hold
    if (p.src === "open") return { day: p.day, src: p.src, v: 0, value, loan, e: loan == null || (!opening && fy?.start !== "empty") ? null : value - loan };
    const holdings = Object.entries(p.h).map(([s, [q, px, a]]) => ({ sym: s, qty: q, last: px, avg: a > 0 ? a : avgOf(s, p.day) }));
    // A day's record is the start of that day (its first sync: the close before), so its year has the fills and the
    // interest before it; a statement is as on its day's close, with that day's fills (its shares may have them or not).
    // A sale that day never shows in the record's shares: the sync counts Kite's quantity, T+1, pledged and MTF shares
    // and never takes off the day's used quantity (api/_lib/kite.js heldQty), and Kite takes sold shares off at T+1
    const start = p.src === "log";
    const y = investFyOf({ fills: eq.filter(f => start ? f.date < p.day : f.date <= p.day), opening, holdings, holdingsDay: p.day, fyFrom,
      interest: interestTo(start ? addDays(p.day, -1) : p.day), holdingsHaveDay: p.src === "statement" });
    return { day: p.day, src: p.src, v: y.net, value, loan, e: loan == null ? null : value - loan };
  });
  // now: the headline itself; your equity as every other point has it (value less the loan), unknown while a holding's
  // loan isn't known (Kite hasn't said its margin)
  if (fy && (fy.any || out.length > 1)) {
    const loan = !inv || inv.mtf?.unknown > 0 ? null : inv.mtf?.borrowed || 0;
    out.push({ day: now, src: "now", v: fy.net, value: inv?.value || 0, loan, e: loan == null ? null : (inv.value || 0) - loan });
  }
  // each stretch: the money put in, its return, and whether it's part of a daily run
  for (let i = 1; i < out.length; i++) {
    const a = out[i - 1], b = out[i];
    // a point's holdings are before its own day's trades (the record is the day's first sync; buys settle the next day),
    // so the money a stretch put in is that of the trades from its first day up to the day before its last
    const moved = eq.filter(f => f.date >= fyFrom && f.date >= a.day && f.date < b.day).reduce((s, f) => s + (f.side === "buy" ? 1 : -1) * f.qty * f.price, 0);
    b.flowIn = a.loan == null || b.loan == null ? null : r2(moved - (b.loan - a.loan));
    const base = a.e == null || b.flowIn == null ? null : a.e + b.flowIn / 2;
    const dv = b.v - a.v;
    b.r = base == null ? null : base > 0 ? dv / base : Math.abs(dv) < 1 ? 0 : null;
    b.daily = (a.src === "log" || a.src === "now") && (b.src === "log" || b.src === "now") && (Date.parse(b.day) - Date.parse(a.day)) / 864e5 <= DAILY_GAP;
  }
  const firstDaily = out.find(p => p.src === "log")?.day || null;
  return { points: out, firstDaily, est, interestTo, eq, mtfFills };
};

/**
 * A period of the curve: from the last point before `from` (the period's start, or the nearest point before it when
 * none falls on it) to now.
 * → { base, last, net, since (the base's day, when it's earlier than the day before `from`), curve: [{ day, v, daily }],
 *     peak: { i, v }, belowPeak, twr: { pct, stretches, missing } }
 */
export const investPeriodOf = (points, from) => {
  if (!points.length) return null;
  // the last point before the period: a day's record (its first sync, the day before's close) on the period's first day
  // is the period's start itself
  const before = points.filter(p => p.day < from || (p.day === from && p.src === "log"));
  const base = before.length ? before[before.length - 1] : points[0];
  const span = points.filter(p => p.day >= base.day);
  if (span.length < 2) return { base, last: base, net: 0, since: null, curve: [], peak: { i: 0, v: 0 }, belowPeak: 0, twr: { pct: null, stretches: 0, missing: 0 }, empty: true };
  const curve = span.map((p, i) => ({ day: p.day, v: p.v - base.v, daily: i > 0 && !!p.daily, src: p.src }));
  let peak = { i: 0, v: curve[0].v };
  curve.forEach((c, i) => { if (c.v > peak.v) peak = { i, v: c.v }; });
  const last = span[span.length - 1];
  let g = 1, n = 0, missing = 0;
  for (const p of span.slice(1)) { if (p.r == null) missing++; else { g *= 1 + p.r; n++; } }
  return { base, last, net: r2(last.v - base.v), since: base.day < addDays(from, base.src === "log" ? 0 : -1) ? base.day : null, curve, peak, belowPeak: Math.max(0, peak.v - curve[curve.length - 1].v),
    twr: { pct: n && !missing ? (g - 1) * 100 : null, stretches: n, missing }, empty: false };
};

/**
 * Every buy and sale this year (#84 5): the same oldest-shares-first matching as investFyOf, with each one's charges
 * (Zerodha's delivery rate card, split exactly between a day's buys and sells; MTF brokerage per order; the pledge on
 * an MTF buy day) and, for an MTF sale, the interest its shares cost (the stock's interest so far not yet given to an
 * earlier sale, in the share of the MTF shares sold). A sale's net: what it made, less its own charges and its shares'
 * buy charges, less that interest.
 * ctx: investPointsOf's { eq, est, settings, mtfFills } with { opening, fyFrom, interestFy (the year's interest) }
 * → { list (newest first): [{ sym, date, side, qty, amount, mtf, charges, pnl?, interest?, net?, cost?, share? }],
 *     sold: { n, net, pnl }, charges (= the year's), bySym: Map sym → { charges, realised, interest } }
 */
export const investActivityOf = ({ eq, est, settings, mtfFills = [], opening = null, fyFrom, interestFy = 0, now = todayOf() }) => {
  const eve = addDays(fyFrom, -1);
  // the year's interest in the estimate's shape, per stock (bySym.all: every time it was held)
  const symInt = (d) => { const by = est(d)?.bySym || {}; const m = new Map(); for (const [s, x] of Object.entries(by)) m.set(investSym(s), (m.get(investSym(s)) || 0) + (+x.all || 0)); return m; };
  const at0 = symInt(eve), atNow = symInt(now);
  const estFy = [...atNow.entries()].reduce((s, [k, v]) => s + Math.max(0, v - (at0.get(k) || 0)), 0);
  const k = estFy > 0 ? interestFy / estFy : 0;
  const accrued = (s, d) => Math.max(0, ((symInt(d).get(s) || 0) - (at0.get(s) || 0)) * k);
  const lots = new Map(), mtfQty = new Map(), given = new Map();
  const lotsOf = (s) => { if (!lots.has(s)) lots.set(s, []); return lots.get(s); };
  const isMtf = (f) => String(f.product || "").toUpperCase() === "MTF";
  if (opening?.lots) for (const [s, v] of Object.entries(opening.lots)) if (Array.isArray(v) && +v[0] > 0) lotsOf(investSym(s)).push({ qty: +v[0], base: +v[2] || +v[1] || 0, c: 0 });
  // First the year's fills a stock a day a side, for their charges (a day's buys and a day's sells of a stock are each
  // one charge on the rate card; MTF brokerage per order; a pledge per MTF buy day)
  const groups = new Map(), orders = new Map();
  const keyOf = (f) => `${investSym(f.sym)}|${f.date}|${f.side}`;
  for (const f of eq) {
    // shares on MTF held from before the year, whatever the year's start (a sale's share of the interest needs them)
    if (f.date < fyFrom) { if (isMtf(f)) { const s = investSym(f.sym); mtfQty.set(s, Math.max(0, (mtfQty.get(s) || 0) + (f.side === "buy" ? 1 : -1) * f.qty)); } continue; }
    const key = keyOf(f);
    if (!groups.has(key)) groups.set(key, { sym: investSym(f.sym), date: f.date, side: f.side, qty: 0, amount: 0, mtfQty: 0, matched: 0, sold: 0, cost: 0, buyC: 0, interest: 0, share: null, heldCost: null });
    const g = groups.get(key);
    g.qty += +f.qty; g.amount += f.qty * f.price;
    if (isMtf(f)) { g.mtfQty += +f.qty; const o = f.orderId || f.key; orders.set(o, { v: (orders.get(o)?.v || 0) + f.qty * f.price, key }); }
  }
  const brokerage = new Map();
  for (const { v, key } of orders.values()) brokerage.set(key, (brokerage.get(key) || 0) + Math.min(v * 0.003, 20) * 1.18);
  for (const [key, g] of groups) g.own = (g.side === "buy" ? deliveryChargesOf(g.amount, 0) : deliveryChargesOf(0, g.amount)).total + (brokerage.get(key) || 0) + (g.side === "buy" && g.mtfQty > 0 ? 15 * 1.18 : 0);
  // Then every fill in the order it happened, as investFyOf matches them: each buy a lot of its own at its own price
  // (with its share of its day's buy charges), each sale taking the oldest shares first
  for (const f of eq) {
    const s = investSym(f.sym), q = +f.qty, p = +f.price;
    if (f.date < fyFrom) {
      if (opening) continue;
      if (f.side === "buy") lotsOf(s).push({ qty: q, base: p, c: 0 });
      else { let left = q; for (const l of lotsOf(s)) { const t = Math.min(l.qty, left); l.qty -= t; left -= t; if (!left) break; } lots.set(s, lotsOf(s).filter(l => l.qty > 1e-9)); }
      continue;
    }
    const g = groups.get(keyOf(f));
    if (f.side === "buy") { lotsOf(s).push({ qty: q, base: p, c: g.own / g.qty }); if (isMtf(f)) mtfQty.set(s, (mtfQty.get(s) || 0) + q); continue; }
    const before = lotsOf(s).reduce((x, l) => x + l.qty, 0);
    if (g.heldCost == null) g.heldCost = lotsOf(s).reduce((x, l) => x + l.qty * l.base, 0);
    let left = q;
    for (const l of lotsOf(s)) {
      if (!left) break;
      const t = Math.min(l.qty, left);
      if (t > 0) { g.cost += t * l.base; g.buyC += t * l.c; l.qty -= t; left -= t; }
    }
    lots.set(s, lotsOf(s).filter(l => l.qty > 1e-9));
    g.matched += q - left; g.sold += (q - left) * p;
    if (isMtf(f)) {
      // the interest an MTF sale's shares cost: what the stock has run up and no earlier sale took, in the share of its
      // MTF shares sold (all the shares held, when how many were on MTF isn't known)
      const known = mtfQty.get(s) || 0, held = known >= q ? known : Math.max(q, before);
      const due = Math.max(0, accrued(s, f.date) - (given.get(s) || 0)), part = due * Math.min(1, q / held);
      g.interest += part; given.set(s, (given.get(s) || 0) + part);
      mtfQty.set(s, Math.max(0, known - q));
      // what was borrowed on it, as a share of what its shares cost: the MTF log's last amount before the sale
      if (g.share == null) { const loan = loanOfSym(settings, mtfFills, s, addDays(f.date, -1)); g.share = loan == null || !(g.heldCost > 0) ? null : Math.min(1, loan / g.heldCost); }
    }
  }
  const list = [], bySym = new Map();
  const symOf = (s) => { if (!bySym.has(s)) bySym.set(s, { charges: 0, realised: 0, interest: 0 }); return bySym.get(s); };
  let soldN = 0, soldNet = 0, soldPnl = 0, charges = 0;
  for (const g of groups.values()) {
    const mtf = g.mtfQty > 0;
    charges += g.own; symOf(g.sym).charges += g.own;
    if (g.side === "buy") { list.push({ sym: g.sym, date: g.date, side: "buy", qty: g.qty, amount: g.amount, mtf, charges: g.own }); continue; }
    const pnl = g.matched > 0 ? g.sold - g.cost : 0, net = pnl - g.own - g.buyC - g.interest;
    symOf(g.sym).realised += pnl; symOf(g.sym).interest += g.interest;
    soldN++; soldNet += net; soldPnl += pnl;
    list.push({ sym: g.sym, date: g.date, side: "sell", qty: g.qty, matched: g.matched, amount: g.amount, mtf, charges: g.own, buyCharges: g.buyC, pnl, interest: g.interest, net, cost: g.cost, share: mtf ? g.share : null });
  }
  list.sort((a, b) => cmp(b.date, a.date) || (a.side === "sell" ? -1 : 1));
  // full precision: a figure rounded to the paisa and again for the screen can be a rupee off (₹972.4985 → 972.50 → ₹973)
  return { list, sold: { n: soldN, net: soldNet, pnl: soldPnl }, charges, bySym, accrued, k };
};

/** What was borrowed on one stock on a day (the MTF log's last amounts on or before it), or null */
const loanOfSym = (settings, mtfFills, sym, day) => {
  const log = obj(settings?.mtfLog), days = Object.keys(log).filter(d => isDayStr(d) && d <= day && log[d] && typeof log[d] === "object").sort();
  if (!days.length) return null;
  const snap = log[days[days.length - 1]];
  const key = Object.keys(snap).find(s => investSym(s) === sym);
  return key == null ? null : +snap[key] || 0;
};

/**
 * Did borrowing pay? (#84 5) What the borrowed part of each MTF position made, less the interest it cost: the
 * position's P&L in the share of its cost that was borrowed. Held now (Kite's figures, investments.js) and sold this
 * year (activity). → { held: [{ sym, share, earned, interest, net }], sold: [...], net, earned, interest, unknown }
 */
export const borrowingOf = (inv, activity) => {
  const held = (inv?.mtf?.list || []).filter(p => p.borrowed != null && p.cost > 0).map(p => {
    const share = p.borrowed / p.cost, earned = p.pnl * share;
    return { sym: p.sym, share, earned: r2(earned), interest: r2(p.paid || 0), net: r2(earned - (p.paid || 0)), held: true };
  });
  const mtfSales = (activity?.list || []).filter(x => x.side === "sell" && x.mtf);
  const sold = mtfSales.filter(x => x.share != null).map(x => {
    const earned = x.pnl * x.share;
    return { sym: x.sym, date: x.date, share: x.share, earned: r2(earned), interest: x.interest, net: r2(earned - x.interest), held: false };
  });
  const all = [...held, ...sold], sum = (k) => r2(all.reduce((s, x) => s + x[k], 0));
  return { held, sold, earned: sum("earned"), interest: sum("interest"), net: sum("net"), unknown: mtfSales.length - sold.length + (inv?.mtf?.unknown || 0), any: all.length > 0 };
};

/**
 * Month by month (#84 5): the year's months, each from the point at the end of the one before to the point at its end.
 * A month with no point near its end (no statement, before the daily record) joins the next into one row, so no month
 * is shown as flat when it simply wasn't recorded. → [{ from (ym), to (ym), net, twr (%, null: not computable) }]
 */
export const investMonthsOf = (points, fyFrom, now = todayOf()) => {
  if (points.length < 2) return [];
  const rows = [], nowYm = now.slice(0, 7);
  // a month's end: the record on the next month's first day (the start of that day: this month's close), else the last
  // point within five days before it
  const anchorAt = (end) => {
    const next = points.find(p => p.src === "log" && p.day === addDays(end, 1));
    if (next) return next;
    const near = points.filter(p => p.day <= end && (Date.parse(end) - Date.parse(p.day)) / 864e5 <= 5);
    return near.length ? near[near.length - 1] : null;
  };
  let start = points[0], startYm = fyFrom.slice(0, 7);
  for (let ym = startYm; ym <= nowYm; ym = nextMonth(ym)) {
    const end = ym === nowYm ? points[points.length - 1] : anchorAt(monthEnd(ym));
    if (!end || end.day <= start.day) continue; // not recorded near its end: it joins the next month's row
    let g = 1, missing = 0;
    for (const p of points.filter(x => x.day > start.day && x.day <= end.day)) { if (p.r == null) missing++; else g *= 1 + p.r; }
    rows.push({ from: startYm, to: ym, net: r2(end.v - start.v), twr: missing ? null : (g - 1) * 100 });
    start = end; startYm = nextMonth(ym);
  }
  return rows.reverse();
};

/**
 * By stock (#84 5): what each stock made this year after its charges and interest. Sold (activity) plus the change on
 * what's held (investFyOf), less its charges and its share of the year's interest (the estimate's split, scaled to the
 * year's figure). Adds up to the year. → [{ sym, net, realised, unrealised, charges, interest }], best first;
 * rest: interest that couldn't be put on a stock (statements with no daily estimate)
 */
export const investByStockOf = (fy, activity, est, fyFrom, now = todayOf()) => {
  const eve = addDays(fyFrom, -1), m = new Map();
  const row = (s) => { if (!m.has(s)) m.set(s, { sym: s, realised: 0, unrealised: 0, charges: 0, interest: 0 }); return m.get(s); };
  for (const [s, x] of activity.bySym) { const r = row(s); r.realised += x.realised; r.charges += x.charges; }
  for (const h of fy.held || []) row(h.sym).unrealised += h.pnl;
  const by0 = est(eve)?.bySym || {}, by1 = est(now)?.bySym || {};
  const share = new Map();
  for (const [s, x] of Object.entries(by1)) { const k = investSym(s), v = Math.max(0, (+x.all || 0) - (+by0[s]?.all || 0)); if (v > 0) share.set(k, (share.get(k) || 0) + v); }
  const tot = [...share.values()].reduce((a, b) => a + b, 0);
  let rest = fy.interest || 0;
  if (tot > 0) { for (const [s, v] of share) row(s).interest += fy.interest * v / tot; rest = 0; }
  const rows = [...m.values()].map(r => ({ ...r, net: r2(r.realised + r.unrealised - r.charges - r.interest), realised: r2(r.realised), unrealised: r2(r.unrealised), charges: r2(r.charges), interest: r2(r.interest) }))
    .filter(r => Math.abs(r.net) >= 0.005 || r.realised || r.unrealised).sort((a, b) => b.net - a.net);
  return { rows, rest: r2(rest) };
};

/**
 * The Invest ledger by month (#84 5), April to now: the MTF interest estimated and charged (funds statement), DP and
 * pledge charges charged, the rate card's charges on the month's buys and sells, money into and out of investments
 * (the funds statement's lines) and what the month's sales made after charges and interest.
 */
export const investLedgerOf = ({ settings, est, activity, fyFrom, now = todayOf() }) => {
  const led = ledgerOf(settings);
  const stmt = investmentCharges(led, settings);
  const eve = addDays(fyFrom, -1), rows = [];
  for (let ym = fyFrom.slice(0, 7); ym <= now.slice(0, 7); ym = nextMonth(ym)) {
    const a = ym === fyFrom.slice(0, 7) ? eve : addDays(`${ym}-01`, -1), b = ym === now.slice(0, 7) ? now : monthEnd(ym);
    const inM = (e) => e.date.slice(0, 7) === ym;
    const actual = (kind) => stmt.list.filter(e => e.kind === kind && inM(e)).reduce((s, e) => s + chargeAmt(e), 0);
    const inv = led.filter(e => e.type === "investment" && inM(e));
    const acts = activity.list.filter(x => x.date.slice(0, 7) === ym);
    rows.push({
      ym, estimate: r2(Math.max(0, (est(b).total || 0) - (est(a).total || 0))), actual: r2(actual("mtf")), covered: !!stmt.through && stmt.through >= monthEnd(ym),
      dp: r2(actual("dp")), pledge: r2(actual("pledge")), rateCard: r2(acts.reduce((s, x) => s + x.charges, 0)),
      into: r2(inv.filter(e => e.dir !== "in").reduce((s, e) => s + e.amount, 0)), outOf: r2(inv.filter(e => e.dir === "in").reduce((s, e) => s + e.amount, 0)),
      sold: r2(acts.filter(x => x.side === "sell").reduce((s, x) => s + x.net, 0)), sales: acts.filter(x => x.side === "sell").length, buys: acts.filter(x => x.side === "buy").length,
    });
  }
  return { rows: rows.reverse(), through: stmt.through, lines: led.filter(e => e.type === "investment" && e.date >= fyFrom).sort((x, y) => cmp(y.date, x.date)) };
};

/** Leverage over time (#84 5): holdings per rupee of yours on each recorded day, and now. [{ day, lev }] */
export const leverageSeriesOf = (points) => points.filter(p => p.src === "log" || p.src === "now").filter(p => p.e > 0 && p.value > 0).map(p => ({ day: p.day, lev: p.value / p.e }));

/** The 50:50 rule as one bar (#84 5): the share of the F&O margin in use that your cash covers, against the half it
 *  must. null with no F&O margin in use. */
export const cashShareOf = (inv) => !inv?.hasMargins || !(inv.fo > 0) ? null : { pct: Math.min(1, Math.max(0, inv.cash) / inv.fo), kept: !(inv.shortfall > 0) && !(inv.debit > 0) };
