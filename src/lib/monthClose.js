// ── Closing a month with Kite ──
// Once a month the tradebook for the month just ended proves the journal: every fill Kite has is here, nothing is here
// that Kite doesn't have, and what you held at the month's end is what Kite says you held at the next open. The upload
// is the only manual step (Console needs your login); the checking is all here. Status in settings.kiteMonths[YYYY-MM].
import { addDays, isTradingDay, shiftMonth, today } from "./dates.js";
import { coversSpan, isCovered, segOf, SEGMENTS } from "./coverage.js";
import { isStandInExit, kiteFlow } from "./kite.js";

export const monthBounds = (ym) => [`${ym}-01`, addDays(`${shiftMonth(ym, 1)}-01`, -1)];
const nextTradingDay = (d) => { let n = addDays(d, 1); for (let i = 0; i < 15 && !isTradingDay(n); i++) n = addDays(n, 1); return n; };
const real = (f) => f.source === "kite" && !isStandInExit(f);
const ordered = (segs) => SEGMENTS.filter(s => segs.includes(s));
const TRADED = new Set(["F&O", "Commodity", "Currency"]); // positions held overnight; equity held is an investment
const sgn = (f) => (f.side === "buy" ? 1 : -1) * (+f.qty || 0);

/** The month waiting to be closed: last month, when it had Kite trades and isn't verified yet. */
export const monthToClose = ({ fills = [], ignored = [], settings, trades = null, now = today() }) => {
  const month = shiftMonth(now.slice(0, 7), -1);
  const st = settings?.kiteMonths?.[month];
  if (st?.ok || st?.fills) return null; // done (fills: as far as Kite's records allow)
  return monthNeeds({ month, fills, ignored, trades });
};
// Equity bought for delivery or on MTF is an investment, not a trade: an equity fill counts only when it belongs to one
// of the journal's Kite trades (an intraday one). Without the trades, every fill counts.
const tradeFill = (trades) => {
  if (!trades) return () => true;
  const keys = new Set(trades.filter(t => t.source === "kite_import").flatMap(t => t.fillKeys || []));
  return (f) => segOf(f) !== "Equity" || keys.has(f.key);
};
/** The segments a month traded in (from the journal's Kite fills), with its dates */
export const monthNeeds = ({ month, fills = [], ignored = [], trades = null }) => {
  const [from, to] = monthBounds(month), skip = new Set(ignored), counts = tradeFill(trades);
  const segs = ordered([...new Set(fills.filter(f => real(f) && !skip.has(f.key) && f.date >= from && f.date <= to && counts(f)).map(segOf))]);
  return segs.length ? { month, from, to, segments: segs } : null;
};

/** The months with Kite trades, newest first, each with its status: [{ month, ok, at }] */
export const kiteMonths = ({ fills = [], settings, now = today() }) => {
  const cur = now.slice(0, 7);
  const months = [...new Set(fills.filter(real).map(f => (f.date || "").slice(0, 7)).filter(m => m && m < cur))].sort().reverse();
  return months.map(m => ({ month: m, ok: !!(settings?.kiteMonths?.[m]?.ok || settings?.kiteMonths?.[m]?.fills), at: settings?.kiteMonths?.[m]?.at || null }));
};

/**
 * Check a month against Kite's tradebook (book: its fills, as parsed from the CSVs; fills: the journal's, with the
 * book already imported). Returns what's missing, what's extra and what doesn't match at the month's end.
 */
export const checkMonth = ({ month, book = [], fills = [], ignored = [], settings, trades = null }) => {
  const [from, to] = monthBounds(month), counts = tradeFill(trades);
  const inMonth = (f) => f.date >= from && f.date <= to;
  const skip = new Set(ignored), cov = settings?.kiteCoverage;
  const kiteBook = book.filter(f => inMonth(f) && (segOf(f) !== "Equity" || f.product === "MIS" || counts({ ...f, key: f.key })));
  const journal = fills.filter(f => real(f) && inMonth(f) && counts(f));
  const needed = ordered([...new Set([...journal.filter(f => !skip.has(f.key)).map(segOf), ...kiteBook.map(segOf)])]);
  const missingSegs = needed.filter(s => !coversSpan(cov, s, from, to));

  // Real fills you deleted that Kite's tradebook has: offered back
  const deleted = kiteBook.filter(f => skip.has(f.key));
  // Fills here Kite's tradebook doesn't have (a phantom, a duplicate): matched by Kite's trade id first, then by what
  // the fill was (contract, day, side, quantity, price), each tradebook fill used once
  const sig = (f) => `${f.sym}|${f.date}|${f.side}|${+f.qty}|${Math.round(+f.price * 100)}`;
  const keys = new Set(kiteBook.map(f => f.key)), left = new Map();
  for (const f of kiteBook) left.set(sig(f), (left.get(sig(f)) || 0) + 1);
  // Only on days a tradebook covers: a fill on a day no file reached isn't extra, just unchecked
  const mine = journal.filter(f => !skip.has(f.key) && isCovered(cov, segOf(f), f.date));
  for (const f of mine) if (keys.has(f.key)) left.set(sig(f), (left.get(sig(f)) || 0) - 1);
  const extra = mine.filter(f => {
    if (keys.has(f.key)) return false;
    const n = left.get(sig(f)) || 0;
    if (n > 0) { left.set(sig(f), n - 1); return false; }
    return true;
  });

  // What you held at the month's end, against Kite's record at the next open (its carried-in records that day)
  const next = nextTradingDay(to);
  const record = fills.filter(f => f.source === "kite_carry" && f.date === next);
  const kite = new Map();
  for (const f of record) kite.set(f.sym, (kite.get(f.sym) || 0) + sgn(f));
  const held = new Map();
  for (const f of kiteFlow(fills, ignored, settings)) {
    if (f.date > to || !TRADED.has(segOf(f)) || (f.expiry && f.expiry <= to)) continue;
    held.set(f.sym, (held.get(f.sym) || 0) + sgn(f));
  }
  for (const [s, q] of held) if (Math.abs(q) < 1e-7) held.delete(s);
  const syms = [...new Set([...held.keys(), ...kite.keys()])].filter(s => needed.includes(segOf({ sym: s, exchange: (record.find(f => f.sym === s) || fills.find(f => f.sym === s) || {}).exchange })));
  // Kite records only what was carried: with no record at all that day, a sync can't be told from none
  const unchecked = !record.length && held.size ? next : null;
  const positions = unchecked ? [] : syms.map(s => ({ sym: s, here: held.get(s) || 0, kite: kite.get(s) || 0 })).filter(p => Math.abs(p.here - p.kite) > 1e-7);

  const typed = fills.filter(f => isStandInExit(f) && !f.atExpiry && inMonth(f) && isCovered(cov, segOf(f), f.date)).length;
  const first = kiteBook.map(f => f.date).sort()[0] || null, last = kiteBook.map(f => f.date).sort().pop() || null;
  // Verified only when everything was checked; with no Kite record of the next open, the fills alone (fillsOk)
  const fillsOk = !missingSegs.length && !deleted.length && !extra.length && !positions.length;
  const ok = fillsOk && !unchecked;
  return { month, from, to, next, needed, missingSegs, deleted, extra, positions, unchecked, typed, first, last, ok, fillsOk,
    issues: missingSegs.length + (deleted.length ? 1 : 0) + (extra.length ? 1 : 0) + positions.length };
};
