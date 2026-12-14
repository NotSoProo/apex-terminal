// "Needs you": the few things worth doing next, each one tap away. The dashboard card and the 🔔 list the same items.
import { addDays, fmtDay, isTradingDay, istDayOfMonth, istYmd, shiftMonth, today, weekStart } from "./dates.js";
import { closedDate, isClosed, platformOf } from "./trades.js";
import { toReview } from "./review.js";
import { fmtAbs } from "./money.js";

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

// ── Trades Kite's sync missed ──
// Kite's sync only has the day's trades, so a day it never ran (or ran before you traded) can hide trades, and no app can
// fetch past ones: only the tradebook CSV has them, at their real price and day. So when Kite's own numbers disagree
// with the journal, the app asks for it, from the last day it knew the position to today. The tells:
//   gone  — the journal holds a position today's Kite sync doesn't have (closed on a day the sync missed)
//   less  — Kite holds less of it than the journal (part of it closed on a missed day)
//   entry — a position the journal only knows because Kite said it was carried in, though the sync was already running
//           before that day (opened on a missed day, so its entry is Kite's average and its day a guess)
// A contract past expiry isn't asked about (settled at expiry: there's no trade in the tradebook; its price is typed).
// Nothing is asked without today's sync, and a carried-in position older than ENTRY_DAYS is history, not a nag.
const ENTRY_DAYS = 30;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SEGMENT_NAMES = { MCX: "Commodity", NFO: "F&O", BFO: "F&O", CDS: "Currency", BCD: "Currency", NSE: "Equity", BSE: "Equity" };
const isStand = (f) => f.via === "settlement" || f.via === "logged" || /^(settle|logged):/.test(f.key || "");
export const kiteMissed = ({ trades = [], fills = [], kiteLive, now = today() }) => {
  const kite = trades.filter(t => t.source === "kite_import" && t.fillKeys);
  if (!kite.length) return null;
  const carryDays = new Map(); // symbol → the days Kite said it was carried in
  const heard = new Set();     // days the journal heard from Kite: a synced fill or a carried-in record
  for (const f of fills) {
    if (f.source === "kite_carry") { if (!carryDays.has(f.sym)) carryDays.set(f.sym, []); carryDays.get(f.sym).push(f.date); heard.add(f.date); }
    else if (f.source === "kite" && !isStand(f) && f.date) heard.add(f.date);
  }
  const lastSeen = (t) => [...(t.entryLegs || []), ...(t.exitLegs || [])].map(l => l.date)
    .concat((carryDays.get(t.stockName) || []).filter(d => d >= t.date && d <= now)).filter(Boolean).sort().pop() || t.date;
  const items = [];
  // A fill newer than the snapshot (a tradebook or sync after it) means the snapshot is the stale side: ask nothing on it
  const at = kiteLive?.syncedAt, ms = typeof at === "number" ? at : Date.parse(at); // older snapshots keep it as text
  const snapAt = Number.isFinite(ms) ? new Date(ms + 19800000).toISOString().slice(0, 19) : "9999";
  const newer = new Set(fills.filter(f => (f.source === "kite" || f.source === "kite_carry") && !isStand(f) && (f.ts || "") > snapAt).map(f => f.sym));
  const nextDay = (d) => { let n = addDays(d, 1); for (let i = 0; i < 15 && !isTradingDay(n); i++) n = addDays(n, 1); return n; };
  if (kiteSyncedToday(kiteLive)) {
    const live = new Map();
    for (const p of kiteLive.positions || []) if (p.product !== "CNC") live.set(p.sym, (live.get(p.sym) || 0) + (+p.qty || 0));
    const bySym = new Map();
    for (const t of kite) {
      if (t.status !== "Open" || (t.expiry && t.expiry < now)) continue;
      if (!bySym.has(t.stockName)) bySym.set(t.stockName, []);
      bySym.get(t.stockName).push(t);
    }
    for (const [sym, list] of bySym) {
      if (newer.has(sym)) continue;
      const here = list.reduce((s, t) => s + (t.direction === "Short" ? -1 : 1) * (+t.openQty || +t.qty || 0), 0), there = live.get(sym) || 0;
      if (Math.abs(here) < 1e-7) continue;
      const gone = Math.abs(there) < 1e-7 || Math.sign(there) !== Math.sign(here);
      if (!gone && Math.abs(there) >= Math.abs(here) - 1e-7) continue;
      for (const t of list) {
        const seen = lastSeen(t), next = nextDay(seen); // the next trading day, never a weekend or a holiday
        items.push({ kind: gone ? "gone" : "less", t, from: seen, exitDate: next > now ? now : next, ...(gone ? {} : { kiteQty: Math.abs(there), qty: Math.abs(here) }) });
        if (!gone) break; // one line for the symbol
      }
    }
    // Kite holds a position (or more of it) the journal doesn't: a missed exit let a new trade close an old one (a sell
    // that opened a short closed a long sold days ago), or a missed entry. Delivery and MTF buys are investments.
    for (const [sym, there] of live) {
      const p = (kiteLive.positions || []).find(x => x.sym === sym) || {};
      const ex = String(p.exchange || "").toUpperCase();
      if (Math.abs(there) < 1e-7 || newer.has(sym) || p.product === "MTF" || ((ex === "NSE" || ex === "BSE") && p.product !== "MIS")) continue;
      const here = (bySym.get(sym) || []).reduce((s, t) => s + (t.direction === "Short" ? -1 : 1) * (+t.openQty || +t.qty || 0), 0);
      if (Math.sign(here) === Math.sign(there) && Math.abs(here) >= Math.abs(there) - 1e-7) continue;
      const known = kite.filter(t => t.stockName === sym);
      const from = (carryDays.get(sym) || []).filter(d => d <= now).sort().pop() || known.map(t => t.date).sort().pop() || now;
      items.push({ kind: "extra", t: { id: `live:${sym}`, stockName: sym, market: sym, exchange: ex, direction: there < 0 ? "Short" : "Long" }, from, kiteQty: Math.abs(there), qty: Math.sign(here) === Math.sign(there) ? Math.abs(here) : 0 });
    }
  }
  const sinceEntry = addDays(now, -ENTRY_DAYS);
  const heardDays = [...heard].sort();
  for (const t of kite) {
    if (!t.carriedIn || t.date < sinceEntry || items.some(i => i.t === t)) continue;
    const before = heardDays.filter(d => d < t.date).pop(); // the sync was running before: the day it opened was missed
    if (before) items.push({ kind: "entry", t, from: before, to: t.date });
  }
  if (!items.length) return null;
  const segs = [...new Set(items.map(i => SEGMENT_NAMES[String(i.t.exchange || "").toUpperCase()] || (i.t.isOption || /FUT$/i.test(i.t.stockName) ? "F&O" : "Equity")))];
  return { from: items.map(i => i.from).sort()[0], to: now, items, segments: segs };
};

// "October 2026 closed: Kite net moved −₹2.4K (was ₹18.2K, now ₹15.8K) · after a change to its data". Hidden: no amounts
// (and none for your ₹ books in R, or while your capital is hidden: their screens show those in R then)
const BOOK = { kite: "Kite", invest: "Invest", prop: "Prop", offline: "Offline" };
const signed = (v, unit) => unit === "n" ? `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)}` : (v > 0 ? "+" : v < 0 ? "−" : "") + fmtAbs(Math.abs(v), unit);
const plain = (v, unit) => unit === "n" ? String(v) : (v < 0 ? "−" : "") + fmtAbs(Math.abs(v), unit);
export const driftText = (d, hidden = false) => {
  const m = d.moves[0], money = m.unit !== "n";
  const what = `${MONTHS[+d.month.slice(5, 7) - 1]} ${d.month.slice(0, 4)} closed: ${BOOK[d.book]} ${m.label} moved`
    // the short forms only when they tell the two apart (₹18.2K → ₹15.8K; not $1.2K → $1.2K for a $37.50 move)
    + (hidden && money ? "" : ` ${signed(m.diff, m.unit)}${plain(m.was, m.unit) !== plain(m.now, m.unit) ? ` (was ${plain(m.was, m.unit)}, now ${plain(m.now, m.unit)})` : ""}`)
    + (d.moves.length > 1 ? `, and ${d.moves.length - 1} more figure${d.moves.length > 2 ? "s" : ""}` : "");
  return `${what} · ${d.cause === "app" ? "with its data unchanged: an app update?" : "after a change to its data"}`;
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
export const needsYouItems = ({ trades, kiteLive, reviews, propStates = [], ledger = [], reviewSince = null, ideas = [], missed = null, questions = [], closeDue = null, drifts = [], hidden = false, inrHidden = hidden }) => {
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
    // a position open over the firm's reset (#84 3e): the day's loss level from the firm's dashboard, until then room —
    if (st.dayLevelNeeded && !st.breached) items.push({ kind: "view", account: acct.id, text: `${acct.name}: open over the reset. Add today's daily loss level from ${acct.firm || "the firm"}'s dashboard`, action: "Add", level: "amber" });
    // a FundedNext cycle settled (#78): the rupees, once they reach you
    if (st.awaiting) items.push({ kind: "view", account: acct.id, text: `${acct.name} cycle settled: add the ₹ when it reaches your bank`, action: "Add ₹" });
  }
  // Open trades past your limits on one idea, and prop accounts every open stop would take past the daily limit
  // (thesis.js ideasOver): the Exposure card on the Dashboard
  for (const x of ideas) items.push({ kind: "exposure", key: x.key, text: x.text, action: "View", level: x.level, ...(x.account ? { account: x.account } : {}) });
  const waiting = ledger.filter(e => e.type === "payout" && !e.amount && e.usd > 0);
  for (const e of waiting.slice(0, 3)) items.push({ kind: "ledger", text: `Payout of $${e.usd.toLocaleString("en-US")} on ${fmtDay(e.date)}: add the ₹ received`, action: "Add" });
  // Trades the Kite sync missed: the tradebook brings them in at their real price and day (kiteMissed)
  if (missed) items.push({ kind: "kite-missed", text: `Kite missed trades since ${fmtDay(missed.from)}: upload the tradebook`, action: "Upload", level: "amber" });
  // Where Kite's later record fits two stories, one question each (kite.js reconcileKite)
  if (questions?.length) items.push({ kind: "kite-question", text: `${questions.length} question${questions.length !== 1 ? "s" : ""} about Kite trades`, action: "Answer", level: "amber" });
  // Last month, waiting to be closed across the books (#84 6, closes.js): Do now, from the 1st until it's closed
  if (closeDue) items.push({ kind: "month-close", month: closeDue.month, text: `Close ${MONTHS[+closeDue.month.slice(5, 7) - 1]}: ${closeDue.done} of ${closeDue.total} books done`, action: "Close", level: "amber" });
  // The tripwire (#84 6): a closed month whose figures moved, one note per book, with Re-close beside Open
  for (const d of drifts) items.push({ kind: "month-drift", month: d.month, book: d.book, text: driftText(d, hidden || (inrHidden && d.book !== "prop")), action: "Open", level: d.cause === "app" ? "red" : "amber", alt: { label: "Re-close", kind: "month-reclose", aria: `Re-close ${BOOK[d.book]} for ${MONTHS[+d.month.slice(5, 7) - 1]} ${d.month.slice(0, 4)}` } });
  // Past expiry: settled at expiry, with no trade in the tradebook, so the settlement price is typed
  const missedIds = new Set((missed?.items || []).map(i => i.t.id));
  const staleT = trades.filter(t => !missedIds.has(t.id) && staleOf(t, kiteLive)), stale = staleT.length;
  // the book they're on: its page has the open positions (#84 4b)
  if (stale) items.push({ kind: "close", text: `${stale} position${stale !== 1 ? "s" : ""} need${stale === 1 ? "s" : ""} an exit`, action: "Fix", level: "amber", account: platformOf(staleT[0]) });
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
