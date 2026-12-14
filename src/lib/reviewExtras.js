// The review's additions (Dec 2026, issue #84): the target on every review, mistakes in depth, setups you didn't take,
// the check after the session, and the monthly performance review. The trade review itself (reviewV2.js) and the
// strategy pool are unchanged.
//
// Mistakes, setups not taken and the day's check are entries in `reviews` (beside the week and month reviews), one key
// each, so sync merges them one by one: an entry added on the phone and another on the laptop both stay, and a deleted
// one stays deleted. All of it is personal: none of it reaches the strategy pool.
//   mistake_<id>  { day, tradeId?, mistake, thought, mindset, trigger, completedAt }
//   setup_<id>    { day, time, book: "kite" | "prop", market, setup, direction, entry, stop, target, kind: "missed" | "skipped", why,
//                   outcome, completedAt }  (one saved before it had a book is Prop's)
//                 outcome: "target" | "stop" | "neither"
//   day_<date>    { bias: { [market]: "right" | "partly" | "wrong" }, dol, scenario, plan, lesson, completedAt }
// The lists you pick from (settings.reviewLists) are yours to edit in Settings.
import { BIAS_MARKETS, biasFor } from "./bias.js";
import { checklistV2, isV2, needsTarget, TARGET_FROM } from "./reviewV2.js";
import { closedDate, isClosed, netOf, rOf } from "./trades.js";
import { today } from "./dates.js";

export { needsTarget, TARGET_FROM }; // the review asks for the target from 15 Dec 2026 (reviewV2.js)
/** The reward the target planned, in R against the first stop: null without both, or with either on the wrong side */
export const plannedROf = (t) => {
  const e = +t?.entry, s = +t?.stopLoss, g = +t?.target, long = t?.direction !== "Short";
  if (!(e > 0) || !(s > 0) || !(g > 0) || e === s) return null;
  if (long ? !(s < e && g > e) : !(s > e && g < e)) return null;
  return Math.abs(g - e) / Math.abs(e - s);
};

export const DEFAULT_LISTS = {
  mistakes: ["Entered without confirmation", "Chased the entry", "Moved my stop", "Closed early from fear", "Revenge trade", "Overtraded",
    "Oversized", "Traded outside key time", "Traded news", "Ignored my bias"],
  mindsets: ["Calm", "Anxious", "Greedy", "Frustrated", "Bored", "Overconfident", "Tired"],
  triggers: ["Previous loss", "Previous big win", "Missed a move", "Fast price move", "Watching P&L", "Prop rule pressure", "No setup, bored", "Outside life"],
};
const cleanList = (v) => Array.isArray(v) ? [...new Set(v.map(x => String(x ?? "").trim().slice(0, 60)).filter(Boolean))].slice(0, 30) : null;
/** Your lists (Settings → Review), or the starting ones where you haven't set one */
export const listsOf = (settings) => {
  const own = settings?.reviewLists || {};
  return Object.fromEntries(Object.keys(DEFAULT_LISTS).map(k => { const l = cleanList(own[k]); return [k, l?.length ? l : DEFAULT_LISTS[k]]; }));
};
/** Lists typed one per line → what Settings saves */
export const listFromText = (text) => cleanList(String(text || "").split("\n")) || [];

export const MISTAKE = "mistake_", SETUP = "setup_", DAY = "day_";
export const newEntryKey = (prefix, now = Date.now()) => prefix + now.toString(36) + Math.random().toString(36).slice(2, 7);
const entries = (reviews, prefix) => Object.entries(reviews && typeof reviews === "object" ? reviews : {})
  .filter(([k, v]) => k.startsWith(prefix) && v && typeof v === "object" && !Array.isArray(v)).map(([key, v]) => ({ ...v, key }));
const byTime = (a, b) => String(a.day || "").localeCompare(String(b.day || "")) || String(a.time || "").localeCompare(String(b.time || "")) || String(a.completedAt || "").localeCompare(String(b.completedAt || ""));

export const mistakesIn = (reviews) => entries(reviews, MISTAKE).sort(byTime);
export const mistakesOfTrade = (reviews, id) => mistakesIn(reviews).filter(m => m.tradeId === id);
/** A day's mistakes you can't reach from a trade's review: logged on the day, or on a trade that's gone (deleted, merged) */
export const mistakesOnDay = (reviews, day, tradeIds = null) => mistakesIn(reviews).filter(m => m.day === day && (!m.tradeId || (tradeIds && !tradeIds.has(m.tradeId))));
export const setupsIn = (reviews) => entries(reviews, SETUP).sort(byTime);
export const setupsOnDay = (reviews, day) => setupsIn(reviews).filter(s => s.day === day);
export const setupBookOf = (s) => s?.book === "kite" ? "kite" : "prop";
/** A journal's setups not taken, by day: its book's, within its dates, the setup filter if one is set */
export const journalSetups = (reviews, book, from = "", to = "", setup = "All") => {
  const by = new Map();
  for (const s of setupsIn(reviews)) {
    if (setupBookOf(s) !== book || (from && s.day < from) || (to && s.day > to) || (setup !== "All" && s.setup !== setup)) continue;
    if (!by.has(s.day)) by.set(s.day, []);
    by.get(s.day).push(s);
  }
  return by;
};
export const dayCheckOf = (reviews, day) => { const v = reviews?.[DAY + day]; return v && typeof v === "object" ? v : null; };

/** A setup you didn't take, in R: +the target's distance at its target, −1 at its stop; null when price did neither or
 *  the prices don't make a trade (a stop or target on the wrong side) */
export const setupROf = (s) => {
  const e = +s?.entry, st = +s?.stop, g = +s?.target, long = s?.direction !== "Short";
  if (!(e > 0) || !(st > 0) || e === st || (long ? st > e : st < e)) return null;
  if (s.outcome === "stop") return -1;
  if (s.outcome !== "target" || !(g > 0) || (long ? g <= e : g >= e)) return null;
  return Math.abs(g - e) / Math.abs(e - st);
};
/** What a setup form needs before it can be saved: [] when it can */
export const setupGaps = (s) => {
  const g = [];
  if (s?.book !== "kite" && s?.book !== "prop") g.push("book");
  if (!String(s?.market || "").trim()) g.push("market");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s?.day || ""))) g.push("day");
  else if (s.day > today()) g.push("a day not in the future");
  if (s?.direction !== "Long" && s?.direction !== "Short") g.push("direction");
  const e = +s?.entry, st = +s?.stop;
  if (!(e > 0) || !(st > 0) || e === st) g.push("entry and stop");
  else if (s.direction === "Long" ? st > e : s.direction === "Short" ? st < e : false) g.push("a stop on the right side");
  if (!["target", "stop", "neither"].includes(s?.outcome)) g.push("what price did");
  if (s?.outcome === "target" && !g.length && setupROf(s) == null) g.push("a target on the right side");
  return g;
};

/** The markets with a daily bias set on a day (the Bias card's), in its order: [{ market, name, daily }] */
export const dayMarkets = (settings, day) => BIAS_MARKETS
  .map(([market, name]) => ({ market, name, daily: biasFor(settings, market, day)?.daily || null }))
  .filter(m => m.daily);

const isWin = (t) => netOf(t) >= 0 || t.exitType === "Stopped at BE"; // breakeven counts as a win (Atul, Nov 2026)
const group = () => ({ n: 0, wins: 0, rSum: 0, rN: 0 });
const add = (g, t) => { g.n++; if (isWin(t)) g.wins++; const r = rOf(t); if (r != null && Number.isFinite(r)) { g.rSum += r; g.rN++; } };
const out = (g) => ({ n: g.n, wins: g.wins, winRate: g.n ? g.wins / g.n : null, netR: g.rN ? g.rSum : null, avgR: g.rN ? g.rSum / g.rN : null, rN: g.rN });

/**
 * The month in numbers (Review → Month). trades: every book's (your app) or Prop (NSF² Learn); R as the app shows it.
 *   all       { n, wins, winRate, netR, avgR }
 *   rules     { aligned, answered, pct }  checklist lines aligned out of every line answered (new review's trades)
 *   followed  every rule followed (all seven lines aligned: graded A+ or A) · missed  at least one not aligned
 *   mistakes  [{ mistake, n, onDay, costR, trades, trigger, triggerN, mindset }] most costly first; costR: the R of the
 *             month's trades they were logged on (each trade once per mistake); onDay: logged on the day, not a trade;
 *             topTrigger { trigger, n, of }; mostOften: the mistake logged most
 *   setups    { missed, skipped }: each { n, target, stop, neither, r }
 */
export const monthNumbers = (trades, reviews, settings, month) => {
  const inMonth = (d) => String(d || "").slice(0, 7) === month;
  const closed = (trades || []).filter(t => isClosed(t) && t.direction && t.source !== "plan" && inMonth(closedDate(t)));
  const all = group(), followed = group(), missed = group();
  let aligned = 0, answered = 0;
  for (const t of closed) {
    add(all, t);
    if (!isV2(t, settings)) continue;
    const rows = checklistV2(t, settings);
    for (const r of rows) if (r.value != null) { answered++; if (r.value) aligned++; }
    if (rows.some(r => r.value === false)) add(missed, t);
    else if (rows.every(r => r.value === true)) add(followed, t);
  }
  const byId = new Map(closed.map(t => [t.id, t]));
  const ms = mistakesIn(reviews).filter(m => inMonth(m.day) && m.mistake);
  const groups = new Map(), triggers = new Map();
  for (const m of ms) {
    const g = groups.get(m.mistake) || { mistake: m.mistake, n: 0, onDay: 0, tradeIds: new Set(), trig: new Map(), mind: new Map() };
    g.n++;
    if (!m.tradeId) g.onDay++;
    if (m.tradeId && byId.has(m.tradeId)) g.tradeIds.add(m.tradeId);
    if (m.trigger) { g.trig.set(m.trigger, (g.trig.get(m.trigger) || 0) + 1); triggers.set(m.trigger, (triggers.get(m.trigger) || 0) + 1); }
    if (m.mindset) g.mind.set(m.mindset, (g.mind.get(m.mindset) || 0) + 1);
    groups.set(m.mistake, g);
  }
  const top = (map) => [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] || null;
  const mistakes = [...groups.values()].map(g => {
    const rs = [...g.tradeIds].map(id => rOf(byId.get(id))).filter(r => r != null && Number.isFinite(r));
    const tr = top(g.trig), mi = top(g.mind);
    return { mistake: g.mistake, n: g.n, onDay: g.onDay, trades: g.tradeIds.size, costR: rs.length ? rs.reduce((a, b) => a + b, 0) : null,
      trigger: tr?.[0] || null, triggerN: tr?.[1] || 0, mindset: mi?.[0] || null };
  }).sort((a, b) => (a.costR ?? 0) - (b.costR ?? 0) || b.n - a.n || a.mistake.localeCompare(b.mistake));
  const tt = top(triggers);
  const setups = { missed: { n: 0, target: 0, stop: 0, neither: 0, r: 0 }, skipped: { n: 0, target: 0, stop: 0, neither: 0, r: 0 } };
  for (const s of setupsIn(reviews).filter(s => inMonth(s.day))) {
    const g = setups[s.kind === "skipped" ? "skipped" : "missed"];
    g.n++;
    if (s.outcome === "target" || s.outcome === "stop" || s.outcome === "neither") g[s.outcome]++;
    const r = setupROf(s);
    if (r != null) g.r += r;
  }
  const often = [...mistakes].sort((a, b) => b.n - a.n || a.mistake.localeCompare(b.mistake))[0] || null;
  return { all: out(all), rules: { aligned, answered, pct: answered ? aligned / answered : null }, followed: out(followed), missed: out(missed),
    mistakes, mostOften: often, topTrigger: tt ? { trigger: tt[0], n: tt[1], of: ms.length } : null, setups };
};

/** The month's words (Review → Month): replaces the five older questions; a month saved with those keeps them, shown */
export const MONTH_WORDS = [
  ["strengths", "Strengths", "What you did well, consistently"],
  ["weaknesses", "Recurring weaknesses", "What kept coming back"],
  ["patterns", "Behaviour patterns", "When and why the mistakes came"],
  ["lessons", "Lessons learned", "The month's, from your daily lines"],
  ["priorities", "Priorities for next month", "One to three, concrete"],
];
export const OLD_MONTH_WORDS = [["commonMistake", "Most common mistake"], ["ruleBroke", "One rule I broke"], ["ruleFollowed", "One rule I followed well"],
  ["improvement", "One thing to improve"], ["notes", "Anything else"]];
