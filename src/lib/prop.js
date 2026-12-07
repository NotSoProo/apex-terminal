// Prop firms: their programs and rules, the firm's clock, and where each account stands against its rules.
//
// An account here is one MT5 login. Each phase of a challenge gets its own login, so a challenge you buy is a "run":
// Phase 1 → Phase 2 → Funded, linked by settings.accounts[id].run. The rules come from the account's program (the
// presets below, checked against the firms' own pages in October 2026) and can be overridden per account.
//
// Worked out from closed trades. The firms count open (floating) losses too, so today's room also takes off the open
// loss you've given it, typed or from today's MT5 report (floatingOf); without one it's "as of your last closed trade".
import { cmp, isDay } from "./dates.js";
import { isClosed, isOpen, netOf, platformOf } from "./trades.js";

// ── The firm's clock ──
// MT5 servers run on "New York close" time: UTC+3 while the US is on daylight saving, UTC+2 the rest of the year, so
// 00:00 server time is 17:00 in New York all year. Daily loss limits reset at 00:00 server time (2:30 AM IST in summer,
// 3:30 AM IST in winter).
// BrightFunded's day rolls over at midnight CET (11:30–11:59 PM CET is its rollover window): Central European time,
// UTC+1, and UTC+2 in EU summer (last Sunday of March to last Sunday of October, 01:00 UTC).
export const SERVER_TZ = [["ny", "UTC+2, +3 in US summer"], ["3", "UTC+3 all year"], ["2", "UTC+2 all year"], ["cet", "CET: UTC+1, +2 in EU summer (BrightFunded)"], ["0", "UTC+0 all year (Exness)"]];
export const TZ_IDS = SERVER_TZ.map(([id]) => id);
const HOUR = 3600e3, IST = 5.5 * HOUR;
const usDst = (ms) => {
  const y = new Date(ms).getUTCFullYear();
  const sunday = (m, n) => { const w = new Date(Date.UTC(y, m, 1)).getUTCDay(); return (7 - w) % 7 + 1 + 7 * (n - 1); };
  // 2nd Sunday of March 02:00 EST (07:00 UTC) → 1st Sunday of November 02:00 EDT (06:00 UTC)
  return ms >= Date.UTC(y, 2, sunday(2, 2), 7) && ms < Date.UTC(y, 10, sunday(10, 1), 6);
};
const euDst = (ms) => {
  const y = new Date(ms).getUTCFullYear();
  const lastSunday = (m) => { const end = new Date(Date.UTC(y, m + 1, 0)); return end.getUTCDate() - end.getUTCDay(); };
  return ms >= Date.UTC(y, 2, lastSunday(2), 1) && ms < Date.UTC(y, 9, lastSunday(9), 1);
};
export const srvOffset = (tz, ms) => tz === "3" ? 3 : tz === "2" ? 2 : tz === "0" ? 0 : tz === "cet" ? (euDst(ms) ? 2 : 1) : usDst(ms) ? 3 : 2;
// "YYYY-MM-DD HH:MM:SS" of a shifted clock; "" for a moment that isn't one (a badly written date), never a crash
const isoOf = (ms) => { const d = new Date(ms); return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 19).replace("T", " ") : ""; };
/** "2026.09.11 10:12:47" or "2026-09-11 10:12:47" (server time) → ms since epoch */
export const utcOfSrv = (s, tz = "ny") => {
  const m = /^(\d{4})[.-](\d{2})[.-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(s || "").trim());
  if (!m) return NaN;
  const naive = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  return naive - srvOffset(tz, naive - 3 * HOUR) * HOUR;
};
export const srvOfUtc = (ms, tz = "ny") => isoOf(ms + srvOffset(tz, ms) * HOUR);
/** Today on the firm's clock */
export const srvToday = (tz = "ny", now = Date.now()) => srvOfUtc(now, tz).slice(0, 10);
/** Server time ("2026-11-12 10:42:07") → ms */
export const srvToMs = (s, tz = "ny") => {
  const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  return asUtc - srvOffset(tz, asUtc) * 3600e3;
};
/** When a report was made: its header's date in server time, or, if that's in the future (a terminal that writes the
 *  PC's time), in India's; never later than now */
export const reportMs = (s, tz = "ny", now = Date.now()) => {
  const srvMs = srvToMs(s, tz);
  if (srvMs == null) return null;
  if (srvMs <= now + 60e3) return srvMs;
  const ist = srvMs + srvOffset(tz, srvMs) * 3600e3 - 5.5 * 3600e3;
  return ist <= now + 60e3 ? ist : null;
};
/** What's open on a prop account now: settings.floating[id] = { v ($, MT5's Profit), at (ms), src: "typed" | "report" }.
 *  Only today's (the firm's day): it clears itself at the daily reset. null when there's none. */
export const floatingOf = (settings, acct, now = Date.now()) => {
  const f = settings?.floating?.[acct?.id];
  if (!f || !Number.isFinite(+f.v) || !(f.at > 0) || f.at > now + 60e3) return null;
  const tz = acct.tz || "ny";
  return srvToday(tz, f.at) === srvToday(tz, now) ? { v: +f.v, at: f.at, src: f.src || "typed" } : null;
};
/** The day's loss level you typed from the firm's dashboard (#84 3e): { v, day } in $, today's on the firm's clock only */
export const dayLevelOf = (settings, acct, now = Date.now()) => {
  const f = settings?.dayLevel?.[acct?.id];
  if (!f || !Number.isFinite(+f.v) || !(+f.v > 0) || !f.day) return null;
  return f.day === srvToday(acct.tz || "ny", now) ? { v: +f.v, day: f.day } : null;
};
/** Today on every firm clock at once: changes whenever any of them rolls over (BrightFunded's an hour after the rest) */
export const firmDaysKey = (now = Date.now()) => SERVER_TZ.map(([tz]) => srvToday(tz, now)).join("|");
/** { date, time } in India for a moment */
export const istOf = (ms) => { const s = isoOf(ms + IST); return { date: s.slice(0, 10), time: s.slice(11, 16), sec: s.slice(11, 19) }; };
const utcOfIst = (date, time) => {
  const [y, mo, d] = String(date).split("-").map(Number), [h, mi] = String(time || "00:00").split(":").map(Number);
  return Date.UTC(y, mo - 1, d, h || 0, mi || 0) - IST;
};
const knownTime = (x) => !!x && x !== "00:00";
// The firm's clock at an Indian date and time ("" when either can't be read: the plain date is used then)
const srvOfIst = (date, time, tz) => isDay(date) ? srvOfUtc(utcOfIst(date, time), tz) : "";
const srvDayOfIst = (date, time, tz) => srvOfIst(date, time, tz).slice(0, 10);
/** The firm's day a trade closed on (its daily limit counts it there) */
export const firmCloseDay = (t, tz = "ny") => {
  if (t.srvClose) return String(t.srvClose).slice(0, 10);
  const time = t.exitTime || (t.exitLegs || []).slice(-1)[0]?.time;
  return (t.exitDate && knownTime(time) && srvDayOfIst(t.exitDate, time, tz)) || t.exitDate || t.date || "";
};
export const firmOpenDay = (t, tz = "ny") => {
  if (t.srvOpen) return String(t.srvOpen).slice(0, 10);
  return (t.date && knownTime(t.entryTime) && srvDayOfIst(t.date, t.entryTime, tz)) || t.date || "";
};

/**
 * Where an account's start should move so trades coming in from before it count, or null to leave it. `first` is the
 * day the incoming trades begin (the earliest one opened, or the report's deposit). The start moves back while the
 * account has no trades yet (it was just the day the account was added), or when it is the day its earliest trade
 * opened: an earlier import set it there, and this is an older page of the same history (pasted page by page, newest
 * first). A start on any other day was set on purpose (after trades it leaves out, or before the first one), so it stays.
 */
export const startToInclude = (acct, trades, first) => {
  if (!acct || !isDay(first)) return null;
  if (!acct.start) return first;
  if (first >= acct.start) return null;
  const tz = acct.tz || "ny";
  const own = trades.filter(t => t && t.source !== "plan" && platformOf(t) === acct.id);
  if (!own.length) return first;
  const earliest = own.map(t => firmOpenDay(t, tz)).filter(Boolean).sort(cmp)[0];
  return earliest === acct.start ? first : null;
};

// ── Instruments ──
// contract: units per lot. A price move of 1.0 on one lot is worth `contract` in the quote currency.
export const PROP_SYMBOLS = [
  { sym: "XAUUSD", label: "Gold", contract: 100, kind: "metal" }, { sym: "XAGUSD", label: "Silver", contract: 5000, kind: "metal" },
  { sym: "EURUSD", contract: 100000, kind: "fx" }, { sym: "GBPUSD", contract: 100000, kind: "fx" }, { sym: "AUDUSD", contract: 100000, kind: "fx" },
  { sym: "NZDUSD", contract: 100000, kind: "fx" }, { sym: "USDCAD", contract: 100000, kind: "fx" }, { sym: "USDJPY", contract: 100000, kind: "fx" },
  { sym: "USDCHF", contract: 100000, kind: "fx" }, { sym: "EURGBP", contract: 100000, kind: "fx" }, { sym: "EURJPY", contract: 100000, kind: "fx" },
  { sym: "GBPJPY", contract: 100000, kind: "fx" }, { sym: "USOIL", label: "WTI oil", contract: 1000, kind: "energy" },
  { sym: "UKOIL", label: "Brent", contract: 1000, kind: "energy" }, { sym: "US30", label: "Dow", contract: 1, kind: "index" },
  { sym: "NAS100", label: "Nasdaq", contract: 1, kind: "index" }, { sym: "US500", label: "S&P 500", contract: 1, kind: "index" },
  { sym: "BTCUSD", label: "Bitcoin", contract: 1, kind: "crypto" },
];
const SYM = new Map(PROP_SYMBOLS.map(s => [s.sym, s]));
export const symbolInfo = (sym) => SYM.get(canonSymbol(sym)) || null;
/** EURUSD.r, EURUSDm, EURUSD+ → EURUSD: what the broker added to the name isn't part of the instrument.
 *  XAU/USD (BrightFunded's dashboard) → XAUUSD. */
export const canonSymbol = (raw) => {
  const s = String(raw || "").trim().replace(/^([A-Za-z]{3})\/([A-Za-z]{3})/, "$1$2");
  const head = s.split(/[^A-Za-z0-9]/)[0] || s;
  return (head.replace(/[a-z]+$/, "") || head).toUpperCase();
};
/** $ per 1.0 move per lot, or null when it depends on a rate we don't have (EURJPY, GBPJPY: profit in yen) */
export const pointValue = (sym, price) => {
  const info = symbolInfo(sym);
  if (!info) return null;
  if (info.kind !== "fx") return info.contract;
  const s = info.sym;
  if (s.endsWith("USD")) return info.contract;
  if (s.startsWith("USD")) return +price > 0 ? info.contract / +price : null;
  return null;
};
// $ value of a trade's price move: quote-in-dollar pairs and metals move contract × lots per point; dollar-based pairs
// (USDCAD, USDJPY) earn the quote currency, converted at the exit price as MT5 does
export const usdMove = (sym, dir, entry, exit, qty, mult) => {
  const d = (dir === "Long" ? exit - entry : entry - exit) * qty;
  const info = symbolInfo(sym);
  if (info?.kind === "fx" && info.sym.startsWith("USD")) return d * info.contract / exit;
  if (info?.kind === "fx" && !info.sym.endsWith("USD")) return null; // EURJPY, EURGBP: needs a rate we don't have — type the P&L
  // metals, oil, indices: the trade's own $ per point first (firms' contract sizes differ), the table's if it has none
  return d * (+mult || pointValue(sym, exit) || 0);
};
/** Commission per lot, round trip, in $. FundingPips charges $5 on forex and metals and nothing on oil and indices. */
export const commissionPerLot = (acct, sym) => {
  const kind = symbolInfo(sym)?.kind;
  if (kind && kind !== "fx" && kind !== "metal") return 0;
  return acct && acct.commission !== "" && acct.commission != null && +acct.commission >= 0 ? +acct.commission : 5;
};

// ── Programs ──
// daily: % lost in one firm day. dailyBase: "dayStart" = % of the balance at the start of the day (FundingPips: the
// higher of balance or equity, which with closed trades is the balance); "initial" = % of the account size, measured
// from the day's starting balance, so a profit booked today widens today's room (FundedNext; BrightFunded: the higher
// of balance or equity at the rollover, less a fixed % of the starting size).
// max: % below the account size (trailing: below the highest balance, stopping at the account size).
export const PHASES = [["p1", "Phase 1"], ["p2", "Phase 2"], ["funded", "Funded"]];
export const PHASE_LABEL = Object.fromEntries(PHASES);
const FP_NAMES = { p1: "Student", p2: "Practitioner", funded: "Master" };
// Payouts: the first one opens payoutFirst days (else payoutDays) after the first funded trade, then every payoutDays
// after the last payout; payoutBiz counts business days (Mon–Fri) with the first trade's day as day 1.
// changes: a program's rules for accounts bought or reset from a date on (the account's "bought", else its start).
// cushion: % of the size that can't be withdrawn. profitDays: profitable days a payout needs ({ need, minPct of the
// day's starting balance or of the size, window days }). lossWin: the biggest losing trade may not exceed the biggest
// win. noReset: the firm says its trailing max-loss line doesn't reset after a payout. minHold: seconds a trade must
// last to count towards trading days. plans: payout plans picked at checkout (PAYOUT_PLANS), plan = the default.
export const PROGRAMS = {
  "fp-2step": { firm: "FundingPips", name: "2-Step", phases: ["p1", "p2", "funded"], target: { p1: 8, p2: 5 }, daily: 5, dailyBase: "dayStart", resetEquity: true, max: 10, minDays: 3, weekend: "funded", payoutDays: 14, split: 80,
    plans: ["weekly", "biweekly", "monthly", "ondemand"], plan: "biweekly" },
  "fp-1flex": { firm: "FundingPips", name: "1-Step Flex", phases: ["p1", "funded"], target: { p1: 12 }, daily: 3, dailyBase: "dayStart", resetEquity: true, max: 12, minDays: 0, weekend: "funded", payoutDays: 14, split: 80 },
  "fp-2flex": { firm: "FundingPips", name: "2-Step Flex", phases: ["p1", "p2", "funded"], target: { p1: 10, p2: 8 }, daily: 4, dailyBase: "dayStart", resetEquity: true, max: 12, minDays: 1, weekend: "funded", payoutDays: 14, split: 80 },
  "fp-1step": { firm: "FundingPips", name: "1-Step (older)", phases: ["p1", "funded"], target: { p1: 10 }, daily: 3, dailyBase: "dayStart", resetEquity: true, max: 6, minDays: 3, consistency: 35, weekend: "funded", payoutDays: 14, split: 80 },
  "fp-pro": { firm: "FundingPips", name: "2-Step Pro", phases: ["p1", "p2", "funded"], target: { p1: 6, p2: 6 }, daily: 3, dailyBase: "dayStart", resetEquity: true, max: 6, minDays: 1, weekend: "funded", payoutDays: 7, split: 80 },
  // Zero: payouts 14 days after the first Master trade; the first 3% of profit stays as a safety cushion; 7 profitable
  // days (each 0.25% of the balance) in every 30; biggest loss no bigger than the biggest win; 15% best-day rule; the
  // trailing line doesn't reset after a payout (FundingPips' Zero page, Nov 2026)
  "fp-zero": { firm: "FundingPips", name: "Zero", phases: ["funded"], target: {}, daily: 3, dailyBase: "dayStart", resetEquity: true, max: 5, trailing: true, minDays: 0, consistency: 15, weekend: "always", payoutDays: 14, split: 95,
    cushion: 3, profitDays: { need: 7, minPct: 0.25, of: "balance", window: 30 }, lossWin: true, noReset: true },
  // FundedNext's funded accounts settle by cycle (#78; its help page "What happens when the trading cycle ends"): a
  // cycle that ends in profit pays it as the reward and resets the account to its size; one that doesn't is extended
  // by its length, the balance carried. Instant isn't one: a reward there is asked for and lowers the balance.
  "fn-2step": { firm: "FundedNext", name: "Stellar 2-Step", phases: ["p1", "p2", "funded"], target: { p1: 8, p2: 5 }, daily: 5, dailyBase: "initial", max: 10, minDays: 5, quickStrike: true, payoutFirst: 21, payoutDays: 14, split: 80, settle: "cycle" },
  // 1-Step: a payout every 5 business days from the first funded trade (FundedNext's 1-Step page, Sep 2026)
  "fn-1step": { firm: "FundedNext", name: "Stellar 1-Step", phases: ["p1", "funded"], target: { p1: 10 }, daily: 3, dailyBase: "initial", max: 6, minDays: 2, quickStrike: true, payoutFirst: 5, payoutDays: 5, payoutBiz: true, split: 80, settle: "cycle" },
  // Lite bought or reset from 12 Oct 2026: 2 trading days a phase and a payout every 10 business days (10-Day Cycle)
  "fn-lite": { firm: "FundedNext", name: "Stellar Lite", phases: ["p1", "p2", "funded"], target: { p1: 8, p2: 4 }, daily: 4, dailyBase: "initial", max: 8, minDays: 5, quickStrike: true, payoutFirst: 21, payoutDays: 14, split: 80, settle: "cycle",
    changes: [{ from: "2026-10-12", minDays: 2, payoutFirst: 10, payoutDays: 10, payoutBiz: true }] },
  "fn-instant": { firm: "FundedNext", name: "Stellar Instant", phases: ["funded"], target: {}, daily: 0, dailyBase: "initial", max: 6, trailing: true, minDays: 0, quickStrike: true, payoutDays: 14, split: 70, noReset: true },
  // BrightFunded (its rules from April 2026; older accounts keep theirs: set them on the account). Holding over the
  // weekend is allowed; the first payout 30 days after the first funded trade, then every 14. 1-Step's max loss trails
  // the highest balance until 6% up, then stays at the starting size. A trade counts towards trading days when it was
  // held at least 60 seconds.
  "bf-2step": { firm: "BrightFunded", name: "2-Step Bright", phases: ["p1", "p2", "funded"], target: { p1: 8, p2: 5 }, daily: 4, dailyBase: "initial", resetEquity: true, max: 8, minDays: 5, payoutFirst: 30, payoutDays: 14, split: 80, minHold: 60 },
  "bf-1step": { firm: "BrightFunded", name: "1-Step", phases: ["p1", "funded"], target: { p1: 10 }, daily: 3, dailyBase: "initial", resetEquity: true, max: 6, trailing: true, minDays: 5, payoutFirst: 30, payoutDays: 14, split: 80, minHold: 60 },
  "bf-classic": { firm: "BrightFunded", name: "2-Step Classic", phases: ["p1", "p2", "funded"], target: { p1: 10, p2: 5 }, daily: 5, dailyBase: "initial", resetEquity: true, max: 10, minDays: 5, payoutFirst: 30, payoutDays: 14, split: 80, minHold: 60 },
  custom: { firm: "", name: "Custom rules", phases: ["p1", "p2", "funded"], target: { p1: 8, p2: 5 }, daily: 5, dailyBase: "dayStart", max: 10, minDays: 0, payoutDays: 14, split: 80 },
};
// FundingPips 2-Step Master: the payout plan picked at checkout (locked once trading starts). The 35% best-day rule
// applies to On-Demand, and to Monthly on accounts bought from 15 Aug 2026 (which also need 7 profitable days of 0.5%
// of the size); Weekly and Bi-Weekly have none (FundingPips' 2-Step Standard rules, Nov 2026).
export const PAYOUT_PLANS = {
  weekly: { name: "Weekly", days: 7, split: 60 },
  biweekly: { name: "Bi-Weekly", days: 14, split: 80 },
  monthly: { name: "Monthly", days: 30, split: 100, from: "2026-08-15", consistency: 35, profitDays: { need: 7, minPct: 0.5, of: "size", window: 30 } },
  ondemand: { name: "On-Demand", days: 0, split: 90, consistency: 35, minPct: 2 },
};
export const FIRMS = ["FundingPips", "FundedNext", "BrightFunded"];
export const firmOf = (s) => /funding\s*pips/i.test(s || "") ? "FundingPips" : /funded\s*n(?:e)?xt|growth\s*next/i.test(s || "") ? "FundedNext"
  : /bright\s*funded/i.test(s || "") ? "BrightFunded" : "";
export const defaultProgram = (firm) => firm === "FundingPips" ? "fp-2step" : firm === "FundedNext" ? "fn-lite" : firm === "BrightFunded" ? "bf-2step" : "custom";
/** The clock a new account of this firm starts on (prop.js SERVER_TZ) */
export const defaultTz = (firm) => firm === "BrightFunded" ? "cet" : "ny";
export const programsFor = (firm) => Object.entries(PROGRAMS).filter(([, p]) => !firm || !p.firm || p.firm === firm || !FIRMS.includes(firm));
export const programOf = (acct) => PROGRAMS[acct?.program] || PROGRAMS[defaultProgram(acct?.firm)];
export const phaseName = (acct, phase = acct?.phase) => (programOf(acct).firm === "FundingPips" ? `${PHASE_LABEL[phase]} · ${FP_NAMES[phase]}` : PHASE_LABEL[phase]) || "";
export const nextPhase = (acct) => { const ph = programOf(acct).phases; const i = ph.indexOf(acct.phase); return i >= 0 && i < ph.length - 1 ? ph[i + 1] : null; };
const num = (v) => v === "" || v == null || !isFinite(+v) ? null : +v;
/** When an account's challenge was bought or reset: set on it, else its start */
export const boughtOf = (acct) => acct?.bought || acct?.start || "";
/** The rules in force on an account: its program's (as they stood for when it was bought, with its payout plan), with
 *  anything set on the account itself on top */
export const rulesOf = (acct) => {
  const p0 = programOf(acct), o = acct?.rules || {};
  const funded = acct?.phase === "funded", bought = boughtOf(acct);
  const p = { ...p0, ...((p0.changes || []).filter(c => bought && bought >= c.from).pop() || {}) };
  const planId = p.plans ? (p.plans.includes(acct?.payoutPlan) ? acct.payoutPlan : p.plan) : null;
  const plan = planId ? PAYOUT_PLANS[planId] : null;
  const planOn = plan && (!plan.from || (bought && bought >= plan.from));
  const own = num(o.payoutDays) > 0 ? num(o.payoutDays) : null; // a payout gap of yours: a day or more, else the program's
  const payoutDays = own ?? (plan ? plan.days : p.payoutDays);
  return {
    program: p0, plan: planId, target: funded ? null : num(o.target) ?? p.target?.[acct?.phase] ?? null,
    daily: num(o.daily) ?? p.daily, dailyBase: p.dailyBase, resetEquity: !!p.resetEquity, max: num(o.max) ?? p.max, trailing: !!p.trailing,
    minDays: funded ? 0 : num(o.minDays) ?? p.minDays ?? 0,
    consistency: funded ? (plan ? (planOn && plan.consistency) || null : p.consistency || null) : null,
    weekend: p.weekend === "always" || (p.weekend === "funded" && funded),
    quickStrike: !!p.quickStrike,
    payoutFirst: own ?? (plan ? plan.days : p.payoutFirst ?? p.payoutDays), payoutDays,
    payoutBiz: !!p.payoutBiz, onDemand: !!plan && !plan.days, onDemandPct: plan?.minPct ?? null,
    split: plan ? plan.split : p.split,
    cushion: funded ? p.cushion || 0 : 0,
    profitDays: funded ? (plan ? (planOn && plan.profitDays) || null : p.profitDays || null) : null,
    lossWin: funded && !!p.lossWin, noReset: !!p.noReset, minHold: p.minHold || 0,
    // funded accounts the firm settles at each cycle's end (FundedNext), not when you ask
    settle: funded && p.settle === "cycle" ? "cycle" : null,
  };
};
/** Your own daily stop, as % of the account size: half the firm's limit unless you set one */
export const myStopPct = (acct) => num(acct?.myDaily) ?? (rulesOf(acct).daily ? rulesOf(acct).daily / 2 : null);
// Prop risk is the account's own (1% unless set): your personal risk per trade never leaks into the prop accounts
export const riskPctOf = (acct, settings) => num(acct?.risk) ?? (+settings?.propRiskPct > 0 ? +settings.propRiskPct : 1);

// ── Where an account stands ──
const sameWeek = (a, b) => { // two "YYYY-MM-DD" days in the same Monday-to-Sunday week
  const d = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const monday = (s) => d(s) - ((new Date(d(s)).getUTCDay() + 6) % 7) * 864e5;
  return monday(a) === monday(b);
};
const addDay = (s, k) => isDay(s) ? new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10) + k)).toISOString().slice(0, 10) : null;
const weekdayOf = (s) => new Date(s + "T00:00:00Z").getUTCDay();
const isBizDay = (s) => { const w = weekdayOf(s); return w !== 0 && w !== 6; };
/** The day n business days (Mon–Fri) on, counting `from` itself as day 1 when it is one (Fri 6 Nov + 5 → Thu 12 Nov) */
export const nthBizDay = (from, n) => {
  if (!isDay(from) || !(n > 0)) return null;
  let d = from, count = isBizDay(d) ? 1 : 0;
  while (count < n) { d = addDay(d, 1); if (isBizDay(d)) count++; }
  return d;
};
// Seconds between two server times ("YYYY-MM-DD HH:MM:SS"), or null when either isn't one
const secsBetween = (a, b) => { const x = utcOfSrv(a, "0"), y = utcOfSrv(b, "0"); return Number.isFinite(x) && Number.isFinite(y) ? (y - x) / 1000 : null; };

/**
 * Everything the cockpit shows for one prop account. ledger: ledgerOf(settings) (payouts take money out of the account).
 * Returns null when the account has no size yet.
 */
export const accountState = (acct, trades, ledger, settings, now = Date.now()) => {
  const size = +acct?.size || 0;
  if (!size) return null;
  const tz = acct.tz || "ny";
  const r = rulesOf(acct);
  const since = acct.start || "";
  // In the order they closed on the firm's clock: imported trades carry it, hand-logged ones are converted from India time
  const closeKey = (t) => t.srvClose || (t.exitDate && knownTime(t.exitTime) && srvOfIst(t.exitDate, t.exitTime, tz)) || `${t.exitDate || t.date || ""} 99:99`;
  const mine = trades.filter(t => isClosed(t) && platformOf(t) === acct.id)
    .map(t => ({ t, day: firmCloseDay(t, tz), open: firmOpenDay(t, tz), net: netOf(t), key: closeKey(t) }))
    .filter(x => !since || x.day >= since)
    .sort((a, b) => cmp(a.key, b.key) || cmp(a.t.id, b.t.id));
  // A payout saved without the $ it took out counts as taking out all the profit there was then. "Payout received" on
  // an account the firm settles by cycle is the money reaching your bank: the settlement moved the balance already.
  const outs = ledger.filter(e => e.account === acct.id && e.type === "payout" && !e.received && (e.usd > 0 || e.amount > 0) && (!since || e.date >= since))
    .map(e => ({ id: e.id, day: e.date, usd: e.usd > 0 ? e.usd : null }));
  const today = srvToday(tz, now);
  const firstTrade = mine.map(x => x.open).filter(Boolean).sort(cmp)[0] || null;

  // Walk the account's history: balance after each trade, the floor under it, and each day's result
  const events = [...mine.map(x => ({ day: x.day, key: x.key, v: x.net, trade: true })), ...outs.map(o => ({ day: o.day, key: o.day + " 99:99:99", out: o }))]
    .sort((a, b) => cmp(a.key, b.key));
  let bal = size, peak = size, closest = null, paidOut = 0;
  const days = new Map(); // day → { start, pnl, low (the day's worst point so far, from its closed trades), n, amt }
  const floorAt = (pk) => r.trailing ? Math.min(size, pk - r.max / 100 * size) : size * (1 - r.max / 100);
  // Cycles (FundedNext funded): the first from the first funded trade, payoutFirst long (else payoutDays), then
  // payoutDays; business days where the firm counts those. A cycle ends after its last day, on the firm's clock.
  const lenOf = (n) => Math.max(1, Math.round(+(n === 0 ? (r.payoutFirst || r.payoutDays) : r.payoutDays) || 0));
  const endOf = (start, len) => r.payoutBiz ? nthBizDay(start, len) : addDay(start, len - 1);
  let cyc = r.settle === "cycle" && acct.status !== "failed" && firstTrade && r.payoutDays > 0 ? { n: 0, start: firstTrade, len: lenOf(0), extended: 0 } : null;
  if (cyc) cyc.end = endOf(cyc.start, cyc.len);
  const settlements = [];
  const nextCycle = (from) => { const n = cyc.n + 1, len = lenOf(n); cyc = { n, start: from, len, extended: 0, end: endOf(from, len) }; };
  // The cycle ending: in profit, the firm pays the profit and the account is back at its size; not in profit, it runs on
  // for another cycle's length, the balance carried
  const closeCycle = () => {
    const L = cyc.end, profit = bal - size;
    if (profit > 0.005) { bal = size; paidOut += profit; settlements.push({ day: L, usd: profit, n: cyc.n }); nextCycle(addDay(L, 1)); return; }
    cyc.extended++;
    const next = endOf(addDay(L, 1), cyc.len);
    cyc.end = next > L ? next : addDay(L, 1);
  };
  // A payout on a cycle account never moves the balance by itself: it's the firm's record of a settlement (MT5's reset,
  // or one typed). In the cycle right after a settlement it's that settlement's, however late it was dated (its $ the
  // firm's figure). Inside a cycle with none before it (saved before cycles were worked out, or a reset on a day NSF²
  // didn't expect), the cycle settled on it: the account back at its size, the next cycle from the day after.
  const onPayout = (o) => {
    const last = settlements[settlements.length - 1];
    if (last && cyc.n === last.n + 1 && o.day > last.day) {
      if (!last.by) { last.by = o.id; if (o.usd != null) last.usd = o.usd; }
      return;
    }
    const profit = bal - size;
    if (o.day < cyc.start || profit <= 0.005) return;
    bal = size; paidOut += profit;
    settlements.push({ day: o.day, usd: o.usd ?? profit, n: cyc.n, by: o.id });
    nextCycle(addDay(o.day, 1));
  };
  let guard = 0; // a cycle always moves on; this only stops a bad rule from hanging the app
  for (const e of events) {
    while (cyc && cyc.end < e.day && guard++ < 20000) closeCycle();
    if (e.out && cyc) { onPayout(e.out); continue; }
    let d = days.get(e.day);
    if (!d) days.set(e.day, d = { day: e.day, start: bal, pnl: 0, low: 0, n: 0 });
    // a payout without its $: all the profit there was then, less any cushion the firm keeps in the account
    if (e.out) { e.v = -(e.out.usd ?? Math.max(0, bal - size - (r.cushion || 0) / 100 * size)); paidOut -= e.v; }
    bal += e.v;
    if (e.trade) { d.pnl += e.v; d.n++; d.low = Math.min(d.low, d.pnl); }
    if (e.trade) {
      const room = bal - floorAt(peak);
      if (!closest || room < closest.room) closest = { day: e.day, room };
    }
    peak = Math.max(peak, bal);
  }
  while (cyc && cyc.end < today && guard++ < 20000) closeCycle();
  const dailyAmtFor = (start) => r.daily ? r.daily / 100 * (r.dailyBase === "initial" ? size : start) : null;
  const dayList = [...days.values()].sort((a, b) => cmp(a.day, b.day));
  dayList.forEach(d => { d.amt = dailyAmtFor(d.start); });
  const todayRec = days.get(today);
  const dayStart = todayRec ? todayRec.start : bal;
  const todayPnl = todayRec ? todayRec.pnl : 0;
  // The day's loss level (#84 3e): FundingPips and BrightFunded set it from the higher of balance and equity at the
  // reset, so a position open over the reset can move it, by an amount MT5's report doesn't keep. On such a day you type
  // the level the firm's dashboard shows (dayLevelOf); until you do, the day's room is unknown (null, shown —) rather
  // than worked out from the balance. With nothing open over the reset, the balance is the base and the line is exact.
  // A level you typed counts whenever it's today's.
  const level = r.resetEquity && r.daily ? dayLevelOf(settings, acct, now) : null;
  const heldOverReset = mine.some(x => x.day === today && x.open && x.open < today)
    || trades.some(t => isOpen(t) && platformOf(t) === acct.id && firmOpenDay(t, tz) && firmOpenDay(t, tz) < today);
  const dayLevelNeeded = !!(r.resetEquity && r.daily && !level && heldOverReset);
  // The day's allowance from the level: a % of the size (BrightFunded), else the level is base × (1 − daily %)
  const levelAmt = level ? (r.dailyBase === "initial" ? r.daily / 100 * size : level.v * r.daily / (100 - r.daily)) : null;
  const dayBaseHigh = level ? level.v + levelAmt : dayStart;
  const dailyAmt = level ? levelAmt : dailyAmtFor(dayStart);
  const roomToday = dailyAmt == null || dayLevelNeeded ? null : level ? dayStart + todayPnl - level.v : dailyAmt + todayPnl;
  const myPct = myStopPct(acct);
  const myAmt = myPct ? myPct / 100 * size : null;
  const myRoom = myAmt == null ? null : myAmt + Math.min(0, todayPnl);
  // The firms count open trades too: an open loss you've given (typed, or from today's MT5 report) comes off the room.
  // An open profit doesn't add any until it's closed.
  // An open figure from before a trade on the account closed is stale: that trade's result is in today's P&L now, and
  // its open loss would count twice. It's set aside (floatingStale) until you give a new one.
  const given = floatingOf(settings, acct, now);
  const closedSince = given && mine.some(x => x.day === today && (srvToMs(x.key, tz) ?? 0) > given.at && !/99:99/.test(x.key));
  const floating = closedSince ? null : given;
  const openLoss = floating ? Math.min(0, floating.v) : 0;
  const roomNow = roomToday == null ? null : roomToday + openLoss;
  const myRoomNow = myRoom == null ? null : myRoom + openLoss;
  const maxFloor = floorAt(peak);
  const roomMax = bal - maxFloor;
  const riskPct = riskPctOf(acct, settings), riskAmt = riskPct / 100 * size;
  const count = (room) => room == null ? null : Math.max(0, Math.floor((room + 1e-6) / riskAmt));

  // Past days: the worst one against its limit, and any limit broken by closed trades alone. A day is judged at its
  // lowest point, not its close: down 5.6% and back to −3.6% by the evening broke a 5% limit when it touched −5.6%.
  let worstDay = null;
  for (const d of dayList) if (d.low < 0 && d.amt) { const used = -d.low / d.amt; if (!worstDay || used > worstDay.used) worstDay = { day: d.day, pnl: d.low, used }; }
  const dailyBreach = dayList.find(d => d.amt && d.low < -d.amt - 0.005) || null;
  const maxBreach = closest && closest.room < -0.005 ? closest : null;

  // Target and trading days
  const tgtAmt = r.target ? r.target / 100 * size : null;
  const progress = tgtAmt ? (bal - size) / tgtAmt : null;
  // A trading day is a day a trade was opened (one held overnight counts once); BrightFunded counts only trades held
  // a minute or more, when their times are known
  const counts = (x) => !r.minHold || !x.t.srvOpen || !x.t.srvClose || (secsBetween(x.t.srvOpen, x.t.srvClose) ?? r.minHold) >= r.minHold;
  const tradingDays = new Set(mine.filter(counts).map(x => x.open).filter(d => d && (!since || d >= since))).size;
  const daysLeft = Math.max(0, (r.minDays || 0) - tradingDays);
  const breached = !!(dailyBreach || maxBreach);
  const ready = acct.phase !== "funded" && progress != null && progress >= 1 && daysLeft === 0 && !breached;

  // Funded: profit waiting for a payout, the next payout date, consistency. The firms count the payout clock from your
  // first funded trade (not the day the account was set up), and again from each payout.
  const funded = acct.phase === "funded";
  // A cycle account: its own cycle (the settlement at its end is the payout; nothing to ask for)
  const lastPayout = cyc ? settlements.map(x => x.day).slice(-1)[0] || null : outs.length ? outs.map(o => o.day).sort(cmp).slice(-1)[0] : null;
  const cycleStart = cyc ? cyc.start : lastPayout || firstTrade || null;
  let nextPayout = null;
  if (funded && r.payoutDays && cycleStart && !cyc) {
    const n = lastPayout ? r.payoutDays : r.payoutFirst || r.payoutDays;
    nextPayout = r.payoutBiz ? nthBizDay(lastPayout ? addDay(lastPayout, 1) : cycleStart, n) : addDay(cycleStart, n);
  }
  const unpaid = funded ? Math.max(0, bal - size) : 0;
  const cushionAmt = r.cushion ? r.cushion / 100 * size : 0;
  const payable = Math.max(0, unpaid - cushionAmt);
  const split = +acct.split > 0 ? +acct.split : r.split || r.program.split || 80;
  const cycDays = cycleStart ? dayList.filter(d => d.day >= cycleStart && d.n > 0) : [];
  let consistency = null;
  if (r.consistency) {
    const total = cycDays.reduce((s, d) => s + d.pnl, 0), best = cycDays.reduce((m, d) => d.pnl > (m?.pnl ?? 0) ? d : m, null);
    consistency = { limit: r.consistency, best: best ? { day: best.day, pnl: best.pnl } : null, total, score: total > 0 && best ? best.pnl / total * 100 : null };
  }
  // Profitable days a payout needs, in the current window (it starts at the first trade or the last payout and rolls
  // every `window` days)
  let profitDays = null;
  if (r.profitDays && cycleStart) {
    const { need, minPct, of, window } = r.profitDays;
    let from = cycleStart;
    while (addDay(from, window) && addDay(from, window) <= today) from = addDay(from, window);
    const got = dayList.filter(d => d.day >= from && d.n > 0 && d.pnl >= minPct / 100 * (of === "size" ? size : d.start)).length;
    profitDays = { need, got, minPct, of, from, until: addDay(from, window - 1) };
  }
  let lossWin = null;
  if (r.lossWin) {
    const inCycle = mine.filter(x => cycleStart && x.open >= cycleStart);
    const win = Math.max(0, ...inCycle.map(x => x.net)), loss = Math.max(0, ...inCycle.map(x => -x.net));
    lossWin = { win, loss, ok: loss <= win };
  }

  // Rule checks the trades themselves can show
  const weekendHolds = r.weekend ? mine.filter(x => x.open && x.day && !sameWeek(x.open, x.day)).map(x => x.t) : [];
  const quick = r.quickStrike ? mine.reduce((s, x) => s + (+x.t.quick || 0), 0) : 0;
  const perDay = new Map();
  for (const x of mine) perDay.set(x.open, (perDay.get(x.open) || 0) + Math.max(1, (x.t.positions || []).length));
  const busiest = Math.max(0, ...perDay.values());

  return {
    tz, today, rules: r, size, balance: bal, pnl: bal - size + paidOut, trades: mine.length,
    dayStart, dayBaseHigh, dayLevel: level, dayLevelNeeded, dayLine: dailyAmt == null || dayLevelNeeded ? null : level ? level.v : dayStart - dailyAmt, todayPnl, todayCount: todayRec?.n || 0, dailyAmt, roomToday, roomNow, floating, floatingStale: !!closedSince, myPct, myAmt, myRoom, myRoomNow,
    maxFloor, roomMax, peak, riskPct, riskAmt,
    lossesToday: count(roomNow), lossesMine: count(myRoomNow), lossesMax: count(roomMax),
    tgtAmt, progress, tradingDays, daysLeft, ready,
    worstDay, closest, dailyBreach, maxBreach, breached,
    cycle: cyc ? { n: cyc.n, start: cyc.start, end: cyc.end, extended: cyc.extended, len: cyc.len, biz: r.payoutBiz } : null, settlements,
    // the last settlement, until rupees for it are in. One with the firm's record (a payout) has its ₹ on that, or asks
    // for it there. Else a "Payout received" stands for the settlement it was saved for (from the prompt), or the
    // latest one on or before its date that has none yet.
    awaiting: (() => {
      const s = settlements[settlements.length - 1];
      if (!s || s.by) return null;
      const open = settlements.filter(x => !x.by).map(x => x.day), got = new Set();
      const rec = ledger.filter(e => e.account === acct.id && e.type === "payout" && e.received && e.amount > 0).sort((a, b) => cmp(a.date, b.date));
      for (const e of rec) if (e.settles && open.includes(e.settles)) got.add(e.settles);
      for (const e of rec) if (!e.settles || !open.includes(e.settles)) { const d = open.filter(x => x <= e.date && !got.has(x)).pop(); if (d) got.add(d); }
      return got.has(s.day) ? null : s;
    })(),
    funded, unpaid, payable, cushion: cushionAmt, share: payable * split / 100, split, lastPayout, nextPayout, firstTrade, consistency, profitDays, lossWin,
    onDemand: r.onDemand, onDemandAmt: r.onDemand && r.onDemandPct ? r.onDemandPct / 100 * size : null, paidOut,
    // trailing line already at the starting size after a payout, which the firm doesn't reset: the room is what's left
    lineAfterPayout: !!(r.trailing && r.noReset && paidOut > 0 && Math.abs(maxFloor - size) < 0.005),
    weekendHolds, quick, busiest,
  };
};

// ── Runs: one challenge from purchase to funded (or failed) ──
const PHASE_ORDER = { p1: 0, p2: 1, funded: 2 };
export const runsOf = (accounts, ledger) => {
  // an account counts once it's real: it has a size, or money recorded against it
  const props = accounts.filter(a => a.kind === "prop" && (a.size > 0 || ledger.some(e => e.account === a.id)));
  const by = new Map();
  for (const a of props) { const k = a.run || a.id; if (!by.has(k)) by.set(k, []); by.get(k).push(a); }
  const runs = [...by.entries()].map(([id, list]) => {
    list.sort((a, b) => (PHASE_ORDER[a.phase] ?? 9) - (PHASE_ORDER[b.phase] ?? 9) || cmp(a.start || "", b.start || ""));
    const ids = new Set(list.map(a => a.id));
    const mine = ledger.filter(e => ids.has(e.account));
    const fees = mine.filter(e => e.type === "fee").reduce((s, e) => s + e.amount, 0);
    const payouts = mine.filter(e => e.type === "payout").reduce((s, e) => s + e.amount, 0);
    const payoutsUsd = mine.filter(e => e.type === "payout" && !e.received).reduce((s, e) => s + e.usd, 0);
    const last = list[list.length - 1];
    const failed = list.some(a => a.status === "failed");
    const funded = list.some(a => a.phase === "funded");
    const status = failed ? "failed" : funded ? "funded" : last.status === "passed" ? "passed" : "active";
    return { id, accounts: list, last, firm: last.firm, program: programOf(last), size: last.size, start: list.map(a => a.start).filter(Boolean).sort(cmp)[0] || "", fees, payouts, payoutsUsd, net: payouts - fees, status, funded, failed };
  }).sort((a, b) => cmp(b.start, a.start));
  const finished = runs.filter(x => x.funded || x.failed);
  const fundedN = runs.filter(x => x.funded).length;
  return {
    runs, fees: runs.reduce((s, x) => s + x.fees, 0), payouts: runs.reduce((s, x) => s + x.payouts, 0),
    passRate: finished.length ? fundedN / finished.length * 100 : null, funded: fundedN, finished: finished.length,
    costPerFunded: fundedN ? runs.reduce((s, x) => s + x.fees, 0) / fundedN : null,
  };
};
export const STATUSES = [["active", "Active"], ["passed", "Passed"], ["failed", "Failed"]];
