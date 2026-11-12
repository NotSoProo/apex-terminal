// Your bias, set in the weekly review and shown in every review of a trade.
//
// settings.bias = { [day "YYYY-MM-DD"]: { [market]: { macro, macroNote, weekly, weeklyNote, daily, dailyNote, keepWeekly } } }
//   A change takes effect from its day: the weekly review saves next week's under its Monday; a change mid-week (or one
//   set later, back-dated) under the day it starts. A trade reads the bias as it stood on its own day, so a change
//   back-dated to Wednesday reaches every trade from Wednesday at once.
//   macro   the bigger story (monthly): from its day until you change it
//   weekly  from its day to the end of that week
//   daily   that day only, one per market (#51): set in a trade's review, shared by every trade on the market that day
//   keepWeekly  you said the weekly hadn't changed, though the daily went against it: not asked again that day
// Since #51 the markets are four, DXY, XAUUSD, USOIL and NIFTY, and a trade reads its bias through them (biasLeanOf):
// EURUSD bought is a bet on DXY down. Weeks saved before, per instrument, still read for a trade on that instrument.
// Instruments are named by their key (lib/instruments.js): CRUDEOIL26NOVFUT, Crude Oil and CRUDE OIL are all CRUDEOIL,
// XAUUSD.r is XAUUSD. A week saved before that under another name of the same market (GOLD MINI) still reads as it.
// Nested objects merge field by field when two devices edit at once (merge.js), so a bias set on the phone and one
// set on the laptop both stay.

import { addDays, cmp, weekStart } from "./dates.js";
import { contractOf, INSTRUMENT_NAMES, instrumentKey, keyOfName } from "./instruments.js";
import { leanOf, optionOf } from "./thesis.js";
import { isClosed, isOwnUsdTrade, isUsd, rOf } from "./trades.js";

export const BIASES = [["Bullish", "Bull"], ["Bearish", "Bear"], ["Neutral", "Neutral"]];
/** The bias picker's options: [value, colour, label] */
export const BIAS_OPTS = BIASES.map(([v, l]) => [v, v === "Bullish" ? "green" : v === "Bearish" ? "red" : "textM", l]);
/** A bias as an arrow: ↑ ↓ → (neutral), ? while unset */
export const biasArrow = (v) => v === "Bullish" ? "↑" : v === "Bearish" ? "↓" : v === "Neutral" ? "→" : "?";
const OK = new Set(BIASES.map(([b]) => b));
const isDay = (d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

/** The instrument a trade is on, as the weekly bias names it (JR1: one key per market) */
export const instrumentOf = (t) => instrumentKey(t);
// A week's entry for an instrument: under its key, else under an older name of the same market (CRUDE OIL for
// CRUDEOIL). Each pick travels with its note, so a macro from the key never wears an older name's note; the key wins.
const PAIRS = [["macro", "macroNote"], ["weekly", "weeklyNote"], ["daily", "dailyNote"]];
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

const daysOf = (settings) => {
  const raw = settings?.bias;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  return Object.keys(raw).filter(isDay).sort(cmp);
};

/**
 * What you said about a market (or, in weeks saved before #51, an instrument) as it stood on `day`:
 * { macro, macroNote, macroWeek (the day it took effect), weekly, weeklyNote, weeklyFrom, daily, dailyNote, keepWeekly }
 */
export const biasFor = (settings, sym, day) => {
  if (!sym || !day) return null;
  const wk = weekStart(day), all = settings?.bias || {};
  const days = daysOf(settings).filter(d => d <= day);
  let macro = null, weekly = null;
  for (let i = days.length - 1; i >= 0 && !(macro && weekly); i--) {
    const e = entryOf(all[days[i]], sym);
    if (!e) continue;
    if (!macro && OK.has(e.macro)) macro = { macro: e.macro, macroNote: String(e.macroNote || ""), macroWeek: days[i] };
    if (!weekly && days[i] >= wk && OK.has(e.weekly)) weekly = { weekly: e.weekly, weeklyNote: String(e.weeklyNote || ""), weeklyFrom: days[i] };
  }
  const d = entryOf(all[day], sym);
  const daily = d && OK.has(d.daily) ? { daily: d.daily, dailyNote: String(d.dailyNote || "") } : null;
  const keep = d?.keepWeekly ? { keepWeekly: true } : null;
  return macro || weekly || daily || keep
    ? { macro: null, macroNote: "", macroWeek: null, weekly: null, weeklyNote: "", weeklyFrom: null, daily: null, dailyNote: "", keepWeekly: false, ...macro, ...weekly, ...daily, ...keep }
    : null;
};

/** Does a bias side with the trade? true / false, or null when it's neutral, unset, or the trade has no direction */
export const sidesWith = (bias, direction) => !OK.has(bias) || bias === "Neutral" || !direction ? null : (bias === "Bullish") === (direction === "Long");

/** settings with a market's bias changed from a day (a week's Monday, or the day a change starts). patch: any of
 *  macro, macroNote, weekly, weeklyNote, daily, dailyNote, keepWeekly; null or "" clears one */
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

/** settings with last week's weekly bias, as it stood at the end of the week, copied into this week wherever this
 *  week has none yet (the monthly carries on by itself) */
export const copyLastWeek = (settings, wk) => {
  const end = addDays(wk, -1), all = settings?.bias || {};
  const syms = new Set([...BIAS_MARKETS.map(([m]) => m), ...daysOf(settings).filter(d => d >= addDays(wk, -7) && d < wk).flatMap(d => Object.keys(all[d] || {}).map(n => keyOfName(n)))].filter(Boolean));
  let out = settings;
  for (const sym of syms) {
    const last = biasFor(settings, sym, end), cur = entryOf(out?.bias?.[wk], sym) || {};
    if (!cur.weekly && last?.weekly && last.weeklyFrom >= addDays(wk, -7)) out = withBias(out, wk, sym, { weekly: last.weekly, ...(last.weeklyNote ? { weeklyNote: last.weeklyNote } : {}) });
  }
  return out;
};

// ── #51: four markets, a trade's bias through them, a daily bias you must give on prop ──

/** The markets your bias is set on: [key, name, what follows it] */
export const BIAS_MARKETS = [
  ["DXY", "DXY", "EUR, GBP, AUD, NZD vs USD the other way; USD vs JPY, CAD, CHF the same way"],
  ["XAUUSD", "XAUUSD", "gold and silver, prop and MCX"],
  ["USOIL", "USOIL", "crude, prop and MCX"],
  ["NIFTY", "Nifty 50", "Nifty F&O and F&O stocks"],
];
export const BIAS_MARKET_NAMES = Object.fromEntries(BIAS_MARKETS.map(([k, n]) => [k, n]));
const MARKET_OF = { DXY: "DXY", GOLD: "XAUUSD", OIL: "USOIL", NIFTY: "NIFTY" };
const INDICES = new Set(["NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "NIFTYNXT50", "SENSEX", "BANKEX"]);
// A stock's futures or options (not the stock itself, not an index, not a commodity): RELIANCE26NOVFUT, Stock Options
const fnoStock = (t) => {
  if (isUsd(t)) return false;
  const k = instrumentKey(t);
  if (!k || INSTRUMENT_NAMES[k] || INDICES.has(k)) return false;
  // NSE currency futures and options (USDINR, EURINR…) aren't stocks: no bias
  if (t.segment === "CDS" || /^(USD|EUR|GBP|JPY)INR/.test(k) || /^(USD|EUR|GBP|JPY)INR/i.test(String(t.stockName || "")) || /currency/i.test(String(t.market || ""))) return false;
  return t.segment === "FO" || !!t.isOption || !!contractOf(t.stockName) || /^stock (futures|options)$/i.test(String(t.market || "").trim());
};

/** The market a trade's bias comes from and how the trade sits on it: { market, sign } (+1: the trade makes money if
 *  the market goes up; EURUSD bought is DXY −1), or null (copper, Bank Nifty, crosses: no bias) */
export const biasLeanOf = (t) => {
  if (!t || !t.direction) return null;
  const l = leanOf(t);
  if (l) return { market: MARKET_OF[l.thesis], sign: l.sign };
  if (!fnoStock(t)) return null;
  const opt = optionOf(t), long = t.direction !== "Short";
  return { market: "NIFTY", sign: (opt ? opt.call === long : long) ? 1 : -1 };
};

const FLIP = { Bullish: "Bearish", Bearish: "Bullish", Neutral: "Neutral" };
/**
 * A trade's bias, as it stood on its day: { market, sign, macro, weekly, daily, ... } in the market's terms (DXY ↓), or
 * null for a trade on no market. A trade from before #51 with no market bias that week reads the bias its instrument
 * had then, turned into the market's terms.
 */
export const tradeBias = (settings, t) => {
  const lean = biasLeanOf(t);
  if (!lean || !t.date) return null;
  const b = biasFor(settings, lean.market, t.date);
  if (b?.macro && b?.weekly) return { ...lean, ...b };
  // an older per-instrument bias, level by level, for whatever the market doesn't have yet
  const old = biasFor(settings, instrumentOf(t), t.date);
  if (!old?.macro && !old?.weekly) return { ...lean, ...(b || {}) };
  // the instrument's bias in its own terms: EURUSD up is DXY down; an option's underlying, not the option
  const opt = optionOf(t), rel = lean.sign * (t.direction === "Short" ? -1 : 1) * (opt && !opt.call ? -1 : 1);
  const turn = (v) => v && rel < 0 ? FLIP[v] : v;
  const out = { ...lean, ...(b || {}) };
  if (!b?.macro && old.macro) Object.assign(out, { macro: turn(old.macro), macroNote: old.macroNote, macroWeek: old.macroWeek });
  if (!b?.weekly && old.weekly) Object.assign(out, { weekly: turn(old.weekly), weeklyNote: old.weeklyNote, weeklyFrom: old.weeklyFrom });
  return out;
};

/** Does a bias (in the market's terms) side with a trade's lean? true / false / null (neutral, unset) */
export const leanSides = (bias, sign) => !OK.has(bias) || bias === "Neutral" ? null : (bias === "Bullish") === (sign > 0);

// The daily bias is required to finish a prop trade's review on a market, from the day this arrived (so a history
// reviewed before doesn't reopen). The app hands the settings in, as it does the fees (trades.js).
let biasSettings = null;
export const setBiasSettings = (s) => { biasSettings = s; };
export const settingsNow = () => biasSettings;
export const DAILY_BIAS_FROM_KEY = "dailyBiasFrom";
/** Does this trade still need its daily bias? Prop only; Kite, Offline and Exness may leave it. */
export const needsDailyBias = (t, settings = biasSettings) => {
  const from = settings?.[DAILY_BIAS_FROM_KEY];
  if (!from || !t?.date || t.date < from || !isUsd(t) || isOwnUsdTrade(t)) return false;
  const lean = biasLeanOf(t);
  return !!lean && !biasFor(settings, lean.market, t.date)?.daily;
};

// ── Bias edge: does trading with your bias pay? ──
/** Below this many trades a group says "too few to tell yet" */
export const BIAS_EDGE_MIN = 20;
const sum = (rs) => rs.length ? { n: rs.length, avgR: rs.reduce((a, b) => a + b, 0) / rs.length, win: rs.filter(r => r > 0).length / rs.length } : { n: 0, avgR: null, win: null };
/** Closed trades with a bias market and an R, by how they sat with the bias that day:
 *  all — the monthly, weekly and daily all with the trade; mixed — the daily with it, the monthly or weekly not;
 *  against — the daily against it. A neutral or missing daily isn't in the three (counted in `noDaily`).
 *  Also by market (with or against the daily) and by your LTF bias (with or against the trade). */
export const biasEdge = (settings, trades) => {
  const g = { all: [], mixed: [], against: [] }, byMarket = {}, ltf = { with: [], against: [] };
  let noDaily = 0;
  for (const t of trades || []) {
    if (!isClosed(t)) continue;
    const r = rOf(t);
    if (r == null) continue;
    // the LTF is the trade's own (its instrument, not the market): Bullish on a long, or a call
    if (OK.has(t.ltfBias) && t.ltfBias !== "Neutral") {
      const put = optionOf(t) && !optionOf(t).call;
      const up = (t.direction !== "Short") !== !!put;
      ltf[(t.ltfBias === "Bullish") === up ? "with" : "against"].push(r);
    }
    const b = tradeBias(settings, t);
    if (!b) continue;
    const d = leanSides(b.daily, b.sign);
    if (d == null) { noDaily++; continue; }
    const k = d === false ? "against" : leanSides(b.macro, b.sign) === true && leanSides(b.weekly, b.sign) === true ? "all" : "mixed";
    g[k].push(r);
    (byMarket[b.market] ||= { with: [], against: [] })[d ? "with" : "against"].push(r);
  }
  return {
    all: sum(g.all), mixed: sum(g.mixed), against: sum(g.against), noDaily,
    markets: BIAS_MARKETS.filter(([k]) => byMarket[k]).map(([k, name]) => ({ market: k, name, with: sum(byMarket[k].with), against: sum(byMarket[k].against) })),
    ltf: { with: sum(ltf.with), against: sum(ltf.against) },
  };
};
