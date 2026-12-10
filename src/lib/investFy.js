// Invest's financial year (#84 4e): what your holdings made from 1 April, after charges and interest. Never trading P&L.
//
// What you held on 1 April comes from Console's holdings statement as on 31 March (settings.investOpening), valued at
// that day's close: the year counts from there, not from what you paid. Every delivery and MTF buy and sale since comes
// from your fills (Kite's sync, or Console's equity tradebook): the fills a journal trade doesn't use, on NSE or BSE
// cash. A sale takes the oldest shares first; what it made is the sale less their cost (31 March's close for shares
// held then, the price paid for shares bought since). What you still hold counts its change from the same cost to
// today's price (Kite's holdings). Charges are Zerodha's delivery rate card on each day's buys and sells of a stock (an
// estimate: the funds statement has the exact ones); MTF interest is what investments.js works out. Not your taxable
// gain: tax counts from the price paid, and its own way.
import { deliveryChargesOf } from "./charges.js";
import { addDays, istYmd, today as todayOf } from "./dates.js";
import { investmentsOf } from "./investments.js";
import { chargeAmt, investmentCharges } from "./kiteBook.js";
import { ledgerOf } from "./capital.js";
import { mtfInterest } from "./mtf.js";
import { fyRange } from "./periods.js";

const EQUITY = new Set(["NSE", "BSE"]);
/** One name for a stock wherever it's written: the tradebook's "SILVERBEES", the statement's "SILVERBEES-E" */
export const investSym = (s) => String(s || "").trim().toUpperCase().replace(/-(E|EQ|BE|BZ|SM|ST|IV|RR)$/, "");
/** A fill that's an investment: NSE or BSE cash, not intraday, not part of a journal trade */
export const isInvestFill = (f, inJournal) => !!f && f.source === "kite" && EQUITY.has(String(f.exchange || "").toUpperCase()) && String(f.product || "").toUpperCase() !== "MIS"
  && !/(FUT|\d(CE|PE))$/i.test(f.sym || "") && !(inJournal && inJournal.has(f.key)) && (f.side === "buy" || f.side === "sell") && +f.qty > 0 && +f.price > 0;

const r2 = (v) => Math.round(v * 100) / 100;

/**
 * { fills, trades, ignored, opening, holdings (Kite's), fyFrom, interest } →
 * { realised, unrealised, charges, interest, net, closed: [{ sym, date, qty, sold, cost, pnl, from }], held: [{ sym, qty,
 *   value, cost, pnl, kiteAvg }], start: "statement" | "empty" | "unknown", before: [syms held before this year's
 *   trades, with no statement], unmatched: [syms sold beyond what's known], any }
 */
export const investFyOf = ({ fills = [], trades = [], ignored = [], opening = null, holdings = null, holdingsDay = null, fyFrom, interest = 0, holdingsHaveDay = false }) => {
  const inJournal = new Set(trades.flatMap(t => Array.isArray(t.fillKeys) ? t.fillKeys : []));
  const skip = new Set(ignored);
  const eq = fills.filter(f => isInvestFill(f, inJournal) && !skip.has(f.key)).sort((a, b) => String(a.ts || a.date).localeCompare(String(b.ts || b.date)));
  // the statement counts only as the year's start: as on the day before 1 April
  const open = opening && opening.asOf === addDays(fyFrom, -1) && opening.lots && typeof opening.lots === "object" ? opening.lots : null;
  const lots = new Map(); // sym → [{ qty, base, from }]
  const lotsOf = (s) => { if (!lots.has(s)) lots.set(s, []); return lots.get(s); };
  if (open) for (const [s, v] of Object.entries(open)) if (Array.isArray(v) && +v[0] > 0) lotsOf(investSym(s)).push({ qty: +v[0], base: +v[2] || +v[1] || 0, from: "1 Apr" });
  const closed = [], unmatched = new Set(), days = new Map(); // days: sym|date → { buy, sell } for the charges
  // now: sym → { buy, sell } on or after the day Kite's holdings were read: the snapshot lags them (a weekend, a missed
  // sync, or just today: buys settle the next day)
  const mtfOrders = new Map(), pledges = new Set(), now = new Map();
  const day = holdingsDay || todayOf();
  let realised = 0, preYear = false;
  for (const f of eq) {
    const s = investSym(f.sym), q = +f.qty, p = +f.price;
    if (f.date < fyFrom) {
      // before the year: the statement is the year's start, when there is one; else these build what's held (at cost)
      if (open) continue;
      preYear = true;
      if (f.side === "buy") lotsOf(s).push({ qty: q, base: p, from: f.date });
      else { let left = q; for (const l of lotsOf(s)) { const t = Math.min(l.qty, left); l.qty -= t; left -= t; if (!left) break; } lots.set(s, lotsOf(s).filter(l => l.qty > 1e-9)); }
      continue;
    }
    const k = `${s}|${f.date}`, d = days.get(k) || { buy: 0, sell: 0 };
    d[f.side] += q * p; days.set(k, d);
    // MTF (Zerodha's rate card): brokerage of 0.3% or ₹20 an order, the lower, and a pledge (₹15) for each day's buy
    if (String(f.product || "").toUpperCase() === "MTF") {
      mtfOrders.set(f.orderId || f.key, (mtfOrders.get(f.orderId || f.key) || 0) + q * p);
      if (f.side === "buy") pledges.add(k);
    }
    if (f.date >= day) { const n = now.get(s) || { buy: 0, sell: 0 }; n[f.side] += q; now.set(s, n); }
    if (f.side === "buy") { lotsOf(s).push({ qty: q, base: p, from: f.date }); continue; }
    let left = q, cost = 0, first = null;
    for (const l of lotsOf(s)) {
      if (!left) break;
      const t = Math.min(l.qty, left);
      if (t > 0) { cost += t * l.base; l.qty -= t; left -= t; first = first || l.from; }
    }
    lots.set(s, lotsOf(s).filter(l => l.qty > 1e-9));
    if (left > 1e-9) unmatched.add(s); // sold more than is known here: that part can't be counted
    const matched = q - left;
    if (matched > 0) {
      const pnl = matched * p - cost;
      realised += pnl;
      // one line a stock a day, however its sales interleave with other stocks'
      const same = closed.find(c => c.sym === s && c.date === f.date);
      if (same) { same.qty += matched; same.sold += matched * p; same.cost += cost; same.pnl += pnl; }
      else closed.push({ sym: s, date: f.date, qty: matched, sold: matched * p, cost, pnl, from: first });
    }
  }
  const charges = [...days.values()].reduce((x, d) => x + deliveryChargesOf(d.buy, d.sell).total, 0)
    + [...mtfOrders.values()].reduce((x, v) => x + Math.min(v * 0.003, 20) * 1.18, 0) + pledges.size * 15 * 1.18;
  // What you hold now: Kite's holdings, which don't have today's buys yet (they settle tomorrow) and still have today's
  // sales. Where the shares known here make what Kite holds, they count from their own cost (31 March's close, or what
  // was paid); where they don't (a split or bonus, shares from before anything here, ones moved out), Kite's average
  // stands in for the whole holding, and it's said.
  const held = [], odd = [];
  let unrealised = 0;
  const seen = new Set();
  for (const h of Array.isArray(holdings) ? holdings : []) {
    if (!h || !h.sym) continue;
    const s = investSym(h.sym), n = now.get(s) || { buy: 0, sell: 0 }, price = +h.last || +h.close || 0;
    const mine = lots.get(s) || [], known = mine.reduce((x, l) => x + l.qty, 0);
    // Kite's quantity with the later buys added and the later sales taken off; or, if Kite has already taken a day's
    // sales off its quantity, with the buys only: either way, the shares known here, when they are what Kite holds
    const kq = +h.qty || 0, after = kq + n.buy - n.sell, already = kq + n.buy;
    // (#84 5) or, for Console's holdings statement as on a day (holdingsHaveDay), already with that day's trades: its
    // quantity as it stands. Never for Kite's own holdings, which don't have the day's buys yet
    const ok = known > 0 && (Math.abs(known - after) < 1e-6 || (n.sell > 0 && Math.abs(known - already) < 1e-6) || (holdingsHaveDay && (n.buy > 0 || n.sell > 0) && Math.abs(known - kq) < 1e-6));
    const qty = ok ? known : Math.max(0, after);
    seen.add(s);
    if (!(qty > 0)) continue;
    const cost = ok ? mine.reduce((x, l) => x + l.qty * l.base, 0) : qty * (+h.avg || 0);
    if (!ok) odd.push({ sym: s, kite: qty, known });
    unrealised += qty * price - cost;
    held.push({ sym: s, qty, value: qty * price, cost, pnl: qty * price - cost, kiteAvg: !ok });
  }
  // Bought today and not in Kite's holdings yet: at what was paid (no change yet). Anything else known here that Kite
  // doesn't hold has gone some other way: said, not counted.
  if (Array.isArray(holdings)) for (const [s, mine] of lots) {
    if (seen.has(s)) continue;
    const known = mine.reduce((x, l) => x + l.qty, 0);
    if (!(known > 1e-9)) continue;
    if (mine.every(l => l.from >= day)) { const cost = mine.reduce((x, l) => x + l.qty * l.base, 0); held.push({ sym: s, qty: known, value: cost, cost, pnl: 0, kiteAvg: false }); }
    else odd.push({ sym: s, kite: 0, known });
  }
  held.sort((a, b) => b.value - a.value);
  closed.sort((a, b) => b.date.localeCompare(a.date));
  // The year's start: Console's statement; or nothing held then, when this year's trades account for every share Kite
  // holds, none came from before it and nothing was sold beyond them; else unknown, until the statement is added
  // (and only once Kite's holdings are in to check against)
  const start = open ? "statement" : Array.isArray(holdings) && !odd.length && !preYear && !unmatched.size ? "empty" : "unknown";
  const int = Math.max(0, +interest || 0);
  return {
    realised: r2(realised), unrealised: r2(unrealised), charges: r2(charges), interest: r2(int), net: r2(realised + unrealised - charges - int),
    closed: closed.map(c => ({ ...c, sold: r2(c.sold), cost: r2(c.cost), pnl: r2(c.pnl) })), held, start, odd, preYear: preYear && !open,
    unmatched: [...unmatched], synced: Array.isArray(holdings), any: eq.length > 0 || held.length > 0 || !!open,
  };
};

/**
 * Console's holdings statement (Portfolio → Holdings → Download, as on a day), as rows (mt5.js readReportFile, or a CSV)
 * → { asOf, lots: { SYM: [qty, avg, close] } }, or { error }. The equity sheet: Symbol, the quantities, Average Price,
 * Previous Closing Price. With no close, the average stands in.
 */
export const parseHoldingsStatement = (rows) => {
  const cells = (rows || []).map(r => (r || []).map(v => String(v ?? "").trim()));
  let asOf = null;
  for (const r of cells) for (const v of r) { const m = /as on (\d{4}-\d{2}-\d{2})/i.exec(v); if (m && !asOf) asOf = m[1]; }
  const hi = cells.findIndex(r => r.includes("Symbol") && r.some(v => /^Quantity Available$/i.test(v)));
  if (hi < 0) return { error: "no Symbol and Quantity Available columns: download it again from Console → Portfolio → Holdings" };
  if (!asOf) return { error: "it doesn't say which day it's as on" };
  const col = (re) => cells[hi].findIndex(v => re.test(v));
  const cs = col(/^Symbol$/), ca = col(/^Average Price$/i), cc = col(/^Previous Closing Price$/i);
  // all of it is yours: what's free, what's in dispute and what's pledged (for margin or a loan), as the sync counts
  // its holdings (pledged shares sit outside Kite's own quantity); Long Term is part of these, not more
  const qcols = [/^Quantity Available$/i, /^Quantity Discrepant$/i, /^Quantity Pledged \(Margin\)$/i, /^Quantity Pledged \(Loan\)$/i].map(col).filter(c => c >= 0);
  const num = (v) => { const n = +String(v).replace(/,/g, ""); return isFinite(n) ? n : 0; };
  const lots = {};
  for (const r of cells.slice(hi + 1)) {
    const s = r[cs];
    if (!s) break; // the sheet's table ends at its first empty row
    if (/\bFUND\b/i.test(s)) continue; // a mutual fund (the Combined sheet): not a Kite holding
    const qty = qcols.reduce((x, c) => x + num(r[c]), 0);
    if (qty > 0) lots[investSym(s)] = [qty, num(r[ca]), num(r[cc])];
  }
  return { asOf, lots };
};

/** Invest's year from what the app holds: your fills, Kite's holdings, 31 March's statement, the MTF interest so far */
export const investYearOf = ({ settings, kiteLive, mtfBuys = [], fills = [], trades = [], ignored = [] }) => {
  const inv = investmentsOf(kiteLive, { settings, fills: mtfBuys });
  const fyFrom = fyRange().from;
  const at = kiteLive?.holdingsAt || kiteLive?.syncedAt, read = typeof at === "number" ? at : Date.parse(at);
  const fy = investFyOf({ fills, trades, ignored, opening: settings?.investOpening || null, holdings: Array.isArray(kiteLive?.holdings) ? kiteLive.holdings : null,
    holdingsDay: read > 0 ? istYmd(read) : null, fyFrom,
    interest: mtfInterestFy(settings, mtfBuys, fyFrom) });
  return { inv, fy };
};

/** MTF interest this financial year: what the funds statements charged from 1 April, then the estimate after the last
 *  one (the estimate alone without any); before 1 April it belongs to last year (31 March's close starts this one) */
export const mtfInterestFy = (settings, mtfBuys, fyFrom, upTo = todayOf()) => {
  if (!settings) return 0;
  const est = (d) => mtfInterest(settings, mtfBuys, d).total || 0;
  return interestFyWith(est, investmentCharges(ledgerOf(settings), settings), fyFrom, upTo);
};
/** The year's MTF interest as of a day (#84 5), given the estimate to a day (est) and the funds statements (stmt): as of
 *  today, what mtfInterestFy has always said. On a day the statements already cover, their actual year so far spread
 *  over the estimate's own day-by-day shape (the statements are monthly, so a day inside a month has no actual figure of
 *  its own): the curve then meets today's figure without a jump where the statements end. */
export const interestFyWith = (est, stmt, fyFrom, upTo) => {
  const eve = addDays(fyFrom, -1);
  if (upTo <= eve) return 0;
  if (stmt?.through && stmt.mtf > 0) {
    const actual = stmt.list.filter(e => e.kind === "mtf" && e.date >= fyFrom).reduce((x, e) => x + chargeAmt(e), 0);
    const from = stmt.through > eve ? stmt.through : eve;
    if (upTo >= from) return actual + Math.max(0, est(upTo) - est(from));
    const span = est(from) - est(eve);
    return span > 0 ? Math.max(0, est(upTo) - est(eve)) * actual / span
      : stmt.list.filter(e => e.kind === "mtf" && e.date >= fyFrom && e.date <= upTo).reduce((x, e) => x + chargeAmt(e), 0);
  }
  return Math.max(0, est(upTo) - est(eve));
};
