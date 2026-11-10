// Your bias per instrument, set once a week (in the Sunday weekly review) and shown in every review of a trade on it.
//
// settings.bias = { [Monday "YYYY-MM-DD"]: { [instrument]: { macro, macroNote, weekly, weeklyNote } } }
//   macro   the bigger story: carried forward week to week until you change it
//   weekly  that week only
// Instruments are named by their key (lib/instruments.js): CRUDEOIL26NOVFUT, Crude Oil and CRUDE OIL are all CRUDEOIL,
// XAUUSD.r is XAUUSD. A week saved before that under another name of the same market (GOLD MINI) still reads as it.
// Nested objects merge field by field when two devices edit at once (merge.js), so a bias set on the phone and one
// set on the laptop both stay.

import { addDays, cmp, weekStart } from "./dates.js";
import { instrumentKey, keyOfName } from "./instruments.js";

export const BIASES = [["Bullish", "Bull"], ["Bearish", "Bear"], ["Neutral", "Neutral"]];
const OK = new Set(BIASES.map(([b]) => b));
const isMonday = (d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && weekStart(d) === d;

/** The instrument a trade is on, as the weekly bias names it (JR1: one key per market) */
export const instrumentOf = (t) => instrumentKey(t);
// A week's entry for an instrument: under its key, else under an older name of the same market (CRUDE OIL for
// CRUDEOIL). Each pick travels with its note, so a macro from the key never wears an older name's note; the key wins.
const PAIRS = [["macro", "macroNote"], ["weekly", "weeklyNote"]];
export const entryOf = (week, key) => {
  if (!week || !key || typeof week !== "object") return null;
  const names = Object.keys(week).filter(name => name !== key && keyOfName(name) === key && week[name] && typeof week[name] === "object").sort(cmp);
  if (week[key] && typeof week[key] === "object") names.push(key); // last: the key wins
  if (!names.length) return null;
  const out = {};
  for (const name of names) {
    const e = week[name];
    for (const [pick, note] of PAIRS) if (e[pick] || e[note]) { delete out[pick]; delete out[note]; if (e[pick]) out[pick] = e[pick]; if (e[note]) out[note] = e[note]; }
    for (const [f, v] of Object.entries(e)) if (!PAIRS.some(pr => pr.includes(f))) out[f] = v;
  }
  return out;
};

/** The week a bias set today is for: Sunday's review sets next week's; any other day, this week's */
export const biasWeekToSet = (day, weekday) => weekday === 0 ? addDays(day, 1) : weekStart(day);

const weeksOf = (settings) => {
  const raw = settings?.bias;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  return Object.keys(raw).filter(isMonday).sort(cmp);
};

/** What you said about an instrument for the week of `day`: { macro, macroNote, macroWeek, weekly, weeklyNote } */
export const biasFor = (settings, sym, day) => {
  if (!sym || !day) return null;
  const wk = weekStart(day), all = settings?.bias || {};
  const weeks = weeksOf(settings).filter(w => w <= wk);
  let macro = null;
  for (let i = weeks.length - 1; i >= 0 && !macro; i--) {
    const e = entryOf(all[weeks[i]], sym);
    if (e && OK.has(e.macro)) macro = { macro: e.macro, macroNote: String(e.macroNote || ""), macroWeek: weeks[i] };
  }
  const w = entryOf(all[wk], sym);
  const weekly = w && OK.has(w.weekly) ? { weekly: w.weekly, weeklyNote: String(w.weeklyNote || "") } : null;
  return macro || weekly ? { macro: null, macroNote: "", macroWeek: null, weekly: null, weeklyNote: "", ...macro, ...weekly } : null;
};

/** Does a bias side with the trade? true / false, or null when it's neutral, unset, or the trade has no direction */
export const sidesWith = (bias, direction) => !OK.has(bias) || bias === "Neutral" || !direction ? null : (bias === "Bullish") === (direction === "Long");

/** settings with one instrument's bias for a week changed (patch: any of macro, macroNote, weekly, weeklyNote) */
export const withBias = (settings, wk, sym, patch) => {
  const all = settings?.bias && typeof settings.bias === "object" ? settings.bias : {};
  const week = all[wk] || {};
  const next = { ...(entryOf(week, sym) || {}), ...patch };
  for (const k of Object.keys(next)) if (next[k] === null || next[k] === undefined || next[k] === "") delete next[k];
  // saved under the key from now on: an older name of the same market folds into it
  const nweek = Object.fromEntries(Object.entries(week).filter(([name]) => name === sym || keyOfName(name) !== sym));
  if (Object.keys(next).length) nweek[sym] = next; else delete nweek[sym];
  const nall = { ...all };
  if (Object.keys(nweek).length) nall[wk] = nweek; else delete nall[wk];
  return { ...settings, bias: nall };
};

/** The instruments to ask about for a week: what you set last week or this one, then what you traded in the four
 *  weeks before it, most traded first */
export const biasInstruments = (settings, trades, wk) => {
  const all = settings?.bias || {};
  const set = new Set([...Object.keys(all[wk] || {}), ...Object.keys(all[addDays(wk, -7)] || {})].map(name => keyOfName(name)).filter(Boolean));
  const from = addDays(wk, -28), n = new Map();
  for (const t of trades || []) {
    if (t.source === "plan" || !t.direction || !t.date || t.date < from || t.date >= addDays(wk, 7)) continue;
    const s = instrumentOf(t);
    if (s) n.set(s, (n.get(s) || 0) + 1);
  }
  const traded = [...n.entries()].sort((a, b) => b[1] - a[1] || cmp(a[0], b[0])).map(([s]) => s).filter(s => !set.has(s));
  return [...[...set].sort(cmp), ...traded];
};

/** settings with last week's bias copied into this week wherever this week has none (macro carries anyway) */
export const copyLastWeek = (settings, wk) => {
  const prev = settings?.bias?.[addDays(wk, -7)] || {};
  let out = settings;
  // one market at a time, as last week reads it (its key over an older name)
  for (const sym of new Set(Object.keys(prev).map(name => keyOfName(name)).filter(Boolean))) {
    const e = entryOf(prev, sym) || {};
    const cur = entryOf(out?.bias?.[wk], sym) || {};
    const patch = {};
    if (!cur.weekly && e.weekly) { patch.weekly = e.weekly; if (e.weeklyNote) patch.weeklyNote = e.weeklyNote; }
    if (!cur.macro && e.macro) { patch.macro = e.macro; if (e.macroNote) patch.macroNote = e.macroNote; }
    if (Object.keys(patch).length) out = withBias(out, wk, sym, patch);
  }
  return out;
};
