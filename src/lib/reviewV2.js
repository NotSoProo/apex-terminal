// The review from 16 Nov 2026: one checklist for every setup, a grade worked out from it.
//
// Setup: NSS 4H (monthly, weekly, daily → 4H context → 15m entry), NSS 1H (… → 1H → 5m), Gene (his trades), NSS Feel
// (discretionary). The checklist, each aligned or not: the daily bias (the day's bias on the trade's market, the one
// the weekly review's markets share; a trade off those markets keeps its own), dealing range, SMT, key timing, valid order block,
// closing hour logic, no news-day trading. It starts blank: every row is a decision.
// The grade: A+ all seven aligned and the monthly and weekly with the trade too; A the seven aligned, the monthly or
// weekly not; B one of the seven not; C two or more. Yours if you pick one (gradeMine), the checklist's otherwise.
// Reviewed: the setup, the seven, the stop (and from 15 Dec 2026 the target), how you entered and the exit. Details and
// the key lesson are optional.
// Trades before the day it started keep the review they had (review.js).
import { leanSides, settingsNow, tradeBias } from "./bias.js";
import { optionOf } from "./thesis.js";
import { closedDate, isClosed, rOf } from "./trades.js";

export const REVIEW_V2_FROM = "2026-11-16";
export const reviewV2From = (settings = settingsNow()) => settings?.reviewV2From || REVIEW_V2_FROM;
/** A trade on the new review: closed (or opened, while open) on or after the day it started */
export const isV2 = (t, settings = settingsNow()) => !!t?.direction && closedDate(t) >= reviewV2From(settings);

export const SETUPS_V2 = [["NSS 4H", "M · W · D → 4H → 15m"], ["NSS 1H", "M · W · D → 1H → 5m"], ["Gene", "Gene's trades"], ["NSS Feel", "Discretionary"]];
/** The checklist after the daily bias, in order: [key, label, short label for the "missed" line] */
// In the order the trade unfolds: [key, label, short (for "Missed: …" and the costliest miss), the full line]
export const CHECKS_V2 = [
  ["range", "Dealing range", "dealing range", "Relevant dealing range"],
  ["smt", "SMT", "SMT", "SMT divergence assessed"],
  ["keytime", "Key timing", "key timing", "Key level interaction / purge at key time"],
  ["ob", "Order block", "order block", "Valid order block"],
  ["closing", "Closing hour", "closing hour", "Closing hour logic"],
  ["news", "No news-day trading", "news", "No news-day trading"],
];
export const MOODS_V2 = [["Calm", "Traded my plan"], ["Hesitant", "Fear: late or missed"], ["FOMO", "In early, on impulse"], ["Tilt", "Overtrading"]];
/** The exit reasons (the same values the trade has always saved), with the short label the phone shows */
export const EXITS_V2 = [["Target", "Target", "Target"], ["Stop", "Stop", "Stop"], ["Trailed", "Trailed", "Trailed"], ["Stopped at BE", "BE stop", "Breakeven stop"],
  ["Closed early (fear)", "Early: fear", "Closed early: fear"], ["Closed early (plan changed)", "Early: plan", "Closed early: plan"]];

const SIDE = { Bullish: 1, Bearish: -1 };
/**
 * The daily bias for a trade: { bias, market, aligned }. On a bias market it's the day's (settings), shared by that
 * day's trades there; off them (copper, a cross, Bank Nifty) the trade's own `dailyBias`. aligned: true with the trade,
 * false against it or neutral (no bias behind the trade), null not picked yet.
 */
export const dailyV2 = (t, settings = settingsNow()) => {
  const b = tradeBias(settings, t);
  if (b) return { bias: b.daily, market: b.market, aligned: b.daily ? leanSides(b.daily, b.sign) === true : null };
  // a put is a bet down on its underlying: a bearish daily is with a bought put
  const own = t.dailyBias || null, put = optionOf(t) && !optionOf(t).call, side = (t.direction !== "Short") !== !!put ? 1 : -1;
  return { bias: own, market: null, aligned: own ? SIDE[own] === side : null };
};
/** The monthly and weekly: with the trade unless one is set against it (not set, or no bias market: nothing against) */
export const mwV2 = (t, settings = settingsNow()) => {
  const b = tradeBias(settings, t);
  if (!b) return { macro: null, weekly: null, aligned: true };
  return { macro: b.macro, weekly: b.weekly, aligned: leanSides(b.macro, b.sign) !== false && leanSides(b.weekly, b.sign) !== false };
};

/** The seven rows, as answered: [{ key, label, value: true | false | null }] */
export const checklistV2 = (t, settings = settingsNow()) => [
  { key: "daily", label: "Daily bias", short: "daily bias", value: dailyV2(t, settings).aligned },
  ...CHECKS_V2.map(([key, label, short, full]) => ({ key, label, short, full, value: typeof t.checks?.[key] === "boolean" ? t.checks[key] : null })),
];
/** The checklist's grade (null until all seven are answered) and what was missed */
export const systemGrade = (t, settings = settingsNow()) => {
  const rows = checklistV2(t, settings);
  const missed = rows.filter(r => r.value === false);
  if (rows.some(r => r.value == null)) return { grade: null, missed, answered: rows.length - rows.filter(r => r.value == null).length, of: rows.length };
  const mw = mwV2(t, settings).aligned;
  const grade = missed.length === 0 ? (mw ? "A+" : "A") : missed.length === 1 ? "B" : "C";
  return { grade, missed, mw, answered: rows.length, of: rows.length };
};
/** A trade's grade: yours if you picked one, the checklist's on the new review, else the one it was given */
export const gradeOf = (t, settings = settingsNow()) => t?.gradeMine || !isV2(t, settings) ? t?.grade || null : systemGrade(t, settings).grade || t?.grade || null;
/** The checklist's own grade (#84 3e), never one you picked: what the Strategy view (phase 7) counts, so the pooled
 *  figures all rest on the same rule. null off the new review or with the checklist not done. */
export const checklistGradeOf = (t, settings = settingsNow()) => isV2(t, settings) ? systemGrade(t, settings).grade || null : null;
/** A checklist answer saved (#84 3e): the trade's checks, and the time it was first saved (checklistAt, kept from then
 *  on; sync keeps the earliest of two devices'), so a grade can tell whether it was given before the exit or soon
 *  after, not with hindsight */
export const checklistStamp = (t, now = Date.now()) => t?.checklistAt ? {} : { checklistAt: new Date(now).toISOString() };
export const withCheck = (t, key, value, now = Date.now()) => ({ checks: { ...(t?.checks || {}), [key]: value }, ...checklistStamp(t, now) });
/** Saving a grade you picked: on the new review it overrides the checklist's (picking the checklist's own clears it) */
export const pickGrade = (t, g, settings = settingsNow()) => {
  if (!isV2(t, settings)) return { grade: t.grade === g ? null : g };
  const sys = systemGrade(t, settings).grade;
  return !g || (g === sys && !t.gradeMine) || (t.gradeMine && t.grade === g) ? { grade: null, gradeMine: undefined } : { grade: g, gradeMine: true };
};

/** From this day a review asks for the target too (Dec 2026); trades closed before keep the review they had */
export const TARGET_FROM = "2026-12-15";
// a target on the wrong side of the entry (below a long's, above a short's) isn't one
export const needsTarget = (t) => closedDate(t) >= TARGET_FROM && !(+t?.target > 0 && +t?.entry > 0 && (t.direction === "Short" ? +t.target < +t.entry : +t.target > +t.entry));

/** What's still missing on a new-review trade: [] when done */
export const gapsV2 = (t, settings = settingsNow()) => {
  const g = [];
  if (!SETUPS_V2.some(([s]) => s === t.setupTag)) g.push("setup");
  for (const r of checklistV2(t, settings)) if (r.value == null) g.push(r.key === "daily" ? "daily bias" : "checklist");
  if (!(+t.stopLoss > 0)) g.push("stop");
  if (needsTarget(t)) g.push("target");
  if (!MOODS_V2.some(([m]) => m === t.mood)) g.push("entered");
  if (!EXITS_V2.some(([x]) => x === t.exitType)) g.push("exit");
  return [...new Set(g)];
};

/** The checklist's rows, by what the trades that missed them made in R (most lost first) */
export const costliestMisses = (trades, settings) => {
  const by = new Map();
  for (const t of trades) {
    if (!isClosed(t) || !isV2(t, settings)) continue;
    const r = rOf(t);
    for (const row of checklistV2(t, settings)) {
      if (row.value !== false) continue;
      const g = by.get(row.key) || { key: row.key, label: row.label, n: 0, r: 0, noR: 0 };
      g.n++;
      if (r == null) g.noR++; else g.r += r;
      by.set(row.key, g);
    }
  }
  return [...by.values()].sort((a, b) => a.r - b.r || b.n - a.n);
};


// One rule from the Playbook a day (NSF² Learn's Today, #84 4g): the daily bias, then the checklist's lines, in turn.
// d: a day (YYYY-MM-DD)
const RULES = [["daily", "Daily bias", "The day's bias on the trade's market, the same for that day's trades there"], ...CHECKS_V2.map(([k, , , full]) => [k, full, null])];
export const ruleOfDay = (d) => RULES[Math.floor(Date.parse(d + "T00:00:00Z") / 864e5) % RULES.length];
