import { useState, useEffect, useMemo, useRef, useId, useSyncExternalStore } from "react";
import { AreaChart, Area, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine } from "recharts";

// ════════════════ TOKENS (mirror src/index.css) ════════════════
const C = {
  bg: "#0b0b0d", surface: "#131316", surface2: "#1a1a1e", surface3: "#222227",
  border: "#26262c", borderH: "#34343c",
  text: "#f4f4f5", textM: "#b5b5bd", textD: "#8b8b95",
  accent: "#e2b47f", accentInk: "#1b1205",
  green: "#3ecf8e", red: "#f47272", amber: "#f5b544", blue: "#8ab4f8",
};
const F_MONO = "'Geist Mono', 'SF Mono', ui-monospace, Menlo, monospace";

const DEFAULT_SETTINGS = {
  totalCapital: 12000000,      // personal capital (Kite + Offline), ₹
  inrCapital: 12000000,        // kept in sync with totalCapital for older backups
  usdCapital: 0,
  defaultRiskPct: 1,           // default risk per trade %
  maxRiskPct: 2.5,             // max risk per trade %
  stopPresets: [0.25, 0.5, 1], // one-tap stop % presets in trade review
  missedSetups: 0,             // over-caution: setups missed from hesitation
  propSizes: { FundingPips: 0, FundedNext: 0 }, // prop account sizes in $
  weeklyCeilingPct: 0,         // weekly loss ceiling % (Kite + Offline); 0 = off
  dailyDDLimit: 3,
  monthlyDDLimit: 10,
  reviewShownDate: null,
};

const MARKETS_INR = ["MCX Gold", "MCX Gold Mini", "MCX Silver", "MCX Silver Mini", "MCX Crude Oil", "MCX Natural Gas", "MCX Copper", "MCX Aluminium", "Nifty 50", "BankNifty", "Stock Futures", "Stocks"];
const OPTIONS_NSE = ["Nifty Options", "BankNifty Options", "Stock Options"];
const OPTIONS_MCX = ["MCX Gold Options", "MCX Silver Options", "MCX Crude Options"];
const OPTIONS_MULTIPLIERS = {
  "Nifty Options": 65, "BankNifty Options": 30, "Stock Options": 0,
  "MCX Gold Options": 10,   // 100g lot, price per 10g
  "MCX Silver Options": 5,  // 5kg lot, price per kg
  "MCX Crude Options": 100, // 100 barrels
};
const MARKETS_USD = ["BTC/USD", "ETH/USD", "XAU/USD (Gold)", "XAG/USD (Silver)", "Oil (WTI/USOIL)", "Natural Gas", "EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD", "NZD/USD", "USD/CHF", "USD/CAD", "GBP/JPY", "EUR/JPY", "EUR/GBP", "Custom"];
// USD contract sizes: risk = |entry − stop| × contract × lots
const USD_MULTIPLIERS = {
  "XAU/USD (Gold)": 100, "XAG/USD (Silver)": 5000, "Oil (WTI/USOIL)": 1000, "Natural Gas": 10000,
  "EUR/USD": 100000, "GBP/USD": 100000, "AUD/USD": 100000, "NZD/USD": 100000, "USD/CHF": 100000, "USD/CAD": 100000,
  "USD/JPY": 100000, "GBP/JPY": 100000, "EUR/JPY": 100000, "EUR/GBP": 100000,
  "BTC/USD": 1, "ETH/USD": 1, "Custom": 1,
};
const CONTRACT_MULTIPLIERS = {
  "MCX Gold": 100, "MCX Gold Mini": 10,        // quote per 10g
  "MCX Silver": 30, "MCX Silver Mini": 5,      // quote per kg
  "MCX Crude Oil": 100, "MCX Natural Gas": 1250, "MCX Copper": 2500, "MCX Aluminium": 5000,
  "Nifty 50": 65, "BankNifty": 30,             // SEBI revised Jan 2026
  "Stocks": 1, "Stock Futures": 0,             // stock futures: enter lot size
};
const WHOLE_LOT_MARKETS = ["MCX Gold", "MCX Gold Mini", "MCX Silver", "MCX Silver Mini", "MCX Crude Oil", "MCX Natural Gas", "MCX Copper", "MCX Aluminium", "Nifty 50", "BankNifty", "Stock Futures"];

const SETUP_TAGS = ["NSS", "Sham", "Gene", "Other"];
const MISTAKE_TAGS = [
  "Hesitated, entered late or chased", "Entered before setup confirmed (FOMO)", "Re-entered in tilt after a stop",
  "Increased size after a loss", "Risked more than my default", "Moved stop wider / no stop",
  "Moved stop to breakeven too early", "Booked profit too early (fear)", "Added to a losing position",
  "Traded outside my trading windows",
];
const MOODS = [["Calm", "green"], ["Hesitant", "amber"], ["Tilt", "red"], ["Fear-exit", "accent"]];
// Review-only questions (asked in Trades, never on the quick-add form)
const REVIEW_FIELDS = [
  { key: "riskFollowed", label: "Followed system risk?", options: [["Yes", "green"], ["Took more", "red"], ["Took less", "amber"]] },
  { key: "exitType", label: "Exit reason", options: [["Target", "green"], ["Stop", "red"], ["Trailed", "green"], ["Stopped at BE", "textM"], ["Closed early (fear)", "amber"], ["Closed early (plan changed)", "textM"]] },
  { key: "entryTiming", label: "Entry timing", options: [["On plan", "green"], ["Early", "amber"], ["Late", "amber"]] },
  { key: "takeAgain", label: "Would I take it again?", options: [["Yes", "green"], ["No", "red"]] },
];
const JOURNAL_QUESTIONS = [
  { key: "whyEntered", label: "Why did you enter?", placeholder: "Setup, trigger, bias…" },
  { key: "whatWentWrong", label: "What went wrong or right?", placeholder: "Execution, timing, size…" },
  { key: "whatLearned", label: "Key lesson", placeholder: "What would you do differently?" },
];
const GRADE_COLORS = { A: C.green, B: C.amber, C: C.red };

// ════════════════ STORAGE ════════════════
const store = {
  get(key, fallback) {
    let v;
    try { v = localStorage.getItem(key); } catch { return fallback; }
    if (v == null) return fallback;
    try { return JSON.parse(v); } catch { return v; } // a few old keys were saved as plain strings
  },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ } },
};

// ════════════════ DATES (local time — IST, never UTC) ════════════════
const pad2 = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const today = () => ymd(new Date());
const parseDay = (s) => new Date(s + "T00:00:00");
const addDays = (s, k) => { const d = parseDay(s); d.setDate(d.getDate() + k); return ymd(d); };
const weekStart = (s = today()) => { const d = parseDay(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d); }; // Monday
const monthStart = () => today().slice(0, 7) + "-01";
const shiftMonth = (ym, k) => { const [y, m] = ym.split("-").map(Number); const d = new Date(y, m - 1 + k, 1); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; };
const fmtDay = (s, opts = { day: "numeric", month: "short" }) => s ? parseDay(s).toLocaleDateString("en-GB", opts) : "—";
const daysBetween = (a, b) => Math.round((parseDay(b) - parseDay(a)) / 864e5);

// ════════════════ MONEY ════════════════
const USD_INR = 100; // prop P&L converts at a fixed ₹100 per $
// Compact Indian amounts (₹10.49L, ₹1.28Cr, ₹37.2K). Digits are cut, not rounded up, so a number
// never reads higher than it is: ₹11,99,819 shows as ₹11.99L, the same as Kite.
const cut = (x, d) => { const f = 10 ** d; return (Math.floor(x * f + 1e-6) / f).toFixed(d); };
const fmtAbs = (a, cur) => {
  if (a >= 1e7) return cur + cut(a / 1e7, 2) + "Cr";
  if (a >= 1e5) return cur + cut(a / 1e5, 2) + "L";
  if (a >= 1e3) return cur + cut(a / 1e3, 1) + "K";
  return cur + (cur === "$" && a < 100 ? a.toFixed(2).replace(/\.00$/, "") : Math.round(a).toString());
};
// Prices on screen. Rupee prices: whole numbers from 100 up (13,094.88 → 13,095), smaller ones such as option
// premiums keep 2 decimals. USD/prop prices keep their precision, since a forex quote lives in its 4th–5th decimal (1.08345).
const px = (p, usd = false) => {
  const n = +p;
  if (p === "" || p == null || isNaN(n)) return "—";
  if (usd) return n.toLocaleString("en-US", { maximumFractionDigits: 5 });
  return Math.abs(n) >= 100 ? Math.round(n).toLocaleString("en-IN") : String(Math.round(n * 100) / 100);
};
const fmt = (n, cur = "₹") => (n == null || isNaN(n)) ? "—" : (n < 0 ? "−" : "") + fmtAbs(Math.abs(n), cur);
/**
 * Format an amount for the current display mode.
 *  disp: { mode: "numbers" | "R" | "pct" | "hidden", cap (₹), avgRisk (₹) }
 *  o.cur  "₹" | "$"   — $ amounts convert at USD_INR for % and R
 *  o.full  show every digit (₹1,23,456) instead of ₹1.23L — not used on screen any more
 *  o.signed  prefix + on gains
 */
const amt = (n, disp, o = {}) => {
  const { cur = "₹", full = false, signed = false, cap } = o;
  const mode = disp?.mode || "numbers";
  if (mode === "hidden") return "•••";
  if (n == null || isNaN(n)) return "—";
  const inr = n * (cur === "$" ? USD_INR : 1);
  const base = cap ?? disp?.cap;
  let s;
  if (mode === "pct" && base > 0) { const p = Math.abs(inr / base * 100); s = (p < 10 ? p.toFixed(2) : p.toFixed(1)) + "%"; }
  else if (mode === "R" && disp?.avgRisk > 0) s = Math.abs(inr / disp.avgRisk).toFixed(2) + "R";
  else s = full ? `${cur}${Math.round(Math.abs(n)).toLocaleString("en-IN")}` : fmtAbs(Math.abs(n), cur);
  const neg = n < 0 && Math.abs(n) >= 0.5;
  return (neg ? "−" : signed && n >= 0.5 ? "+" : "") + s;
};
// Compact axis labels: ₹12L, ₹1.5L, ₹20K
const axisAmt = (v, disp) => {
  if (disp?.mode !== "numbers") return amt(v, disp);
  const a = Math.abs(v), sign = v < 0 ? "−" : "";
  const trim = (x) => String(+x.toFixed(x >= 10 ? 0 : 1));
  if (a >= 1e7) return `${sign}₹${trim(a / 1e7)}Cr`;
  if (a >= 1e5) return `${sign}₹${trim(a / 1e5)}L`;
  if (a >= 1e3) return `${sign}₹${trim(a / 1e3)}K`;
  return `${sign}₹${Math.round(a)}`;
};
const tone = (n) => n > 0 ? C.green : n < 0 ? C.red : C.textM;
const pct = (n, d = 0) => (n == null || isNaN(n)) ? "—" : `${n.toFixed(d)}%`;

// ════════════════ ACCOUNTS & CURRENCY ════════════════
// Kite & Offline are INR accounts; prop firms report in USD, converted at a fixed ₹100.
const PLATFORMS = ["Kite", "Offline", "FundingPips", "FundedNext"];
const PROP_PLATFORMS = ["FundingPips", "FundedNext"];
const USD_PLATFORMS = ["FundingPips", "FundedNext", "Exness"]; // Exness kept only for legacy trades
const isUsd = (t) => USD_PLATFORMS.includes(t.platform);
const platformOf = (t) => PLATFORMS.includes(t.platform) || isUsd(t) ? t.platform : "Kite"; // legacy "AB" → Kite
const fxOf = (t) => isUsd(t) ? USD_INR : 1;
const curOf = (t) => isUsd(t) ? "$" : "₹";
const chargesInr = (t) => isUsd(t) ? 0 : (calcCharges(t)?.totalInr || 0);
const grossInr = (t) => (calcMetrics(t).pnl || 0) * fxOf(t);
const netInr = (t) => grossInr(t) - chargesInr(t);
const personalCapital = (s) => +s.totalCapital || +s.inrCapital || 0;
const propCapitalInr = (s, p) => (+((s.propSizes || {})[p]) || 0) * USD_INR;
const capitalFor = (s, acct) => PROP_PLATFORMS.includes(acct) ? propCapitalInr(s, acct) : personalCapital(s);
const riskInrOf = (t) => {
  const entry = +t.entry, sl = +t.stopLoss, qty = +t.qty;
  const mult = +t.multiplier || CONTRACT_MULTIPLIERS[t.market] || 1;
  if (!entry || !sl || !qty) return null;
  return Math.abs(entry - sl) * qty * mult * fxOf(t);
};
const riskPctOf = (t, s) => { const r = riskInrOf(t); const cap = capitalFor(s, platformOf(t)); return r != null && cap > 0 ? r / cap * 100 : null; };
const rMultipleOf = (t) => {
  const sd = Math.abs(+t.entry - +(t.stopLoss || 0));
  if (!(+t.stopLoss > 0) || !(sd > 0) || !t.exitPrice) return null;
  return (t.direction === "Short" ? +t.entry - +t.exitPrice : +t.exitPrice - +t.entry) / sd;
};
const nameOf = (t) => t.stockName || t.market || "Trade";
const closedDate = (t) => t.exitDate || t.date || "";
const isClosed = (t) => t.status === "Closed" && !t.isPaper;

// Scaling discipline flags from a trade's own entry/exit ladders
const scalingFlagsOf = (t) => {
  const flags = [];
  const eLegs = t.entryLegs || [];
  const xLegs = t.exitLegs || [];
  const isLong = (t.direction || "Long") === "Long";
  if (eLegs.length > 1) {
    for (let i = 1; i < eLegs.length; i++) {
      const better = isLong ? eLegs[i].price > eLegs[i - 1].price : eLegs[i].price < eLegs[i - 1].price;
      if (!better) { flags.push("Added in loss"); break; }
    }
    for (let i = 1; i < eLegs.length; i++) {
      if (eLegs[i].qty >= eLegs[i - 1].qty) { flags.push("Size not decreasing"); break; }
    }
    if (!t.pyramidTrailed) flags.push("Stop not trailed after add");
  }
  // Scale-out: flag only if the WHOLE runner was closed in one go below the first partial R
  if (xLegs.length === 1 && t.stopLoss && +t.stopLoss > 0 && t.exitPrice && t.entry) {
    const stopDist = Math.abs(+t.entry - +t.stopLoss);
    if (stopDist > 0) {
      const achievedR = isLong ? (+t.exitPrice - +t.entry) / stopDist : (+t.entry - +t.exitPrice) / stopDist;
      const minR = +t.firstPartialR || 1;
      if (achievedR > 0 && achievedR < minR) flags.push(`Whole runner closed < ${minR}R`);
    }
  }
  return flags;
};
const activeFlagsOf = (t) => {
  const dis = t.dismissedFlags || [];
  let base = (t.behaviourFlags || []).filter(f => !dis.includes(f));
  if (t.reentryVerdict === "genuine") base = base.filter(f => !f.startsWith("Tilt re-entry"));
  const scaling = scalingFlagsOf(t).filter(f => !dis.includes(f));
  return [...base, ...scaling];
};
const flagLabel = (f) => f.split(" (")[0].trim();

const calcMetrics = (t) => {
  const entry = +t.entry, sl = +t.stopLoss, target = +t.target, qty = +t.qty;
  const mult = +t.multiplier || CONTRACT_MULTIPLIERS[t.market] || 1;
  const isLong = t.direction === "Long";
  let pnl = t.pnl;
  // Trust stored P&L (Kite is authoritative). Recompute only when none exists.
  if ((pnl === undefined || pnl === null || pnl === "") && t.status === "Closed" && t.exitPrice && entry) {
    pnl = (isLong ? +t.exitPrice - entry : entry - +t.exitPrice) * qty * mult;
  }
  if (!entry || !sl || !qty || Math.abs(entry - sl) < 0.0001) return { rr: 0, riskAmt: 0, posVal: entry * qty * mult, pnl, mult, stopDist: 0, slAtBE: false };
  const stopDist = Math.abs(entry - sl);
  const targetDist = target ? Math.abs(target - entry) : 0;
  const rr = stopDist > 0 ? Math.round(targetDist / stopDist * 100) / 100 : 0;
  const slAtBE = t.currentSL ? (isLong ? +t.currentSL >= entry - 0.01 : +t.currentSL <= entry + 0.01) : false;
  const isOptionBuyer = !!t.isOption && !t.isWriter;
  const isSpread = !!(t.optionStrategy && t.optionStrategy !== "naked");
  const riskAmt = slAtBE ? 0 : isOptionBuyer
    ? (+t.optionRiskAmt > 0 ? +t.optionRiskAmt : isSpread ? stopDist * 0.30 * qty * mult : entry * qty * mult)
    : stopDist * qty * mult;
  return { rr, riskAmt, posVal: entry * qty * mult, pnl, stopDist, mult, slAtBE };
};

// Zerodha rate card (zerodha.com/charges). STT on F&O changed on 1 Oct 2024 and again on 1 Apr 2026
// (Budget 2026: futures 0.02% → 0.05%, options 0.1% → 0.15%), so the rate follows the date of each side.
const FO_RATES = [
  { from: "2026-04-01", futStt: 0.0005, optStt: 0.0015, futEx: 0.0000183, optEx: 0.0003553 },
  { from: "2024-10-01", futStt: 0.0002, optStt: 0.001, futEx: 0.0000173, optEx: 0.0003503 },
  { from: "", futStt: 0.000125, optStt: 0.000625, futEx: 0.000019, optEx: 0.0005 },
];
const foRatesOn = (d) => FO_RATES.find(r => (d || today()) >= r.from);
const segOf = (t) => {
  const m = t.market || "";
  if (t.isOption) return 'OPT';
  if (t.segment === 'COM' || /MCX|CRUDE|SILVER|GOLD|NATURALGAS|COPPER/.test(m)) return 'COM';
  if (t.segment === 'FO' || /FUT$/i.test(m) || /Nifty|BankNifty|Futures/.test(m)) return 'EQ_FUT';
  return t.segment || 'EQ_INTRADAY';
};
const calcCharges = (t) => {
  const qty = +t.qty || 0;
  const entry = +t.entry || 0;
  const exit_ = +t.exitPrice || 0;
  const mult = +t.multiplier || 1;
  const seg = segOf(t);
  const short = t.direction === "Short";
  // Charges follow the side, not the order: a short's entry is the sell.
  const entryVal = entry * qty * mult, exitVal = exit_ * qty * mult;
  const buyVal = short ? exitVal : entryVal, sellVal = short ? entryVal : exitVal;
  const buyDate = short ? (t.exitDate || t.date) : t.date, sellDate = short ? t.date : (t.exitDate || t.date);
  const turnover = buyVal + sellVal;
  // Brokerage is per executed order. Kite trades keep one leg per order; manual trades count one order a side.
  const legs = [...(t.entryLegs || []), ...(t.exitLegs || [])];
  const orders = legs.length ? legs.map(l => (+l.qty || 0) * (+l.price || 0) * mult) : [entryVal, exitVal].filter(v => v > 0);
  const perOrder = (cap) => orders.reduce((s, v) => s + Math.min(v * 0.0003, cap), 0);
  let brokerage, stt, exchange, stampRate;

  if (seg === 'EQ_DELIVERY') {
    brokerage = 0; stt = turnover * 0.001; exchange = turnover * 0.0000297; stampRate = 0.00015;
  } else if (seg === 'EQ_INTRADAY') {
    brokerage = perOrder(20); stt = sellVal * 0.00025; exchange = turnover * 0.0000297; stampRate = 0.00003;
  } else if (seg === 'EQ_FUT') {
    const rb = foRatesOn(buyDate), rs = foRatesOn(sellDate);
    brokerage = perOrder(20); stt = sellVal * rs.futStt; exchange = buyVal * rb.futEx + sellVal * rs.futEx; stampRate = 0.00002;
  } else if (seg === 'COM') {
    // MCX: CTT 0.01% on sell (non-agri), exchange ~0.0021% (varies by commodity)
    brokerage = perOrder(20); stt = sellVal * 0.0001; exchange = turnover * 0.000021; stampRate = 0.00002;
  } else { // OPT: flat ₹20 an order, STT on sell premium
    const rb = foRatesOn(buyDate), rs = foRatesOn(sellDate);
    brokerage = orders.length * 20; stt = sellVal * rs.optStt; exchange = buyVal * rb.optEx + sellVal * rs.optEx; stampRate = 0.00003;
  }
  const sebi = turnover * 0.000001;
  const gst = (brokerage + exchange + sebi) * 0.18;
  const stamp = buyVal * stampRate;
  const total = brokerage + stt + exchange + sebi + gst + stamp;
  return { brokerage, stt, exchange, sebi, gst, stamp, totalInr: total };
};


// ════════════════ UI KIT ════════════════
const cx = (...a) => a.filter(Boolean).join(" ");
const ICONS = {
  plus: <path d="M12 5v14M5 12h14" />,
  x: <path d="M18 6 6 18M6 6l12 12" />,
  chevL: <path d="m15 18-6-6 6-6" />,
  chevR: <path d="m9 18 6-6-6-6" />,
  chevD: <path d="m6 9 6 6 6-6" />,
  grid: <><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>,
  list: <path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  calc: <><rect x="4" y="2" width="16" height="20" rx="2.5" /><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h.01M16 19h.01" /></>,
  upload: <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />,
  download: <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />,
  sliders: <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />,
  calendar: <><rect x="3" y="4" width="18" height="18" rx="2.5" /><path d="M16 2v4M8 2v4M3 10h18" /></>,
  review: <><rect x="8" y="2" width="8" height="4" rx="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /><path d="m9 14 2 2 4-4" /></>,
  eyeOff: <path d="M9.9 4.2A10 10 0 0 1 12 4c6.5 0 10 8 10 8a17 17 0 0 1-2.2 3.2M6.6 6.6C3.6 8.6 2 12 2 12s3.5 8 10 8a9.7 9.7 0 0 0 5.4-1.6M14.1 14.1A3 3 0 1 1 9.9 9.9M2 2l20 20" />,
  trash: <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6" />,
  check: <path d="M20 6 9 17l-5-5" />,
  alert: <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01" />,
  shield: <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></>,
  file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h5" /></>,
  refresh: <><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></>,
  info: <><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></>,
  layers: <><path d="m12 2 10 5-10 5L2 7z" /><path d="m2 17 10 5 10-5M2 12l10 5 10-5" /></>,
  undo: <><path d="M3 7v6h6" /><path d="M21 17a9 9 0 0 0-15-6.7L3 13" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></>,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  zap: <path d="M13 2 3 14h9l-1 8 10-12h-9z" />,
  link: <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />,
  cloud: <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />,
  cloudOff: <><path d="M2 2l20 20" /><path d="M5.8 5.8A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.3-.2M21.5 15.5A4.5 4.5 0 0 0 17.5 10h-1.8A7 7 0 0 0 10 5.1" /></>,
};
// NSF² mark: an "N" drawn as two candles joined by a rising stroke, with the "squared" dot
const Logo = ({ size = 32 }) => (
  <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" focusable="false" style={{ display: "block", flexShrink: 0 }}>
    <defs><linearGradient id="nsfGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f3d2a2" /><stop offset="1" stopColor="#b98552" /></linearGradient></defs>
    <rect x="8" y="8" width="496" height="496" rx="116" fill="#141417" stroke="#2c2c33" strokeWidth="8" />
    <rect x="128" y="150" width="60" height="222" rx="16" fill="url(#nsfGold)" />
    <rect x="300" y="150" width="60" height="222" rx="16" fill="url(#nsfGold)" />
    <path d="M150 162 L198 150 L360 360 L312 372 Z" fill="url(#nsfGold)" />
    <rect x="384" y="104" width="44" height="44" rx="12" fill="#e2b47f" />
  </svg>
);
const Icon = ({ name, size = 18, strokeWidth = 1.8, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" style={style}>{ICONS[name]}</svg>
);

const Btn = ({ variant = "default", size = "md", icon, block, className, children, type = "button", ...rest }) => (
  <button type={type} className={cx("nsf-btn", `v-${variant}`, `s-${size}`, block && "block", className)} {...rest}>
    {icon && <Icon name={icon} size={size === "sm" ? 15 : 17} />}{children}
  </button>
);
const IconBtn = ({ icon, label, className, size = 20, ...rest }) => (
  <button type="button" className={cx("nsf-icon-btn", className)} aria-label={label} title={label} {...rest}><Icon name={icon} size={size} /></button>
);
const Chip = ({ on, color, children, className, ...rest }) => (
  <button type="button" className={cx("nsf-chip", className)} aria-pressed={!!on} style={color ? { "--c": color } : undefined} {...rest}>{children}</button>
);
const Segmented = ({ options, value, onChange, label, variant, className }) => (
  <div className={cx("nsf-seg", variant, className)} role="group" aria-label={label}>
    {options.map(([v, l]) => <button type="button" key={v} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}
  </div>
);
const Badge = ({ color = C.textM, children, title }) => <span className="badge" style={{ "--c": color }} title={title}>{children}</span>;

const Card = ({ title, sub, aside, toneColor, className, style, children, id }) => {
  const auto = useId();
  const hid = id || auto;
  return (
    <section className={cx("nsf-card", toneColor && "tone", className)} style={{ ...(toneColor ? { "--tone": toneColor } : {}), ...style }} aria-labelledby={title ? hid : undefined}>
      {(title || aside) && (
        <div className="nsf-card-head">
          <div style={{ minWidth: 0 }}>{title && <h2 id={hid} className="nsf-card-title">{title}</h2>}{sub && <p className="nsf-card-sub">{sub}</p>}</div>
          {aside}
        </div>
      )}
      {children}
    </section>
  );
};
const Stat = ({ label, value, sub, color, size = "md", className }) => (
  <div className={cx("nsf-stat", `s-${size}`, className)}>
    <div className="nsf-stat-label">{label}</div>
    <div className="nsf-stat-value tnum" style={color ? { color } : undefined}>{value}</div>
    {sub && <div className="nsf-stat-sub">{sub}</div>}
  </div>
);
const Meter = ({ value, color = C.accent, label }) => (
  <div className="meter" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.max(0, Math.min(100, value)))}>
    <span style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />
  </div>
);
const Alert = ({ color = C.amber, icon = "alert", children, role, style }) => (
  <div className="alert" style={{ "--c": color, ...style }} role={role}><Icon name={icon} size={17} /><div style={{ minWidth: 0 }}>{children}</div></div>
);
const Empty = ({ icon = "file", title, children, action }) => (
  <div style={{ textAlign: "center", padding: "40px 16px", color: C.textM }}>
    <div style={{ width: 48, height: 48, margin: "0 auto 14px", borderRadius: 14, display: "grid", placeItems: "center", background: C.surface2, color: C.textD }}><Icon name={icon} size={22} /></div>
    <div style={{ fontSize: 15, fontWeight: 600, color: C.text, marginBottom: 4 }}>{title}</div>
    {children && <div style={{ fontSize: 13, lineHeight: 1.55, maxWidth: 380, margin: "0 auto" }}>{children}</div>}
    {action && <div style={{ marginTop: 18, display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>{action}</div>}
  </div>
);

// Form controls — every control gets a real <label>
const FieldWrap = ({ id, label, hint, children, className, style }) => (
  <div className={cx("nsf-field", className)} style={style}>
    {label && <label htmlFor={id} className="nsf-label">{label}</label>}
    {children}
    {hint && <div className="nsf-hint" id={id + "-hint"}>{hint}</div>}
  </div>
);
const Input = ({ label, hint, className, wrapClass, wrapStyle, value, type = "text", ...rest }) => {
  const id = useId();
  const el = (
    <input id={id} type={type} inputMode={type === "number" ? "decimal" : undefined} className={cx("nsf-input", type === "text" && "text", className)}
      value={value ?? ""} aria-describedby={hint ? id + "-hint" : undefined} {...rest} />
  );
  return label ? <FieldWrap id={id} label={label} hint={hint} className={wrapClass} style={wrapStyle}>{el}</FieldWrap> : el;
};
const Select = ({ label, hint, options, className, wrapClass, ...rest }) => {
  const id = useId();
  const el = (
    <select id={id} className={cx("nsf-select", className)} {...rest}>
      {(options || []).map(o => typeof o === "string" ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
  return label ? <FieldWrap id={id} label={label} hint={hint} className={wrapClass}>{el}</FieldWrap> : el;
};
const Textarea = ({ label, hint, className, value, ...rest }) => {
  const id = useId();
  return <FieldWrap id={id} label={label} hint={hint}><textarea id={id} className={cx("nsf-textarea", className)} value={value ?? ""} {...rest} /></FieldWrap>;
};
// A labelled group of buttons (chips, segmented…)
const Group = ({ label, hint, children, className, style }) => {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className={cx("nsf-field", className)} style={style}>
      <div id={id} className="nsf-label">{label}</div>
      {children}
      {hint && <div className="nsf-hint">{hint}</div>}
    </div>
  );
};

// Accessible dialog: focus moves in, Tab stays in, Esc closes, focus returns, page doesn't scroll behind.
function Modal({ title, eyebrow, onClose, children, footer, width = 560 }) {
  const id = useId();
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => {
    const prev = document.activeElement;
    const el = ref.current;
    el?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); closeRef.current?.(); return; }
      if (e.key !== "Tab" || !el) return;
      const f = [...el.querySelectorAll("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")].filter(n => !n.disabled && n.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    const ov = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ov; prev?.focus?.(); };
  }, []);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className="dialog" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} style={{ maxWidth: width }}>
        <div className="dialog-head">
          <div>{eyebrow && <div className="dialog-eyebrow">{eyebrow}</div>}<h2 id={id} className="dialog-title">{title}</h2></div>
          <IconBtn icon="x" label="Close" onClick={onClose} />
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>
  );
}

// Responsive breakpoint without resize listeners in every component
const MQ = "(max-width: 899px)";
const subscribeMQ = (cb) => { const m = window.matchMedia(MQ); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };
const useIsMobile = () => useSyncExternalStore(subscribeMQ, () => window.matchMedia(MQ).matches, () => false);
const usePersisted = (key, initial) => {
  const [v, setV] = useState(() => store.get(key, initial));
  useEffect(() => { store.set(key, v); }, [key, v]);
  return [v, setV];
};


// ════════════════ CLOUD SYNC ════════════════
// Talks to /api/data (Vercel function → private Blob store). Every device keeps a full local copy;
// the cloud copy has a version id so two devices can't silently overwrite each other.
const cloudCall = async (method, passcode, body, path = "/api/data") => {
  try {
    const r = await fetch(path, { method, cache: "no-store", headers: { "content-type": "application/json", "x-nsf-passcode": passcode }, body: body ? JSON.stringify(body) : undefined });
    let j = {};
    try { j = await r.json(); } catch { /* not JSON (e.g. local preview without the API) */ }
    return { ...j, status: r.status };
  } catch { return { status: 0, error: "No internet connection" }; }
};
const cloudError = (res) => res.status === 0 ? "No internet connection" : res.status === 401 ? "Wrong passcode" : res.status === 404 ? "Cloud sync isn't deployed yet" : res.error || `Cloud error (${res.status})`;
const deviceName = () => /iPhone|iPad|Android|Mobi/i.test(navigator.userAgent) ? "Phone" : "Computer";
const fmtClock = (ms) => ms ? new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "";
// Vercel Blob's free plan allows 2,000 writes a month and locks storage for 30 days past that, so the app only
// uploads when your data really changed, waits for a pause in editing, and re-checks the cloud at most twice a minute.
const PUSH_DEBOUNCE_MS = 3000;
const PULL_MIN_GAP_MS = 30_000;
const syncCore = (d) => JSON.stringify([d.trades, d.fills, d.ignored, d.settings, d.reviews]);
const SYNC_LABELS = { off: "Cloud sync off", idle: "Cloud sync on", syncing: "Syncing…", ok: "Synced", error: "Sync failed — will retry", auth: "Passcode rejected", conflict: "Sync conflict" };
const syncColor = (st) => ({ ok: C.green, syncing: C.textM, error: C.amber, auth: C.red, conflict: C.red })[st] || C.textD;

// ════════════════ APP ════════════════
const ENGINE_VERSION = 3; // bump when the Kite position builder changes, to rebuild stored positions once
const PAGES = {
  dashboard: { label: "Dashboard", icon: "grid" },
  trades: { label: "Trades", icon: "list" },
  calculator: { label: "Calculator", icon: "calc" },
  import: { label: "Import", icon: "upload" },
};
const DISPLAY_MODES = [["numbers", "₹"], ["R", "R"], ["pct", "%"], ["hidden", "Hide"]];
const DISPLAY_NAMES = { numbers: "Rupees", R: "R multiples", pct: "% of capital", hidden: "Hidden" };

const rebuildKite = (trades, fills, ignored, settings) => {
  const skip = new Set(ignored);
  const base = trades.filter(t => !(t.source === "kite_import" && !t.fillKeys)); // old-importer trades are replaced
  return reflagAll(mergeKitePositions(base, buildKitePositions(fills.filter(f => f.source === "kite" && !skip.has(f.key)))), settings);
};

// Kite's tradebook CSV names F&O fills NSE/BSE + segment FO; the Kite API names the same fills NFO/BFO.
// Both now become NFO/BFO, so a fill that arrives both ways (daily sync, then a CSV upload) is counted once.
// Older data is renamed in place (and any fill already counted twice is dropped) whenever it's loaded.
const KITE_FO_EXCH = { NSE: "NFO", BSE: "BFO" };
const kiteExchange = (exchange, segment, sym) => {
  const e = String(exchange || "").toUpperCase();
  if (!KITE_FO_EXCH[e]) return e;
  const fo = segment ? /^(FO|NFO|BFO)$/i.test(segment) : /(FUT|\d(CE|PE))$/i.test(sym || "");
  return fo ? KITE_FO_EXCH[e] : e;
};
const normalizeKiteData = (data, settings) => {
  const fills = Array.isArray(data.fills) ? data.fills : [], ignored = Array.isArray(data.ignored) ? data.ignored : [];
  const trades = Array.isArray(data.trades) ? data.trades : [];
  const ren = {}, seen = new Map();
  let touched = false;
  for (const f of fills) {
    let g = f;
    if (f && f.source === "kite") {
      const ex = kiteExchange(f.exchange, f.segment, f.sym);
      if (ex !== String(f.exchange || "").toUpperCase()) {
        const key = /^kite:[^:]*:/.test(f.key) ? f.key.replace(/^kite:[^:]*:/, `kite:${ex}:`) : f.key;
        if (key !== f.key) ren[f.key] = key;
        g = { ...f, key, exchange: ex }; touched = true;
      }
    }
    if (g && !seen.has(g.key)) seen.set(g.key, g); else touched = true;
  }
  if (!touched) return { trades, fills, ignored };
  const rk = (k) => ren[k] || k;
  const nFills = [...seen.values()], nIgnored = [...new Set(ignored.map(rk))];
  const renamed = trades.map(t => t.fillKeys ? { ...t, fillKeys: [...new Set(t.fillKeys.map(rk))], tradeId: rk(t.tradeId) } : t);
  return { fills: nFills, ignored: nIgnored, trades: rebuildKite(renamed, nFills, nIgnored, settings) };
};

const loadInitial = () => {
  const settings = { ...DEFAULT_SETTINGS, ...store.get("nsf_settings", {}) };
  let fills = store.get("nsf_fills", []);
  let ignored = store.get("nsf_ignored", []);
  let trades = store.get("nsf_trades", []);
  if (!Array.isArray(trades)) trades = [];
  if (store.get("nsf_engine", 1) < ENGINE_VERSION && fills.some(f => f.source === "kite")) trades = rebuildKite(trades, fills, ignored, settings);
  ({ trades, fills, ignored } = normalizeKiteData({ trades, fills, ignored }, settings));
  const reviews = store.get("nsf_reviews", {});
  // Gentle review nudges: 1st of the month → monthly; Sunday → weekly (each once)
  let modal = null;
  const d = new Date();
  const lastMonth = shiftMonth(today().slice(0, 7), -1);
  if (d.getDate() === 1 && !reviews[lastMonth] && settings.reviewShownDate !== today()) modal = "monthly";
  else if (d.getDay() === 0 && !reviews["week_" + weekStart()] && store.get("nsf_weekly_snooze", "") !== today()) modal = "weekly";
  const h = store.get("nsf_hide", "numbers");
  const hideMode = h === true ? "hidden" : DISPLAY_MODES.some(([m]) => m === h) ? h : "numbers";
  return { settings, fills, ignored, trades, reviews, modal, hideMode };
};

export default function App() {
  const [init] = useState(loadInitial);
  const isMobile = useIsMobile();
  const [page, setPage] = usePersisted("nsf_page", "dashboard");
  const [settings, setSettings] = useState(init.settings);
  const [fills, setFills] = useState(init.fills);
  const [ignored, setIgnored] = useState(init.ignored);
  const [trades, setTrades] = useState(init.trades);
  const [reviews, setReviews] = useState(init.reviews);
  const [hideMode, setHideMode] = useState(init.hideMode);
  const [account, setAccount] = usePersisted("nsf_account", "All");
  const [modal, setModal] = useState(init.modal); // null | "settings" | "weekly" | "monthly"
  const [quickAdd, setQuickAdd] = useState(() => window.location.hash === "#add" ? { prefill: null } : null);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const [kiteLive, setKiteLive] = usePersisted("nsf_kite_live", null); // { syncedAt, positions, missing } — last Kite snapshot
  const [kiteBusy, setKiteBusy] = useState(false);
  const [kiteNeedsLogin, setKiteNeedsLogin] = useState(false);
  const [kiteSnooze, setKiteSnooze] = usePersisted("nsf_kite_snooze", "");
  const lastAutoKite = useRef(0);
  const kiteInFlight = useRef(false);
  const [cloud, setCloud] = usePersisted("nsf_cloud", { enabled: false, passcode: "", version: null, syncedAt: null });
  const [sync, setSync] = useState(() => ({ state: store.get("nsf_cloud", {})?.enabled ? "idle" : "off" }));
  const [conflict, setConflict] = useState(null); // { data, version, updatedAt } from the cloud
  const latest = useRef(null);
  const skipPush = useRef(false);  // remote applies aren't local edits
  const pushing = useRef(false);
  const pushAgain = useRef(false);
  const lastPushedCore = useRef(null); // what the cloud already has, so an unchanged state never costs a write
  const lastPullAt = useRef(0);
  const syncFns = useRef({});

  // Persist
  useEffect(() => { store.set("nsf_trades", trades); }, [trades]);
  useEffect(() => { store.set("nsf_fills", fills); }, [fills]);
  useEffect(() => { store.set("nsf_ignored", ignored); }, [ignored]);
  useEffect(() => { store.set("nsf_settings", settings); }, [settings]);
  useEffect(() => { store.set("nsf_reviews", reviews); }, [reviews]);
  useEffect(() => { store.set("nsf_hide", hideMode); }, [hideMode]);
  useEffect(() => { store.set("nsf_engine", ENGINE_VERSION); }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // ── Cloud sync ──
  useEffect(() => { latest.current = { data: { trades, fills, ignored, settings, reviews, kiteLive }, cloud }; });
  const applyRemote = (data, version) => {
    skipPush.current = true;
    const nextSettings = data?.settings ? { ...DEFAULT_SETTINGS, ...data.settings } : settings;
    const norm = normalizeKiteData(data || {}, nextSettings);
    setTrades(norm.trades);
    setFills(norm.fills);
    setIgnored(norm.ignored);
    if (data?.settings) setSettings(nextSettings);
    setReviews(data?.reviews || {});
    if (data && "kiteLive" in data) setKiteLive(data.kiteLive || null);
    store.set("nsf_cloud_pending", false);
    setCloud(c => ({ ...c, version, syncedAt: Date.now() }));
    setConflict(null);
    setSync({ state: "ok" });
  };
  const push = async (force = false) => {
    const cur = latest.current;
    if (!cur?.cloud.enabled) return;
    if (pushing.current) { pushAgain.current = true; return; }
    const core = syncCore(cur.data);
    if (!force && cur.cloud.version && core === lastPushedCore.current) { store.set("nsf_cloud_pending", false); setSync({ state: "ok" }); return; }
    pushing.current = true;
    setSync({ state: "syncing" });
    const res = await cloudCall("PUT", cur.cloud.passcode, { data: cur.data, baseVersion: cur.cloud.version, force, device: deviceName() });
    pushing.current = false;
    if (res.status === 200) {
      lastPushedCore.current = core;
      store.set("nsf_cloud_pending", false);
      setCloud(c => ({ ...c, version: res.version, syncedAt: Date.now() }));
      latest.current = { ...latest.current, cloud: { ...latest.current.cloud, version: res.version } };
      setSync({ state: "ok" });
      if (pushAgain.current) { pushAgain.current = false; syncFns.current.push(); }
    } else if (res.status === 409) { pushAgain.current = false; setConflict(res); setSync({ state: "conflict" }); }
    else setSync({ state: res.status === 401 ? "auth" : "error", msg: cloudError(res) });
  };
  const pull = async () => {
    const cur = latest.current;
    if (!cur?.cloud.enabled || pushing.current) return;
    lastPullAt.current = Date.now();
    setSync({ state: "syncing" });
    const res = await cloudCall("GET", cur.cloud.passcode);
    if (res.status !== 200) { setSync({ state: res.status === 401 ? "auth" : "error", msg: cloudError(res) }); return; }
    const pending = store.get("nsf_cloud_pending", false);
    if (!res.version || res.version === cur.cloud.version) {
      if (pending || !res.version) syncFns.current.push();
      else { setCloud(c => ({ ...c, syncedAt: Date.now() })); setSync({ state: "ok" }); }
      return;
    }
    if (pending) { setConflict(res); setSync({ state: "conflict" }); } // both sides changed
    else applyRemote(res.data, res.version);                          // another device changed it
  };
  // Local edit → mark pending and push once editing pauses. The Kite live snapshot changes on every sync, so it
  // isn't a reason to upload on its own; it rides along with the next real change.
  const seenData = useRef(null);
  useEffect(() => {
    const now = [trades, fills, ignored, settings, reviews];
    const prev = seenData.current;
    seenData.current = now;
    if (!prev || now.every((x, i) => x === prev[i])) return; // first run / StrictMode re-run
    if (skipPush.current) { skipPush.current = false; return; }
    if (!latest.current?.cloud.enabled) return;
    store.set("nsf_cloud_pending", true);
    const t = setTimeout(() => syncFns.current.push(), PUSH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [trades, fills, ignored, settings, reviews]);
  // Pull on open, when the app comes back to the foreground, and when the connection returns
  useEffect(() => {
    const t = setTimeout(async () => {
      const h = window.location.hash;
      if (!h.startsWith("#kite")) { await syncFns.current.pull(); autoKite(); return; }
      try { history.replaceState(null, "", window.location.pathname + window.location.search); } catch { /* ignore */ }
      await syncFns.current.pull();
      await new Promise(r => setTimeout(r, 150)); // let the pulled data render before merging Kite fills
      if (h === "#kite=ok") syncFns.current.kiteSync();
      else syncFns.current.notify(decodeURIComponent(h.split("error:")[1] || "Zerodha login failed"));
    }, 50);
    // Background Kite sync — only once you've used Kite sync on this account (a snapshot exists)
    const autoKite = async () => {
      await new Promise(r => setTimeout(r, 150));
      if (latest.current?.data?.kiteLive) syncFns.current.kiteSync({ auto: true });
    };
    const onVis = async () => {
      if (document.visibilityState === "hidden") { if (store.get("nsf_cloud_pending", false)) syncFns.current.push(); return; } // leaving: upload what's pending now
      if (Date.now() - lastPullAt.current >= PULL_MIN_GAP_MS) await syncFns.current.pull();
      autoKite();
    };
    const onOnline = () => syncFns.current.pull();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onOnline);
    return () => { clearTimeout(t); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("online", onOnline); };
  }, []);
  const cloudCtl = {
    cloud, sync,
    // Returns { ok, error?, msg?, choice? } — choice means both sides have data and the person must pick
    connect: async (passcode) => {
      const res = await cloudCall("GET", passcode);
      if (res.status !== 200) return { ok: false, error: cloudError(res) };
      if (!res.data || !res.version) {
        const up = await cloudCall("PUT", passcode, { data: { trades, fills, ignored, settings, reviews, kiteLive }, baseVersion: null, force: true, device: deviceName() });
        if (up.status !== 200) return { ok: false, error: cloudError(up) };
        lastPushedCore.current = syncCore({ trades, fills, ignored, settings, reviews });
        store.set("nsf_cloud_pending", false);
        setCloud({ enabled: true, passcode, version: up.version, syncedAt: Date.now() });
        setSync({ state: "ok" });
        return { ok: true, msg: `Connected. Uploaded ${trades.length} trade${trades.length !== 1 ? "s" : ""} to the cloud.` };
      }
      if (trades.length === 0) {
        setCloud({ enabled: true, passcode, version: null, syncedAt: null });
        applyRemote(res.data, res.version);
        return { ok: true, msg: `Connected. Loaded ${res.data.trades.length} trades from the cloud.` };
      }
      return { ok: true, choice: { passcode, data: res.data, version: res.version, updatedAt: res.updatedAt, cloudCount: res.data.trades.length, localCount: trades.length } };
    },
    choose: async (choice, which) => {
      if (which === "cloud") {
        setCloud({ enabled: true, passcode: choice.passcode, version: null, syncedAt: null });
        applyRemote(choice.data, choice.version);
        return { ok: true, msg: `Loaded ${choice.cloudCount} trades from the cloud.` };
      }
      const up = await cloudCall("PUT", choice.passcode, { data: { trades, fills, ignored, settings, reviews, kiteLive }, baseVersion: choice.version, force: true, device: deviceName() });
      if (up.status !== 200) return { ok: false, error: cloudError(up) };
      lastPushedCore.current = syncCore({ trades, fills, ignored, settings, reviews });
      store.set("nsf_cloud_pending", false);
      setCloud({ enabled: true, passcode: choice.passcode, version: up.version, syncedAt: Date.now() });
      setSync({ state: "ok" });
      return { ok: true, msg: `Cloud now matches this device (${trades.length} trades).` };
    },
    syncNow: () => pull(),
    disconnect: () => { setCloud({ enabled: false, passcode: "", version: null, syncedAt: null }); setConflict(null); setSync({ state: "off" }); },
  };
  const resolveConflict = (which) => {
    if (!conflict) return;
    if (which === "cloud") { applyRemote(conflict.data, conflict.version); notify("Loaded the cloud version"); }
    else { setConflict(null); push(true); notify("Cloud updated from this device"); }
  };

  // #add opens the quick-add form directly (save it to your phone's home screen)
  useEffect(() => {
    const onHash = () => { if (window.location.hash === "#add") setQuickAdd(q => q || { prefill: null }); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  // Keyboard: N = new trade (when not typing)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "n" && e.key !== "N") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target.tagName || "").toLowerCase();
      if (["input", "textarea", "select"].includes(tag) || e.target.isContentEditable || document.querySelector("[role=dialog], .qa")) return;
      e.preventDefault(); setQuickAdd({ prefill: null });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const notify = (msg, action) => {
    clearTimeout(toastTimer.current);
    setToast({ msg, action, key: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), action ? 6000 : 2800);
  };
  const closeQuickAdd = () => {
    setQuickAdd(null);
    if (window.location.hash === "#add") { try { history.replaceState(null, "", window.location.pathname + window.location.search); } catch { window.location.hash = ""; } }
  };

  // ── Data actions ──
  const saveTrades = (next) => setTrades(next);
  const reflag = (next) => setTrades(reflagAll(next, settings));
  const applyKiteFills = (newFills) => {
    const { fills, trades, ignored } = latest.current?.data || { fills: [], trades: [], ignored: [] };
    const map = new Map(fills.map(f => [f.key, f]));
    let added = 0;
    newFills.forEach(f => { if (!map.has(f.key)) { map.set(f.key, f); added++; } });
    if (!added) return 0; // nothing new: leave the data (and the cloud) untouched
    const all = [...map.values()];
    setFills(all);
    setTrades(rebuildKite(trades, all, ignored, settings));
    return added;
  };
  // ── Kite daily sync (today's fills + open positions, via /api/kite/sync) ──
  // auto = background sync on open / return to the app: never redirects, never nags, throttled to once a minute
  const kiteSync = async ({ auto = false } = {}) => {
    const cur = latest.current;
    if (!cur?.cloud.enabled) { if (!auto) { notify("Turn on cloud sync first — Kite sync uses the same passcode"); setModal("settings"); } return; }
    if (auto) {
      if (Date.now() - lastAutoKite.current < 60_000 || kiteInFlight.current) return;
      lastAutoKite.current = Date.now();
    }
    kiteInFlight.current = true;
    if (!auto) setKiteBusy(true);
    const res = await cloudCall("GET", cur.cloud.passcode, null, "/api/kite/sync");
    kiteInFlight.current = false;
    setKiteBusy(false);
    if (res.status === 200 && res.needLogin) { if (auto) setKiteNeedsLogin(true); else window.location.href = "/api/kite/login"; return; }
    if (res.status !== 200) { if (!auto) notify(res.notConfigured ? "Kite isn't set up yet — add your Kite API key in Vercel" : cloudError(res)); return; }
    setKiteNeedsLogin(false);
    const known = new Set(cur.data.fills.filter(f => f.source === "kite").map(f => f.sym));
    // Positions carried in from before your history here would be rebuilt the wrong way round
    const missing = (res.positions || []).filter(p => p.overnight && !known.has(p.sym)).map(p => p.sym);
    const added = applyKiteFills(res.fills || []);
    setKiteLive({ syncedAt: Date.parse(res.syncedAt) || Date.now(), positions: res.positions || [], missing });
    if (!auto || added) notify(added ? `Kite synced · ${added} new fill${added !== 1 ? "s" : ""}` : "Kite synced · nothing new");
  };
  useEffect(() => { syncFns.current = { push, pull, kiteSync, notify }; });
  const deleteTrade = (t) => {
    const prevTrades = trades, prevIgnored = ignored;
    if (t.source === "kite_import" && t.fillKeys?.length) setIgnored([...new Set([...ignored, ...t.fillKeys])]); // stays deleted on re-import
    setTrades(reflagAll(trades.filter(x => x.id !== t.id), settings));
    notify(`${nameOf(t)} deleted`, { label: "Undo", fn: () => { setTrades(prevTrades); setIgnored(prevIgnored); } });
  };
  const restoreDeletedKite = () => { setIgnored([]); setTrades(rebuildKite(trades, fills, [], settings)); notify("Deleted Kite trades restored"); };
  const clearKite = () => { setFills(fills.filter(f => f.source !== "kite")); setIgnored([]); setTrades(trades.filter(t => t.source !== "kite_import")); };
  const clearAll = () => { setFills([]); setIgnored([]); setTrades([]); };
  // Adds the exit Kite never sent (expiry settlement, or a close outside the uploaded dates) as a fill, so the rebuild closes it
  const settleKitePosition = (t, price, date) => {
    const qty = t.openQty || +t.qty || 0;
    const f = { key: `settle:${(t.exchange || "").toUpperCase()}:${t.stockName}:${date}:${qty}`, source: "kite", sym: t.stockName, side: t.direction === "Long" ? "sell" : "buy",
      qty, price: +price, date, time: "15:30", ts: `${date}T15:30:00`, orderId: `settle-${t.stockName}-${date}`, exchange: t.exchange || "", segment: t.segment || "", expiry: t.expiry || "", via: "settlement" };
    applyKiteFills([f]);
    notify(`${nameOf(t)} closed at ${price}`);
  };
  const closeManualTrade = (t, exitPx, exitDt) => {
    const mult = +t.multiplier || 1;
    const pnl = (t.direction === "Long" ? +exitPx - +t.entry : +t.entry - +exitPx) * (+t.qty || 0) * mult;
    reflag(trades.map(x => x.id === t.id ? { ...x, exitPrice: String(exitPx), exitDate: exitDt, status: "Closed", pnl: Math.round(pnl * 100) / 100 } : x));
    notify(`${nameOf(t)} closed`);
  };
  const exportData = () => {
    const data = { trades, fills, ignored, settings, reviews, kiteLive, exportedAt: new Date().toISOString(), version: 31 };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `nsf-backup-${today()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const importData = (file, done) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        if (!data || typeof data !== "object" || (!data.trades && !data.settings)) throw new Error("not a backup");
        const norm = normalizeKiteData({ trades: data.trades ?? trades, fills: data.fills ?? fills, ignored: data.ignored ?? ignored }, settings);
        if (Array.isArray(data.trades) || Array.isArray(data.fills)) { setTrades(norm.trades); setFills(norm.fills); setIgnored(norm.ignored); }
        if (data.settings) setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
        if (data.reviews) setReviews(data.reviews);
        done?.(true);
      } catch { done?.(false); }
    };
    reader.readAsText(file);
  };

  // ── Display basis for ₹ / R / % modes ──
  const avgRisk = useMemo(() => {
    const risks = trades.filter(isClosed).map(riskInrOf).filter(r => r > 0);
    return risks.length ? risks.reduce((a, b) => a + b, 0) / risks.length : 0;
  }, [trades]);
  const disp = { mode: hideMode, cap: capitalFor(settings, account === "All" ? "Kite" : account), avgRisk };
  const cycleDisplay = () => setHideMode(m => DISPLAY_MODES[(DISPLAY_MODES.findIndex(([k]) => k === m) + 1) % DISPLAY_MODES.length][0]);

  // ── Shell metrics ──
  const shell = useMemo(() => {
    const closed = trades.filter(isClosed);
    const t = today();
    const personal = closed.filter(x => !PROP_PLATFORMS.includes(platformOf(x)));
    const todayNet = closed.filter(x => x.exitDate === t).reduce((a, x) => a + netInr(x), 0);
    const todayCount = closed.filter(x => x.exitDate === t).length;
    const allTimePersonal = personal.reduce((a, x) => a + netInr(x), 0);
    const monthNet = personal.filter(x => closedDate(x) >= monthStart()).reduce((a, x) => a + netInr(x), 0);
    const cap = personalCapital(settings);
    const monthPct = cap > 0 ? monthNet / cap * 100 : 0;
    const mLimit = settings.monthlyDDLimit || 10;
    const recommendedRisk = monthPct <= -(mLimit * 0.7) ? 0.25 : monthPct <= -(mLimit * 0.4) ? 0.5 : 1;
    const clean = closed.filter(x => activeFlagsOf(x).length === 0).length;
    const recent = [...closed].sort((a, b) => closedDate(b).localeCompare(closedDate(a)) || (b.entryTime || "").localeCompare(a.entryTime || ""));
    let streak = 0;
    for (const x of recent) { if (activeFlagsOf(x).length === 0) streak++; else break; }
    let run = 0;
    const lastWin = recent.length ? netInr(recent[0]) > 0 : null;
    for (const x of recent) { if ((netInr(x) > 0) === lastWin) run++; else break; }
    return {
      todayNet, todayCount, allTimePersonal, recommendedRisk, streak,
      adherence: closed.length ? clean / closed.length * 100 : null,
      resultRun: lastWin == null ? null : { win: lastWin, n: run },
      needsReview: closed.filter(x => !x.grade).length,
      openCount: trades.filter(x => x.status === "Open" && !x.isPaper).length,
    };
  }, [trades, settings]);

  const viewTrades = account === "All" ? trades : trades.filter(t => platformOf(t) === account);
  const pageInfo = PAGES[page] || PAGES.dashboard;
  const go = (p) => { setPage(p); window.scrollTo({ top: 0 }); };
  const [journalPreset, setJournalPreset] = useState(null);
  const onNeed = (item) => {
    if (item.kind === "grade") { setJournalPreset({ reviewOnly: true, since: item.since, at: Date.now() }); go("trades"); }
    else if (item.kind === "stops") { setJournalPreset({ noStopOnly: true, since: item.since, at: Date.now() }); go("trades"); }
    else if (item.kind === "close") document.getElementById("open-positions")?.scrollIntoView({ behavior: "smooth", block: "center" });
    else if (item.kind === "weekly") setModal("weekly");
    else if (item.kind === "monthly") setModal("monthly");
    else if (item.kind === "kite") window.location.href = "/api/kite/login";
  };
  const dateLabel = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="shell">
      <a href="#main" className="skip">Skip to content</a>

      {!isMobile && (
        <nav className="sidebar" aria-label="Main">
          <div className="brand">
            <Logo size={34} />
            <div><div className="brand-name">NSF<sup>2</sup></div><div className="brand-sub">NotSoFolio Alpha</div></div>
          </div>
          <Btn variant="primary" icon="plus" block onClick={() => setQuickAdd({ prefill: null })} style={{ marginBottom: 14, justifyContent: "flex-start" }}>
            New trade <kbd style={{ marginLeft: "auto" }}>N</kbd>
          </Btn>
          {Object.entries(PAGES).map(([id, p]) => (
            <button key={id} type="button" className="nav-item" aria-current={page === id ? "page" : undefined} onClick={() => go(id)}>
              <Icon name={p.icon} />{p.label}
              {id === "trades" && shell.needsReview > 0 && <span className="count" aria-label={`${shell.needsReview} to review`}>{shell.needsReview}</span>}
            </button>
          ))}
          <div className="nav-section">Review</div>
          <button type="button" className="nav-item" onClick={() => setModal("weekly")}><Icon name="review" />Weekly review</button>
          <button type="button" className="nav-item" onClick={() => setModal("monthly")}><Icon name="calendar" />Monthly review</button>

          <div style={{ marginTop: "auto", paddingTop: 16 }}>
            <div className="side-summary">
              <div className="nsf-stat-label">Capital · Kite + Offline</div>
              <div className="tnum" style={{ fontSize: 20, fontWeight: 650, marginTop: 4 }}>{hideMode === "numbers" ? fmt(personalCapital(settings) + shell.allTimePersonal) : "•••"}</div>
              <div className="tnum" style={{ fontSize: 12, marginTop: 2, color: tone(shell.allTimePersonal) }}>{amt(shell.allTimePersonal, disp, { signed: true })} <span className="faint" style={{ fontFamily: "var(--font-ui)" }}>all time, net</span></div>
              <div className="g2-fixed" style={{ marginTop: 12, gap: 8 }}>
                <Stat size="sm" label="Adherence" value={shell.adherence == null ? "—" : pct(shell.adherence)} color={shell.adherence == null ? C.textD : shell.adherence >= 80 ? C.green : shell.adherence >= 60 ? C.amber : C.red} />
                <Stat size="sm" label="Clean streak" value={shell.streak} color={shell.streak >= 5 ? C.green : C.text} />
              </div>
            </div>
            <button type="button" className="nav-item" onClick={() => setModal("settings")} title={sync.msg || undefined}>
              <span style={{ position: "relative", display: "flex" }}><Icon name={sync.state === "off" ? "cloudOff" : "cloud"} />{sync.state !== "off" && <span aria-hidden="true" style={{ position: "absolute", right: -2, bottom: -1, width: 8, height: 8, borderRadius: 8, background: syncColor(sync.state), boxShadow: `0 0 0 2px ${C.surface}` }} />}</span>
              <span style={{ fontSize: 13, lineHeight: 1.3 }}>{SYNC_LABELS[sync.state]}{sync.state === "ok" && cloud.syncedAt ? ` · ${fmtClock(cloud.syncedAt)}` : ""}
                {kiteLive?.syncedAt && <span className="faint" style={{ display: "block", fontSize: 12 }}>{kiteNeedsLogin ? "Kite · login needed" : `Kite synced ${fmtClock(kiteLive.syncedAt)}`}</span>}
              </span>
            </button>
            <Group label="Show amounts as" style={{ padding: "6px 2px 10px" }}>
              <Segmented label="Show amounts as" options={DISPLAY_MODES} value={hideMode} onChange={setHideMode} />
            </Group>
            <button type="button" className="nav-item" onClick={() => setModal("settings")}><Icon name="sliders" />Settings</button>
          </div>
        </nav>
      )}

      <div className="main">
        <header className="topbar">
          {isMobile ? (
            <div className="row" style={{ gap: 10, minWidth: 0 }}>
              <Logo size={28} />
              <h1 className="page-title">{pageInfo.label}</h1>
            </div>
          ) : (
            <div><h1 className="page-title">{pageInfo.label}</h1><div className="page-date">{dateLabel}</div></div>
          )}
          {isMobile ? (
            <div className="row" style={{ gap: 2 }}>
              <button type="button" className="nsf-icon-btn" onClick={cycleDisplay} aria-label={`Amounts shown as ${DISPLAY_NAMES[hideMode]}. Tap to change.`} title={`Amounts: ${DISPLAY_NAMES[hideMode]}`}>
                {hideMode === "hidden" ? <Icon name="eyeOff" /> : <span className="tnum" style={{ fontSize: 15, fontWeight: 700, color: hideMode === "numbers" ? C.textM : C.accent }}>{DISPLAY_MODES.find(([k]) => k === hideMode)[1]}</span>}
              </button>
              {["error", "auth", "conflict"].includes(sync.state) && (
                <button type="button" className="nsf-icon-btn" onClick={() => setModal("settings")} aria-label={`${SYNC_LABELS[sync.state]}. Open settings.`} style={{ color: syncColor(sync.state) }}><Icon name="cloud" /></button>
              )}
              <IconBtn icon="review" label="Weekly review" onClick={() => setModal("weekly")} />
              <IconBtn icon="sliders" label="Settings" onClick={() => setModal("settings")} />
            </div>
          ) : (
            <div className="row" style={{ gap: 28 }}>
              {shell.resultRun && (
                <div className="header-kpi">
                  <div className="k">Last results</div>
                  <div className="v tnum" style={{ color: shell.resultRun.win ? C.green : C.red }}>{shell.resultRun.n} {shell.resultRun.win ? "win" : "loss"}{shell.resultRun.n !== 1 ? (shell.resultRun.win ? "s" : "es") : ""} in a row</div>
                </div>
              )}
              <div className="header-kpi">
                <div className="k">Today · net{shell.todayCount ? ` · ${shell.todayCount} closed` : ""}</div>
                <div className="v tnum" style={{ color: tone(shell.todayNet) }}>{shell.todayCount ? amt(shell.todayNet, disp, { signed: true }) : "—"}</div>
              </div>
            </div>
          )}
        </header>

        <main id="main" tabIndex={-1} className={cx("content", page === "import" && "narrow")}>
          <div key={page} className="page-enter">
          {conflict && (
            <Alert color={C.red} icon="cloud" role="alert" style={{ marginBottom: 16 }}>
              <b>This device and the cloud both changed.</b> The cloud copy was updated{conflict.updatedAt ? ` at ${fmtClock(Date.parse(conflict.updatedAt))}` : ""} with {conflict.data?.trades?.length ?? 0} trades; this device has {trades.length}. Pick which one to keep — the other is overwritten.
              <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                <Btn size="sm" variant="accent" onClick={() => resolveConflict("cloud")}>Use cloud version</Btn>
                <Btn size="sm" variant="ghost" onClick={() => resolveConflict("device")}>Keep this device's</Btn>
              </div>
            </Alert>
          )}
          {kiteNeedsLogin && kiteSnooze !== today() && [1, 2, 3, 4, 5].includes(new Date().getDay()) && (
            <Alert color={C.accent} icon="refresh" style={{ marginBottom: 16 }}>
              <b>Log in to Zerodha to sync today.</b> One login keeps Kite syncing by itself on all your devices until 6 AM tomorrow.
              <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                <Btn size="sm" variant="primary" onClick={() => { window.location.href = "/api/kite/login"; }}>Log in to Zerodha</Btn>
                <Btn size="sm" variant="quiet" onClick={() => setKiteSnooze(today())}>Not today</Btn>
              </div>
            </Alert>
          )}
          {page === "trades" && <AccountBar account={account} setAccount={setAccount} />}
          {page === "dashboard" && <Dashboard kiteLive={account === "All" || account === "Kite" ? kiteLive : null} onKiteSync={cloud.enabled ? kiteSync : null} kiteBusy={kiteBusy} trades={viewTrades} allTrades={trades} settings={settings} setSettings={setSettings} disp={disp} account={account} setAccount={setAccount} reviews={reviews} onCloseManual={closeManualTrade} onSettle={settleKitePosition} onNeed={onNeed} go={go} onAdd={() => setQuickAdd({ prefill: null })} />}
          {page === "trades" && <Journal key={journalPreset?.at || "j"} preset={journalPreset} trades={trades} account={account} setTrades={saveTrades} reflag={reflag} settings={settings} disp={disp} onDelete={deleteTrade} onAdd={() => setQuickAdd({ prefill: null })} go={go} />}
          {page === "import" && <Import kite={{ live: kiteLive, busy: kiteBusy, sync: kiteSync, cloudOn: cloud.enabled }} openSettings={() => setModal("settings")} trades={trades} fills={fills} ignored={ignored} onImportFills={applyKiteFills} onReflag={() => { reflag(trades); notify("Behaviour flags re-analysed"); }} onRestore={restoreDeletedKite} onClearKite={clearKite} onClearAll={clearAll} onExport={exportData} onImportBackup={importData} notify={notify} />}
          {page === "calculator" && <Calculator settings={settings} trades={trades} disp={disp} isMobile={isMobile} recommendedRisk={shell.recommendedRisk} onLogTrade={(pf) => setQuickAdd({ prefill: pf })} />}
          </div>
        </main>
      </div>

      {isMobile && (
        <nav className="tabbar" aria-label="Main">
          {["dashboard", "trades"].map(id => (
            <button key={id} type="button" className="tab" aria-current={page === id ? "page" : undefined} onClick={() => go(id)}><Icon name={PAGES[id].icon} size={21} />{PAGES[id].label}</button>
          ))}
          <button type="button" className="tab-add" aria-label="Add a trade" onClick={() => setQuickAdd({ prefill: null })}><Icon name="plus" size={24} strokeWidth={2.2} /></button>
          {["calculator", "import"].map(id => (
            <button key={id} type="button" className="tab" aria-current={page === id ? "page" : undefined} onClick={() => go(id)}><Icon name={PAGES[id].icon} size={21} />{id === "calculator" ? "Calc" : PAGES[id].label}</button>
          ))}
        </nav>
      )}

      {quickAdd && <QuickAdd prefill={quickAdd.prefill} isMobile={isMobile} onClose={closeQuickAdd} onSave={(t) => {
        reflag([t, ...trades]);
        closeQuickAdd();
        notify(t.status === "Open" ? `${t.stockName} saved as open` : `${t.stockName} saved`);
      }} />}
      {modal === "settings" && <SettingsModal cloudCtl={cloudCtl} settings={settings} onSave={(patch, props) => {
        if (!Object.keys(patch).length && !Object.keys(props).length) return;
        setSettings(prev => ({ ...prev, ...patch, propSizes: { ...(prev.propSizes || {}), ...props } }));
        notify("Settings saved");
      }} hideMode={hideMode} setHideMode={setHideMode} onClose={() => setModal(null)} onExport={exportData} onImport={(file) => importData(file, (ok) => notify(ok ? "Backup restored" : "That file isn't an NSF backup"))} />}
      {modal === "monthly" && <MonthlyReviewModal trades={trades} settings={settings} disp={disp} reviews={reviews} onSave={(key, form) => { setReviews({ ...reviews, [key]: { ...form, completedAt: new Date().toISOString() } }); notify("Monthly review saved"); }} onClose={() => { setSettings(s => ({ ...s, reviewShownDate: today() })); setModal(null); }} />}
      {modal === "weekly" && <WeeklyReviewModal trades={trades} settings={settings} disp={disp} reviews={reviews} onSave={(key, form) => { setReviews({ ...reviews, [key]: { ...form, completedAt: new Date().toISOString() } }); notify("Weekly review saved"); }} onClose={() => { store.set("nsf_weekly_snooze", today()); setModal(null); }} onOpenTrades={() => { setModal(null); go("trades"); }} />}
      <div className="sr-only" role="status" aria-live="polite">{toast?.msg || ""}</div>
      {toast && (
        <div className="toast" key={toast.key}>
          <Icon name="check" size={17} /><span>{toast.msg}</span>
          {toast.action ? <Btn size="sm" variant="accent" onClick={() => { toast.action.fn(); setToast(null); }}>{toast.action.label}</Btn> : <span style={{ width: 6 }} />}
        </div>
      )}
    </div>
  );
}

function AccountBar({ account, setAccount }) {
  return (
    <div className="scroll-x" role="group" aria-label="Account filter" style={{ marginBottom: 16 }}>
      {["All", ...PLATFORMS].map(a => <Chip key={a} on={account === a} onClick={() => setAccount(a)}>{a === "All" ? "All accounts" : a}</Chip>)}
    </div>
  );
}


// ════════════════ SETTINGS ════════════════
function SettingsModal({ cloudCtl, settings, onSave, hideMode, setHideMode, onClose, onExport, onImport }) {
  const str = (v) => v == null || v === 0 ? "" : String(v);
  const [init] = useState(() => ({
    totalCapital: str(personalCapital(settings)),
    weeklyCeilingPct: str(settings.weeklyCeilingPct),
    fp: str((settings.propSizes || {}).FundingPips), fn: str((settings.propSizes || {}).FundedNext),
    defaultRiskPct: String(settings.defaultRiskPct ?? 1), maxRiskPct: String(settings.maxRiskPct ?? 2.5),
    stopPresets: (settings.stopPresets || [0.25, 0.5, 1]).join(", "),
  }));
  const [s, setS] = useState(init);
  const fileRef = useRef(null);
  const up = (k) => (e) => setS({ ...s, [k]: e.target.value });
  const presets = s.stopPresets.split(",").map(x => parseFloat(x.trim())).filter(x => !isNaN(x) && x > 0).slice(0, 4);
  const riskBad = +s.defaultRiskPct > +s.maxRiskPct;
  // Only send the fields you changed, so a cloud update that landed while this was open isn't overwritten
  const save = () => {
    const ch = (k) => s[k] !== init[k];
    const patch = {}, props = {};
    if (ch("totalCapital")) { const cap = +s.totalCapital || 0; Object.assign(patch, { totalCapital: cap, inrCapital: cap, usdCapital: 0 }); }
    if (ch("weeklyCeilingPct")) patch.weeklyCeilingPct = +s.weeklyCeilingPct || 0;
    if (ch("fp")) props.FundingPips = +s.fp || 0;
    if (ch("fn")) props.FundedNext = +s.fn || 0;
    if (ch("defaultRiskPct")) patch.defaultRiskPct = +s.defaultRiskPct || 1;
    if (ch("maxRiskPct")) patch.maxRiskPct = +s.maxRiskPct || 2.5;
    if (ch("stopPresets")) patch.stopPresets = presets.length ? presets : [0.25, 0.5, 1];
    onSave(patch, props);
    onClose();
  };
  return (
    <Modal title="Settings" eyebrow="NSF² · v3.1" onClose={onClose} footer={<>
      <Btn variant="ghost" size="lg" onClick={onClose} style={{ flex: 1 }}>Cancel</Btn>
      <Btn variant="primary" size="lg" onClick={save} disabled={riskBad} style={{ flex: 2 }}>Save settings</Btn>
    </>}>
      <form onSubmit={(e) => { e.preventDefault(); if (!riskBad) save(); }} className="stack" style={{ gap: 16 }}>
        <h3 className="sub-head" style={{ marginTop: 0 }}>Capital</h3>
        <div className="g2" style={{ gap: 14 }}>
          <Input label="Total capital (₹) · Kite + Offline" type="number" value={s.totalCapital} onChange={up("totalCapital")} placeholder="e.g. 1200000" hint={+s.totalCapital > 0 ? `= ${fmt(+s.totalCapital)}` : "Used for % returns and risk %"} />
          <Input label={<>Weekly loss ceiling (%) <span className="opt">· optional</span></>} type="number" value={s.weeklyCeilingPct} onChange={up("weeklyCeilingPct")} placeholder="e.g. 2" hint={+s.weeklyCeilingPct > 0 && +s.totalCapital > 0 ? `= ${fmt(+s.totalCapital * s.weeklyCeilingPct / 100)} a week` : "Leave empty to hide the card"} />
        </div>

        <h3 className="sub-head">Prop accounts ($)</h3>
        <div className="g2-fixed" style={{ gap: 14 }}>
          <Input label="FundingPips size" type="number" value={s.fp} onChange={up("fp")} placeholder="e.g. 100000" />
          <Input label="FundedNext size" type="number" value={s.fn} onChange={up("fn")} placeholder="e.g. 50000" />
        </div>
        <p className="nsf-hint" style={{ marginTop: -6 }}>Used for risk % on prop trades. Prop P&L converts at a fixed ₹{USD_INR} per $.</p>

        <h3 className="sub-head">Risk per trade</h3>
        <div className="g2-fixed" style={{ gap: 14 }}>
          <Input label="Default risk (%)" type="number" value={s.defaultRiskPct} onChange={up("defaultRiskPct")} placeholder="1" aria-invalid={riskBad} />
          <Input label="Max risk (%)" type="number" value={s.maxRiskPct} onChange={up("maxRiskPct")} placeholder="2.5" aria-invalid={riskBad} />
        </div>
        {riskBad && <Alert color={C.red} role="alert">Default risk can't be higher than max risk.</Alert>}
        <Input label="Quick-stop presets (% from entry)" value={s.stopPresets} onChange={up("stopPresets")} placeholder="0.25, 0.5, 1" hint={`One-tap stop buttons when reviewing a trade. Up to 4 · now: ${presets.length ? presets.map(p => p + "%").join(" · ") : "default"}`} />

        <h3 className="sub-head">Cloud sync</h3>
        <CloudSection ctl={cloudCtl} />

        <h3 className="sub-head">Display</h3>
        <Group label="Show amounts as" hint="Switches instantly. R uses your average risk per trade; % uses the selected account's capital.">
          <Segmented label="Show amounts as" options={DISPLAY_MODES.map(([k]) => [k, DISPLAY_NAMES[k]])} value={hideMode} onChange={setHideMode} />
        </Group>

        <h3 className="sub-head">Backup</h3>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <Btn icon="download" onClick={onExport} style={{ flex: "1 1 160px" }}>Export backup</Btn>
          <Btn icon="upload" onClick={() => fileRef.current?.click()} style={{ flex: "1 1 160px" }}>Restore backup</Btn>
          <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-hidden="true"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) onImport(f); e.target.value = ""; }} />
        </div>
        <p className="nsf-hint" style={{ marginTop: -6 }}>Your data lives in this browser. Export a backup before clearing browser data or switching phones.</p>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function CloudSection({ ctl }) {
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null); // { ok, error?, msg?, choice? }
  const { cloud, sync } = ctl;
  const run = async (fn) => { setBusy(true); const r = await fn(); setBusy(false); setResult(r); if (r?.ok && !r.choice) setPass(""); };
  if (result?.choice) {
    const ch = result.choice;
    return (
      <div className="stack" style={{ gap: 10 }}>
        <Alert color={C.amber} icon="cloud"><b>Both have data.</b> The cloud has {ch.cloudCount} trades{ch.updatedAt ? ` (updated ${fmtDay(ch.updatedAt.slice(0, 10))} ${fmtClock(Date.parse(ch.updatedAt))})` : ""}; this device has {ch.localCount}. Which should every device use from now on?</Alert>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <Btn variant="accent" disabled={busy} onClick={() => run(() => ctl.choose(ch, "cloud"))} style={{ flex: "1 1 180px" }}>Use cloud ({ch.cloudCount})</Btn>
          <Btn disabled={busy} onClick={() => run(() => ctl.choose(ch, "device"))} style={{ flex: "1 1 180px" }}>Use this device ({ch.localCount})</Btn>
        </div>
        <p className="nsf-hint">Tip: export a backup first if you're unsure — the other copy gets overwritten.</p>
      </div>
    );
  }
  if (cloud.enabled) {
    return (
      <div className="stack" style={{ gap: 10 }}>
        <div className="inset row" style={{ gap: 10 }}>
          <span style={{ color: syncColor(sync.state), display: "flex" }}><Icon name="cloud" /></span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{SYNC_LABELS[sync.state]}{sync.state === "ok" && cloud.syncedAt ? ` · ${fmtClock(cloud.syncedAt)}` : ""}</div>
            <div className="nsf-hint">{sync.msg || "Changes upload a second after you make them and download when you open the app."}</div>
          </div>
        </div>
        {result && <Alert color={result.ok ? C.green : C.red} icon={result.ok ? "check" : "alert"} role="status">{result.msg || result.error}</Alert>}
        <div className="row" style={{ flexWrap: "wrap" }}>
          <Btn icon="refresh" disabled={busy || sync.state === "syncing"} onClick={() => { setResult(null); ctl.syncNow(); }} style={{ flex: "1 1 160px" }}>Sync now</Btn>
          <Btn variant="ghost" onClick={() => { ctl.disconnect(); setResult({ ok: true, msg: "Sync turned off on this device. Your data here stays." }); }} style={{ flex: "1 1 160px" }}>Turn off on this device</Btn>
        </div>
      </div>
    );
  }
  return (
    <div className="stack" style={{ gap: 10 }}>
      <p className="nsf-hint" style={{ fontSize: 13 }}>Keep the same trades on your phone and computer. Data is stored privately in your own Vercel account.</p>
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <Input label="Passcode" type="password" className="text" autoComplete="current-password" value={pass} onChange={e => setPass(e.target.value)} placeholder="Your sync passcode" wrapStyle={{ flex: "1 1 200px" }} aria-invalid={result && !result.ok}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (pass && !busy) run(() => ctl.connect(pass)); } }} />
        <Btn variant="accent" icon="cloud" disabled={!pass || busy} onClick={() => run(() => ctl.connect(pass))}>{busy ? "Connecting…" : "Connect"}</Btn>
      </div>
      {result && <Alert color={result.ok ? C.green : C.red} icon={result.ok ? "check" : "alert"} role={result.ok ? "status" : "alert"}>{result.msg || result.error}</Alert>}
    </div>
  );
}

// ════════════════ REVIEWS ════════════════
const periodStats = (closed, settings) => {
  const net = closed.reduce((a, t) => a + netInr(t), 0);
  const wins = closed.filter(t => netInr(t) > 0).length;
  const rs = closed.map(rMultipleOf).filter(r => r != null);
  const clean = closed.filter(t => activeFlagsOf(t).length === 0).length;
  const cap = personalCapital(settings);
  return {
    net, n: closed.length,
    winRate: closed.length ? wins / closed.length * 100 : null,
    avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
    adherence: closed.length ? clean / closed.length * 100 : null,
    returnPct: cap > 0 ? net / cap * 100 : null,
  };
};
const ReviewStats = ({ st, disp }) => (
  <div className="g4" style={{ gap: 8, marginBottom: 16 }}>
    <div className="inset"><Stat size="sm" label="Net P&L" value={amt(st.net, disp, { signed: true })} color={tone(st.net)} sub={st.returnPct != null && disp.mode !== "hidden" ? `${st.returnPct >= 0 ? "+" : "−"}${Math.abs(st.returnPct).toFixed(2)}% of capital` : null} /></div>
    <div className="inset"><Stat size="sm" label="Trades · win rate" value={`${st.n} · ${pct(st.winRate)}`} /></div>
    <div className="inset"><Stat size="sm" label="Avg result" value={st.avgR == null ? "—" : `${st.avgR >= 0 ? "+" : "−"}${Math.abs(st.avgR).toFixed(2)}R`} color={st.avgR == null ? C.textD : tone(st.avgR)} sub={st.avgR == null ? "Add stops to see R" : null} /></div>
    <div className="inset"><Stat size="sm" label="Adherence" value={pct(st.adherence)} color={st.adherence == null ? C.textD : st.adherence >= 80 ? C.green : C.amber} /></div>
  </div>
);
const ReviewForm = ({ id, questions, initial, onSave }) => {
  const [form, setForm] = useState(() => Object.fromEntries(questions.map(q => [q.key, initial?.[q.key] || ""])));
  return (
    <form id={id} className="stack" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
      {questions.map(q => <Textarea key={q.key} label={q.label} value={form[q.key]} onChange={e => setForm({ ...form, [q.key]: e.target.value })} placeholder={q.placeholder} rows={2} />)}
    </form>
  );
};
const reviewFooter = (formId, onClose, label) => <>
  <Btn variant="ghost" size="lg" onClick={onClose} style={{ flex: 1 }}>Later</Btn>
  <Btn variant="primary" size="lg" type="submit" form={formId} style={{ flex: 2 }}>{label}</Btn>
</>;

function MonthlyReviewModal({ trades, settings, disp, reviews, onSave, onClose }) {
  const formId = useId();
  const thisMonth = today().slice(0, 7);
  const [month, setMonth] = useState(new Date().getDate() <= 10 ? shiftMonth(thisMonth, -1) : thisMonth);
  const monthName = (m) => new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const closed = trades.filter(t => isClosed(t) && closedDate(t).startsWith(month));
  const st = periodStats(closed, settings);
  const mistakeCounts = {};
  closed.forEach(t => { if (t.mistakeTag) mistakeCounts[t.mistakeTag] = (mistakeCounts[t.mistakeTag] || 0) + 1; });
  const topMistake = Object.entries(mistakeCounts).sort((a, b) => b[1] - a[1])[0];
  const QUESTIONS = [
    { key: "commonMistake", label: "Most common mistake this month", placeholder: topMistake ? `Tagged most: "${topMistake[0]}" (${topMistake[1]}×)` : "What kept showing up?" },
    { key: "ruleBroke", label: "One rule I broke", placeholder: "Be specific — which trade, which rule" },
    { key: "ruleFollowed", label: "One rule I followed well", placeholder: "What discipline showed up consistently?" },
    { key: "improvement", label: "One thing to improve next month", placeholder: "One concrete change, not a list" },
    { key: "notes", label: "Anything else", placeholder: "Anything worth capturing" },
  ];
  return (
    <Modal title={monthName(month)} eyebrow={reviews[month] ? "Monthly review · saved" : "Monthly review"} onClose={onClose} width={620} footer={reviewFooter(formId, onClose, "Save monthly review")}>
      <Segmented label="Month" options={[[shiftMonth(thisMonth, -1), "Last month"], [thisMonth, "This month"]]} value={month} onChange={setMonth} className="inline" />
      <div style={{ height: 16 }} />
      <ReviewStats st={st} disp={disp} />
      <ReviewForm key={month} id={formId} questions={QUESTIONS} initial={reviews[month]} onSave={(form) => { onSave(month, form); onClose(); }} />
    </Modal>
  );
}

function WeeklyReviewModal({ trades, settings, disp, reviews, onSave, onClose, onOpenTrades }) {
  const formId = useId();
  const thisWeek = weekStart();
  const [ws, setWs] = useState(new Date().getDay() === 1 ? addDays(thisWeek, -7) : thisWeek);
  const we = addDays(ws, 6);
  const key = "week_" + ws;
  const closed = trades.filter(t => isClosed(t) && closedDate(t) >= ws && closedDate(t) <= we);
  const st = periodStats(closed, settings);

  const flagCounts = {};
  closed.forEach(t => activeFlagsOf(t).forEach(f => { const b = flagLabel(f); flagCounts[b] = (flagCounts[b] || 0) + 1; }));
  const defRisk = settings.defaultRiskPct ?? 1;
  const overRisk = closed.filter(t => { const r = riskPctOf(t, settings); return r != null && r > defRisk + 0.05 && t.grade !== "A"; }).length;
  if (overRisk > 0) flagCounts["Over default risk (not an A setup)"] = overRisk;
  const topFlags = Object.entries(flagCounts).sort((a, b) => b[1] - a[1]).slice(0, 4);

  const sorted = [...closed].sort((a, b) => netInr(b) - netInr(a));
  const bestT = sorted[0], worstT = sorted.length > 1 ? sorted[sorted.length - 1] : null;
  const tName = (t) => t ? `${nameOf(t)} ${amt(netInr(t), disp, { signed: true })}` : "—";

  const progress = [
    ["Graded", closed.filter(t => t.grade).length],
    ["Stops set (unlocks R)", closed.filter(t => +t.stopLoss > 0).length],
    ["Setup tagged", closed.filter(t => t.setupTag).length],
    ["Mood tagged", closed.filter(t => t.mood).length],
    ["Review questions answered", closed.filter(t => t.takeAgain).length],
  ];
  const allDone = progress.slice(0, 2).every(([, n]) => n >= closed.length);
  const QUESTIONS = [
    { key: "best", label: "Best trade — why did it work?", placeholder: bestT ? `e.g. ${tName(bestT)}` : "What went right?" },
    { key: "worst", label: "Worst trade — what went wrong?", placeholder: worstT ? `e.g. ${tName(worstT)}` : "What hurt the most?" },
    { key: "mistake", label: "Biggest repeated mistake", placeholder: topFlags[0] ? `Detected: "${topFlags[0][0]}" ${topFlags[0][1]}×` : "What pattern showed up?" },
    { key: "enforce", label: "One rule to enforce next week", placeholder: "One concrete change, not a list" },
    { key: "notes", label: "Anything else", placeholder: "Other observations" },
  ];
  return (
    <Modal title={`${fmtDay(ws)} – ${fmtDay(we)}`} eyebrow={reviews[key] ? "Weekly review · saved" : "Weekly review"} onClose={onClose} width={640} footer={reviewFooter(formId, onClose, "Save weekly review")}>
      <Segmented label="Week" options={[[addDays(thisWeek, -7), "Last week"], [thisWeek, "This week"]]} value={ws} onChange={setWs} className="inline" />
      <div style={{ height: 16 }} />
      {closed.length === 0 ? (
        <Empty icon="calendar" title="No closed trades this week">Import your Kite tradebook or add trades, then come back to review.</Empty>
      ) : (
        <>
          <ReviewStats st={st} disp={disp} />
          <div className="inset" style={{ marginBottom: 16, padding: "14px 16px" }}>
            <div className="between" style={{ marginBottom: 6 }}>
              <div className="nsf-card-title">Review progress</div>
              {!allDone && <Btn size="sm" variant="accent" onClick={onOpenTrades}>Open trades</Btn>}
            </div>
            {progress.map(([label, done]) => {
              const ok = done >= closed.length;
              return (
                <div key={label} className="between" style={{ padding: "6px 0", fontSize: 13 }}>
                  <span className="row" style={{ gap: 8 }}><span style={{ color: ok ? C.green : C.textD, display: "flex" }}><Icon name={ok ? "check" : "clock"} size={15} /></span>{label}</span>
                  <span className="tnum" style={{ color: ok ? C.green : C.textM }}>{done}/{closed.length}</span>
                </div>
              );
            })}
            <div className="between" style={{ padding: "8px 0 0", marginTop: 4, borderTop: `1px solid ${C.border}`, fontSize: 13 }}>
              <span className="muted">Missed setups logged (all time)</span><span className="tnum muted">{+settings.missedSetups || 0}</span>
            </div>
          </div>
          <div className="g2-fixed" style={{ gap: 8, marginBottom: 16 }}>
            <div className="inset" style={{ borderLeft: `3px solid ${C.green}` }}><div className="nsf-stat-label">Best trade</div><div className="tnum" style={{ fontSize: 14, fontWeight: 600, marginTop: 4 }}>{tName(bestT)}</div></div>
            <div className="inset" style={{ borderLeft: `3px solid ${C.red}` }}><div className="nsf-stat-label">Worst trade</div><div className="tnum" style={{ fontSize: 14, fontWeight: 600, marginTop: 4 }}>{tName(worstT)}</div></div>
          </div>
          {topFlags.length > 0 && (
            <Alert style={{ marginBottom: 18 }}>
              <div style={{ fontWeight: 650, color: C.amber, marginBottom: 4 }}>Patterns this week</div>
              {topFlags.map(([f, n]) => <div key={f} className="between" style={{ padding: "2px 0" }}><span>{f}</span><span className="tnum" style={{ color: C.amber, fontWeight: 700 }}>{n}×</span></div>)}
            </Alert>
          )}
        </>
      )}
      <ReviewForm key={ws} id={formId} questions={QUESTIONS} initial={reviews[key]} onSave={(form) => { onSave(key, form); onClose(); }} />
    </Modal>
  );
}


// ════════════════ DASHBOARD PIECES ════════════════
function WeeklyCeiling({ trades, settings, disp, kiteLive }) {
  const pctLimit = +settings.weeklyCeilingPct || 0;
  const cap = personalCapital(settings);
  if (pctLimit <= 0 || cap <= 0) return null;
  const ws = weekStart();
  const week = trades.filter(t => isClosed(t) && !PROP_PLATFORMS.includes(platformOf(t)) && closedDate(t) >= ws);
  const pnl = week.reduce((s, t) => s + netInr(t), 0);
  const limit = cap * pctLimit / 100;
  const used = Math.max(0, -pnl);
  const usedPct = limit > 0 ? used / limit : 0;
  const room = limit + pnl; // how much more you can lose this week before the ceiling
  const col = usedPct >= 1 ? C.red : usedPct >= 0.7 ? C.amber : C.green;
  const d = { ...disp, cap };
  // Open Kite positions at today's last sync: the week as it would stand if they were closed now.
  // Shown beside the realised figures, never mixed into them.
  const live = kiteSyncedToday(kiteLive) ? (kiteLive.positions || []) : [];
  const floating = live.reduce((s, p) => s + (+p.pnl || 0), 0);
  const ifClosed = pnl + floating, roomIf = limit + ifClosed;
  const usedIf = limit > 0 ? Math.max(0, -ifClosed) / limit : 0;
  const colIf = usedIf >= 1 ? C.red : usedIf >= 0.7 ? C.amber : C.green;
  const showLive = live.length > 0 && Math.abs(floating) >= 1;
  const worst = Math.max(usedPct, showLive ? usedIf : 0);
  const liveLine = showLive && (
    <div className="ceiling-live" role="note">
      <span>Open positions <span className="tnum" style={{ color: tone(floating) }}>{amt(floating, d, { signed: true })}</span> at {fmtClock(kiteLive.syncedAt)}</span>
      <span>If closed now: <span className="tnum" style={{ color: colIf, fontWeight: 650 }}>{usedIf >= 1 ? `ceiling hit, over by ${amt(-roomIf, d)}` : `${Math.round(usedIf * 100)}% used · ${amt(roomIf, d)} room`}</span></span>
    </div>
  );
  return (
    <Card title="Weekly loss ceiling" sub="Kite + Offline · resets every Monday" toneColor={worst >= 0.7 ? (worst >= 1 ? C.red : C.amber) : undefined}
      aside={<Badge color={C.textM}>{pctLimit}% · {amt(limit, d)}</Badge>}>
      {pnl >= 0 ? (
        <div className="g2-fixed">
          <Stat label="Banked this week" value={amt(pnl, d, { signed: true })} color={C.green} />
          <Stat label="Room before the ceiling" value={amt(room, d)} />
        </div>
      ) : (
        <>
          <div className="between" style={{ alignItems: "baseline", marginBottom: 10 }}>
            <div className="tnum" style={{ fontSize: 24, fontWeight: 700, color: col }}>{Math.round(usedPct * 100)}% used</div>
            <div style={{ fontSize: 13, color: usedPct >= 1 ? C.red : C.textM, textAlign: "right" }}>{usedPct >= 1 ? <>Ceiling hit · over by <span className="tnum">{amt(-room, d)}</span></> : <><span className="tnum">{amt(room, d)}</span> left</>}</div>
          </div>
          <Meter value={usedPct * 100} color={col} label="Weekly loss ceiling used" />
          <div className="nsf-hint" style={{ marginTop: 8 }}>Lost <span className="tnum">{amt(used, d)}</span> of <span className="tnum">{amt(limit, d)}</span> since Monday.{usedPct >= 1 ? " Stop for the week." : ""}</div>
        </>
      )}
      {liveLine}
    </Card>
  );
}

// Read-only snapshot. Floating P&L never enters your stats until the trade closes.
// Counts up/down to a new value (skipped when the person prefers reduced motion)
function AnimatedNumber({ value, format }) {
  const [shown, setShown] = useState(value);
  const fromRef = useRef(value);
  useEffect(() => {
    const from = fromRef.current, to = value;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const dur = reduce || !isFinite(from) || !isFinite(to) || from === to ? 0 : 650;
    let raf, start;
    const step = (ts) => {
      if (start == null) start = ts;
      const k = dur ? Math.min(1, (ts - start) / dur) : 1;
      const v = k >= 1 ? to : from + (to - from) * (1 - Math.pow(1 - k, 3));
      fromRef.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span>{format(shown)}</span>;
}

// "Needs you": the few things worth doing next, each one tap away
// Review nudges cover the current review window (this week + last week). An imported history full of ungraded
// trades is a backlog for the Trades page, not something that needs you today.
const reviewWindowStart = () => addDays(weekStart(), -7);
const needsYouItems = ({ trades, kiteLive, reviews }) => {
  const closed = trades.filter(isClosed);
  const since = reviewWindowStart();
  const recent = closed.filter(t => closedDate(t) >= since);
  const items = [];
  const stale = trades.filter(t => staleOf(t, kiteLive)).length;
  if (stale) items.push({ kind: "close", text: `${stale} position${stale !== 1 ? "s" : ""} need${stale === 1 ? "s" : ""} an exit`, action: "Fix", tone: C.amber });
  const ungraded = recent.filter(t => !t.grade).length;
  if (ungraded) items.push({ kind: "grade", since, text: `Grade ${ungraded} recent trade${ungraded !== 1 ? "s" : ""}`, action: "Review" });
  const noStop = recent.filter(t => !(+t.stopLoss > 0)).length;
  if (noStop) items.push({ kind: "stops", since, text: `${noStop} recent trade${noStop !== 1 ? "s have" : " has"} no stop`, action: "Add" });
  const d = new Date();
  const lastWeek = addDays(weekStart(), -7);
  if (reviews && !reviews["week_" + lastWeek] && !reviews["week_" + weekStart()] && closed.some(t => closedDate(t) >= lastWeek && closedDate(t) < weekStart())) items.push({ kind: "weekly", text: "Last week's review", action: "Start" });
  const lastMonth = shiftMonth(today().slice(0, 7), -1);
  if (reviews && d.getDate() <= 10 && !reviews[lastMonth] && closed.some(t => closedDate(t).startsWith(lastMonth))) items.push({ kind: "monthly", text: `${new Date(d.getFullYear(), d.getMonth() - 1, 1).toLocaleDateString("en-GB", { month: "long" })} review`, action: "Start" });
  return items;
};
function NeedsYou({ items, onAction }) {
  return (
    <Card title="Needs you" sub={items.length ? null : "All caught up."}>
      {items.length > 0 && (
        <div>
          {items.map(it => (
            <button key={it.kind} type="button" className="need-row" onClick={() => onAction(it)}>
              <span className="row" style={{ gap: 10, minWidth: 0 }}><span className="need-dot" style={{ background: it.tone || C.accent }} aria-hidden="true" /><span>{it.text}</span></span>
              <span className="need-action">{it.action}<Icon name="chevR" size={15} /></span>
            </button>
          ))}
        </div>
      )}
      {!items.length && <div className="row" style={{ color: C.green, fontSize: 14 }}><Icon name="check" /> Nothing to review right now.</div>}
    </Card>
  );
}

// An "open" Kite position that can't really be open: its contract has expired, or today's Kite sync doesn't have it.
const kiteSyncedToday = (kiteLive) => !!kiteLive?.syncedAt && ymd(new Date(kiteLive.syncedAt)) === today();
const staleOf = (t, kiteLive) => {
  if (t.status !== "Open" || t.source !== "kite_import") return null;
  if (t.expiry && t.expiry < today()) return { kind: "expired", label: `Expired ${fmtDay(t.expiry)}`, date: t.expiry };
  if (kiteSyncedToday(kiteLive) && !(kiteLive.positions || []).some(p => p.sym === t.stockName)) return { kind: "gone", label: "Closed in Kite", date: today() };
  return null;
};

function OpenPositions({ trades, disp, onCloseManual, onSettle, kiteLive, onKiteSync, kiteBusy }) {
  const open = trades.filter(t => t.status === "Open" && !t.isPaper);
  const [closing, setClosing] = useState(null);
  const [exitPx, setExitPx] = useState("");
  const [exitDt, setExitDt] = useState(today());
  const live = kiteLive?.positions || [];
  const liveBySym = new Map(live.map(p => [p.sym, p]));
  const matched = new Set(open.filter(t => platformOf(t) === "Kite" && liveBySym.has(t.stockName)).map(t => t.stockName));
  const extra = live.filter(p => !matched.has(p.sym));
  const count = open.length + extra.length;
  if (count === 0) return null;
  const syncedLabel = kiteLive?.syncedAt ? `Kite ${fmtClock(kiteLive.syncedAt)}` : null;
  const stale = open.filter(t => staleOf(t, kiteLive));
  return (
    <Card title={`Open positions · ${count}`} sub={stale.length ? `${stale.length} can't still be open — close ${stale.length === 1 ? "it" : "them"} to count the P&L.` : "Floating P&L isn't counted in your stats until the trade closes."}
      toneColor={stale.length ? C.amber : undefined}
      aside={onKiteSync && <Btn size="sm" variant="ghost" icon="refresh" onClick={onKiteSync} disabled={kiteBusy}>{kiteBusy ? "Syncing…" : "Sync Kite"}</Btn>}>
      <div id="open-positions">
        {open.map(t => {
          const qtyOpen = t.openQty || +t.qty || 0;
          const lp = platformOf(t) === "Kite" ? liveBySym.get(t.stockName) : null;
          const fl = lp ? lp.pnl : t.floatingPnl != null ? t.floatingPnl * fxOf(t) : null;
          const st = staleOf(t, kiteLive);
          const canClose = t.source === "manual" || !!st;
          return (
            <div key={t.id} className="list-row" style={{ flexWrap: "wrap" }}>
              <div style={{ minWidth: 0, flex: "1 1 180px" }}>
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}><span className="row-title">{nameOf(t)}</span><Badge color={t.direction === "Long" ? C.green : C.red}>{t.direction}</Badge>{st && <Badge color={C.amber}>{st.label}</Badge>}</div>
                <div className="row-meta tnum">{platformOf(t)} · {qtyOpen} @ {px(t.entry, isUsd(t))} · since {fmtDay(t.date)}{+t.stopLoss > 0 ? ` · SL ${px(t.stopLoss, isUsd(t))}` : ""}</div>
              </div>
              <div className="row" style={{ gap: 10 }}>
                <div style={{ textAlign: "right" }}>
                  <div className="tnum" style={{ fontSize: 14, fontWeight: 650, color: fl == null ? C.textD : tone(fl) }}>{fl == null ? "—" : amt(fl, disp, { signed: true })}</div>
                  <div className="row-meta">{lp ? `LTP ${px(lp.last)} · ${syncedLabel}` : st ? "exit missing" : t.source === "manual" ? "manual" : "from import"}</div>
                </div>
                {canClose && closing !== t.id && <Btn size="sm" variant={st ? "accent" : "ghost"} onClick={() => { setClosing(t.id); setExitPx(""); setExitDt(st?.date || today()); }}>Close</Btn>}
              </div>
              {closing === t.id && (
                <form className="stack" style={{ flexBasis: "100%", gap: 8, marginTop: 4 }}
                  onSubmit={(e) => { e.preventDefault(); if (!exitPx) return; if (st) onSettle(t, exitPx, exitDt); else onCloseManual(t, exitPx, exitDt); setClosing(null); }}>
                  {st && <p className="nsf-hint">{st.kind === "expired" ? "Enter the final settlement price from your contract note or Console P&L. " : "If you closed it with a normal trade, uploading the tradebook CSV up to today fixes it exactly. Otherwise enter your exit here. "}This adds the missing exit.</p>}
                  <div className="row" style={{ flexWrap: "wrap", alignItems: "flex-end", gap: 8 }}>
                    <Input label={st?.kind === "expired" ? "Settlement price" : "Exit price"} type="number" value={exitPx} onChange={e => setExitPx(e.target.value)} placeholder="0.00" wrapStyle={{ flex: "1 1 120px" }} autoFocus />
                    <Input label="Exit date" type="date" value={exitDt} onChange={e => setExitDt(e.target.value)} wrapStyle={{ flex: "1 1 140px" }} />
                    <div className="row" style={{ gap: 6 }}>
                      <Btn type="submit" variant="primary" disabled={!exitPx}>Close trade</Btn>
                      <Btn variant="quiet" onClick={() => setClosing(null)}>Cancel</Btn>
                    </div>
                  </div>
                </form>
              )}
            </div>
          );
        })}
        {extra.map(p => (
          <div key={"k-" + p.sym} className="list-row">
            <div style={{ minWidth: 0 }}>
              <div className="row" style={{ gap: 8 }}><span className="row-title">{p.sym}</span><Badge color={p.qty > 0 ? C.green : C.red}>{p.qty > 0 ? "Long" : "Short"}</Badge></div>
              <div className="row-meta tnum">Kite · {Math.abs(p.qty)} @ {px(p.avg)} · {p.product} · not in your trade history yet</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="tnum" style={{ fontSize: 14, fontWeight: 650, color: tone(p.pnl) }}>{amt(p.pnl, disp, { signed: true })}</div>
              <div className="row-meta">LTP {px(p.last)} · {syncedLabel}</div>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

const PERIODS = [["today", "Today"], ["week", "Week"], ["month", "Month"], ["3m", "3M"], ["ytd", "YTD"], ["all", "All"], ["custom", "Custom"]];
const PERIOD_NAMES = { today: "today", week: "this week", month: "this month", "3m": "last 3 months", ytd: "this year", all: "all time" };
const periodStartOf = (p) => ({ today: today(), week: weekStart(), month: monthStart(), "3m": addDays(today(), -90), ytd: today().slice(0, 4) + "-01-01", all: "0000" })[p] || monthStart();
const CHARGE_PARTS = [["stt", "STT"], ["exchange", "Exchange charges"], ["gst", "GST"], ["stamp", "Stamp duty"], ["brokerage", "Brokerage"], ["sebi", "SEBI fee"]];
// Indian financial year (April–March) containing a date, shifted by `back` years
const fyRange = (back = 0) => {
  const d = today(), y = +d.slice(0, 4) - (d.slice(5, 7) < "04" ? 1 : 0) - back;
  return { from: `${y}-04-01`, to: `${y + 1}-03-31` };
};
const fmtRangeDay = (d) => new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
// [from, to] for any period; custom ranges are stored as { from, to } and tolerate a reversed pick
const periodRange = (p, custom) => {
  if (p !== "custom") return [periodStartOf(p), "9999"];
  const a = custom?.from || "0000", b = custom?.to || "9999";
  return a <= b ? [a, b] : [b, a];
};
const periodName = (p, custom) => {
  if (p !== "custom") return PERIOD_NAMES[p] || PERIOD_NAMES.month;
  const [a, b] = periodRange(p, custom);
  if (a === "0000" && b === "9999") return "all time";
  if (a === "0000") return `up to ${fmtRangeDay(b)}`;
  if (b === "9999") return `since ${fmtRangeDay(a)}`;
  return a === b ? `on ${fmtRangeDay(a)}` : `${fmtRangeDay(a)} – ${fmtRangeDay(b)}`;
};

function Dashboard({ kiteLive, onKiteSync, kiteBusy, trades, allTrades, settings, setSettings, disp, account, setAccount, reviews, onCloseManual, onSettle, onNeed, go, onAdd }) {
  const [period, setPeriod] = usePersisted("nsf_period", "month");
  const [range, setRange] = usePersisted("nsf_range", { from: monthStart(), to: today() });
  const [tab, setTab] = usePersisted("nsf_dash_tab", "overview");
  const [breakdownTab, setBreakdownTab] = useState("instrument");
  const [calMonth, setCalMonth] = useState(today().slice(0, 7));

  if (allTrades.length === 0) {
    return (
      <Card>
        <Empty icon="zap" title="Welcome to NSF²" action={<>
          <Btn variant="primary" icon="upload" onClick={() => go("import")}>Import Kite tradebook</Btn>
          <Btn icon="plus" onClick={onAdd}>Add a trade</Btn>
        </>}>Bring in your trades and this page turns into your weekly mirror: P&L, discipline, fear cost and what each setup really earns.</Empty>
      </Card>
    );
  }

  const closedTrades = trades.filter(isClosed);
  const [rFrom, rTo] = periodRange(period, range);
  const filtered = closedTrades.filter(t => { const d = closedDate(t); return d >= rFrom && d <= rTo; });
  const net = (t) => netInr(t);

  // ── KPIs ──
  const totalNet = filtered.reduce((s, t) => s + net(t), 0);
  const totalGross = filtered.reduce((s, t) => s + grossInr(t), 0);
  const totalCharges = filtered.reduce((s, t) => s + chargesInr(t), 0);
  const chargeParts = Object.fromEntries(CHARGE_PARTS.map(([k]) => [k, 0]));
  filtered.forEach(t => { if (isUsd(t)) return; const c = calcCharges(t); CHARGE_PARTS.forEach(([k]) => { chargeParts[k] += c[k] || 0; }); });
  const wins = filtered.filter(t => net(t) > 0);
  const losses = filtered.filter(t => net(t) < 0);
  const winSum = wins.reduce((s, t) => s + net(t), 0);
  const lossSum = Math.abs(losses.reduce((s, t) => s + net(t), 0));
  const winRate = filtered.length ? wins.length / filtered.length * 100 : null;
  const avgWin = wins.length ? winSum / wins.length : null;
  const avgLoss = losses.length ? lossSum / losses.length : null;
  const profitFactor = lossSum > 0 ? winSum / lossSum : wins.length ? Infinity : null;
  const expectancy = filtered.length ? totalNet / filtered.length : null;

  // ── Discipline ──
  const cleanTrades = filtered.filter(t => activeFlagsOf(t).length === 0);
  const flaggedTrades = filtered.filter(t => activeFlagsOf(t).length > 0);
  const adherence = filtered.length ? cleanTrades.length / filtered.length * 100 : null;
  const cleanPnl = cleanTrades.reduce((s, t) => s + net(t), 0);
  const flaggedPnl = flaggedTrades.reduce((s, t) => s + net(t), 0);
  const cleanWR = cleanTrades.length ? cleanTrades.filter(t => net(t) > 0).length / cleanTrades.length * 100 : 0;
  const flaggedWR = flaggedTrades.length ? flaggedTrades.filter(t => net(t) > 0).length / flaggedTrades.length * 100 : 0;
  let discStreak = 0;
  for (const t of [...closedTrades].sort((a, b) => closedDate(b).localeCompare(closedDate(a)))) { if (activeFlagsOf(t).length === 0) discStreak++; else break; }

  // ── Fear cost + mood ──
  let leftOnTable = 0, earlyCount = 0, stopLeak = 0, stopCount = 0, tiltLoss = 0, tiltCount = 0;
  const moodAgg = {};
  filtered.forEach(t => {
    const entry = +t.entry, sl = +t.stopLoss, exit_ = +t.exitPrice, qty = +t.qty;
    const mult = +t.multiplier || CONTRACT_MULTIPLIERS[t.market] || 1;
    const isLong = t.direction === "Long";
    const flags = activeFlagsOf(t);
    if (flags.some(f => f.startsWith("Closed early")) && entry && exit_ && t.target) {
      const captured = isLong ? exit_ - entry : entry - exit_;
      const potential = isLong ? +t.target - entry : entry - +t.target;
      if (potential > captured && captured > 0) { leftOnTable += (potential - captured) * qty * mult * fxOf(t); earlyCount++; }
    }
    if (flags.includes("SL not followed") && entry && sl && exit_) {
      const plannedLoss = Math.abs(entry - sl) * qty * mult * fxOf(t);
      const actualLoss = Math.max(0, -net(t));
      if (actualLoss > plannedLoss) { stopLeak += actualLoss - plannedLoss; stopCount++; }
    }
    const isTilt = t.reentryVerdict === "tilt" || (flags.some(f => f.startsWith("Tilt re-entry")) && t.reentryVerdict !== "genuine");
    if (isTilt && net(t) < 0) { tiltLoss += -net(t); tiltCount++; }
    if (t.mood) {
      const m = moodAgg[t.mood] = moodAgg[t.mood] || { rSum: 0, rCount: 0, pnl: 0, n: 0 };
      const r = rMultipleOf(t);
      if (r != null) { m.rSum += r; m.rCount++; }
      m.pnl += net(t); m.n++;
    }
  });
  const missedCount = +settings.missedSetups || 0;
  const totalFear = leftOnTable + stopLeak + tiltLoss;

  // ── Streaks ──
  const chrono = [...closedTrades].sort((a, b) => closedDate(a).localeCompare(closedDate(b)) || (a.entryTime || "").localeCompare(b.entryTime || ""));
  let maxWin = 0, maxLoss = 0, w = 0, l = 0;
  chrono.forEach(t => { if (net(t) > 0) { w++; l = 0; maxWin = Math.max(maxWin, w); } else { l++; w = 0; maxLoss = Math.max(maxLoss, l); } });
  const curStreak = w > 0 ? w : -l;

  // ── Equity (all time, this account) ──
  const equityData = [];
  for (const t of chrono) equityData.push({ date: closedDate(t), pnl: (equityData.length ? equityData[equityData.length - 1].pnl : 0) + net(t) });
  const running = equityData.length ? equityData[equityData.length - 1].pnl : 0;

  // ── Calendar (all closed trades — the month arrows pick the month) ──
  const calData = {};
  closedTrades.forEach(t => { const d = closedDate(t); if (d) calData[d] = (calData[d] || 0) + net(t); });
  const [calY, calM] = calMonth.split("-").map(Number);
  const daysInMonth = new Date(calY, calM, 0).getDate();
  const lead = (new Date(calY, calM - 1, 1).getDay() + 6) % 7; // Monday-first
  const monthTotal = Object.entries(calData).filter(([d]) => d.startsWith(calMonth)).reduce((s, [, v]) => s + v, 0);
  const monthDays = Object.keys(calData).filter(d => d.startsWith(calMonth));

  // ── Weeks ──
  const ws0 = weekStart();
  const weeks = Array.from({ length: 6 }, (_, i) => {
    const ws = addDays(ws0, -7 * i), we = addDays(ws, 7);
    const wt = closedTrades.filter(t => closedDate(t) >= ws && closedDate(t) < we);
    return { label: i === 0 ? "This week" : i === 1 ? "Last week" : fmtDay(ws), pnl: wt.reduce((a, t) => a + net(t), 0), n: wt.length };
  }).reverse();
  const maxWeek = Math.max(1, ...weeks.map(x => Math.abs(x.pnl)));

  // ── Breakdown ──
  const keyFns = {
    instrument: t => nameOf(t),
    setup: t => t.setupTag || "No setup",
    segment: t => t.isOption ? "Options" : isUsd(t) ? "Prop (USD)" : (t.segment === "COM" || (t.market || "").startsWith("MCX")) ? "MCX commodities" : t.segment === "EQ_DELIVERY" || t.market === "Stocks" ? "Equity" : "Index / stock futures",
    account: t => platformOf(t),
  };
  const bd = {};
  filtered.forEach(t => { const k = keyFns[breakdownTab](t); const b = bd[k] = bd[k] || { n: 0, w: 0, pnl: 0 }; b.n++; if (net(t) > 0) b.w++; b.pnl += net(t); });
  const bdRows = Object.entries(bd).sort((a, b) => b[1].pnl - a[1].pnl);
  const bdMax = Math.max(1, ...bdRows.map(([, d]) => Math.abs(d.pnl)));

  const bySetup = {};
  filtered.forEach(t => {
    const k = t.setupTag || "No setup";
    const b = bySetup[k] = bySetup[k] || { n: 0, w: 0, pnl: 0, rSum: 0, rCount: 0 };
    b.n++; if (net(t) > 0) b.w++; b.pnl += net(t);
    const r = rMultipleOf(t); if (r != null) { b.rSum += r; b.rCount++; }
  });
  const setupRows = Object.entries(bySetup).sort((a, b) => b[1].pnl - a[1].pnl);

  // ── R distribution ──
  const buckets = [["≤ −2R", -Infinity, -2, C.red], ["−2 to −1R", -2, -1, C.red], ["−1 to 0R", -1, 0, C.red], ["0 to 1R", 0, 1, C.green], ["1 to 2R", 1, 2, C.green], ["2 to 3R", 2, 3, C.green], ["≥ 3R", 3, Infinity, C.green]].map(([label, min, max, color]) => ({ label, min, max, color, n: 0 }));
  let rCounted = 0;
  filtered.forEach(t => { const r = rMultipleOf(t); if (r == null) return; rCounted++; (buckets.find(b => r > b.min && r <= b.max) || buckets[0]).n++; });
  const maxBucket = Math.max(1, ...buckets.map(b => b.n));

  // ── Monthly consistency ──
  const byMonth = {};
  closedTrades.forEach(t => { const m = closedDate(t).slice(0, 7); if (m) byMonth[m] = (byMonth[m] || 0) + net(t); });
  const months = Object.entries(byMonth).sort((a, b) => a[0].localeCompare(b[0]));
  const profitableMonths = months.filter(([, p]) => p > 0).length;

  const flagCounts = {};
  filtered.forEach(t => activeFlagsOf(t).forEach(f => { const k = flagLabel(f); flagCounts[k] = (flagCounts[k] || 0) + 1; }));
  const flagEntries = Object.entries(flagCounts).sort((a, b) => b[1] - a[1]);

  const pName = periodName(period, range);
  const money = (n, o) => amt(n, disp, o);
  const ceiling = account === "All" || !PROP_PLATFORMS.includes(account);
  const hasOpen = trades.some(t => t.status === "Open" && !t.isPaper) || !!kiteLive?.positions?.length;
  const hasCeiling = ceiling && +settings.weeklyCeilingPct > 0 && personalCapital(settings) > 0;

  // Running net P&L inside the selected period, for the hero sparkline
  const periodCurve = [];
  [...filtered].sort((a, b) => closedDate(a).localeCompare(closedDate(b)) || (a.entryTime || "").localeCompare(b.entryTime || ""))
    .forEach(t => periodCurve.push({ v: (periodCurve.length ? periodCurve[periodCurve.length - 1].v : 0) + net(t) }));
  if (periodCurve.length) periodCurve.unshift({ v: 0 });
  const capBase = account !== "All" && PROP_PLATFORMS.includes(account) ? capitalFor(settings, account) : personalCapital(settings);
  const retPct = capBase > 0 && filtered.length ? totalNet / capBase * 100 : null;
  const tiles = [
    { label: "Win rate", value: winRate, fmtV: v => pct(v), color: winRate == null ? C.textD : winRate >= 55 ? C.green : winRate >= 40 ? C.amber : C.red, sub: filtered.length ? `${wins.length}W · ${losses.length}L` : "—" },
    { label: "Profit factor", value: profitFactor === Infinity ? null : profitFactor, fmtV: v => profitFactor === Infinity ? "∞" : v == null ? "—" : v.toFixed(2), color: profitFactor == null ? C.textD : profitFactor >= 1.5 ? C.green : profitFactor >= 1 ? C.amber : C.red, sub: "Wins ÷ losses" },
    { label: "Trades", value: filtered.length, fmtV: v => String(Math.round(v)), sub: `${cleanTrades.length} clean` },
    { label: "Expectancy", value: expectancy, fmtV: v => v == null ? "—" : money(v, { signed: true }), color: expectancy == null ? C.textD : tone(expectancy), sub: "Net per trade" },
    { label: "Average win", value: avgWin, fmtV: v => v == null ? "—" : money(v), color: avgWin == null ? C.textD : C.green, sub: wins.length ? `${wins.length} trade${wins.length !== 1 ? "s" : ""}` : "—" },
    { label: "Average loss", value: avgLoss == null ? null : -avgLoss, fmtV: v => v == null ? "—" : money(v), color: avgLoss == null ? C.textD : C.red, sub: losses.length ? `${losses.length} trade${losses.length !== 1 ? "s" : ""}` : "—" },
  ];
  const needs = needsYouItems({ trades, kiteLive, reviews, account });

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="toolbar">
        <AccountBar account={account} setAccount={setAccount} />
        <Segmented label="Period" options={PERIODS} value={period} onChange={setPeriod} className="seg-auto" />
      </div>
      {period === "custom" && (() => {
        const fy = fyRange(0), lfy = fyRange(1);
        const quick = [["This FY", fy], ["Last FY", lfy], ["Last 30 days", { from: addDays(today(), -30), to: today() }]];
        return (
          <div className="range-bar" role="group" aria-label="Custom date range">
            <Input type="date" label="From" value={range.from} max={range.to || undefined} onChange={e => setRange(r => ({ ...r, from: e.target.value }))} wrapClass="range-field" />
            <Input type="date" label="To" value={range.to} min={range.from || undefined} onChange={e => setRange(r => ({ ...r, to: e.target.value }))} wrapClass="range-field" />
            <div className="range-quick">
              {quick.map(([l, v]) => <Chip key={l} on={range.from === v.from && range.to === v.to} onClick={() => setRange(v)}>{l}</Chip>)}
            </div>
          </div>
        );
      })()}

      {/* Hero: the one number that matters, with its curve */}
      <section className="nsf-card hero" aria-label={`Net P&L ${pName}`}>
        <div className="hero-main">
          <div className="nsf-stat-label">Net P&amp;L after charges &amp; taxes · {pName}{account !== "All" ? ` · ${account}` : ""}</div>
          <div className="hero-value tnum" style={{ color: filtered.length ? tone(totalNet) : C.textD }}>
            <AnimatedNumber value={totalNet} format={v => money(v, { signed: true })} />
          </div>
          <div className="hero-sub">
            {filtered.length ? <>
              <span>Gross <span className="tnum">{money(totalGross, { signed: true })}</span></span>
              <span>Charges &amp; taxes <span className="tnum">{money(-totalCharges)}</span></span>
              {retPct != null && disp.mode !== "hidden" && <span className="tnum" style={{ color: tone(retPct) }}>{retPct >= 0 ? "+" : "−"}{Math.abs(retPct).toFixed(2)}% of capital</span>}
            </> : <span>No closed trades {pName}</span>}
          </div>
        </div>
        <div className="hero-chart" aria-hidden="true">
          {periodCurve.length > 1 && (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={periodCurve} margin={{ top: 6, right: 0, bottom: 0, left: 0 }} accessibilityLayer={false}>
                <defs><linearGradient id="heroFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={totalNet >= 0 ? C.green : C.red} stopOpacity={0.25} /><stop offset="100%" stopColor={totalNet >= 0 ? C.green : C.red} stopOpacity={0} /></linearGradient></defs>
                <ReferenceLine y={0} stroke={C.borderH} strokeDasharray="3 4" />
                <Area type="monotone" dataKey="v" stroke={totalNet >= 0 ? C.green : C.red} strokeWidth={2} fill="url(#heroFill)" dot={false} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* Six equal tiles */}
      <div className="tiles" role="list" aria-label="Key numbers">
        {tiles.map(t => (
          <div key={t.label} className="tile" role="listitem" data-stat={t.label}>
            <div className="nsf-stat-label">{t.label}</div>
            <div className="tile-value tnum" style={t.color ? { color: t.color } : undefined}>{t.value == null ? t.fmtV(null) : <AnimatedNumber value={t.value} format={t.fmtV} />}</div>
            <div className="nsf-stat-sub">{t.sub}</div>
          </div>
        ))}
      </div>

      <div className={cx("overview-grid", !hasOpen && "no-open")}>
        {hasOpen && <OpenPositions trades={trades} disp={disp} onCloseManual={onCloseManual} onSettle={onSettle} kiteLive={kiteLive} onKiteSync={onKiteSync} kiteBusy={kiteBusy} />}
        <div className="stack side-stack" style={{ gap: 16 }}>
          <NeedsYou items={needs} onAction={onNeed} />
          {hasCeiling && <WeeklyCeiling trades={allTrades} settings={settings} disp={disp} kiteLive={kiteLive} />}
        </div>
      </div>

      <Segmented label="Dashboard section" options={[["overview", "Overview"], ["discipline", "Discipline"], ["breakdown", "Breakdown"]]} value={tab} onChange={setTab} />

      {tab === "overview" && (
        <div className="g2">
          <Card className="span-all" title="Equity curve" sub={`Cumulative net P&L · all time${account !== "All" ? ` · ${account}` : ""}`}
            aside={equityData.length > 0 && <div className="tnum" style={{ fontSize: 15, fontWeight: 650, color: tone(running) }}>{money(running, { signed: true })}</div>}>
            {equityData.length > 1 ? (
              <div style={{ height: 220, marginLeft: -6 }} role="img" aria-label={`Equity curve from ${fmtDay(equityData[0].date)} to ${fmtDay(equityData[equityData.length - 1].date)}, ending at ${money(running, { signed: true })}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={equityData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <defs>
                      <linearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={running >= 0 ? C.green : C.red} stopOpacity={0.28} />
                        <stop offset="100%" stopColor={running >= 0 ? C.green : C.red} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="2 6" stroke={C.border} vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: C.textD }} tickLine={false} axisLine={false} minTickGap={36} tickFormatter={d => fmtDay(d)} />
                    <YAxis tick={{ fontSize: 11, fill: C.textD, fontFamily: F_MONO }} tickLine={false} axisLine={false} width={disp.mode === "hidden" ? 8 : 58} tickFormatter={v => disp.mode === "hidden" ? "" : axisAmt(v, disp)} />
                    <ReferenceLine y={0} stroke={C.borderH} strokeDasharray="4 4" />
                    <Tooltip cursor={{ stroke: C.borderH }} contentStyle={{ background: C.surface3, border: `1px solid ${C.borderH}`, borderRadius: 10, fontSize: 12, color: C.text }} labelStyle={{ color: C.textM, marginBottom: 2 }}
                      labelFormatter={d => fmtDay(d, { weekday: "short", day: "numeric", month: "short", year: "numeric" })} formatter={(v) => [amt(v, disp, { signed: true }), "Cumulative net"]} />
                    <Area type="monotone" dataKey="pnl" stroke={running >= 0 ? C.green : C.red} strokeWidth={2} fill="url(#eqFill)" dot={false} activeDot={{ r: 4, strokeWidth: 0 }} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : <p className="nsf-hint">The curve appears after your second closed trade.</p>}
          </Card>

          <Card title="Calendar" sub={monthDays.length ? <>{monthDays.length} trading day{monthDays.length !== 1 ? "s" : ""} · <span className="tnum" style={{ color: tone(monthTotal) }}>{money(monthTotal, { signed: true })}</span></> : "No closed trades this month"}
            aside={<div className="row" style={{ gap: 2 }}>
              <IconBtn icon="chevL" label="Previous month" className="sm" onClick={() => setCalMonth(shiftMonth(calMonth, -1))} />
              <span style={{ fontSize: 13, fontWeight: 600, minWidth: 92, textAlign: "center" }} aria-live="polite">{new Date(calY, calM - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "numeric" })}</span>
              <IconBtn icon="chevR" label="Next month" className="sm" onClick={() => setCalMonth(shiftMonth(calMonth, 1))} disabled={calMonth >= today().slice(0, 7)} />
            </div>}>
            <div className="cal" role="list" aria-label={`Daily net P&L, ${new Date(calY, calM - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}`}>
              {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <div key={i} className="cal-dow" aria-hidden="true">{d}</div>)}
              {Array.from({ length: lead }).map((_, i) => <div key={"e" + i} aria-hidden="true" />)}
              {Array.from({ length: daysInMonth }).map((_, i) => {
                const day = i + 1;
                const ds = `${calMonth}-${pad2(day)}`;
                const p = calData[ds];
                const has = p !== undefined;
                const label = `${fmtDay(ds, { weekday: "long", day: "numeric", month: "long" })}: ${has ? money(p, { signed: true }) : "no trades"}`;
                return (
                  <div key={day} role="listitem" title={label} className={cx("cal-day", ds === today() && "today", has && (p >= 0 ? "win" : "loss"))}>
                    <span className="sr-only">{label}</span>
                    <span className="d" aria-hidden="true">{day}</span>
                    {has && disp.mode !== "hidden" && <span className="p" aria-hidden="true">{disp.mode === "numbers" ? (p < 0 ? "−" : "+") + fmtAbs(Math.abs(p), "").replace(/\.\d+(?=[KL])/, "") : amt(p, disp, { signed: true }).replace(/(\.\d)\d/, "$1")}</span>}
                  </div>
                );
              })}
            </div>
          </Card>

          <div className="stack" style={{ gap: 16 }}>
            <Card title="Week by week" sub="Net P&L, last six weeks">
              <div className="stack" style={{ gap: 10 }}>
                {weeks.map(x => (
                  <div key={x.label} className="row" style={{ gap: 10 }}>
                    <span style={{ fontSize: 12, color: C.textM, width: 72, flexShrink: 0 }}>{x.label}</span>
                    <div className="hbar" aria-hidden="true"><span style={{ width: `${Math.abs(x.pnl) / maxWeek * 100}%`, background: x.pnl >= 0 ? C.green : C.red }} /></div>
                    <span className="tnum" style={{ fontSize: 13, fontWeight: 650, color: x.n ? tone(x.pnl) : C.textD, width: 78, textAlign: "right", flexShrink: 0 }}>{x.n ? money(x.pnl, { signed: true }) : "—"}</span>
                  </div>
                ))}
              </div>
            </Card>
            <Card title="Streaks" sub="All time, this account">
              <div className="g3-fixed">
                <Stat size="sm" label="Current" value={chrono.length ? (curStreak > 0 ? `${curStreak}W` : `${-curStreak}L`) : "—"} color={curStreak > 0 ? C.green : curStreak < 0 ? C.red : C.textD} />
                <Stat size="sm" label="Best run" value={`${maxWin}W`} color={C.green} />
                <Stat size="sm" label="Worst run" value={`${maxLoss}L`} color={C.red} />
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab !== "overview" && filtered.length === 0 && (
        <Card><Empty icon="calendar" title={`No closed trades ${pName}`} action={period !== "all" && <Btn onClick={() => setPeriod("all")}>Show all time</Btn>}>Pick a longer period above to see your {tab}.</Empty></Card>
      )}

      {tab === "discipline" && filtered.length > 0 && (
        <div className="g2" style={{ alignItems: "start" }}>
          <Card title="Adherence" sub={`Trades with no active behaviour flags · ${pName}`}>
            <div className="g2-fixed" style={{ marginBottom: 14 }}>
              <Stat size="lg" label="Clean trades" value={pct(adherence)} color={adherence >= 80 ? C.green : adherence >= 60 ? C.amber : C.red} sub={`${cleanTrades.length} of ${filtered.length}`} />
              <Stat size="lg" label="Clean streak" value={discStreak} color={discStreak >= 5 ? C.green : C.text} sub="in a row, all time" />
            </div>
            <Meter value={adherence} color={adherence >= 80 ? C.green : adherence >= 60 ? C.amber : C.red} label="Adherence" />
            {flaggedTrades.length > 0 && (
              <>
                <div className="g2-fixed" style={{ gap: 8, marginTop: 16 }}>
                  <div className="inset" style={{ borderLeft: `3px solid ${C.green}` }}><Stat size="sm" label={`Clean · ${cleanTrades.length}`} value={money(cleanPnl, { signed: true })} color={tone(cleanPnl)} sub={`${cleanWR.toFixed(0)}% win rate`} /></div>
                  <div className="inset" style={{ borderLeft: `3px solid ${C.red}` }}><Stat size="sm" label={`Flagged · ${flaggedTrades.length}`} value={money(flaggedPnl, { signed: true })} color={tone(flaggedPnl)} sub={`${flaggedWR.toFixed(0)}% win rate`} /></div>
                </div>
                <p className="nsf-hint" style={{ marginTop: 10 }}>{flaggedPnl < cleanPnl ? "Flagged trades are dragging results down — discipline pays." : "Flagged trades held up this period. Small samples can be luck; watch the trend."}</p>
              </>
            )}
          </Card>

          <Card title="Fear cost" sub="What your three fear patterns cost you" toneColor={totalFear > 0 ? C.red : undefined}
            aside={totalFear > 0 && <div className="tnum" style={{ fontSize: 17, fontWeight: 700, color: C.red }}>{money(-totalFear)}</div>}>
            <div>
              {tiltLoss > 0 && <div className="list-row"><div><div style={{ fontSize: 14 }}>Tilt re-entries after a stop</div><div className="row-meta">{tiltCount} re-entr{tiltCount !== 1 ? "ies" : "y"} that lost</div></div><span className="tnum" style={{ fontWeight: 650, color: C.red }}>{money(-tiltLoss)}</span></div>}
              {leftOnTable > 0 && <div className="list-row"><div><div style={{ fontSize: 14 }}>Cutting winners early</div><div className="row-meta">{earlyCount} trade{earlyCount !== 1 ? "s" : ""} closed short of target</div></div><span className="tnum" style={{ fontWeight: 650, color: C.amber }}>{money(-leftOnTable)}</span></div>}
              {stopLeak > 0 && <div className="list-row"><div><div style={{ fontSize: 14 }}>Ignoring stops</div><div className="row-meta">{stopCount} trade{stopCount !== 1 ? "s" : ""} lost beyond the planned stop</div></div><span className="tnum" style={{ fontWeight: 650, color: C.red }}>{money(-stopLeak)}</span></div>}
              <div className="list-row">
                <div><div style={{ fontSize: 14 }}>Setups missed from hesitation</div><div className="row-meta">Tap + each time you skip a valid setup</div></div>
                <div className="row" style={{ gap: 4 }}>
                  <IconBtn icon="chevD" label="Remove one missed setup" className="sm outlined" onClick={() => setSettings({ ...settings, missedSetups: Math.max(0, missedCount - 1) })} disabled={missedCount === 0} />
                  <span className="tnum" style={{ minWidth: 28, textAlign: "center", fontWeight: 700 }} aria-live="polite" aria-label={`${missedCount} missed setups`}>{missedCount}</span>
                  <IconBtn icon="plus" label="Log a missed setup" className="sm outlined" onClick={() => setSettings({ ...settings, missedSetups: missedCount + 1 })} />
                </div>
              </div>
            </div>
            {totalFear === 0 && <p className="nsf-hint" style={{ marginTop: 10 }}>No fear leaks detected {pName}. They show up once stops and targets are recorded.</p>}
          </Card>

          <Card title="Behaviour flags" sub={flagEntries.length ? `${flaggedTrades.length} trade${flaggedTrades.length !== 1 ? "s" : ""} flagged ${pName}` : `Nothing flagged ${pName}`}
            aside={flagEntries.length > 0 && <Btn size="sm" variant="ghost" onClick={() => go("trades")}>Review</Btn>}>
            {flagEntries.length ? (
              <div className="row" style={{ flexWrap: "wrap" }}>
                {flagEntries.map(([f, n]) => <Badge key={f} color={C.red}><span className="tnum">{n}×</span> {f}</Badge>)}
              </div>
            ) : <div className="row" style={{ color: C.green, fontSize: 14 }}><Icon name="shield" /> Clean period.</div>}
          </Card>

          <Card title="How you felt → what you made" sub="Tag a mood on each trade to see which state makes money">
            {Object.keys(moodAgg).length ? (
              <div>
                {Object.entries(moodAgg).sort((a, b) => b[1].pnl - a[1].pnl).map(([mood, m]) => {
                  const avgR = m.rCount ? m.rSum / m.rCount : null;
                  return (
                    <div key={mood} className="list-row">
                      <div><div style={{ fontSize: 14, fontWeight: 600 }}>{mood}</div><div className="row-meta">{m.n} trade{m.n !== 1 ? "s" : ""}{avgR != null ? ` · avg ${avgR >= 0 ? "+" : "−"}${Math.abs(avgR).toFixed(2)}R` : ""}</div></div>
                      <span className="tnum" style={{ fontWeight: 650, color: tone(m.pnl) }}>{money(m.pnl, { signed: true })}</span>
                    </div>
                  );
                })}
              </div>
            ) : <p className="nsf-hint">No moods tagged yet. Open a trade in Trades and tap how you felt.</p>}
          </Card>

          <Card className="span-all" title="R-multiple distribution" sub={rCounted ? `${rCounted} of ${filtered.length} trades have a stop recorded` : "Add stops to your trades to see results in R"}>
            {rCounted > 0 && (
              <div className="stack" style={{ gap: 8 }}>
                {buckets.map(b => (
                  <div key={b.label} className="row" style={{ gap: 10 }}>
                    <span className="tnum" style={{ fontSize: 12, color: C.textM, width: 78, textAlign: "right", flexShrink: 0 }}>{b.label}</span>
                    <div className="hbar" aria-hidden="true"><span style={{ width: `${b.n / maxBucket * 100}%`, background: b.color, opacity: b.min < -1 || b.max > 2 ? 1 : 0.7 }} /></div>
                    <span className="tnum" style={{ fontSize: 13, width: 28, textAlign: "right" }}>{b.n}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === "breakdown" && filtered.length > 0 && (
        <div className="g2" style={{ alignItems: "start" }}>
          <Card className="span-all" title="Setup performance" sub={`Net P&L by setup · ${pName}`}>
            <div className="g3" style={{ gap: 8 }}>
              {setupRows.map(([name, d]) => {
                const avgR = d.rCount ? d.rSum / d.rCount : null;
                return (
                  <div key={name} className="inset" style={{ borderLeft: `3px solid ${d.pnl >= 0 ? C.green : C.red}` }}>
                    <div className="between"><span style={{ fontWeight: 650 }}>{name}</span><span className="tnum" style={{ fontWeight: 700, color: tone(d.pnl) }}>{money(d.pnl, { signed: true })}</span></div>
                    <div className="row-meta tnum" style={{ marginTop: 6, display: "flex", gap: 12, flexWrap: "wrap" }}>
                      <span>{d.n} trade{d.n !== 1 ? "s" : ""}</span>
                      <span style={{ color: d.w / d.n >= 0.5 ? C.green : C.amber }}>{Math.round(d.w / d.n * 100)}% win</span>
                      {avgR != null && <span style={{ color: tone(avgR) }}>{avgR >= 0 ? "+" : "−"}{Math.abs(avgR).toFixed(2)}R avg</span>}
                      <span>{money(d.pnl / d.n, { signed: true })}/trade</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card title="Breakdown" sub={pName.charAt(0).toUpperCase() + pName.slice(1)}>
            <Segmented label="Group by" options={[["instrument", "Instrument"], ["setup", "Setup"], ["segment", "Segment"], ["account", "Account"]]} value={breakdownTab} onChange={setBreakdownTab} />
            <div style={{ marginTop: 12 }}>
              {bdRows.slice(0, 10).map(([name, d]) => (
                <div key={name} className="list-row" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", rowGap: 6 }}>
                  <div style={{ minWidth: 0 }}><div className="row-title">{name}</div><div className="row-meta">{d.n} trade{d.n !== 1 ? "s" : ""} · {Math.round(d.w / d.n * 100)}% win</div></div>
                  <span className="tnum" style={{ fontWeight: 650, color: tone(d.pnl) }}>{money(d.pnl, { signed: true })}</span>
                  <div className="hbar span-all" style={{ height: 4 }} aria-hidden="true"><span style={{ width: `${Math.abs(d.pnl) / bdMax * 100}%`, background: d.pnl >= 0 ? C.green : C.red }} /></div>
                </div>
              ))}
            </div>
          </Card>

          <div className="stack" style={{ gap: 16 }}>
            {filtered.length >= 2 && (() => {
              const ranked = [...filtered].sort((a, b) => net(b) - net(a));
              const n = Math.min(3, Math.floor(ranked.length / 2) || 1);
              return (
                <Card title="Best and worst" sub={pName.charAt(0).toUpperCase() + pName.slice(1)}>
                  {[["Best", ranked.slice(0, n)], ["Worst", ranked.slice(-n).reverse()]].map(([label, list]) => (
                    <div key={label} style={{ marginBottom: label === "Best" ? 14 : 0 }}>
                      <div className="nsf-stat-label" style={{ marginBottom: 4 }}>{label}</div>
                      {list.map(t => (
                        <div key={t.id} className="list-row">
                          <div style={{ minWidth: 0 }}><div className="row-title">{nameOf(t)}</div><div className="row-meta">{fmtDay(closedDate(t))}{t.grade ? ` · Grade ${t.grade}` : ""}</div></div>
                          <span className="tnum" style={{ fontWeight: 650, color: tone(net(t)) }}>{money(net(t), { signed: true })}</span>
                        </div>
                      ))}
                    </div>
                  ))}
                </Card>
              );
            })()}
            <Card title="Charges & taxes" sub={`Zerodha rate card · ${pName}`}>
              <div className="g3-fixed">
                <Stat size="sm" label="Gross" value={money(totalGross, { signed: true })} color={tone(totalGross)} />
                <Stat size="sm" label="Charges & taxes" value={money(totalCharges)} color={C.amber} />
                <Stat size="sm" label="Net" value={money(totalNet, { signed: true })} color={tone(totalNet)} />
              </div>
              <dl className="charge-list">
                {CHARGE_PARTS.map(([k, label]) => (
                  <div key={k} className="between"><dt>{label}</dt><dd className="tnum">{money(chargeParts[k])}</dd></div>
                ))}
              </dl>
              <p className="nsf-hint" style={{ marginTop: 8 }}>{totalGross > 0 ? `${pct(totalCharges / totalGross * 100, 1)} of gross. ` : ""}Estimated from your fills; your Kite P&L statement is the final word.</p>
            </Card>
            {months.length >= 2 && (
              <Card title="Monthly consistency" sub={`${profitableMonths} of ${months.length} months profitable · all time`}>
                <div className="between">
                  <div className="tnum" style={{ fontSize: 32, fontWeight: 700, color: profitableMonths / months.length >= 0.7 ? C.green : profitableMonths / months.length >= 0.5 ? C.amber : C.red }}>{Math.round(profitableMonths / months.length * 100)}%</div>
                  <div className="row" style={{ gap: 4, alignItems: "flex-end" }} role="list" aria-label="Last six months">
                    {months.slice(-6).map(([m, p]) => {
                      const label = `${new Date(+m.slice(0, 4), +m.slice(5) - 1).toLocaleDateString("en-GB", { month: "short" })}: ${money(p, { signed: true })}`;
                      return <div key={m} role="listitem" aria-label={label} title={label} style={{ width: 10, height: 34, borderRadius: 4, background: p >= 0 ? C.green : C.red, opacity: 0.85 }} />;
                    })}
                  </div>
                </div>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}


// ════════════════ TRADES (journal + review) ════════════════
const PAGE_SIZE = 60;

function Journal({ preset, trades, account, setTrades, reflag, settings, disp, onDelete, onAdd, go }) {
  const [search, setSearch] = useState("");
  const [filterSetup, setFilterSetup] = useState("All");
  const [filterResult, setFilterResult] = useState("All");
  const [filterFlag, setFilterFlag] = useState("All");
  const [reviewOnly, setReviewOnly] = useState(!!preset?.reviewOnly);
  const [noStopOnly, setNoStopOnly] = useState(!!preset?.noStopOnly);
  const [overRiskOnly, setOverRiskOnly] = useState(false);
  const [since, setSince] = useState(preset?.since || "");
  const [expanded, setExpanded] = useState(null);
  const [limit, setLimit] = useState(PAGE_SIZE);

  const update = (id, fields) => setTrades(trades.map(t => t.id === id ? { ...t, ...fields } : t));
  const updateAndReflag = (id, fields) => reflag(trades.map(t => t.id === id ? { ...t, ...fields } : t));

  const inAccount = (t) => account === "All" || platformOf(t) === account;
  const closedTrades = trades.filter(t => isClosed(t) && inAccount(t));
  const openCount = trades.filter(t => t.status === "Open" && !t.isPaper && inAccount(t)).length;
  const defRisk = settings.defaultRiskPct ?? 1;
  const overDefault = (t) => { const r = riskPctOf(t, settings); return r != null && r > defRisk + 0.05; };

  const q = search.trim().toLowerCase();
  const list = closedTrades.filter(t => {
    if (q && !nameOf(t).toLowerCase().includes(q)) return false;
    if (filterSetup !== "All" && (t.setupTag || "") !== (filterSetup === "None" ? "" : filterSetup)) return false;
    if (filterResult === "Win" && netInr(t) <= 0) return false;
    if (filterResult === "Loss" && netInr(t) >= 0) return false;
    if (filterFlag !== "All" && !activeFlagsOf(t).some(f => flagLabel(f) === filterFlag)) return false;
    if (reviewOnly && t.grade) return false;
    if (overRiskOnly && !overDefault(t)) return false;
    if (noStopOnly && +t.stopLoss > 0) return false;
    if (since && closedDate(t) < since) return false;
    return true;
  }).sort((a, b) => closedDate(b).localeCompare(closedDate(a)) || (b.entryTime || "").localeCompare(a.entryTime || ""));

  const needsReviewCount = closedTrades.filter(t => !t.grade).length;
  const overRiskCount = closedTrades.filter(t => overDefault(t) && t.grade !== "A").length;
  const allFlags = [...new Set(closedTrades.flatMap(t => activeFlagsOf(t).map(flagLabel)))].sort();
  const mistakeCounts = {};
  closedTrades.forEach(t => { if (t.mistakeTag) mistakeCounts[t.mistakeTag] = (mistakeCounts[t.mistakeTag] || 0) + 1; });
  const topMistakes = Object.entries(mistakeCounts).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const filtersOn = q || filterSetup !== "All" || filterResult !== "All" || filterFlag !== "All" || reviewOnly || overRiskOnly || noStopOnly || since;
  const clearFilters = () => { setSearch(""); setFilterSetup("All"); setFilterResult("All"); setFilterFlag("All"); setReviewOnly(false); setOverRiskOnly(false); setNoStopOnly(false); setSince(""); };
  const listNet = list.reduce((s, t) => s + netInr(t), 0);

  if (closedTrades.length === 0) {
    return (
      <Card>
        <Empty icon="list" title={account === "All" ? "No closed trades yet" : `No closed ${account} trades yet`} action={<>
          <Btn variant="primary" icon="upload" onClick={() => go("import")}>Import Kite tradebook</Btn>
          <Btn icon="plus" onClick={onAdd}>Add a trade</Btn>
        </>}>Closed trades land here for review: grade them, tag the setup, add your stop, and the dashboard does the rest.{openCount > 0 ? ` You have ${openCount} open position${openCount !== 1 ? "s" : ""} on the Dashboard.` : ""}</Empty>
      </Card>
    );
  }

  // Group the visible slice by close date
  const shown = list.slice(0, limit);
  const groups = [];
  shown.forEach(t => { const d = closedDate(t); const g = groups[groups.length - 1]; if (g && g.date === d) g.items.push(t); else groups.push({ date: d, items: [t] }); });
  const dayNet = {};
  list.forEach(t => { dayNet[closedDate(t)] = (dayNet[closedDate(t)] || 0) + netInr(t); });

  return (
    <div className="stack" style={{ gap: 12 }}>
      {topMistakes.length > 0 && (
        <Alert color={C.red} icon="alert">
          <span style={{ fontWeight: 650, color: C.red }}>Top mistakes: </span>
          {topMistakes.map(([tag, n], i) => <span key={tag}>{i > 0 && " · "}{tag} <span className="tnum faint">×{n}</span></span>)}
        </Alert>
      )}

      <div className="filters">
        <div className="search">
          <Icon name="search" size={16} />
          <Input aria-label="Search by symbol" placeholder="Search symbol" value={search} onChange={e => { setSearch(e.target.value); setLimit(PAGE_SIZE); }} className="compact text" type="search" />
        </div>
        <Select aria-label="Filter by setup" className="compact" value={filterSetup} onChange={e => setFilterSetup(e.target.value)} options={[{ value: "All", label: "All setups" }, ...SETUP_TAGS, { value: "None", label: "No setup" }]} />
        <Select aria-label="Filter by result" className="compact" value={filterResult} onChange={e => setFilterResult(e.target.value)} options={[{ value: "All", label: "All results" }, { value: "Win", label: "Wins" }, { value: "Loss", label: "Losses" }]} />
        {allFlags.length > 0 && <Select aria-label="Filter by flag" className="compact" value={filterFlag} onChange={e => setFilterFlag(e.target.value)} options={[{ value: "All", label: "All flags" }, ...allFlags]} />}
      </div>
      <div className="between" style={{ flexWrap: "wrap", rowGap: 8 }}>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <Chip on={reviewOnly} onClick={() => setReviewOnly(!reviewOnly)}>Needs review <span className="count">{needsReviewCount}</span></Chip>
          <Chip on={noStopOnly} onClick={() => setNoStopOnly(!noStopOnly)}>No stop <span className="count">{closedTrades.filter(t => !(+t.stopLoss > 0)).length}</span></Chip>
          <Chip on={overRiskOnly} color={C.amber} onClick={() => setOverRiskOnly(!overRiskOnly)}>Over risk <span className="count">{overRiskCount}</span></Chip>
          {since && <Chip on aria-label={`Remove filter: closed since ${fmtDay(since)}`} onClick={() => setSince("")}>Since {fmtDay(since)} <Icon name="x" size={12} /></Chip>}
          {filtersOn && <Btn size="sm" variant="quiet" icon="x" onClick={clearFilters}>Clear</Btn>}
        </div>
        <div className="faint" style={{ fontSize: 13 }} aria-live="polite">{list.length} trade{list.length !== 1 ? "s" : ""} · <span className="tnum" style={{ color: tone(listNet) }}>{amt(listNet, disp, { signed: true })}</span></div>
      </div>
      {openCount > 0 && <p className="nsf-hint">{openCount} open position{openCount !== 1 ? "s are" : " is"} on the <button type="button" onClick={() => go("dashboard")} style={{ background: "none", border: 0, padding: 0, color: C.accent, textDecoration: "underline", font: "inherit", cursor: "pointer" }}>Dashboard</button> until closed.</p>}

      {list.length === 0 ? (
        <Card><Empty icon="search" title="No trades match" action={<Btn onClick={clearFilters}>Clear filters</Btn>}>Try a different symbol or loosen the filters.</Empty></Card>
      ) : (
        <div>
          {groups.map(g => (
            <div key={g.date}>
              <h2 className="day-head">
                <span>{fmtDay(g.date, { weekday: "short", day: "numeric", month: "short", year: g.date.slice(0, 4) !== today().slice(0, 4) ? "numeric" : undefined })}</span>
                <span className="tnum" style={{ color: tone(dayNet[g.date]), fontWeight: 600 }}>{amt(dayNet[g.date], disp, { signed: true })}</span>
              </h2>
              {g.items.map(t => (
                <TradeRow key={t.id} t={t} open={expanded === t.id} onToggle={() => setExpanded(expanded === t.id ? null : t.id)}
                  update={update} updateAndReflag={updateAndReflag} reflagNow={() => reflag(trades)} settings={settings} disp={disp} onDelete={() => { setExpanded(null); onDelete(t); }} />
              ))}
            </div>
          ))}
          {list.length > limit && <div style={{ textAlign: "center", marginTop: 16 }}><Btn onClick={() => setLimit(limit + PAGE_SIZE)}>Show {Math.min(PAGE_SIZE, list.length - limit)} more</Btn></div>}
        </div>
      )}
    </div>
  );
}

function TradeRow({ t, open, onToggle, update, updateAndReflag, reflagNow, settings, disp, onDelete }) {
  const bodyId = useId();
  const net = netInr(t);
  const flags = activeFlagsOf(t);
  const r = rMultipleOf(t);
  const riskPct = riskPctOf(t, settings);
  const defRisk = settings.defaultRiskPct ?? 1, maxRisk = settings.maxRiskPct ?? 2.5;
  const overMax = riskPct != null && riskPct > maxRisk;
  const overDef = riskPct != null && riskPct > defRisk + 0.05;
  const scaled = (t.entryLegs || []).length > 1 || (t.exitLegs || []).length > 1;
  const held = t.exitDate && t.date ? daysBetween(t.date, t.exitDate) : null;
  const name = nameOf(t);
  const isLong = (t.direction || "Long") === "Long";

  return (
    <article className={cx("trade", open && "open")} data-trade-row aria-label={`${name}, ${t.direction}, ${amt(net, disp, { signed: true })}`}>
      <div className="trade-head">
        <button type="button" className="trade-toggle" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <span className="row-title" style={{ marginRight: 2 }}>{name}</span>
              <Badge color={isLong ? C.green : C.red}>{t.direction}</Badge>
              {t.grade && <Badge color={GRADE_COLORS[t.grade]}>Grade {t.grade}</Badge>}
              {t.setupTag && <Badge color={C.textM}>{t.setupTag}</Badge>}
              {flags.length > 0 && <Badge color={C.red} title={flags.join(", ")}>{flags.length === 1 ? flagLabel(flags[0]) : `${flags.length} flags`}</Badge>}
              {overDef && <Badge color={overMax ? C.red : C.amber}>{riskPct.toFixed(1)}% risk{t.grade === "A" && !overMax ? " · A" : ""}</Badge>}
              {scaled && <Badge color={C.blue}>Scaled</Badge>}
            </div>
            <div className="row-meta tnum" style={{ marginTop: 4 }}>
              {platformOf(t)} · {t.qty} @ {px(t.entry, isUsd(t))}{t.exitPrice ? ` → ${px(t.exitPrice, isUsd(t))}` : ""}{t.entryTime && t.entryTime !== "00:00" ? ` · ${t.entryTime}` : ""}{held ? ` · ${held}d held` : ""}
            </div>
          </div>
          <div style={{ textAlign: "right", flexShrink: 0 }}>
            <div className="tnum" style={{ fontSize: 15, fontWeight: 650, color: tone(net) }}>{amt(net, disp, { signed: true })}</div>
            {r != null && <div className="tnum" style={{ fontSize: 12, marginTop: 2, color: r >= 0 ? C.green : C.red }}>{r >= 0 ? "+" : "−"}{Math.abs(r).toFixed(1)}R</div>}
          </div>
          <Icon name="chevD" size={18} style={{ flexShrink: 0 }} />
        </button>
        {!t.grade && !open && (
          <div className="grade-group" role="group" aria-label={`Quick grade ${name}`}>
            <span className="grade-hint">Grade</span>
            {["A", "B", "C"].map(g => <button key={g} type="button" className="grade-btn" style={{ "--c": GRADE_COLORS[g] }} aria-pressed={false} aria-label={`Grade ${g}`} onClick={() => update(t.id, { grade: g })}>{g}</button>)}
          </div>
        )}
      </div>

      {open && (
        <div id={bodyId} className="trade-body">
          <h3 className="sub-head">Review</h3>
          <div className="g3" style={{ gap: 12 }}>
            <Select label="Setup" value={t.setupTag || ""} onChange={e => update(t.id, { setupTag: e.target.value })} options={[{ value: "", label: "Pick a setup" }, ...SETUP_TAGS]} />
            <Select label="Mistake" value={t.mistakeTag || ""} onChange={e => update(t.id, { mistakeTag: e.target.value || null })} options={[{ value: "", label: "None" }, ...MISTAKE_TAGS]} />
            <Group label="Grade">
              <div className="row" style={{ gap: 6 }}>
                {["A", "B", "C"].map(g => <button key={g} type="button" className="grade-btn" style={{ "--c": GRADE_COLORS[g], flex: 1, height: 44 }} aria-pressed={t.grade === g} onClick={() => update(t.id, { grade: t.grade === g ? null : g })}>{g}</button>)}
              </div>
            </Group>
          </div>
          <Group label="How I felt" style={{ marginTop: 16 }}>
            <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
              {MOODS.map(([m, col]) => <Chip key={m} className="square" on={t.mood === m} color={C[col]} onClick={() => update(t.id, { mood: t.mood === m ? null : m })}>{m}</Chip>)}
            </div>
          </Group>
          <div className="g2" style={{ gap: 16, marginTop: 16 }}>
            {REVIEW_FIELDS.map(rf => (
              <Group key={rf.key} label={rf.label}>
                <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                  {rf.options.map(([opt, colKey]) => { const on = t[rf.key] === opt; return <Chip key={opt} className="square" on={on} color={C[colKey] || C.accent} onClick={() => update(t.id, { [rf.key]: on ? null : opt })}>{opt}</Chip>; })}
                </div>
              </Group>
            ))}
          </div>

          <h3 className="sub-head">Risk</h3>
          {(() => {
            const entry = +t.entry || 0;
            const presets = settings.stopPresets?.length ? settings.stopPresets : [0.25, 0.5, 1];
            const curPct = entry && +t.stopLoss > 0 ? Math.abs(entry - +t.stopLoss) / entry * 100 : null;
            const stopFor = (p) => Math.round((isLong ? entry * (1 - p / 100) : entry * (1 + p / 100)) * 100) / 100;
            return (
              <div className="stack" style={{ gap: 12 }}>
                <div className="g2-fixed" style={{ gap: 12 }}>
                  <Input label="Stop loss" type="number" value={t.stopLoss} placeholder="Your stop" onChange={e => update(t.id, { stopLoss: e.target.value })} onBlur={reflagNow}
                    hint={curPct != null ? `${curPct.toFixed(2)}% from entry${riskPct != null ? ` · ${riskPct.toFixed(2)}% of capital` : ""}` : "Unlocks R and risk %"} />
                  <Input label="Planned target" type="number" value={t.target} placeholder="Your target" onChange={e => update(t.id, { target: e.target.value })} onBlur={reflagNow}
                    hint={r != null ? `Got ${r >= 0 ? "+" : "−"}${Math.abs(r).toFixed(2)}R` : "Used to spot early exits"} />
                </div>
                {entry > 0 && (
                  <Group label="Quick stop">
                    <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                      {presets.map(p => <Chip key={p} className="square" on={+t.stopLoss > 0 && Math.abs(+t.stopLoss - stopFor(p)) < 0.01} onClick={() => updateAndReflag(t.id, { stopLoss: String(stopFor(p)) })}><span className="tnum">{p}%</span></Chip>)}
                      {t.stopLoss && <Btn size="sm" variant="quiet" onClick={() => updateAndReflag(t.id, { stopLoss: "" })}>Clear stop</Btn>}
                    </div>
                  </Group>
                )}
                {overDef && (
                  <Alert color={overMax ? C.red : C.amber}>
                    <b>{overMax ? `Risked ${riskPct.toFixed(1)}% — over your ${maxRisk}% max.` : `Risked ${riskPct.toFixed(1)}% — over your ${defRisk}% default.`}</b>{" "}
                    {t.grade === "A" ? "Graded A, so it counts as a premium setup." : "Was this an A+ setup worth the extra size? If yes, grade it A. If not, it's a discipline leak."}
                  </Alert>
                )}
                {(t.behaviourFlags || []).some(f => f.startsWith("Tilt re-entry")) && (
                  <Alert color={t.reentryVerdict === "genuine" ? C.green : C.red}>
                    <b>Possible tilt re-entry.</b> Third or later entry on this instrument soon after a stop. Was it a fresh setup?
                    <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: "wrap" }}>
                      <Chip className="square" on={t.reentryVerdict === "genuine"} color={C.green} onClick={() => update(t.id, { reentryVerdict: "genuine" })}>Genuine setup</Chip>
                      <Chip className="square" on={t.reentryVerdict === "tilt"} color={C.red} onClick={() => update(t.id, { reentryVerdict: "tilt" })}>It was tilt</Chip>
                    </div>
                  </Alert>
                )}
              </div>
            );
          })()}

          {(t.behaviourFlags || []).length > 0 && (
            <>
              <h3 className="sub-head">Behaviour flags</h3>
              <div>
                {(t.behaviourFlags || []).map(f => {
                  const dismissed = (t.dismissedFlags || []).includes(f);
                  return (
                    <div key={f} className="list-row">
                      <span style={{ fontSize: 14, color: dismissed ? C.textD : C.red, textDecoration: dismissed ? "line-through" : "none" }}>{f}</span>
                      <Btn size="sm" variant={dismissed ? "ghost" : "danger"} icon={dismissed ? "undo" : "x"} onClick={() => {
                        const dis = t.dismissedFlags || [];
                        update(t.id, { dismissedFlags: dismissed ? dis.filter(x => x !== f) : [...dis, f] });
                      }}>{dismissed ? "Restore" : "Not a mistake"}</Btn>
                    </div>
                  );
                })}
              </div>
              {(t.dismissedFlags || []).length > 0 && <p className="nsf-hint" style={{ marginTop: 8 }}>Dismissed flags don't count against your adherence.</p>}
            </>
          )}

          {scaled && <ScaledLadder t={t} update={update} />}

          <h3 className="sub-head">Details</h3>
          <div className="g4" style={{ gap: 8 }}>
            {[
              ["Entry", px(t.entry, isUsd(t)), `${fmtDay(t.date, { day: "numeric", month: "short", year: "numeric" })}${t.entryTime && t.entryTime !== "00:00" ? " · " + t.entryTime : ""}`],
              ["Exit", px(t.exitPrice, isUsd(t)), fmtDay(t.exitDate, { day: "numeric", month: "short", year: "numeric" })],
              ["Quantity", `${t.qty || "—"}`, +t.multiplier > 1 ? `× ${t.multiplier} per point` : null],
              ["Net P&L", amt(net, disp, { signed: true }), `Gross ${amt(grossInr(t), disp, { signed: true })} · charges ${amt(chargesInr(t), disp)}`],
            ].map(([k, v, sub]) => <div key={k} className="inset"><Stat size="sm" label={k} value={v} sub={sub} color={k === "Net P&L" ? tone(net) : undefined} /></div>)}
          </div>
          {isUsd(t) && <p className="nsf-hint" style={{ marginTop: 8 }}>Broker P&L {fmt(+t.pnl || 0, curOf(t))} · converted at ₹{USD_INR}/$.</p>}

          <h3 className="sub-head">Notes</h3>
          <div className="stack" style={{ gap: 12 }}>
            {JOURNAL_QUESTIONS.map(jq => <Textarea key={jq.key} label={jq.label} value={t[jq.key]} onChange={e => update(t.id, { [jq.key]: e.target.value })} rows={2} placeholder={jq.placeholder} />)}
          </div>

          <div className="between" style={{ marginTop: 20, paddingTop: 16, borderTop: `1px solid ${C.border}` }}>
            <span className="nsf-hint">{t.source === "kite_import" ? "Imported from Kite. Deleting keeps it out of future imports." : "Added manually."}</span>
            <Btn size="sm" variant="danger" icon="trash" onClick={onDelete}>Delete</Btn>
          </div>
        </div>
      )}
    </article>
  );
}

const Rule = ({ ok, label }) => <div className="row" style={{ gap: 8, fontSize: 13, color: ok ? C.green : C.red }}><Icon name={ok ? "check" : "x"} size={15} /><span>{label}</span></div>;

function ScaledLadder({ t, update }) {
  const isLong = (t.direction || "Long") === "Long";
  const eLegs = t.entryLegs || [], xLegs = t.exitLegs || [];
  const sFlags = scalingFlagsOf(t);
  const scaledIn = eLegs.length > 1;
  const trailed = !!t.pyramidTrailed;
  const allGood = sFlags.filter(f => !(t.dismissedFlags || []).includes(f)).length === 0;
  const fmtP = (p) => px(p, isUsd(t));
  return (
    <>
      <h3 className="sub-head">Scaled position · {eLegs.length} in / {xLegs.length} out</h3>
      <div className="inset" style={{ borderLeft: `3px solid ${allGood ? C.green : C.amber}` }}>
        <div className="g2" style={{ gap: 16 }}>
          <div>
            <div className="nsf-stat-label" style={{ marginBottom: 6 }}>Entries ({isLong ? "long" : "short"})</div>
            {eLegs.map((l, i) => {
              const smaller = i === 0 || l.qty < eLegs[i - 1].qty;
              const better = i === 0 || (isLong ? l.price > eLegs[i - 1].price : l.price < eLegs[i - 1].price);
              return (
                <div key={i} className="between tnum" style={{ fontSize: 13, padding: "3px 0" }}>
                  <span className="faint" style={{ width: 52 }}>{i === 0 ? "Base" : `Add ${i}`}</span>
                  <span style={{ flex: 1 }}>{l.qty} @ {fmtP(l.price)}</span>
                  {i > 0 && <span style={{ fontSize: 12, color: smaller && better ? C.green : C.red }}>{better ? "in profit" : "in loss"} · {smaller ? "smaller" : "bigger"}</span>}
                </div>
              );
            })}
          </div>
          {xLegs.length > 0 && (
            <div>
              <div className="nsf-stat-label" style={{ marginBottom: 6 }}>Exits{xLegs.length > 1 ? " (scaled out)" : ""}</div>
              {xLegs.map((l, i) => (
                <div key={i} className="between tnum" style={{ fontSize: 13, padding: "3px 0" }}>
                  <span className="faint" style={{ width: 64 }}>{xLegs.length === 1 ? "Exit" : i === xLegs.length - 1 ? "Final" : `Partial ${i + 1}`}</span>
                  <span style={{ flex: 1 }}>{l.qty} @ {fmtP(l.price)}</span>
                  <span className="faint" style={{ fontSize: 12 }}>{fmtDay(l.date)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="stack" style={{ gap: 6, marginTop: 12, paddingTop: 12, borderTop: `1px solid ${C.border}` }}>
          {scaledIn && <Rule ok={!sFlags.includes("Added in loss")} label="Every add was in profit (never averaged down)" />}
          {scaledIn && <Rule ok={!sFlags.includes("Size not decreasing")} label="Each add smaller than the last" />}
          {scaledIn && (
            <div className="between">
              <Rule ok={trailed} label="Trailed the stop after adding" />
              <Chip className="square" on={trailed} color={C.green} onClick={() => update(t.id, { pyramidTrailed: !trailed })}>{trailed ? "Trailed" : "Mark trailed"}</Chip>
            </div>
          )}
          {xLegs.length > 1 && <Rule ok label={`Took ${xLegs.length - 1} partial${xLegs.length > 2 ? "s" : ""}`} />}
        </div>
      </div>
    </>
  );
}


// ════════════════ BEHAVIOUR FLAGS ════════════════
const detectBehaviourFlags = (newTrades, existingTrades, settings = {}) => {
  // Run on all trades combined (new + existing) to detect cross-trade patterns.
  // Rules are TIGHTENED to minimise false positives — when data is ambiguous, we do NOT flag.
  const all = [...existingTrades.filter(t => t.status === "Closed"), ...newTrades]
    .sort((a,b) => (a.date+' '+(a.entryTime||'00:00')).localeCompare(b.date+' '+(b.entryTime||'00:00')));

  const getNet = t => netInr(t);
  const maxPerDay = +settings.maxTradesDay > 0 ? +settings.maxTradesDay : 3;
  // Minutes between two HH:MM times (null if either missing)
  const minsBetween = (a, b) => {
    if (!a || !b || a === "00:00" || b === "00:00") return null;
    const [ah,am] = a.split(":").map(Number), [bh,bm] = b.split(":").map(Number);
    if ([ah,am,bh,bm].some(isNaN)) return null;
    return Math.abs((bh*60+bm) - (ah*60+am));
  };

  return newTrades.map(trade => {
    const flags = [];
    const tradeDate = trade.date;
    const tradeTime = trade.entryTime || "00:00";
    const tradesOnDay = all.filter(t => t.date === tradeDate && t.id !== trade.id);
    const net = getNet(trade);
    const hasTimes = tradeTime !== "00:00";

    // 1. REVENGE TRADE — tightened: needs a real prior LOSS, entry within 30 min, and we have timestamps.
    //    Without timestamps we cannot tell ordering reliably -> do NOT flag.
    if (hasTimes) {
      const priorLosses = tradesOnDay.filter(t => {
        const tt = t.entryTime || "00:00";
        return getNet(t) < 0 && tt !== "00:00" && tt < tradeTime;
      });
      const recentRevenge = priorLosses.some(t => {
        const gap = minsBetween(t.entryTime, tradeTime);
        return gap !== null && gap <= 30;
      });
      if (recentRevenge) flags.push("Revenge trade");
    }

    // 2. OVERTRADING — strictly above the user's max trades/day (default 3).
    const dayCount = all.filter(t => t.date === tradeDate).length;
    if (dayCount > maxPerDay) flags.push(`Overtrading (${dayCount} trades)`);

    // 3. ADDING TO LOSER — same symbol re-entered same day after a prior loss (needs ordering).
    if (hasTimes) {
      const prevLossSameSym = tradesOnDay.filter(t =>
        (t.stockName||t.market) === (trade.stockName||trade.market) &&
        getNet(t) < 0 && (t.entryTime||"00:00") !== "00:00" && (t.entryTime||"00:00") < tradeTime
      );
      if (prevLossSameSym.length > 0) flags.push("Added to loser");
    }

    // 4. SL NOT FOLLOWED — ONLY when a real stop is recorded AND exit clearly breached it.
    //    Removed the inferred "exceeded planned risk / 1:3" variants (too many false positives on CSV imports).
    if (trade.stopLoss && +trade.stopLoss > 0 && trade.exitPrice && trade.entry) {
      const isLong = trade.direction === "Long";
      const sl = +trade.stopLoss, exit_ = +trade.exitPrice, entry_ = +trade.entry;
      const stopDist = Math.abs(entry_ - sl);
      // require breach beyond a 5% tolerance of the stop distance to avoid rounding noise
      const tol = stopDist * 0.05;
      const slViolated = isLong ? exit_ < (sl - tol) : exit_ > (sl + tol);
      if (slViolated && net < 0) flags.push("SL not followed");
    }

    // 5. CLOSED EARLY — winner that exited well short of its OWN planned target.
    //    Uses the trade's real target; only assumes 1:3 if no target recorded. Requires a clear gap.
    if (trade.entry && trade.stopLoss && +trade.stopLoss > 0 && trade.exitPrice && net > 0) {
      const isLong = trade.direction === "Long";
      const entry_ = +trade.entry, sl = +trade.stopLoss, exit_ = +trade.exitPrice;
      const stopDist = Math.abs(entry_ - sl);
      if (stopDist > 0) {
        const achievedR = isLong ? (exit_ - entry_) / stopDist : (entry_ - exit_) / stopDist;
        const hasTarget = trade.target && +trade.target > 0;
        const plannedR = hasTarget ? Math.abs(+trade.target - entry_) / stopDist : 3;
        // Only flag if planned target was meaningful (>=2R) and we captured <60% of it
        if (plannedR >= 2 && achievedR > 0 && achievedR < plannedR * 0.6) {
          flags.push(`Closed early (${achievedR.toFixed(1)}R of ${plannedR.toFixed(1)}R)`);
        }
      }
    }

    // 6. TILT RE-ENTRY (conservative) — flags ONLY aggressive revenge re-entries, not genuine ones.
    //    Conditions ALL required: same instrument, 3rd+ entry on it today, within ~60 min of a prior
    //    loss on the same instrument. User confirms Genuine vs Tilt during review (reentryVerdict).
    if (hasTimes) {
      const sym = trade.stockName || trade.market;
      const sameSymToday = all.filter(t => t.date === tradeDate && (t.stockName||t.market) === sym);
      const priorSameSym = sameSymToday.filter(t => (t.entryTime||"00:00") < tradeTime && (t.entryTime||"00:00") !== "00:00");
      const entryIndex = priorSameSym.length; // 0 = first, so >=2 means this is the 3rd+ entry
      const recentLoss = priorSameSym.some(t => {
        const gap = minsBetween(t.entryTime, tradeTime);
        return getNet(t) < 0 && gap !== null && gap <= 60;
      });
      if (entryIndex >= 2 && recentLoss) flags.push(`Tilt re-entry (${entryIndex+1}th today)`);
    }

    return { ...trade, behaviourFlags: flags };
  });
};

// ════════════════ FILL ENGINE ════════════════
// Every broker fill is stored once, keyed by exchange + trade id. Positions are rebuilt from
// fills with FIFO, so a CSV upload and a daily sync can overlap without double-counting.
const kiteIsOpt = (s) => /\d+(CE|PE)$/i.test(s);
const fillKey = (src, exchange, tradeId) => `${src}:${(exchange || '').toUpperCase()}:${tradeId}`;
const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
// Monthly F&O / MCX symbols carry their expiry month (CRUDEOIL26NOVFUT, NIFTY26OCT25000CE). Without an exact date we
// treat the contract as expired only after the last day of that month — never too early.
const expiryFromSymbol = (sym) => {
  const m = /(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(?:FUT|\d+(?:\.\d+)?(?:CE|PE))$/i.exec(sym || '');
  if (!m) return '';
  const y = 2000 + +m[1], mo = MONTHS[m[2].toUpperCase()];
  return `${y}-${pad2(mo)}-${pad2(new Date(y, mo, 0).getDate())}`;
};

// One CSV row = one fill. Rows without a trade id get a content-based key so re-uploads still dedupe.
const parseKiteCsvFills = (csvText) => {
  const lines = csvText.replace(/\r/g, '').trim().split('\n');
  const headers = lines[0].split(',').map(h => h.trim().replace(/"/g, '').toLowerCase().replace(/ /g, '_'));
  const out = [];
  lines.slice(1).forEach((line, idx) => {
    if (!line.trim()) return;
    const vals = line.split(',').map(v => v.trim().replace(/"/g, ''));
    const r = Object.fromEntries(headers.map((h, i) => [h, vals[i] || '']));
    const sym = r.symbol || r.tradingsymbol || r.trading_symbol || '';
    const qty = Math.abs(+r.quantity || 0), price = +r.price || 0;
    if (!sym || !qty || !price) return;
    const tt = (r.trade_type || r.transaction_type || '').toUpperCase();
    const side = (tt === 'B' || tt === 'BUY') ? 'buy' : 'sell';
    const dt = r.order_execution_time || r.trade_date || '';
    const date = (r.trade_date || dt).slice(0, 10);
    const time = dt.length > 10 ? dt.slice(11, 16) : '00:00';
    const tid = r.trade_id || `${sym}|${r.order_id}|${dt}|${side}|${qty}|${price}|${idx}`;
    const expiry = /^\d{4}-\d{2}-\d{2}/.test(r.expiry_date || '') ? r.expiry_date.slice(0, 10) : '';
    const exchange = kiteExchange(r.exchange, r.segment, sym);
    out.push({ key: fillKey('kite', exchange, tid), source: 'kite', sym, side, qty, price, date, time, ts: dt || date, orderId: r.order_id || tid, exchange, segment: r.segment || '', expiry });
  });
  return out;
};

// Rebuild positions from fills: collapse each order into one leg, then walk legs FIFO per symbol.
const buildKitePositions = (fills) => {
  const legsBySym = {};
  const orders = {};
  fills.forEach(f => {
    const k = `${f.sym}|${f.orderId}|${f.side}`;
    const o = orders[k] = orders[k] || { sym: f.sym, side: f.side, qty: 0, val: 0, date: f.date, time: f.time, ts: f.ts, keys: [], segment: f.segment, exchange: f.exchange, expiry: f.expiry || '' };
    if (!o.expiry && f.expiry) o.expiry = f.expiry;
    o.qty += f.qty; o.val += f.qty * f.price; o.keys.push(f.key);
    if ((f.ts || '') < (o.ts || '')) { o.ts = f.ts; o.date = f.date; o.time = f.time; }
  });
  Object.values(orders).forEach(o => { (legsBySym[o.sym] = legsBySym[o.sym] || []).push({ ...o, price: o.val / o.qty }); });

  const positions = [];
  Object.entries(legsBySym).forEach(([sym, legs]) => {
    legs.sort((a, b) => (a.ts || a.date).localeCompare(b.ts || b.date));
    const lot = 1; // Kite tradebook quantities are already in units (shares, kg, barrels) — never multiply by lot size
    let pos = null;
    const expiryOf = () => [...legs].map(l => l.expiry).find(Boolean) || expiryFromSymbol(sym);
    const r2 = n => Math.round(n * 100) / 100;
    const legOut = l => ({ qty: l.qty, price: r2(l.price), date: l.date, time: l.time });
    const make = (id, keys, entryLegs, exitLegs, dir, qty, avgE, avgX, open) => ({
      id, tradeId: keys[0], fillKeys: keys,
      date: entryLegs[0].date, entryTime: entryLegs[0].time,
      exitDate: exitLegs.length ? exitLegs[exitLegs.length - 1].date : '',
      market: sym, stockName: sym, segment: kiteIsOpt(sym) ? 'FO' : (entryLegs[0].segment || 'COM'), exchange: entryLegs[0].exchange || '',
      direction: dir, entry: String(r2(avgE)), exitPrice: avgX ? String(r2(avgX)) : '',
      qty: String(r2(qty)), openQty: open ? r2(open) : 0, multiplier: lot,
      status: open ? 'Open' : 'Closed',
      pnl: avgX ? r2((dir === 'Long' ? avgX - avgE : avgE - avgX) * (open ? 0 : qty) * lot) : 0,
      isOption: kiteIsOpt(sym), source: 'kite_import', platform: 'Kite', expiry: expiryOf(),
      entryLegs: entryLegs.map(legOut), exitLegs: exitLegs.map(legOut),
    });
    const emit = () => {
      if (!pos || !pos.entry.length) { pos = null; return; }
      const eQty = pos.entry.reduce((s, l) => s + l.qty, 0), xQty = pos.exit.reduce((s, l) => s + l.qty, 0);
      const avgE = pos.entry.reduce((s, l) => s + l.qty * l.price, 0) / eQty;
      const avgX = xQty ? pos.exit.reduce((s, l) => s + l.qty * l.price, 0) / xQty : 0;
      const keys = [...pos.entry, ...pos.exit].flatMap(l => l.keys);
      const baseId = 'kite_' + keys[0].replace(/[^A-Za-z0-9]/g, '_');
      if (pos.openQty <= 1e-7) {
        positions.push(make(baseId, keys, pos.entry, pos.exit, pos.dir, eQty, avgE, avgX, 0));
      } else if (xQty > 1e-7) {
        // Partly closed: book the closed part now (it's realised P&L) and keep the rest open
        positions.push(make(baseId, keys, pos.entry, pos.exit, pos.dir, xQty, avgE, avgX, 0));
        positions.push(make(baseId + '_open', pos.entry.flatMap(l => l.keys), pos.entry, [], pos.dir, pos.openQty, avgE, 0, pos.openQty));
      } else {
        positions.push(make(baseId, keys, pos.entry, [], pos.dir, eQty, avgE, 0, pos.openQty));
      }
      pos = null;
    };
    legs.forEach(leg => {
      if (!pos) { pos = { dir: leg.side === 'buy' ? 'Long' : 'Short', entry: [leg], exit: [], openQty: leg.qty }; return; }
      const adding = (pos.dir === 'Long') === (leg.side === 'buy');
      if (adding) { pos.entry.push(leg); pos.openQty += leg.qty; return; }
      const closeQty = Math.min(leg.qty, pos.openQty);
      pos.exit.push({ ...leg, qty: closeQty });
      pos.openQty -= closeQty;
      const leftover = leg.qty - closeQty;
      if (pos.openQty <= 1e-7) {
        emit();
        if (leftover > 1e-7) pos = { dir: leg.side === 'buy' ? 'Long' : 'Short', entry: [{ ...leg, qty: leftover }], exit: [], openQty: leftover };
      }
    });
    emit();
  });
  return positions;
};

// Merge rebuilt Kite positions into the trade list. A rebuilt position inherits your review work
// (stop, grade, mood, notes…) from any old position that shares one of its fills.
const KITE_COMPUTED = ['tradeId', 'fillKeys', 'date', 'entryTime', 'exitDate', 'market', 'stockName', 'segment', 'exchange', 'direction', 'entry', 'exitPrice', 'qty', 'openQty', 'multiplier', 'status', 'pnl', 'isOption', 'source', 'platform', 'expiry', 'entryLegs', 'exitLegs'];
const mergeKitePositions = (trades, rebuilt) => {
  const others = trades.filter(t => t.source !== 'kite_import');
  const oldKite = trades.filter(t => t.source === 'kite_import' && t.fillKeys);
  const byKey = {};
  oldKite.forEach(t => t.fillKeys.forEach(k => { byKey[k] = t; }));
  const byId = new Map(oldKite.map(t => [t.id, t]));
  const used = new Set();
  const merged = rebuilt.map(p => {
    // Same id first; otherwise any old position sharing a fill. Review work is inherited either way,
    // but each old id is reused once so a partly-closed split never produces duplicate ids.
    const sameId = byId.get(p.id);
    const prev = sameId || p.fillKeys.map(k => byKey[k]).find(Boolean);
    const base = prev ? Object.fromEntries(Object.entries(prev).filter(([k]) => !KITE_COMPUTED.includes(k))) : { stopLoss: '', target: '', setupTag: '', checklist: {}, mistakeTag: null };
    const id = prev && !used.has(prev.id) && (sameId || !rebuilt.some(q => q !== p && q.id === prev.id)) ? prev.id : p.id;
    used.add(id);
    return { ...base, ...p, id };
  });
  return [...merged, ...others];
};

// Recompute behaviour flags for every closed trade (cross-trade patterns need the full set).
const reflagAll = (trades, settings) => {
  const closed = trades.filter(t => t.status === 'Closed' && !t.isPaper);
  const flagged = detectBehaviourFlags(closed, [], settings);
  const byId = Object.fromEntries(flagged.map(t => [t.id, t]));
  return trades.map(t => byId[t.id] || t);
};

// ════════════════ IMPORT ════════════════
function Import({ kite, openSettings, trades, fills, ignored, onImportFills, onReflag, onRestore, onClearKite, onClearAll, onExport, onImportBackup, notify }) {
  const [status, setStatus] = useState(null); // { tone: "ok"|"warn"|"err", text }
  const [pending, setPending] = useState(null); // { fills, newCount, preview, fileName }
  const [drag, setDrag] = useState(false);
  const [confirming, setConfirming] = useState(null);
  const confirmTimer = useRef(null);
  const backupRef = useRef(null);
  useEffect(() => () => clearTimeout(confirmTimer.current), []);

  const kiteFills = fills.filter(f => f.source === "kite");
  const legacyCount = trades.filter(t => t.source === "kite_import" && !t.fillKeys).length;
  const kiteTrades = trades.filter(t => t.source === "kite_import").length;
  const manualTrades = trades.filter(t => t.source === "manual").length;
  const latest = kiteFills.map(f => f.date).sort().pop();
  const hiddenPositions = ignored.length ? buildKitePositions(kiteFills.filter(f => ignored.includes(f.key))).length : 0;

  const readFile = (file) => {
    if (!file) return;
    if (!/\.(csv|txt)$/i.test(file.name)) { setStatus({ tone: "err", text: `"${file.name}" isn't a CSV. Download the tradebook as CSV from Zerodha Console.` }); return; }
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = parseKiteCsvFills(String(ev.target.result || ""));
        if (!parsed.length) { setPending(null); setStatus({ tone: "err", text: "No trades found in this file. Is it a Kite tradebook CSV?" }); return; }
        const have = new Set(fills.map(f => f.key));
        const fresh = parsed.filter(f => !have.has(f.key));
        const freshKeys = new Set(fresh.map(f => f.key));
        const preview = buildKitePositions([...kiteFills, ...fresh].filter(f => !ignored.includes(f.key))).filter(p => p.fillKeys.some(k => freshKeys.has(k)));
        setPending(fresh.length ? { fills: parsed, newCount: fresh.length, preview, fileName: file.name } : null);
        setStatus(fresh.length
          ? { tone: "warn", text: `Found ${fresh.length} new fill${fresh.length !== 1 ? "s" : ""}${parsed.length > fresh.length ? ` (${parsed.length - fresh.length} already in the app)` : ""}. Check the preview, then import.` }
          : { tone: "ok", text: `All ${parsed.length} fills in this file are already in the app. Nothing new.` });
      } catch (err) { setStatus({ tone: "err", text: "Couldn't read this file: " + err.message }); }
    };
    reader.readAsText(file);
  };
  const doImport = () => {
    if (!pending) return;
    const n = onImportFills(pending.fills);
    setStatus({ tone: "ok", text: `Imported ${n} new fill${n !== 1 ? "s" : ""}. Positions rebuilt and behaviour flags re-checked.` });
    setPending(null);
    notify(`${pending.preview.length} position${pending.preview.length !== 1 ? "s" : ""} imported`);
  };
  const armConfirm = (which) => { setConfirming(which); clearTimeout(confirmTimer.current); confirmTimer.current = setTimeout(() => setConfirming(null), 5000); };
  const statusColor = status ? { ok: C.green, warn: C.amber, err: C.red }[status.tone] : null;

  return (
    <div className="stack" style={{ gap: 16 }}>
      <Card title="Kite daily sync" sub="Pulls today's trades and your open positions straight from Zerodha."
        aside={kite.live?.syncedAt ? <Badge color={C.green}>{fmtDay(new Date(kite.live.syncedAt).toISOString().slice(0, 10))} · {fmtClock(kite.live.syncedAt)}</Badge> : <Badge>Not synced yet</Badge>}>
        {!kite.cloudOn ? (
          <Alert color={C.blue} icon="cloud">Kite sync uses your cloud-sync passcode. <button type="button" onClick={openSettings} style={{ background: "none", border: 0, padding: 0, color: C.accent, textDecoration: "underline", font: "inherit", cursor: "pointer" }}>Turn on cloud sync</button> first.</Alert>
        ) : (
          <div className="stack" style={{ gap: 12 }}>
            <Btn variant="primary" icon="refresh" onClick={kite.sync} disabled={kite.busy} style={{ alignSelf: "flex-start" }}>{kite.busy ? "Syncing…" : "Sync Kite now"}</Btn>
            <p className="nsf-hint">Zerodha makes you log in once a day. After that, the app syncs by itself every time you open it or come back to it — on every device — until 6 AM. Kite only shares <b>today's</b> trades, so sync every trading day, or upload the tradebook CSV below for days you missed.</p>
            {kite.live?.missing?.length > 0 && <Alert><b>{kite.live.missing.join(", ")}</b> {kite.live.missing.length === 1 ? "was" : "were"} opened before your trade history here. Upload a tradebook CSV that covers the entry date so the position is built correctly.</Alert>}
          </div>
        )}
      </Card>

      <Card title="Kite tradebook" sub="Upload as often as you like — fills already in the app are skipped, so overlapping date ranges are fine.">
        <ol style={{ margin: "0 0 16px", paddingLeft: 20, color: C.textM, fontSize: 14, lineHeight: 1.8 }}>
          <li>Open Zerodha Console → Reports → Tradebook</li>
          <li>Pick a date range and download the CSV</li>
          <li>Drop it below</li>
        </ol>
        <label className={cx("drop", drag && "drag")}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); readFile(e.dataTransfer.files?.[0]); }}>
          <span style={{ width: 44, height: 44, borderRadius: 12, display: "grid", placeItems: "center", background: C.surface3, color: C.accent }}><Icon name="upload" size={20} /></span>
          <span style={{ fontSize: 15, fontWeight: 600 }}>Choose tradebook CSV</span>
          <span className="nsf-hint">or drag it here · tradebook-XXXX.csv</span>
          <input type="file" accept=".csv,.txt,text/csv" className="sr-only" onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {(kiteFills.length > 0 || legacyCount > 0) && (
          <p className="nsf-hint" style={{ marginTop: 12 }}>
            {kiteFills.length > 0 && <>In the app: <span className="tnum" style={{ color: C.text }}>{kiteFills.length}</span> Kite fill{kiteFills.length !== 1 ? "s" : ""}{latest ? `, latest ${fmtDay(latest, { day: "numeric", month: "short", year: "numeric" })}` : ""}.</>}
          </p>
        )}
        {legacyCount > 0 && <Alert style={{ marginTop: 12 }}><b>{legacyCount} trade{legacyCount !== 1 ? "s" : ""} from the old importer</b> will be replaced on your next import. Their grades, stops and notes won't carry over.</Alert>}
        {status && <div style={{ marginTop: 12 }}><Alert color={statusColor} icon={status.tone === "ok" ? "check" : status.tone === "err" ? "alert" : "info"} role={status.tone === "err" ? "alert" : "status"}>{status.text}</Alert></div>}
      </Card>

      {pending && (
        <Card title={`${pending.preview.length} position${pending.preview.length !== 1 ? "s" : ""} new or updated`} sub={pending.fileName}
          aside={<Btn variant="primary" icon="check" onClick={doImport}>Import all</Btn>}>
          <div style={{ maxHeight: 360, overflowY: "auto", margin: "0 -4px", padding: "0 4px" }}>
            {pending.preview.map((p, i) => (
              <div key={i} className="list-row">
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6 }}><span className="row-title">{p.stockName}</span><Badge color={p.direction === "Long" ? C.green : C.red}>{p.direction}</Badge></div>
                  <div className="row-meta tnum">{fmtDay(p.date)} · {p.qty} @ {px(p.entry)}{p.exitPrice ? ` → ${px(p.exitPrice)}` : ""}</div>
                </div>
                {p.status === "Open" ? <Badge color={C.accent}>Open</Badge>
                  : <span className="tnum" style={{ fontWeight: 650, color: tone(p.pnl || 0) }}>{(p.pnl || 0) >= 0 ? "+" : ""}{fmt(p.pnl || 0)}</span>}
              </div>
            ))}
          </div>
          <p className="nsf-hint" style={{ marginTop: 10 }}>Gross P&L from the tradebook. Charges &amp; taxes (STT, GST, stamp duty, exchange fees, brokerage) come off after import.</p>
        </Card>
      )}

      <Card title="Your data" sub="Stored in this browser on this device.">
        <div className="g3-fixed" style={{ marginBottom: 16 }}>
          <div className="inset"><Stat size="sm" label="Trades" value={trades.length} /></div>
          <div className="inset"><Stat size="sm" label="From Kite" value={kiteTrades} color={C.accent} /></div>
          <div className="inset"><Stat size="sm" label="Added by hand" value={manualTrades} /></div>
        </div>
        <div className="row btn-row" style={{ flexWrap: "wrap" }}>
          <Btn icon="refresh" onClick={onReflag}>Re-check behaviour flags</Btn>
          <Btn icon="download" onClick={onExport}>Export backup</Btn>
          <Btn icon="upload" onClick={() => backupRef.current?.click()}>Restore backup</Btn>
          <input ref={backupRef} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { const f = e.target.files?.[0]; if (f) onImportBackup(f, ok => notify(ok ? "Backup restored" : "That file isn't an NSF backup")); e.target.value = ""; }} />
          {hiddenPositions > 0 && <Btn icon="undo" variant="accent" onClick={onRestore}>Restore {hiddenPositions} deleted Kite trade{hiddenPositions !== 1 ? "s" : ""}</Btn>}
        </div>
      </Card>

      <Card title="Coming next" sub="Being built in the next phases.">
        <div>
          <div className="list-row"><div className="row" style={{ gap: 10 }}><Icon name="file" /><div><div style={{ fontSize: 14, fontWeight: 600 }}>MT5 / prop history import</div><div className="row-meta">FundingPips and FundedNext — waiting on a sample file</div></div></div><Badge>Phase 4</Badge></div>
        </div>
      </Card>

      <Card title="Danger zone" toneColor={C.red}>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <Btn variant="danger" disabled={!kiteTrades && !kiteFills.length} onClick={() => { if (confirming === "kite") { onClearKite(); setConfirming(null); setStatus({ tone: "ok", text: "Kite trades cleared." }); } else armConfirm("kite"); }}>
            {confirming === "kite" ? `Tap again to delete ${kiteTrades} Kite trades` : "Clear Kite imports"}
          </Btn>
          <Btn variant="danger" disabled={!trades.length} onClick={() => { if (confirming === "all") { onClearAll(); setConfirming(null); setStatus({ tone: "ok", text: "All trades cleared." }); } else armConfirm("all"); }}>
            {confirming === "all" ? `Tap again to delete all ${trades.length} trades` : "Clear everything"}
          </Btn>
        </div>
        <p className="nsf-hint" style={{ marginTop: 10 }}>Can't be undone. Export a backup first. Settings and reviews are kept.</p>
      </Card>
    </div>
  );
}


// ════════════════ QUICK ADD (one question per screen) ════════════════
const QA_INSTRUMENTS = {
  INR: [
    { label: "Gold", market: "MCX Gold", mult: 100 }, { label: "Gold Mini", market: "MCX Gold Mini", mult: 10 },
    { label: "Silver", market: "MCX Silver", mult: 30 }, { label: "Silver Mini", market: "MCX Silver Mini", mult: 5 },
    { label: "Crude Oil", market: "MCX Crude Oil", mult: 100 }, { label: "Natural Gas", market: "MCX Natural Gas", mult: 1250 },
    { label: "Copper", market: "MCX Copper", mult: 2500 }, { label: "Nifty", market: "Nifty 50", mult: 65 },
    { label: "BankNifty", market: "BankNifty", mult: 30 }, { label: "Stock / other", market: "Stock Futures", mult: 1, custom: true },
  ],
  USD: [
    { label: "XAUUSD", market: "XAU/USD (Gold)", mult: 100 }, { label: "XAGUSD", market: "XAG/USD (Silver)", mult: 5000 },
    { label: "USOIL", market: "Oil (WTI/USOIL)", mult: 1000 }, { label: "EURUSD", market: "EUR/USD", mult: 100000 },
    { label: "GBPUSD", market: "GBP/USD", mult: 100000 }, { label: "US30", market: "US30", mult: 1 },
    { label: "NAS100", market: "NAS100", mult: 1 }, { label: "Other", market: "Custom", mult: 1, custom: true },
  ],
};
const QA_STEPS = ["account", "instrument", "direction", "prices", "size", "pnl"];
const QaTitle = ({ headRef, children }) => <h2 ref={headRef} tabIndex={-1} className="qa-q">{children}</h2>;

function QuickAdd({ prefill, onSave, onClose, isMobile }) {
  const [f, setF] = useState(() => ({
    platform: "", instrument: "", market: "", multiplier: "", direction: "",
    entry: "", stopLoss: "", target: "", exitPrice: "", qty: "", pnl: "", pnlEdited: false, entryTime: "",
    date: today(), exitDate: today(), ...(prefill || {}),
  }));
  const [step, setStep] = useState(prefill ? 3 : 0);
  const headRef = useRef(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => { if (step < 3) headRef.current?.focus(); }, [step]); // later steps autofocus their first field
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") closeRef.current?.(); };
    document.addEventListener("keydown", onKey);
    const ov = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ov; };
  }, []);

  const usd = PROP_PLATFORMS.includes(f.platform);
  const cur = usd ? "$" : "₹";
  const isOpen = !f.exitPrice;
  const mult = +f.multiplier || 1;
  const autoPnl = (f.entry && f.exitPrice && f.qty) ? ((f.direction === "Long" ? +f.exitPrice - +f.entry : +f.entry - +f.exitPrice) * +f.qty * mult) : null;
  const pnlVal = f.pnlEdited ? f.pnl : (autoPnl == null ? "" : String(Math.round(autoPnl * 100) / 100));
  const up = (patch) => setF(prev => ({ ...prev, ...patch }));
  const exitBeforeEntry = !isOpen && f.exitDate && f.date && f.exitDate < f.date;
  const stopWrongSide = +f.stopLoss > 0 && +f.entry > 0 && (f.direction === "Long" ? +f.stopLoss >= +f.entry : +f.stopLoss <= +f.entry);

  const canNext = [
    !!f.platform,
    !!f.instrument.trim() && +f.multiplier > 0,
    !!f.direction,
    +f.entry > 0 && !!f.date && (isOpen || (!!f.exitDate && !exitBeforeEntry)),
    +f.qty > 0 && +f.multiplier > 0,
    true,
  ][step];
  const lastStep = isOpen ? 4 : 5; // still-open trades skip the P&L screen
  const save = () => {
    const pnlNum = isOpen ? 0 : (pnlVal === "" ? 0 : +pnlVal);
    onSave({
      id: "m_" + Date.now(), source: "manual", platform: f.platform,
      market: f.market || f.instrument, stockName: f.instrument.trim(), direction: f.direction,
      entry: f.entry, stopLoss: f.stopLoss || "", target: f.target || "", exitPrice: isOpen ? "" : f.exitPrice,
      qty: String(f.qty), multiplier: mult, pnl: pnlNum,
      status: isOpen ? "Open" : "Closed", date: f.date, exitDate: isOpen ? "" : f.exitDate,
      entryTime: f.entryTime || "00:00", // unknown time → no false revenge/tilt flags
      segment: usd ? "" : (f.market || "").startsWith("MCX") ? "COM" : f.market === "Stocks" ? "EQ_DELIVERY" : "FO",
      isOption: !!f.isOption, setupTag: "", checklist: {}, mistakeTag: null,
    });
  };
  const next = () => { if (!canNext) return; if (step >= lastStep) save(); else setStep(step + 1); };
  const back = () => step > 0 ? setStep(step - 1) : onClose();
  const pick = (patch, toStep) => { up(patch); if (toStep != null) setStep(toStep); };

  const pills = [f.platform, f.instrument, f.direction].filter(Boolean).join(" · ");

  return (
    <div className="qa" role="dialog" aria-modal="true" aria-label="Add a trade">
      <div className="qa-inner" style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px" }}>
        <IconBtn icon="x" label="Close" onClick={onClose} />
        <div style={{ flex: 1 }}><Meter value={((step + 1) / (lastStep + 1)) * 100} label={`Step ${step + 1} of ${lastStep + 1}`} /></div>
        <div className="tnum faint" style={{ fontSize: 13, minWidth: 34, textAlign: "right" }}>{step + 1}/{lastStep + 1}</div>
      </div>

      <form className="qa-inner" style={{ flex: 1, overflowY: "auto", padding: isMobile ? "16px 20px" : "40px 20px 20px" }} onSubmit={(e) => { e.preventDefault(); next(); }} id="qa-form" noValidate>
        {step > 0 && pills && <div className="faint" style={{ fontSize: 13, marginBottom: 10 }}>{pills}</div>}

        {QA_STEPS[step] === "account" && <>
          <QaTitle headRef={headRef}>Which account?</QaTitle>
          <p className="qa-hint">Kite and Offline are in ₹. Prop firms are in $.</p>
          <div className="g2-fixed" style={{ gap: 10 }}>
            {PLATFORMS.map(p => <button key={p} type="button" className="choice" aria-pressed={f.platform === p} onClick={() => pick({ platform: p, ...(PROP_PLATFORMS.includes(p) !== usd || !f.platform ? { instrument: "", market: "", multiplier: "", customPick: false } : {}) }, 1)}>{p}</button>)}
          </div>
          {f.platform === "Kite" && <Alert color={C.blue} icon="info" style={{ marginTop: 16 }}>Kite trades also arrive with your tradebook import. Log one here only if you won't import it, or it'll be counted twice.</Alert>}
        </>}

        {QA_STEPS[step] === "instrument" && <>
          <QaTitle headRef={headRef}>What did you trade?</QaTitle>
          <p className="qa-hint">Pick one, or choose “{usd ? "Other" : "Stock / other"}” to type a name.</p>
          <div className={isMobile ? "g2-fixed" : "g3-fixed"} style={{ gap: 8 }}>
            {QA_INSTRUMENTS[usd ? "USD" : "INR"].map(it => (
              <button key={it.label} type="button" className="choice" style={{ fontSize: 15, minHeight: 54 }}
                aria-pressed={f.market === it.market && (it.custom ? !!f.customPick : f.instrument === it.label)}
                onClick={() => pick({ instrument: it.custom ? "" : it.label, market: it.market, multiplier: it.mult, customPick: !!it.custom }, it.custom ? null : 2)}>{it.label}</button>
            ))}
          </div>
          {f.customPick && (
            <div className="g2" style={{ marginTop: 18, gap: 14 }}>
              <Input label="Name" className="text" value={f.instrument} onChange={e => up({ instrument: e.target.value })} placeholder={usd ? "e.g. GER40" : "e.g. RELIANCE"} autoFocus />
              <Input label={`${cur} per 1 point, per lot`} type="number" value={f.multiplier} onChange={e => up({ multiplier: e.target.value })} placeholder="1" hint="Lot size for stock futures, 1 for cash stocks" />
            </div>
          )}
        </>}

        {QA_STEPS[step] === "direction" && <>
          <QaTitle headRef={headRef}>Long or short?</QaTitle>
          <p className="qa-hint">{f.instrument}</p>
          <div className="g2-fixed" style={{ gap: 10 }}>
            <button type="button" className="choice" style={{ "--c": C.green, minHeight: 80 }} aria-pressed={f.direction === "Long"} onClick={() => pick({ direction: "Long" }, 3)}>Long</button>
            <button type="button" className="choice" style={{ "--c": C.red, minHeight: 80 }} aria-pressed={f.direction === "Short"} onClick={() => pick({ direction: "Short" }, 3)}>Short</button>
          </div>
        </>}

        {QA_STEPS[step] === "prices" && <>
          <QaTitle headRef={headRef}>Prices</QaTitle>
          <p className="qa-hint">Leave exit empty if the trade is still open.</p>
          <div className="stack" style={{ gap: 14 }}>
            <div className="g2-fixed" style={{ gap: 10 }}>
              <Input label="Entry" type="number" value={f.entry} onChange={e => up({ entry: e.target.value })} placeholder="0.00" autoFocus={!prefill} />
              <Input label="Entry date" type="date" value={f.date} onChange={e => up({ date: e.target.value })} max={today()} />
            </div>
            <div className="g2-fixed" style={{ gap: 10 }}>
              <Input label={<>Stop loss <span className="opt">· optional</span></>} type="number" value={f.stopLoss} onChange={e => up({ stopLoss: e.target.value })} placeholder="0.00" aria-invalid={stopWrongSide} hint={stopWrongSide ? `Should be ${f.direction === "Long" ? "below" : "above"} entry for a ${f.direction.toLowerCase()}` : "Unlocks R"} />
              <Input label={<>Entry time <span className="opt">· optional</span></>} type="time" value={f.entryTime} onChange={e => up({ entryTime: e.target.value })} hint="Helps spot revenge trades" className="text" />
            </div>
            <div className="g2-fixed" style={{ gap: 10 }}>
              <Input label="Exit" type="number" value={f.exitPrice} onChange={e => up({ exitPrice: e.target.value, pnlEdited: false })} placeholder="Still open" />
              <Input label="Exit date" type="date" value={isOpen ? "" : f.exitDate} onChange={e => up({ exitDate: e.target.value })} disabled={isOpen} max={today()} aria-invalid={exitBeforeEntry} />
            </div>
            {exitBeforeEntry && <Alert color={C.red} role="alert">Exit date is before the entry date.</Alert>}
          </div>
        </>}

        {QA_STEPS[step] === "size" && <>
          <QaTitle headRef={headRef}>How many lots?</QaTitle>
          <p className="qa-hint">{f.instrument} moves {cur}{mult.toLocaleString("en-IN")} per point per lot. Change it if your contract differs.</p>
          <div className="g2-fixed" style={{ gap: 10 }}>
            <Input label="Lots / quantity" type="number" value={f.qty} onChange={e => up({ qty: e.target.value, pnlEdited: false })} placeholder="0" autoFocus />
            <Input label={`${cur} per point, per lot`} type="number" value={f.multiplier} onChange={e => up({ multiplier: e.target.value, pnlEdited: false })} />
          </div>
          {+f.stopLoss > 0 && +f.qty > 0 && +f.entry > 0 && <p className="nsf-hint" style={{ marginTop: 12 }}>Risk at your stop: <span className="tnum" style={{ color: C.text }}>{fmt(Math.abs(+f.entry - +f.stopLoss) * +f.qty * mult, cur)}</span></p>}
          {isOpen && <Alert color={C.accent} icon="info" style={{ marginTop: 16 }}>Still open — it'll sit in Open positions on the Dashboard, where you can close it later.</Alert>}
        </>}

        {QA_STEPS[step] === "pnl" && <>
          <QaTitle headRef={headRef}>Profit or loss</QaTitle>
          <p className="qa-hint">Worked out from your prices, before charges. Edit it if your broker shows a different figure.</p>
          <Input label={`P&L (${cur})`} type="number" value={pnlVal} onChange={e => up({ pnl: e.target.value, pnlEdited: true })} placeholder="0"
            style={{ fontSize: 28, minHeight: 64, fontWeight: 650, color: (+pnlVal || 0) >= 0 ? C.green : C.red }} autoFocus
            hint={usd && pnlVal !== "" ? `= ${fmt((+pnlVal || 0) * USD_INR)} at ₹${USD_INR}/$` : null} />
        </>}
      </form>

      <div className="qa-inner" style={{ display: "flex", gap: 10, padding: "12px 20px 18px" }}>
        <Btn variant="ghost" size="lg" onClick={back} style={{ flex: 1 }}>{step === 0 ? "Cancel" : "Back"}</Btn>
        <Btn variant="primary" size="lg" type="submit" form="qa-form" disabled={!canNext} style={{ flex: 2 }}>{step >= lastStep ? "Save trade" : "Next"}</Btn>
      </div>
    </div>
  );
}


// ════════════════ OPTIONS CALCULATOR (Black-Scholes, r = 0) ════════════════
const bsNormCdf = (x) => {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
};
const bsNormPdf = (x) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
const bsPrice = (S, K, T, sigma, isCall) => {
  if (T <= 0 || sigma <= 0 || S <= 0 || K <= 0) return isCall ? Math.max(0, S - K) : Math.max(0, K - S);
  const d1 = (Math.log(S / K) + (sigma * sigma / 2) * T) / (sigma * Math.sqrt(T));
  const d2 = d1 - sigma * Math.sqrt(T);
  return isCall ? S * bsNormCdf(d1) - K * bsNormCdf(d2) : K * bsNormCdf(-d2) - S * bsNormCdf(-d1);
};
const bsGreeks = (S, K, T, sigma, isCall) => {
  if (T <= 0 || sigma <= 0 || S <= 0 || K <= 0) return { delta: isCall ? (S > K ? 1 : 0) : (S < K ? -1 : 0), gamma: 0, theta: 0, vega: 0 };
  const d1 = (Math.log(S / K) + (sigma * sigma / 2) * T) / (sigma * Math.sqrt(T));
  return {
    delta: isCall ? bsNormCdf(d1) : bsNormCdf(d1) - 1,
    gamma: bsNormPdf(d1) / (S * sigma * Math.sqrt(T)),
    vega: S * bsNormPdf(d1) * Math.sqrt(T) / 100,                // per 1% IV
    theta: (-S * bsNormPdf(d1) * sigma / (2 * Math.sqrt(T))) / 365, // per calendar day
  };
};
const bsImpliedVol = (price, S, K, T, isCall) => {
  let lo = 0.01, hi = 3.0;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (bsPrice(S, K, T, mid, isCall) > price) hi = mid; else lo = mid; }
  return (lo + hi) / 2;
};

function OptionsBS({ isMobile }) {
  const plus30 = () => addDays(today(), 30);
  const DEF = { mode: "long", type: "call", spot: "1000", k1: "1000", k2: "1050", lot: "1", lots: "1", expiry: plus30(), ivMode: "manual", iv: "20", prem: "25", target: "1010", stop: "970", expDays: "15", ivTarget: "15" };
  const [o, setO] = usePersisted("nsf_optbs", DEF);
  const [tab, setTab] = useState("decay");
  const v = { ...DEF, ...o };
  const set = (k) => (e) => setO({ ...v, [k]: e.target.value });

  const S = +v.spot || 0, K1 = +v.k1 || 0, K2 = +v.k2 || 0;
  const mult = (+v.lot || 1) * (+v.lots || 1);
  const isCall = v.type === "call", spread = v.mode === "spread";
  const T_days = Math.max(0, daysBetween(today(), v.expiry || today()));
  const T = T_days / 365;
  const sigma = v.ivMode === "manual" ? (+v.iv || 20) / 100 : bsImpliedVol(+v.prem || 0, S, K1, T, isCall);
  const posPrice = (s, t, sg) => bsPrice(s, K1, t, sg, isCall) - (spread ? bsPrice(s, K2, t, sg, isCall) : 0);
  const posGreeks = (s, t, sg) => {
    const a = bsGreeks(s, K1, t, sg, isCall);
    if (!spread) return a;
    const b = bsGreeks(s, K2, t, sg, isCall);
    return { delta: a.delta - b.delta, gamma: a.gamma - b.gamma, theta: a.theta - b.theta, vega: a.vega - b.vega };
  };
  const entry = posPrice(S, T, sigma);
  const g = posGreeks(S, T, sigma);
  const netDebit = entry * mult;
  const maxProfit = spread ? (Math.abs(K2 - K1) - entry) * mult : Infinity;
  const breakeven = isCall ? K1 + entry : K1 - entry;
  const spreadBad = spread && (isCall ? K2 <= K1 : K2 >= K1);

  const target = +v.target || S, stopPx = +v.stop || S;
  const expDays = Math.max(0, +v.expDays || 0);
  const ivT = (+v.ivTarget || sigma * 100) / 100;
  const sigOnDay = (d) => sigma + (ivT - sigma) * (T_days > 0 ? d / T_days : 0); // IV drifts from entry IV to IV-at-target
  const pnlsAtTarget = [];
  for (let d = 0; d <= T_days; d++) pnlsAtTarget.push((posPrice(target, (T_days - d) / 365, sigOnDay(d)) - entry) * mult);
  let safeDays = T_days;
  for (let d = 0; d <= T_days; d++) if (pnlsAtTarget[d] < 0) { safeDays = Math.max(0, d - 1); break; }
  const neverProfitable = pnlsAtTarget.length > 0 && pnlsAtTarget[0] < 0;
  const tight = safeDays < expDays;
  const dUse = Math.min(expDays, T_days);
  const pnlT = pnlsAtTarget[dUse] ?? 0;
  const pnlS = (posPrice(stopPx, (T_days - dUse) / 365, sigma) - entry) * mult;
  const rr = pnlS < 0 && pnlT > 0 ? pnlT / Math.abs(pnlS) : null;

  const money = (n) => fmt(n);
  const money2 = (n) => (n < 0 ? "−" : "") + "₹" + Math.abs(n).toFixed(2);
  const axis = (n) => (n < 0 ? "−" : n > 0 ? "+" : "") + fmtAbs(Math.abs(n), "₹");

  // ── charts ──
  const W = 640, H = 280, pl = 64, pr = 16, pt = 14, pb = 30;
  const decaySvg = (() => {
    if (T_days === 0) return null;
    const minY = Math.min(0, ...pnlsAtTarget), maxY = Math.max(0, ...pnlsAtTarget), span = (maxY - minY) || 1;
    const x = (i) => pl + (W - pl - pr) * (i / Math.max(1, T_days));
    const y = (val) => pt + (H - pt - pb) * (1 - (val - minY) / span);
    const path = pnlsAtTarget.map((val, i) => `${i ? "L" : "M"} ${x(i)} ${y(val)}`).join(" ");
    const stepD = Math.max(1, Math.round(T_days / 6));
    return (
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label={`P&L at target by day held. Positive for ${safeDays} days.`}>
        {[0, 1, 2, 3, 4].map(i => { const gy = pt + (H - pt - pb) * i / 4, val = maxY - span * i / 4; return <g key={i}><line x1={pl} y1={gy} x2={W - pr} y2={gy} stroke={C.border} /><text x={pl - 8} y={gy + 4} fill={C.textD} fontSize="11" textAnchor="end">{axis(val)}</text></g>; })}
        {minY < 0 && maxY > 0 && <line x1={pl} y1={y(0)} x2={W - pr} y2={y(0)} stroke={C.borderH} strokeDasharray="4 4" />}
        {Array.from({ length: Math.floor(T_days / stepD) + 1 }, (_, k) => k * stepD).map(d => <text key={d} x={x(d)} y={H - 8} fill={C.textD} fontSize="11" textAnchor="middle">{d}d</text>)}
        <path d={`${path} L ${x(T_days)} ${y(0)} L ${x(0)} ${y(0)} Z`} fill={C.green} opacity="0.08" />
        <path d={path} fill="none" stroke={C.green} strokeWidth="2.5" />
        {expDays <= T_days && <><line x1={x(expDays)} y1={pt} x2={x(expDays)} y2={H - pb} stroke={C.amber} strokeWidth="1.5" strokeDasharray="4 3" /><circle cx={x(expDays)} cy={y(pnlsAtTarget[expDays])} r="5" fill={C.amber} /></>}
      </svg>
    );
  })();
  const payoffSvg = (() => {
    if (S <= 0) return null;
    const lo = S * 0.7, hi = S * 1.3, N = 80, now = [], atExp = [];
    for (let i = 0; i <= N; i++) { const px = lo + (hi - lo) * i / N; now.push((posPrice(px, T, sigma) - entry) * mult); atExp.push((posPrice(px, 0, sigma) - entry) * mult); }
    const all = [...now, ...atExp, 0], minY = Math.min(...all), maxY = Math.max(...all), span = (maxY - minY) || 1;
    const x = (i) => pl + (W - pl - pr) * (i / N), y = (val) => pt + (H - pt - pb) * (1 - (val - minY) / span);
    const line = (arr) => arr.map((val, i) => `${i ? "L" : "M"} ${x(i)} ${y(val)}`).join(" ");
    return (
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Payoff diagram: P&L today and at expiry across underlying prices">
        {[0, 1, 2, 3, 4].map(i => { const gy = pt + (H - pt - pb) * i / 4, val = maxY - span * i / 4, px = lo + (hi - lo) * i / 4; return <g key={i}><line x1={pl} y1={gy} x2={W - pr} y2={gy} stroke={C.border} /><text x={pl - 8} y={gy + 4} fill={C.textD} fontSize="11" textAnchor="end">{axis(val)}</text><text x={x(N * i / 4)} y={H - 8} fill={C.textD} fontSize="11" textAnchor="middle">{Math.round(px)}</text></g>; })}
        {minY < 0 && maxY > 0 && <line x1={pl} y1={y(0)} x2={W - pr} y2={y(0)} stroke={C.borderH} strokeDasharray="4 4" />}
        <line x1={x(N * (S - lo) / (hi - lo))} y1={pt} x2={x(N * (S - lo) / (hi - lo))} y2={H - pb} stroke={C.textD} strokeDasharray="2 4" />
        <path d={line(atExp)} fill="none" stroke={C.textD} strokeWidth="2" />
        <path d={line(now)} fill="none" stroke={C.accent} strokeWidth="2.5" />
      </svg>
    );
  })();

  return (
    <div className="stack" style={{ gap: 16 }}>
      <Segmented label="Strategy" options={[["long", "Long option"], ["spread", "Debit spread"]]} value={v.mode} onChange={(m) => setO({ ...v, mode: m })} />

      <Card title="Position">
        <div className="g2" style={{ gap: 14 }}>
          <Input label="Underlying spot" type="number" value={v.spot} onChange={set("spot")} />
          <Group label="Option type">
            <div className="row" style={{ gap: 6 }}>
              <Chip className="square fill" on={isCall} color={C.green} onClick={() => setO({ ...v, type: "call" })}>Call</Chip>
              <Chip className="square fill" on={!isCall} color={C.red} onClick={() => setO({ ...v, type: "put" })}>Put</Chip>
            </div>
          </Group>
          <Input label={spread ? "Long strike (you buy)" : "Strike"} type="number" value={v.k1} onChange={set("k1")} />
          {spread && <Input label="Short strike (you sell)" type="number" value={v.k2} onChange={set("k2")} aria-invalid={spreadBad} hint={spreadBad ? `For a ${isCall ? "call" : "put"} spread this must be ${isCall ? "above" : "below"} the long strike` : `Calls: above the long strike. Puts: below it.`} />}
          <Input label="Lot size" type="number" value={v.lot} onChange={set("lot")} />
          <Input label="Lots" type="number" value={v.lots} onChange={set("lots")} />
          <Input label={`Expiry · ${T_days} day${T_days !== 1 ? "s" : ""} left`} type="date" value={v.expiry} onChange={set("expiry")} min={today()} />
          <Group label="Volatility">
            <Segmented label="Volatility input" options={[["manual", "Enter IV"], ["premium", "From premium"]]} value={v.ivMode} onChange={(m) => setO({ ...v, ivMode: m })} />
            {v.ivMode === "manual"
              ? <Input aria-label="Implied volatility, % per year" type="number" value={v.iv} onChange={set("iv")} placeholder="IV % a year" />
              : <Input aria-label={spread ? "Long leg premium" : "Premium"} type="number" value={v.prem} onChange={set("prem")} placeholder={spread ? "Long leg premium" : "Premium"} />}
            <div className="nsf-hint">{v.ivMode === "manual" ? "Annual IV, in %" : `Implied volatility: ${(sigma * 100).toFixed(1)}%`}</div>
          </Group>
        </div>
      </Card>

      <Card title="Your trade plan">
        <div className="g2" style={{ gap: 14 }}>
          <Input label="Target (underlying)" type="number" value={v.target} onChange={set("target")} />
          <Input label="Stop (underlying)" type="number" value={v.stop} onChange={set("stop")} />
          <Input label="Expected days to target" type="number" value={v.expDays} onChange={set("expDays")} hint="Your honest estimate. Make it longer and watch the P&L." />
          <Input label="IV at target (%)" type="number" value={v.ivTarget} onChange={set("ivTarget")} hint="IV often drops after a sharp move. Lower it to model that." />
        </div>
      </Card>

      <Card title={neverProfitable ? "Time budget: none" : `Time budget: ${safeDays} day${safeDays === 1 ? "" : "s"}`} toneColor={tight ? C.red : C.green}
        aside={<div className="tnum" style={{ fontSize: 28, fontWeight: 750, color: tight ? C.red : C.green, lineHeight: 1 }}>{safeDays}d</div>}>
        <p style={{ fontSize: 14, color: C.textM, lineHeight: 1.6 }}>
          {neverProfitable
            ? <>Even reaching <b style={{ color: C.text }}>{target}</b> today wouldn't cover the premium. Move the target or pick a closer strike.</>
            : <>With price at <b style={{ color: C.text }}>{target}</b> you can wait <b style={{ color: C.text }}>{safeDays} day{safeDays === 1 ? "" : "s"}</b> before decay eats the gain. You expect <b style={{ color: C.text }}>{expDays}</b> — {tight ? <b style={{ color: C.red }}>{expDays - safeDays} day{expDays - safeDays === 1 ? "" : "s"} over budget: right on direction, still losing money.</b> : <b style={{ color: C.green }}>inside the budget.</b>}</>}
        </p>
      </Card>

      <Card title="Entry snapshot">
        <div className="g4" style={{ gap: 8, marginBottom: 8 }}>
          <div className="inset"><Stat size="sm" label="Net premium" value={money(netDebit)} /></div>
          <div className="inset"><Stat size="sm" label="Max loss" value={money(-netDebit)} color={C.red} /></div>
          <div className="inset"><Stat size="sm" label="Max profit" value={maxProfit === Infinity ? "Unlimited" : money(maxProfit)} color={C.green} /></div>
          <div className="inset"><Stat size="sm" label="Breakeven at expiry" value={px(breakeven)} /></div>
        </div>
        <div className="g3" style={{ gap: 8, marginBottom: 8 }}>
          <div className="inset"><Stat size="sm" label={`At target · day ${dUse}`} value={money(pnlT)} color={tone(pnlT)} /></div>
          <div className="inset"><Stat size="sm" label={`At stop · day ${dUse}`} value={money(pnlS)} color={tone(pnlS)} /></div>
          <div className="inset"><Stat size="sm" label="Reward : risk" value={rr == null ? "—" : `${rr.toFixed(2)} : 1`} color={rr != null && rr >= 2 ? C.green : C.amber} /></div>
        </div>
        <div className="g4" style={{ gap: 8 }}>
          {[["Delta", g.delta.toFixed(3), "Value change per ₹1 move"], ["Theta", money2(g.theta * mult) + "/day", "Lost per day, all else equal"], ["Gamma", g.gamma.toFixed(4), "How fast delta changes"], ["Vega", money2(g.vega * mult), "Per 1% change in IV"]].map(([n, val, d]) => (
            <div key={n} className="inset"><Stat size="sm" label={n} value={val} sub={d} /></div>
          ))}
        </div>
      </Card>

      <Card title={tab === "decay" ? "P&L at target, by day held" : "Payoff diagram"} aside={<Segmented className="inline" label="Chart" options={[["decay", "Decay"], ["payoff", "Payoff"]]} value={tab} onChange={setTab} />}>
        <div style={{ margin: isMobile ? "0 -6px" : 0 }}>{tab === "decay" ? (decaySvg || <Empty icon="calendar" title="Pick an expiry in the future" />) : payoffSvg}</div>
        <p className="nsf-hint" style={{ marginTop: 10 }}>
          {tab === "decay"
            ? <><span style={{ color: C.green }}>Green</span>: P&L if price is at your target on that day. <span style={{ color: C.amber }}>Amber</span>: the day you expect to get there. Decay speeds up near expiry.</>
            : <><span style={{ color: C.accent }}>Gold</span>: P&L today. <span style={{ color: C.textM }}>Grey</span>: at expiry. The gap is the time value you pay for.</>}
        </p>
      </Card>
    </div>
  );
}

function Calculator({ settings, trades, disp, isMobile, recommendedRisk, onLogTrade }) {
  const [calcMode, setCalcMode] = usePersisted("nsf_calc_tab", "size");
  const [platform, setPlatform] = useState(() => { let p = store.get("nsf_calc_platform", "Kite"); if (p === "AB") p = "Kite"; if (p === "Exness") p = "FundingPips"; return PLATFORMS.includes(p) ? p : "Kite"; });
  const [tradeType, setTradeType] = usePersisted("nsf_calc_tradetype", "futures");
  const [mode, setMode] = usePersisted("nsf_calc_mode", "auto");
  const [c, setC] = useState(() => {
    const def = {
      entry: "", sl: "", target: "", riskPct: settings.defaultRiskPct ?? 1, rr: 3,
      market: "MCX Gold Mini", direction: "Long", multiplier: CONTRACT_MULTIPLIERS["MCX Gold Mini"], marginPerLot: "",
      manualLots: "", stockName: "", customMarket: "", customMult: 1,
      optionSubmarket: "Nifty Options", strike: "", optionSide: "CE", expiry: "", isWriter: false,
    };
    const s = store.get("nsf_calc_state", null);
    return s && typeof s === "object" ? { ...def, ...s, customMult: s.customMult ?? s.exnessCustomMult ?? 1 } : def;
  });
  useEffect(() => { store.set("nsf_calc_state", c); }, [c]);
  useEffect(() => { store.set("nsf_calc_platform", platform); }, [platform]);
  const up = (patch) => setC(prev => ({ ...prev, ...patch }));

  const onTradeTypeChange = (type) => {
    setTradeType(type);
    if (type === "options") up({ market: "Nifty Options", multiplier: OPTIONS_MULTIPLIERS["Nifty Options"], optionSubmarket: "Nifty Options", direction: c.isWriter ? "Short" : "Long" });
    else if (type === "stocks") up({ market: "Stocks", multiplier: 1 });
    else up({ market: MARKETS_INR[0], multiplier: CONTRACT_MULTIPLIERS[MARKETS_INR[0]] });
  };
  const onMarketChange = (mkt) => {
    let mult;
    if (tradeType === "options" && !PROP_PLATFORMS.includes(platform)) mult = OPTIONS_MULTIPLIERS[mkt] || 0;
    else if (PROP_PLATFORMS.includes(platform)) mult = USD_MULTIPLIERS[mkt] ?? 1;
    else mult = CONTRACT_MULTIPLIERS[mkt] ?? 1;
    up({ market: mkt, multiplier: mult, stockName: "", customMarket: "", optionSubmarket: tradeType === "options" ? mkt : c.optionSubmarket });
  };
  const onPlatformChange = (p) => {
    const wasUsd = PROP_PLATFORMS.includes(platform), nowUsd = PROP_PLATFORMS.includes(p);
    setPlatform(p);
    if (wasUsd === nowUsd) return; // same currency — keep the market
    if (nowUsd) { up({ market: "XAU/USD (Gold)", multiplier: USD_MULTIPLIERS["XAU/USD (Gold)"], stockName: "", customMarket: "" }); setTradeType("futures"); }
    else up({ market: MARKETS_INR[0], multiplier: CONTRACT_MULTIPLIERS[MARKETS_INR[0]], stockName: "", customMarket: "" });
  };

  // ── Derived ──
  const isProp = PROP_PLATFORMS.includes(platform);
  const isOptions = !isProp && tradeType === "options";
  const isStocksCalc = c.market === "Stocks";
  const isStockFut = c.market === "Stock Futures";
  const isCustom = c.market === "Custom";
  const capInr = capitalFor(settings, platform);
  const cur = isProp ? "$" : "₹";
  const riskPct = +c.riskPct || 0;
  const riskBudget = capInr * riskPct / 100 / (isProp ? USD_INR : 1); // in account currency
  const mult = isProp ? (isCustom ? (+c.customMult || 1) : (USD_MULTIPLIERS[c.market] || +c.multiplier || 1)) : (+c.multiplier || 0);
  const entry = +c.entry || 0, stop = +c.sl || 0;
  const direction = isOptions ? (c.isWriter ? "Short" : "Long") : c.direction;
  const isLong = direction === "Long";
  // Per-unit risk: futures = |entry − stop|; option buyer = premium (or premium − stop premium); writer = stop premium − premium
  const perUnitRisk = isOptions
    ? (c.isWriter ? (stop > entry ? stop - entry : 0) : (stop > 0 && stop < entry ? entry - stop : entry))
    : (entry && stop ? Math.abs(entry - stop) : 0);
  const stopWrongSide = !isOptions && entry > 0 && stop > 0 && (isLong ? stop >= entry : stop <= entry);
  const riskPerLot = perUnitRisk * mult;
  const needsWholeLot = WHOLE_LOT_MARKETS.includes(c.market) || isOptions;
  const roundLot = (n) => (n - Math.floor(n)) >= 0.75 ? Math.ceil(n) : Math.floor(n);
  const rawQty = riskPerLot > 0 ? riskBudget / riskPerLot : 0;
  const qtyAuto = needsWholeLot ? roundLot(rawQty) : Math.floor(rawQty * 100) / 100;
  const qty = mode === "auto" ? qtyAuto : (+c.manualLots || 0);
  const ready = qty > 0 && riskPerLot > 0 && !stopWrongSide;
  const actualRisk = qty * riskPerLot;
  const actualRiskPct = capInr > 0 ? actualRisk * (isProp ? USD_INR : 1) / capInr * 100 : 0;
  const defRisk = settings.defaultRiskPct ?? 1, maxRisk = settings.maxRiskPct || 2.5;
  const riskColor = actualRiskPct > maxRisk ? C.red : actualRiskPct > defRisk + 0.05 ? C.amber : C.green;

  const marginPerLot = +c.marginPerLot || 0;
  const notional = qty * mult * entry;
  const capitalReq = marginPerLot > 0 ? qty * marginPerLot : notional;
  const leverage = marginPerLot > 0 && qty > 0 ? notional / (qty * marginPerLot) : null;

  const targetPx = +c.target || 0;
  const rrFromTarget = perUnitRisk > 0 && targetPx > 0 && entry ? Math.abs(targetPx - entry) / perUnitRisk : 0;
  const effectiveRR = targetPx ? rrFromTarget : +c.rr || 0;
  const calcTarget = targetPx || (perUnitRisk > 0 && entry ? (isLong ? entry + perUnitRisk * effectiveRR : entry - perUnitRisk * effectiveRR) : 0);
  const oneR = perUnitRisk > 0 && entry ? (isLong ? entry + perUnitRisk : entry - perUnitRisk) : 0;
  const partial = calcTarget ? entry + (calcTarget - entry) * 0.6 : 0;
  const multLocked = WHOLE_LOT_MARKETS.includes(c.market) && !isStockFut;

  // ── Open risk + today (this account) ──
  const openTrades = trades.filter(t => t.status === "Open" && !t.isPaper && platformOf(t) === platform);
  const openRiskInr = openTrades.reduce((a, t) => a + calcMetrics(t).riskAmt * fxOf(t), 0);
  const openRiskPct = capInr > 0 ? openRiskInr / capInr * 100 : 0;
  const newTotalRiskPct = openRiskPct + (ready ? actualRiskPct : 0);
  const todayNet = trades.filter(t => isClosed(t) && platformOf(t) === platform && t.exitDate === today()).reduce((a, t) => a + netInr(t), 0);
  const dailyLimit = settings.dailyDDLimit || 3;
  const dailyRoom = capInr * dailyLimit / 100 + Math.min(0, todayNet);
  const sameMarketOpen = openTrades.filter(t => t.market === c.market).length;
  const cd = { ...disp, cap: capInr };
  const m$ = (n, o) => amt(n, cd, { cur, ...o });

  const logThisTrade = () => {
    const name = isOptions ? `${c.optionSubmarket.replace(" Options", "")} ${c.strike} ${c.optionSide}`.replace(/\s+/g, " ").trim() : (c.stockName || (isCustom ? c.customMarket : "") || c.market);
    onLogTrade({
      platform, instrument: name, market: isOptions ? name : c.market, multiplier: mult,
      direction, entry: c.entry, stopLoss: c.sl,
      target: calcTarget > 0 ? String(Math.round(calcTarget * 100) / 100) : "",
      qty: String(needsWholeLot ? qty : qty.toFixed(2)), isOption: isOptions,
    });
  };
  const lotWord = isStocksCalc ? "shares" : "lots";
  const qtyText = needsWholeLot ? String(qty) : qty.toFixed(2);

  const results = (
    <div className="stack" style={{ gap: 16 }}>
      <Card toneColor={ready ? C.accent : undefined}>
        {ready ? (
          <>
            <div className="between" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
              <div>
                <div className="nsf-stat-label">{mode === "auto" ? "Position size" : "Your size"}</div>
                <div className="tnum" style={{ fontSize: 52, fontWeight: 750, color: C.accent, lineHeight: 1.05, marginTop: 4 }}>{qtyText}<span style={{ fontSize: 18, color: C.textM, fontWeight: 600, marginLeft: 8 }}>{lotWord}</span></div>
                {mode === "auto" && needsWholeLot && Math.abs(rawQty - qty) > 0.001 && <div className="nsf-hint tnum">exact {rawQty.toFixed(2)} → rounded {qty > rawQty ? "up" : "down"}</div>}
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="nsf-stat-label">Risk</div>
                <div className="tnum" style={{ fontSize: 24, fontWeight: 700, color: riskColor }}>{m$(actualRisk)}</div>
                <div className="tnum" style={{ fontSize: 13, color: riskColor }}>{actualRiskPct.toFixed(2)}% <span className="faint">of {m$(capInr / (isProp ? USD_INR : 1))}</span></div>
              </div>
            </div>
            {actualRiskPct > maxRisk && <Alert color={C.red} style={{ marginTop: 14 }}><b>Over your {maxRisk}% max.</b> Cut the size before you enter.</Alert>}
          </>
        ) : (
          <Empty icon="calc" title={stopWrongSide ? "Stop is on the wrong side" : qty <= 0 && riskPerLot > 0 ? "Stop too wide for this risk" : "Enter entry and stop"}>
            {stopWrongSide ? `For a ${direction.toLowerCase()} the stop must be ${isLong ? "below" : "above"} entry.` : qty <= 0 && riskPerLot > 0 ? `One ${lotWord === "shares" ? "share" : "lot"} risks ${m$(riskPerLot)} — more than your ${riskPct}% budget of ${m$(riskBudget)}.` : capInr > 0 ? `Sizing ${riskPct}% of ${m$(capInr / (isProp ? USD_INR : 1))} on ${platform}.` : `Set your ${platform} ${isProp ? "account size" : "capital"} in Settings first.`}
          </Empty>
        )}
      </Card>

      {ready && (
        <div className="g2-fixed" style={{ gap: 8 }}>
          <div className="inset"><Stat size="sm" label="Target profit" value={calcTarget > 0 ? m$(actualRisk * effectiveRR, { signed: true }) : "—"} color={C.green} sub={calcTarget > 0 ? `@ ${px(calcTarget, isProp)} · ${effectiveRR.toFixed(1)}R` : null} /></div>
          <div className="inset"><Stat size="sm" label={isProp ? "Notional" : "Capital needed"} value={m$(capitalReq)} sub={leverage ? `${leverage.toFixed(1)}× leverage` : isProp ? "prop leverage applies" : "add margin per lot for leverage"} /></div>
          <div className="inset"><Stat size="sm" label="1R level" value={oneR > 0 ? px(oneR, isProp) : "—"} color={C.green} sub="Move stop to breakeven here" /></div>
          <div className="inset"><Stat size="sm" label="60% partial" value={partial > 0 ? px(partial, isProp) : "—"} color={C.amber} sub="First scale-out level" /></div>
        </div>
      )}

      <div className="g2-fixed" style={{ gap: 8 }}>
        <div className="inset" style={{ border: `1px solid ${newTotalRiskPct > maxRisk ? C.red + "70" : "transparent"}` }}>
          <Stat size="sm" label={`Open risk · ${platform}`} value={<>{openRiskPct.toFixed(1)}%{ready && <span style={{ color: C.accent }}> + {actualRiskPct.toFixed(1)}%</span>}</>}
            color={newTotalRiskPct > maxRisk ? C.red : newTotalRiskPct > maxRisk * 0.7 ? C.amber : C.text}
            sub={<>{newTotalRiskPct > maxRisk ? `${newTotalRiskPct.toFixed(1)}% total — over ${maxRisk}%` : `${newTotalRiskPct.toFixed(1)}% total`}{sameMarketOpen > 0 ? ` · ${sameMarketOpen} ${c.market.replace("MCX ", "")} already open` : ""}</>} />
        </div>
        <div className="inset">
          <Stat size="sm" label="Today, net" value={todayNet === 0 ? "—" : amt(todayNet, cd, { signed: true })} color={tone(todayNet)} sub={<>{amt(Math.max(0, dailyRoom), cd)} left of the {dailyLimit}% daily limit</>} />
        </div>
      </div>

      <Btn variant="primary" size="lg" block icon="plus" onClick={logThisTrade} disabled={!ready}>{ready ? `Log this trade · ${qtyText} ${lotWord}` : "Log this trade"}</Btn>
    </div>
  );

  return (
    <div className="stack" style={{ gap: 16 }}>
      <Segmented label="Calculator" variant="accent" options={[["size", "Position size"], ["options", "Options"]]} value={calcMode} onChange={setCalcMode} className="seg-auto" />

      {calcMode === "options" && <OptionsBS isMobile={isMobile} />}
      {calcMode === "size" && (
        <div className="calc-grid">
          <div className="stack" style={{ gap: 16 }}>
            {recommendedRisk < 1 && <Alert><b>Drawdown mode.</b> This month is down — recommended risk is {recommendedRisk}% per trade until you recover.</Alert>}
            <Card title="Setup">
              <div className="stack" style={{ gap: 16 }}>
                <Group label="Account">
                  <div className="g4" style={{ gap: 6 }}>{PLATFORMS.map(p => <Chip key={p} className="square" on={platform === p} onClick={() => onPlatformChange(p)}>{p}</Chip>)}</div>
                </Group>
                {!isProp && (
                  <Group label="Instrument type">
                    <Segmented label="Instrument type" options={[["futures", "Futures"], ["options", "Options"], ["stocks", "Stocks"]]} value={tradeType} onChange={onTradeTypeChange} />
                  </Group>
                )}
                <Select label="Market" value={c.market} onChange={e => onMarketChange(e.target.value)} options={isProp ? MARKETS_USD : isOptions ? [...OPTIONS_NSE, ...OPTIONS_MCX] : tradeType === "stocks" ? ["Stocks"] : MARKETS_INR.filter(m => m !== "Stocks")} />
                {(isStocksCalc || isStockFut || (isOptions && c.optionSubmarket === "Stock Options")) && <Input label="Stock name" className="text" value={c.stockName} onChange={e => up({ stockName: e.target.value })} placeholder="e.g. Reliance" />}
                {isCustom && isProp && (
                  <div className="g2-fixed" style={{ gap: 12 }}>
                    <Input label="Instrument" className="text" value={c.customMarket} onChange={e => up({ customMarket: e.target.value })} placeholder="e.g. US30" />
                    <Input label="Contract size" type="number" value={c.customMult} onChange={e => up({ customMult: e.target.value })} placeholder="e.g. 100" />
                  </div>
                )}
                {isOptions ? (
                  <>
                    <div className="g2-fixed" style={{ gap: 12 }}>
                      <Input label="Strike" type="number" value={c.strike} onChange={e => up({ strike: e.target.value })} placeholder="e.g. 24000" />
                      <Input label={<>Expiry <span className="opt">· optional</span></>} type="date" value={c.expiry} onChange={e => up({ expiry: e.target.value })} />
                    </div>
                    <div className="g2-fixed" style={{ gap: 12 }}>
                      <Group label="Type"><Segmented label="Option type" options={[["CE", "Call (CE)"], ["PE", "Put (PE)"]]} value={c.optionSide} onChange={(s) => up({ optionSide: s })} /></Group>
                      <Group label="Action"><Segmented label="Buy or write" options={[["buy", "Buy"], ["write", "Write"]]} value={c.isWriter ? "write" : "buy"} onChange={(a) => up({ isWriter: a === "write" })} /></Group>
                    </div>
                  </>
                ) : (
                  <Group label="Direction">
                    <div className="row" style={{ gap: 6 }}>
                      <Chip className="square fill" on={c.direction === "Long"} color={C.green} onClick={() => up({ direction: "Long" })}>Long</Chip>
                      <Chip className="square fill" on={c.direction === "Short"} color={C.red} onClick={() => up({ direction: "Short" })}>Short</Chip>
                    </div>
                  </Group>
                )}
              </div>
            </Card>

            <Card title="Risk and prices">
              <div className="stack" style={{ gap: 16 }}>
                <Group label={`Risk per trade · ${m$(riskBudget)}`} hint={`Default ${defRisk}% · max ${maxRisk}%`}>
                  <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                    {[0.25, 0.5, 1, 1.5, 2, 2.5].map(r => <Chip key={r} className="square" on={+c.riskPct === r} color={r > maxRisk ? C.red : undefined} onClick={() => up({ riskPct: r })}><span className="tnum">{r}%</span></Chip>)}
                    <Input aria-label="Custom risk %" type="number" value={[0.25, 0.5, 1, 1.5, 2, 2.5].includes(+c.riskPct) ? "" : c.riskPct} onChange={e => up({ riskPct: e.target.value })} placeholder="Other %" className="compact" style={{ width: 96 }} />
                  </div>
                </Group>
                <div className="g2-fixed" style={{ gap: 12 }}>
                  <Input label={isOptions ? "Premium" : "Entry"} type="number" value={c.entry} onChange={e => up({ entry: e.target.value })} placeholder="0.00" />
                  <Input label={isOptions ? (c.isWriter ? "Stop premium" : <>Stop premium <span className="opt">· optional</span></>) : "Stop loss"} type="number" value={c.sl} onChange={e => up({ sl: e.target.value })} placeholder="0.00" aria-invalid={stopWrongSide}
                    hint={isOptions ? (c.isWriter ? "Where you buy back" : "Empty = risk the whole premium") : stopWrongSide ? `Must be ${isLong ? "below" : "above"} entry` : entry && stop ? `${(Math.abs(entry - stop) / entry * 100).toFixed(2)}% from entry` : null} />
                </div>
                <Input label={<>Target <span className="opt">· optional, sets R:R</span></>} type="number" value={c.target} onChange={e => up({ target: e.target.value })} placeholder="Leave empty to use a preset" hint={targetPx > 0 && perUnitRisk > 0 ? `R:R ${rrFromTarget.toFixed(2)} : 1` : null} />
                {!targetPx && (
                  <Group label="Target R:R">
                    <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>{[2, 3, 4, 5, 7, 10].map(r => <Chip key={r} className="square" on={+c.rr === r} onClick={() => up({ rr: r })}><span className="tnum">{r}R</span></Chip>)}</div>
                  </Group>
                )}
                <Group label="Size">
                  <Segmented label="Sizing mode" options={[["auto", "Auto from risk"], ["manual", "Manual"]]} value={mode} onChange={setMode} />
                  {mode === "manual" && <Input aria-label={`Number of ${lotWord}`} type="number" value={c.manualLots} onChange={e => up({ manualLots: e.target.value })} placeholder={`e.g. ${needsWholeLot ? "4" : "0.5"} ${lotWord}`} />}
                </Group>
                {!isStocksCalc && !isOptions && !isProp && <Input label={<>Margin per lot <span className="opt">· optional</span></>} type="number" value={c.marginPerLot} onChange={e => up({ marginPerLot: e.target.value })} placeholder="e.g. 55000" />}
                {!isProp && !isStocksCalc && (
                  <Input label={isOptions ? "Lot size" : "Contract multiplier"} type="number" value={c.multiplier} onChange={e => up({ multiplier: e.target.value })} hint={multLocked ? `Standard for ${c.market}. Change only if your contract differs.` : isStockFut ? "Enter the stock's lot size" : null} />
                )}
              </div>
            </Card>
          </div>
          <div className="calc-results">{results}</div>
          {isMobile && ready && (
            <div className="calc-dock" role="region" aria-label="Position size summary">
              <div style={{ minWidth: 0 }}>
                <div className="tnum" style={{ fontSize: 18, fontWeight: 700, color: C.accent }}>{qtyText} {lotWord}</div>
                <div className="tnum" style={{ fontSize: 12, color: riskColor }}>risk {m$(actualRisk)} · {actualRiskPct.toFixed(2)}%</div>
              </div>
              <Btn variant="primary" icon="plus" onClick={logThisTrade}>Log trade</Btn>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
