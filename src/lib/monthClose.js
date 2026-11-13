// ── Closing a month with Kite ──
// Once a month the tradebook for the month just ended proves the journal: every fill Kite has is here, nothing is here
// that Kite doesn't have, and what you held at the month's end is what Kite says you held at the next open. The upload
// is the only manual step (Console needs your login); the checking is all here. Status in settings.kiteMonths[YYYY-MM].
import { addDays, isTradingDay, shiftMonth, today } from "./dates.js";
import { addCoverage, coversSpan, isCovered, segOf, SEGMENTS } from "./coverage.js";
import { expiryFromSymbol, isStandInExit, kiteFlow } from "./kite.js";

export const monthBounds = (ym) => [`${ym}-01`, addDays(`${shiftMonth(ym, 1)}-01`, -1)];
const nextTradingDay = (d) => { let n = addDays(d, 1); for (let i = 0; i < 15 && !isTradingDay(n); i++) n = addDays(n, 1); return n; };
const real = (f) => f.source === "kite" && !isStandInExit(f);
const ordered = (segs) => SEGMENTS.filter(s => segs.includes(s));
const TRADED = new Set(["F&O", "Commodity", "Currency"]); // positions held overnight; equity held is an investment
const sgn = (f) => (f.side === "buy" ? 1 : -1) * (+f.qty || 0);

/** What a month's Kite record is: its fills (and deletions) as one short string. A month verified against one record
 *  isn't verified any more once it changes (a later delete, import or typed exit). */
export const monthPrint = (fills = [], ignored = [], month) => {
  const skip = new Set(ignored), [from, to] = monthBounds(month);
  const keys = fills.filter(f => (f.source === "kite" || f.source === "kite_carry") && !skip.has(f.key) && f.date >= from && f.date <= to).map(f => `${f.key}:${f.qty}:${f.price}`).sort();
  let h = 0;
  for (const k of keys) for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) | 0;
  return `${keys.length}.${(h >>> 0).toString(36)}`;
};
/** A month's saved status, if it still holds for the journal as it is now: "ok" | "fills" | null */
export const monthStatus = (settings, month, fills, ignored) => {
  const st = settings?.kiteMonths?.[month];
  if (!st || !(st.ok || st.fills)) return null;
  if (st.print && st.print !== monthPrint(fills, ignored, month)) return null;
  return st.ok ? "ok" : "fills";
};
/** How far the journal is proven: the last month of the unbroken run of checked months, from the first one checked */
export const verifiedThrough = ({ fills = [], ignored = [], settings, now = today() }) => {
  const months = kiteMonths({ fills, ignored, settings, now }).map(m => m.month).sort();
  let through = null, started = false;
  for (const m of months) {
    const st = monthStatus(settings, m, fills, ignored);
    if (st) { started = true; through = { month: m, status: st }; } else if (started) break;
  }
  return through;
};

/** The month waiting to be closed: last month, when it had Kite trades and isn't verified yet. */
export const monthToClose = ({ fills = [], ignored = [], settings, trades = null, now = today() }) => {
  const month = shiftMonth(now.slice(0, 7), -1);
  if (monthStatus(settings, month, fills, ignored)) return null; // done, and still true of the journal as it is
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
  // The journal's trades, and what Kite itself recorded holding that month (a segment the sync missed entirely shows here)
  const carried = fills.filter(f => f.source === "kite_carry" && f.date >= from && f.date <= addDays(to, 7) && TRADED.has(segOf(f)));
  const segs = ordered([...new Set([...fills.filter(f => real(f) && !skip.has(f.key) && f.date >= from && f.date <= to && counts(f)), ...carried].map(segOf))]);
  return segs.length ? { month, from, to, segments: segs } : null;
};

/** The months with Kite trades, newest first, each with its status: [{ month, ok, at }] */
export const kiteMonths = ({ fills = [], ignored = [], settings, now = today() }) => {
  const cur = now.slice(0, 7);
  const months = [...new Set(fills.filter(real).map(f => (f.date || "").slice(0, 7)).filter(m => m && m < cur))].sort().reverse();
  return months.map(m => ({ month: m, ok: !!monthStatus(settings, m, fills, ignored), at: settings?.kiteMonths?.[m]?.at || null }));
};

/**
 * Check a month against Kite's tradebook (book: its fills, as parsed from the CSVs; fills: the journal's, with the
 * book already imported). Returns what's missing, what's extra and what doesn't match at the month's end.
 */
export const checkMonth = ({ month, book = [], fills = [], ignored = [], settings, trades = null, bookRanges = null }) => {
  const [from, to] = monthBounds(month), counts = tradeFill(trades);
  const inMonth = (f) => f.date >= from && f.date <= to;
  // Judged against this close's own files (and the months you confirmed for them), not every range ever recorded:
  // a day an earlier upload covered isn't proof for this book
  let cov = settings?.kiteCoverage;
  if (bookRanges) { cov = {}; for (const [seg, a, z] of bookRanges) cov = addCoverage(cov, seg, a, z); }
  const skip = new Set(ignored);
  const kiteBook = book.filter(f => inMonth(f) && (segOf(f) !== "Equity" || f.product === "MIS" || counts({ ...f, key: f.key })));
  const journal = fills.filter(f => real(f) && inMonth(f) && counts(f));
  const next = nextTradingDay(to);
  const carriedSegs = fills.filter(f => f.source === "kite_carry" && f.date >= from && f.date <= next && TRADED.has(segOf(f))).map(segOf);
  const needed = ordered([...new Set([...journal.filter(f => !skip.has(f.key)).map(segOf), ...kiteBook.map(segOf), ...carriedSegs])]);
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
  const record = fills.filter(f => f.source === "kite_carry" && f.date === next);
  const kite = new Map();
  for (const f of record) kite.set(f.sym, (kite.get(f.sym) || 0) + sgn(f));
  // A contract that expired by the month's end is settled, not held (by the contract's expiry, not each fill's)
  const expiry = new Map();
  for (const f of fills) if (f.expiry && !expiry.has(f.sym)) expiry.set(f.sym, f.expiry);
  const expired = (sym) => { const e = expiry.get(sym) || expiryFromSymbol(sym); return !!e && e <= to; };
  const held = new Map();
  for (const f of kiteFlow(fills, ignored, settings)) {
    if (f.date > to || !TRADED.has(segOf(f)) || expired(f.sym)) continue;
    held.set(f.sym, (held.get(f.sym) || 0) + sgn(f));
  }
  for (const [s, q] of held) if (Math.abs(q) < 1e-7) held.delete(s);
  const syms = [...new Set([...held.keys(), ...kite.keys()])];
  // Kite records only what was carried: with no record at all that day, a sync can't be told from none
  const unchecked = !record.length && held.size ? next : null;
  const positions = unchecked ? [] : syms.map(s => ({ sym: s, here: held.get(s) || 0, kite: kite.get(s) || 0 })).filter(p => Math.abs(p.here - p.kite) > 1e-7);

  const typed = fills.filter(f => isStandInExit(f) && !f.atExpiry && inMonth(f) && isCovered(settings?.kiteCoverage, segOf(f), f.date)).length;
  const first = kiteBook.map(f => f.date).sort()[0] || null, last = kiteBook.map(f => f.date).sort().pop() || null;
  // Verified only when everything was checked; with no Kite record of the next open, the fills alone (fillsOk)
  const fillsOk = !missingSegs.length && !deleted.length && !extra.length && !positions.length;
  const ok = fillsOk && !unchecked;
  return { month, from, to, next, needed, missingSegs, deleted, extra, positions, unchecked, typed, first, last, ok, fillsOk,
    issues: missingSegs.length + (deleted.length ? 1 : 0) + (extra.length ? 1 : 0) + positions.length };
};
