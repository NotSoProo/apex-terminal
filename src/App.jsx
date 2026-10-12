import { useState, useEffect, useMemo, useRef } from "react";
import { LineChart, Line, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell } from "recharts";

// ════════════════ TOKENS ════════════════
const C = { bg: "#0a0a0a", surface: "#111111", surface2: "#161616", surface3: "#1a1a1a", border: "#202020", borderH: "#2a2a2a", text: "#fafafa", textM: "#a3a3a3", textD: "#525252", dim: "#262626", accent: "#d4a574", green: "#10b981", greenD: "#065f46", red: "#ef4444", redD: "#7f1d1d", amber: "#f59e0b" };
const F_UI = "'Inter', -apple-system, BlinkMacSystemFont, sans-serif";
const F_MONO = "'JetBrains Mono', 'SF Mono', Menlo, monospace";

const DEFAULT_SETTINGS = {
  // Capital architecture
  inrCapital: 8500000,       // AB ₹85L
  usdCapital: 0,
  totalCapital: 12000000,    // single capital field for review app
  defaultRiskPct: 1,         // default risk per trade %
  maxRiskPct: 2.5,           // max risk per trade %
  stopPresets: [0.25, 0.5, 1], // one-tap stop % presets in trade review
  missedSetups: 0,           // over-caution: setups missed from hesitation
  fxRate: 100,               // fixed: 1 USD = ₹100
  propSizes: { FundingPips: 0, FundedNext: 0 }, // prop account sizes in $
  weeklyCeilingPct: 0,       // weekly loss ceiling % (Kite + Offline); 0 = off
  // AB sub-buckets (₹)
  abStocks: 6500000,         // ₹65L
  abTrading: 1200000,        // ₹12L
  abDryPowder: 800000,       // ₹8L
  // Stocks sub-buckets (₹)
  stocksPledged: 4500000,    // ₹45L
  stocksUnpledged: 2000000,  // ₹20L
  // Current deployed (manual)
  pledgeMargin: 0,
  tradingDeployed: 0,
  dryPowderUsed: 0,
  // Risk limits
  dailyDDLimit: 3,
  weeklyDDLimit: 6,
  monthlyDDLimit: 10,
  annualDDLimit: 30,
  // HWM tracking
  weekHWM: 0, monthHWM: 0,
  weekHWMDate: null, monthHWMDate: null,
  // Monthly review shown today flag
  reviewShownDate: null,
  holdings: [],
};
const MARKETS_INR = ["MCX Gold", "MCX Gold Mini", "MCX Silver", "MCX Silver Mini", "MCX Crude Oil", "MCX Natural Gas", "MCX Copper", "MCX Aluminium", "Nifty 50", "BankNifty", "Stock Futures", "Stocks"];
const OPTIONS_NSE = ["Nifty Options", "BankNifty Options", "Stock Options"];
const OPTIONS_MCX = ["MCX Gold Options", "MCX Silver Options", "MCX Crude Options"];
const ALL_OPTIONS = [...OPTIONS_NSE, ...OPTIONS_MCX];

const OPTIONS_MULTIPLIERS = {
  "Nifty Options": 65,
  "BankNifty Options": 30,
  "Stock Options": 0,       // user enters
  "MCX Gold Options": 10,   // 100g lot, price per 10g — same as Gold Mini
  "MCX Silver Options": 5,  // 5kg lot, price per kg — same as Silver Mini
  "MCX Crude Options": 100, // 100 barrels — same as Crude
};

const MARKETS_USD = [
  "BTC/USD", "ETH/USD",
  "XAU/USD (Gold)", "XAG/USD (Silver)",
  "Oil (WTI/USOIL)", "Natural Gas",
  "EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD", "NZD/USD",
  "USD/CHF", "USD/CAD", "GBP/JPY", "EUR/JPY", "EUR/GBP",
  "Custom",
];

// Contract multipliers — how many price units per 1 lot
// e.g. GoldM price quote is per 10g but 1 lot = 100g, so multiplier = 10
// Exness: risk = |entry-sl| × contract_size × lots (in USD)
// For forex pairs: 1 pip = 0.0001, contract = 100000, so $10/pip/lot
const EXNESS_MULTIPLIERS = {
  "XAU/USD (Gold)": 100,           // 100 oz/lot, $1 move = $100
  "XAG/USD (Silver)": 5000,        // 5000 oz/lot — but price in oz, $0.01 = $50
  "Oil (WTI/USOIL)": 1000,         // 1000 barrels/lot, $1 move = $1000
  "Natural Gas": 10000,             // 10,000 mmBtu/lot
  "EUR/USD": 100000,                // forex standard: 100,000 units, $10/pip/lot
  "GBP/USD": 100000,
  "AUD/USD": 100000,
  "NZD/USD": 100000,
  "USD/CHF": 100000,
  "USD/CAD": 100000,
  "USD/JPY": 100000,
  "GBP/JPY": 100000,
  "EUR/JPY": 100000,
  "EUR/GBP": 100000,
  "BTC/USD": 1,                     // 1 BTC/lot, $1 move = $1
  "ETH/USD": 1,
  "Custom": 1,                      // user enters manually
};
// For forex, price difference is in pips (0.0001) not dollars
// Risk = |entry-sl| × 100000 × lots — this works directly since entry/sl entered in price
const FOREX_PAIRS = ["EUR/USD","GBP/USD","AUD/USD","NZD/USD","USD/CHF","USD/CAD","USD/JPY","GBP/JPY","EUR/JPY","EUR/GBP"];

const CONTRACT_MULTIPLIERS = {
  "MCX Gold": 100,            // 1kg lot, quote per 10g
  "MCX Gold Mini": 10,        // 100g lot, quote per 10g
  "MCX Silver": 30,           // 30kg lot, quote per 1kg
  "MCX Silver Mini": 5,       // 5kg lot, quote per 1kg
  "MCX Crude Oil": 100,       // 100 barrels lot, quote per 1 barrel
  "MCX Natural Gas": 1250,    // 1250 mmBtu lot, quote per 1 mmBtu
  "MCX Copper": 2500,         // 2500 kg lot, quote per 1kg
  "MCX Aluminium": 5000,      // 5000 kg lot, quote per 1kg
  "Nifty 50": 65,             // SEBI revised Jan 2026
  "BankNifty": 30,            // SEBI revised Jan 2026
  "Stocks": 1,
  "Stock Futures": 0,         // manual override per stock
};
const SETUP_TAGS = ["NSS", "Sham", "Gene", "Other"];
const MISTAKE_TAGS = [
  "Hesitated, entered late or chased", "Entered before setup confirmed (FOMO)", "Re-entered in tilt after a stop",
  "Increased size after a loss", "Risked more than my default", "Moved stop wider / no stop",
  "Moved stop to breakeven too early", "Booked profit too early (fear)", "Added to a losing position",
  "Traded outside my trading windows",
];
// Review-only questions (asked in the Trades tab, never on the quick-add form)
const REVIEW_FIELDS = [
  { key: "riskFollowed", label: "FOLLOWED SYSTEM RISK?", options: [["Yes", "green"], ["Took more", "red"], ["Took less", "amber"]] },
  { key: "exitType", label: "EXIT REASON", options: [["Target", "green"], ["Stop", "red"], ["Trailed", "green"], ["Stopped at BE", "textM"], ["Closed early (fear)", "amber"], ["Closed early (plan changed)", "textM"]] },
  { key: "entryTiming", label: "ENTRY TIMING", options: [["On plan", "green"], ["Early", "amber"], ["Late", "amber"]] },
  { key: "takeAgain", label: "WOULD I TAKE IT AGAIN?", options: [["Yes", "green"], ["No", "red"]] },
];

const PRE_TRADE_CHECKLIST = [
  { key: "bias", label: "HTF bias confirmed" },
  { key: "rr", label: "Min 1:3 R:R set" },
  { key: "conviction", label: "Full conviction — would enter blind" },
  { key: "noAdding", label: "Not adding to a loser" },
  { key: "stop", label: "Stop loss defined" },
];

const RULES_CHECKLIST = [
  { key: "plannedSetup", label: "Setup was pre-planned" },
  { key: "waitedConfirm", label: "Waited for confirmation" },
  { key: "properRR", label: "Min 1:3 R:R met" },
  { key: "stopFirst", label: "Stop defined before entry" },
  { key: "notAddingLoser", label: "Not adding to a loser" },
  { key: "noFOMO", label: "No FOMO — clean entry" },
  { key: "noAveraging", label: "Did not average down" },
  { key: "convictionHigh", label: "Conviction was high (7+/10)" },
];

const PRE_MARKET_CHECKLIST = [
  { key: "news", label: "Checked overnight news + economic calendar" },
  { key: "openPos", label: "Reviewed all open positions + stops" },
  { key: "journal", label: "Reviewed yesterday's journal + mistakes" },
  { key: "biasSet", label: "Set daily bias for each market" },
  { key: "conviction", label: "Full conviction on today's setups — not chasing" },
];

const LAWS = [
  "Default 1% risk · Max 2.5% · Min R:R 1:3",
  "Stop loss defined BEFORE every entry",
  "Move stop to breakeven at 1R profit",
  "Never average down — close the trade + take the day off",
  "Max 5 trades with active risk · Unlimited at breakeven",
  "Pre-trade checklist before every single trade",
  "Circuit breakers: 3% daily · 6% weekly · 10% monthly",
  "Drawdown 4–7% → cut to 0.5% · 7–10% → 0.25%",
  "HWM: give back 50% of weekly gains (after +5%) = lockdown",
  "Keep 10–15% capital aside as emergency reserve",
  "Monthly target 6–10% net",
  "Month-end review every 1st of the month",
];

const OPTIONAL_TACTICS = [
  "Pyramid: add 50% size at 1R with tighter stop (50% original distance)",
  "Partial exit: close 60% at 0.6× target, trail rest on EMA",
];

const TRADER_MANTRAS = [
  "Don't feel bad about missed opportunities — they're inevitable",
  "Know exactly why you're entering, your SL, and your target",
  "Keep 10–15% aside as emergency reserve + for new opportunities",
  "Watch charts more than news. The chart is truth",
  "Macro beliefs will be challenged short-term — don't fight it",
  "Safe over greedy. High risk high reward = greed = max loss",
  "Never chase losers or add to them — your biggest weakness",
  "Only enter with full conviction. Doubt = no trade",
];

// ════════════════ HELPERS ════════════════
const fmt = (n, cur = "₹") => {
  if (n === null || n === undefined || isNaN(n)) return "—";
  const a = Math.abs(n);
  const s = a >= 100000 ? (a / 100000).toFixed(2) + "L" : a >= 1000 ? (a / 1000).toFixed(2) + "K" : a.toFixed(0);
  return (n < 0 ? "-" : "") + cur + s;
};
let _cap = 12000000; // updated by App on each render
let _mtfRate = 8.5; // MTF annual interest rate %, updated by App
let _exnessComm = 7; // Exness commission $ per lot round trip
let _avgRiskInr = 0; // average ₹ risked per trade — updated by App, used for R-mode
const dAmt = (n, cur, hideMode, totalCapForPct) => {
  if (hideMode === "hidden" || hideMode === true) return "•••";
  if (n === null || n === undefined) return "—";
  if (hideMode === "pct") {
    const cap = totalCapForPct || _cap;
    if (cap > 0) { const pct = (n / cap) * 100; return `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`; }
  }
  if (hideMode === "R") {
    if (_avgRiskInr > 0) { const r = n / _avgRiskInr; return `${r >= 0 ? "+" : ""}${r.toFixed(2)}R`; }
    return fmt(n, cur); // no risk basis yet -> fall back to ₹
  }
  return fmt(n, cur);
};
const today = () => new Date().toISOString().split("T")[0];
const weekStart = () => { const d = new Date(); const day = d.getDay() || 7; if (day !== 1) d.setHours(-24 * (day - 1)); return d.toISOString().split("T")[0]; };
const monthStart = () => today().slice(0, 7) + "-01";

// ════════════════ ACCOUNTS & CURRENCY ════════════════
// Kite & Offline are INR accounts; prop firms report in USD, converted at a fixed ₹100.
const USD_INR = 100;
const PLATFORMS = ["Kite", "Offline", "FundingPips", "FundedNext"];
const PROP_PLATFORMS = ["FundingPips", "FundedNext"];
const USD_PLATFORMS = ["FundingPips", "FundedNext", "Exness"]; // Exness kept only for legacy trades
const platformOf = t => (!t.platform || !isUsd(t)) ? "Kite" : t.platform;
const isUsd = t => USD_PLATFORMS.includes(t.platform);
const fxOf = t => isUsd(t) ? USD_INR : 1;
const curOf = t => isUsd(t) ? "$" : "₹";
const chargesInr = t => isUsd(t) ? 0 : (calcCharges(t)?.totalInr || 0);
const grossInr = t => (calcMetrics(t).pnl || 0) * fxOf(t);
const netInr = t => grossInr(t) - chargesInr(t);
const personalCapital = s => +s.totalCapital || +s.inrCapital || 0;
const propCapitalInr = (s, p) => (+((s.propSizes || {})[p]) || 0) * USD_INR;
const capitalFor = (s, acct) => PROP_PLATFORMS.includes(acct) ? propCapitalInr(s, acct) : personalCapital(s);
const riskInrOf = t => {
  const entry = +t.entry, sl = +t.stopLoss, qty = +t.qty;
  const mult = +t.multiplier || CONTRACT_MULTIPLIERS[t.market] || 1;
  if (!entry || !sl || !qty) return null;
  return Math.abs(entry - sl) * qty * mult * fxOf(t);
};
const riskPctOf = (t, s) => { const r = riskInrOf(t); const cap = capitalFor(s, platformOf(t)); return r != null && cap > 0 ? r / cap * 100 : null; };

// Derive scaling discipline flags from a trade's own entry/exit ladders
const scalingFlagsOf = (t) => {
  const flags = [];
  const eLegs = t.entryLegs || [];
  const xLegs = t.exitLegs || [];
  const isLong = (t.direction||"Long") === "Long";
  // Scale-in rules (only when >1 entry leg)
  if (eLegs.length > 1) {
    for (let i = 1; i < eLegs.length; i++) {
      const better = isLong ? eLegs[i].price > eLegs[i-1].price : eLegs[i].price < eLegs[i-1].price;
      if (!better) { flags.push("Added in loss"); break; }
    }
    for (let i = 1; i < eLegs.length; i++) {
      if (eLegs[i].qty >= eLegs[i-1].qty) { flags.push("Size not decreasing"); break; }
    }
    if (!t.pyramidTrailed) flags.push("Stop not trailed after add");
  }
  // Scale-out rule: flag ONLY if the WHOLE runner was closed too early
  // i.e. single exit leg (no partials) AND realised < 1R, on a position that had room.
  if (xLegs.length === 1 && t.stopLoss && +t.stopLoss > 0 && t.exitPrice && t.entry) {
    const stopDist = Math.abs(+t.entry - +t.stopLoss);
    if (stopDist > 0) {
      const achievedR = isLong ? (+t.exitPrice - +t.entry)/stopDist : (+t.entry - +t.exitPrice)/stopDist;
      const minR = +t.firstPartialR || 1;
      if (achievedR > 0 && achievedR < minR) flags.push(`Whole runner closed < ${minR}R`);
    }
  }
  return flags;
};
const activeFlagsOf = (t) => {
  const dis = t.dismissedFlags || [];
  let base = (t.behaviourFlags||[]).filter(f => !dis.includes(f));
  // A tilt re-entry the user confirmed as a genuine setup no longer counts
  if (t.reentryVerdict === "genuine") base = base.filter(f => !f.startsWith("Tilt re-entry"));
  const scaling = scalingFlagsOf(t).filter(f => !dis.includes(f));
  return [...base, ...scaling];
};

const calcMetrics = (t) => {
  const entry = +t.entry, sl = +t.stopLoss, target = +t.target, qty = +t.qty;
  const mult = +t.multiplier || CONTRACT_MULTIPLIERS[t.market] || 1;
  if (!entry || !sl || !qty || Math.abs(entry - sl) < 0.0001) return { rr: 0, riskAmt: 0, posVal: entry * qty * mult, pnl: t.pnl, mult, stopDist: 0, slAtBE: false, livePnl: null, liveR: null, bePrice: entry };
  const isLong = t.direction === "Long";
  const stopDist = Math.abs(entry - sl);
  const targetDist = target ? Math.abs(target - entry) : 0;
  const rr = stopDist > 0 ? Math.round(targetDist / stopDist * 100) / 100 : 0; // exact 2dp for calculations
  const bePrice = entry; // true breakeven = entry price (moving SL here = no loss)
  const oneRLevel = isLong ? entry + stopDist : entry - stopDist; // price where you SHOULD move SL to BE
  const slAtBE = t.currentSL ? (isLong ? +t.currentSL >= entry - 0.01 : +t.currentSL <= entry + 0.01) : false;
  // Options: risk = delta-estimated loss when underlying hits SL (not full premium)
  const isOptionBuyer = (t.isOption || false) && !t.isWriter;
  const isSpread = !!(t.optionStrategy && t.optionStrategy !== "naked");
  const riskAmt = slAtBE ? 0 : isOptionBuyer
    ? (+t.optionRiskAmt > 0
        ? +t.optionRiskAmt                          // saved by Options Calculator (most accurate)
        : isSpread
          ? stopDist * 0.30 * qty * mult            // fallback: spread net delta ~0.30
          : entry * qty * mult)                      // naked buy: entry is the premium
    : (stopDist * qty * mult);
  // Target P&L: use saved value or estimate proportionally
  const optionTargetAmt = +t.optionTargetAmt > 0
    ? +t.optionTargetAmt
    : (isSpread ? targetDist * 0.30 * qty * mult : null);
  const posVal = entry * qty * mult;
  let pnl = t.pnl;
  // Trust the imported/stored P&L (Kite is authoritative). Only recompute when no P&L exists
  // (manually entered trades that have entry/exit but no pnl yet).
  if ((pnl === undefined || pnl === null || pnl === "") && t.status === "Closed" && t.exitPrice) {
    const diff = isLong ? +t.exitPrice - entry : entry - +t.exitPrice;
    pnl = diff * qty * mult;
  }
  let livePnl = null, liveR = null;
  if (t.status === "Open" && t.cmp && entry) {
    const diff = isLong ? +t.cmp - entry : entry - +t.cmp;
    livePnl = diff * qty * mult;
    liveR = stopDist > 0 ? +(diff / stopDist).toFixed(2) : 0;
  }
  return { rr, riskAmt, posVal, pnl, stopDist, mult, bePrice, slAtBE, livePnl, liveR };
};

// ════════════════ UI PIECES ════════════════
const Card = ({ children, style = {}, padding = 18 }) => <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 6, padding, ...style }}>{children}</div>;
const Label = ({ children, style = {} }) => <div style={{ fontSize: 10, letterSpacing: 1.5, color: C.textM, textTransform: "uppercase", fontWeight: 500, ...style }}>{children}</div>;
const Stat = ({ label, value, sub, color = C.text }) => <Card><Label>{label}</Label><div style={{ fontSize: 22, color, fontWeight: 600, fontFamily: F_MONO, marginTop: 8, lineHeight: 1.2, wordBreak: "break-word" }}>{value}</div>{sub && <div style={{ fontSize: 11, color: C.textM, marginTop: 4, fontFamily: F_MONO }}>{sub}</div>}</Card>;

const Btn = ({ onClick, children, variant = "default", size = "md", style = {}, disabled }) => {
  const sizes = { sm: { padding: "5px 10px", fontSize: 11 }, md: { padding: "8px 14px", fontSize: 12 }, lg: { padding: "10px 18px", fontSize: 13 } };
  const variants = {
    default: { background: C.surface2, color: C.text, border: `1px solid ${C.border}` },
    primary: { background: C.accent, color: C.bg, fontWeight: 600, border: "none" },
    ghost: { background: "transparent", color: C.textM, border: `1px solid ${C.border}` },
    danger: { background: C.red + "20", color: C.red, border: `1px solid ${C.red}40` },
    success: { background: C.green + "20", color: C.green, border: `1px solid ${C.green}40` },
  };
  return <button onClick={disabled ? undefined : onClick} style={{ borderRadius: 5, cursor: disabled ? "not-allowed" : "pointer", fontFamily: F_UI, fontWeight: 500, opacity: disabled ? 0.4 : 1, transition: "all 0.15s", ...sizes[size], ...variants[variant], ...style }}>{children}</button>;
};

const INPUT_BASE = { background: C.surface2, border: `1px solid ${C.border}`, color: C.text, borderRadius: 6, padding: "11px 14px", fontSize: 16, fontFamily: F_MONO, outline: "none", width: "100%", boxSizing: "border-box", display: "block", WebkitAppearance: "none", appearance: "none" };
const Input = ({ value, onChange, placeholder, type = "text", style = {} }) => <input type={type} value={value ?? ""} onChange={onChange} placeholder={placeholder} style={{ ...INPUT_BASE, ...style }} />;
const Select = ({ value, onChange, options, style = {} }) => <select value={value} onChange={onChange} style={{ ...INPUT_BASE, fontFamily: F_UI, cursor: "pointer", ...style }}>
  {(Array.isArray(options) ? options : []).map(o => typeof o === "string" ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}
</select>;
const Dot = ({ ok }) => <span style={{ display: "inline-block", width: 6, height: 6, borderRadius: "50%", background: ok ? C.green : C.red, marginRight: 8, boxShadow: `0 0 6px ${ok ? C.green : C.red}80` }} />;
const timeSince = (dateStr) => {
  if (!dateStr) return "";
  const mins = Math.floor((Date.now() - new Date(dateStr + "T00:00:00")) / 1000 / 60);
  if (mins < 60) return `${mins}m`;
  if (mins < 1440) return `${Math.floor(mins/60)}h`;
  return `${Math.floor(mins/1440)}d`;
};
const calcMTFInterest = (t) => {
  if (t.market !== "Stocks" || !t.capitalUsed || !t.entry || !t.qty) return null;
  const fullValue = +t.qty * +t.entry;
  const borrowed = fullValue - +t.capitalUsed;
  if (borrowed <= 0) return null;
  const entryDate = new Date(t.date + "T00:00:00");
  const exitDate = t.exitDate ? new Date(t.exitDate + "T00:00:00") : new Date();
  const days = Math.max(0, Math.floor((exitDate - entryDate) / (1000 * 60 * 60 * 24)));
  const dailyRate = _mtfRate / 100 / 365;
  const interest = borrowed * dailyRate * days;
  return { borrowed, days, dailyRate, interest, daily: borrowed * dailyRate };
};
const calcCharges = (t) => {
  const qty = +t.qty || 0;
  const entry = +t.entry || 0;
  const exit_ = +t.exitPrice || 0;
  const mult = +t.multiplier || 1;
  // Determine segment. Imported futures carry 'COM' (commodity) or 'FO'. Options -> OPT.
  let seg = t.segment;
  if (t.isOption) seg = 'OPT';
  else if (seg === 'COM' || t.market?.includes('MCX') || t.market?.includes('CRUDE') || t.market?.includes('SILVER') || t.market?.includes('GOLD') || t.market?.includes('NATURALGAS') || t.market?.includes('COPPER')) seg = 'COM';
  else if (seg === 'FO' || /FUT$/i.test(t.market||'') || t.market?.includes('Nifty') || t.market?.includes('BankNifty') || t.market?.includes('Futures')) seg = 'EQ_FUT';
  else if (!seg) seg = 'EQ_INTRADAY';

  const buyVal = entry * qty * mult;
  const sellVal = exit_ * qty * mult;
  const turnover = buyVal + sellVal;
  let brokerage = 0, stt = 0, exchange = 0, stampRate = 0.00003;

  if (seg === 'EQ_DELIVERY') {
    brokerage = 0; stt = sellVal * 0.001; exchange = turnover * 0.0000297; stampRate = 0.00015;
  } else if (seg === 'EQ_INTRADAY') {
    brokerage = Math.min(buyVal * 0.0003, 20) + Math.min(sellVal * 0.0003, 20);
    stt = sellVal * 0.00025; exchange = turnover * 0.0000297; stampRate = 0.00003;
  } else if (seg === 'EQ_FUT') {
    brokerage = Math.min(buyVal * 0.0003, 20) + Math.min(sellVal * 0.0003, 20);
    stt = sellVal * 0.0001; exchange = turnover * 0.0000173; stampRate = 0.00002;
  } else if (seg === 'COM') {
    // MCX commodity futures: flat ₹20/order brokerage, CTT 0.01% on sell, exchange ~0.0021% (varies by commodity)
    brokerage = 40; // ~₹20 buy + ₹20 sell
    stt = sellVal * 0.0001;            // CTT (non-agri)
    exchange = turnover * 0.000021;    // MCX exchange txn charge ~0.0021%
    stampRate = 0.00002;
  } else { // OPT
    brokerage = 40;
    stt = sellVal * 0.000625;          // STT on options sell (premium)
    exchange = turnover * 0.0003503;   // NSE options exchange charge
    stampRate = 0.00003;
  }
  const sebi = turnover * 0.000001;
  const gst = (brokerage + exchange + sebi) * 0.18;
  const stamp = buyVal * stampRate;
  const total = brokerage + stt + exchange + sebi + gst + stamp;
  return { brokerage, stt, exchange, sebi, gst, stamp, totalInr: total };
};

const Bar_ = ({ pct, color = C.accent, height = 6 }) => <div style={{ width: "100%", height, background: C.dim, borderRadius: height, overflow: "hidden" }}><div style={{ width: `${Math.min(100, Math.max(0, pct))}%`, height: "100%", background: color, transition: "width 0.4s" }} /></div>;

const Eye = ({ open, size = 14 }) => open
  ? <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>
  : <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" /><line x1="1" y1="1" x2="23" y2="23" /></svg>;

// ════════════════ MAIN ════════════════

export default function ApexTerminal() {
  const [page, setPage] = useState("dashboard");
  const [loaded, setLoaded] = useState(false);
  const [trades, setTrades] = useState([]);
  const [fills, setFills] = useState([]); // raw broker fills (Kite CSV / sync), deduped by key
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [reviews, setReviews] = useState({});
  const [showReview, setShowReview] = useState(false);
  const [showWeekly, setShowWeekly] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [hideMode, setHideMode] = useState("numbers"); // "numbers" | "pct" | "hidden"
  const hideCapital = hideMode; // pass string so dAmt pct mode works
  const [isMobile, setIsMobile] = useState(false);
  const [quickAdd, setQuickAdd] = useState(null); // null | { prefill }
  const [account, setAccount] = useState(() => { try { return localStorage.getItem("nsf_account") || "All"; } catch (e) { return "All"; } });
  useEffect(() => { try { localStorage.setItem("nsf_account", account); } catch (e) {} }, [account]);
  const [toast, setToast] = useState(null);

  // #add opens the quick-add form directly (save it to your phone's home screen)
  useEffect(() => {
    const check = () => { if (window.location.hash === "#add") setQuickAdd(q => q || { prefill: null }); };
    check(); window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, []);
  const closeQuickAdd = () => {
    setQuickAdd(null);
    if (window.location.hash === "#add") { try { history.replaceState(null, "", window.location.pathname + window.location.search); } catch (e) { window.location.hash = ""; } }
  };

  useEffect(() => {
    if (document.querySelector("#apex-fonts")) return;
    // Preconnect first for faster font load
    const pc = document.createElement("link"); pc.rel = "preconnect"; pc.href = "https://fonts.googleapis.com"; document.head.appendChild(pc);
    const pc2 = document.createElement("link"); pc2.rel = "preconnect"; pc2.href = "https://fonts.gstatic.com"; pc2.crossOrigin = "anonymous"; document.head.appendChild(pc2);
    const l = document.createElement("link"); l.id = "apex-fonts";
    l.href = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap";
    l.rel = "stylesheet"; document.head.appendChild(l);
    // Prevent iOS auto-zoom on input focus
    const s = document.createElement("style"); s.id = "apex-nozoom";
    s.textContent = "input,select,textarea{font-size:16px!important;} @media(min-width:768px){input,select,textarea{font-size:13px!important;}} *{-webkit-tap-highlight-color:transparent;}";
    document.head.appendChild(s);
  }, []);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 900);
    check(); window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  useEffect(() => {
    (() => {
      const _t = localStorage.getItem("nsf_trades");
      if (_t) try { setTrades(JSON.parse(_t)); } catch(e) {}
      const _f = localStorage.getItem("nsf_fills");
      if (_f) try { setFills(JSON.parse(_f)); } catch(e) {}
      const _s = localStorage.getItem("nsf_settings");
      if (_s) try { setSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(_s) }); } catch(e) {}
      const _h = localStorage.getItem("nsf_hide");
      if (_h) try { setHideMode(JSON.parse(_h)); } catch(e) {}
      const _r = localStorage.getItem("nsf_reviews");
      if (_r) try { setReviews(JSON.parse(_r)); } catch(e) {}
      const _rev = (() => { try { return _r ? JSON.parse(_r) : {}; } catch(e) { return {}; } })();
      const d = new Date();
      if (d.getDate() === 1) {
        const lm = new Date(d.getFullYear(), d.getMonth() - 1, 1).toISOString().slice(0, 7);
        const _sett = _s ? (() => { try { return JSON.parse(_s); } catch(e) { return {}; } })() : {};
        const todayStr = new Date().toISOString().split("T")[0];
        if (!_rev[lm] && _sett.reviewShownDate !== todayStr) setShowReview(true);
      }
      // Sunday weekly review nudge — once per week, if not already done
      if (d.getDay() === 0) {
        const wk = weekStart();
        if (!_rev["week_" + wk]) setShowWeekly(true);
      }
      setLoaded(true);
    })();
  }, []);

  const saveTrades = (next) => { setTrades(next); try { localStorage.setItem("nsf_trades", JSON.stringify(next)); } catch (e) {} };
  const saveFills = (next) => { setFills(next); try { localStorage.setItem("nsf_fills", JSON.stringify(next)); } catch (e) {} };
  // Add broker fills (deduped), rebuild Kite positions, keep review work, re-run behaviour flags.
  const applyKiteFills = (newFills) => {
    const map = new Map(fills.map(f => [f.key, f]));
    let added = 0;
    newFills.forEach(f => { if (!map.has(f.key)) { map.set(f.key, f); added++; } });
    const all = [...map.values()];
    const base = trades.filter(t => !(t.source === "kite_import" && !t.fillKeys)); // old-importer trades are replaced
    const next = reflagAll(mergeKitePositions(base, buildKitePositions(all.filter(f => f.source === "kite"))), settings);
    saveFills(all); saveTrades(next);
    return added;
  };
  const clearKite = () => { saveFills(fills.filter(f => f.source !== "kite")); saveTrades(trades.filter(t => t.source !== "kite_import")); };
  const clearAll = () => { saveFills([]); saveTrades([]); };
  const saveSettings = (next) => { setSettings(next); try { localStorage.setItem("nsf_settings", JSON.stringify(next)); } catch (e) {} };
  const saveReviews = (next) => { setReviews(next); try { localStorage.setItem("nsf_reviews", JSON.stringify(next)); } catch (e) {} };
  const toggleHide = () => { const order = ["numbers", "R", "pct", "hidden"]; const next = order[(order.indexOf(hideMode) + 1) % 4]; setHideMode(next); try { localStorage.setItem("nsf_hide", JSON.stringify(next)); } catch (e) {} };

  // ════════════════ METRICS ════════════════
  const metrics = useMemo(() => {
    const closed = trades.filter(t => t.status === "Closed" && !t.isPaper);
    const open = trades.filter(t => t.status === "Open" && !t.isPaper);
    const t = today(); const ws = weekStart(); const ms = monthStart();

    const inrPnl = closed.filter(x => !isUsd(x)).reduce((a, x) => a + (calcMetrics(x).pnl || 0), 0);
    const usdPnl = closed.filter(x => isUsd(x)).reduce((a, x) => a + (calcMetrics(x).pnl || 0), 0);

    const todayInrPnl = closed.filter(x => !isUsd(x) && x.exitDate === t).reduce((a, x) => a + (calcMetrics(x).pnl || 0), 0);
    const todayUsdPnl = closed.filter(x => isUsd(x) && x.exitDate === t).reduce((a, x) => a + (calcMetrics(x).pnl || 0), 0);
    const todayLosses = closed.filter(x => x.exitDate === t && (calcMetrics(x).pnl || 0) < 0).length;

    const weekInrPnl = closed.filter(x => !isUsd(x) && (x.exitDate || "") >= ws).reduce((a, x) => a + (calcMetrics(x).pnl || 0), 0);
    const weekUsdPnl = closed.filter(x => isUsd(x) && (x.exitDate || "") >= ws).reduce((a, x) => a + (calcMetrics(x).pnl || 0), 0);

    const monthClosed = closed.filter(x => (x.exitDate || "") >= ms);
    const monthInrPnl = monthClosed.filter(x => !isUsd(x)).reduce((a, x) => a + (calcMetrics(x).pnl || 0), 0);
    const monthUsdPnl = monthClosed.filter(x => isUsd(x)).reduce((a, x) => a + (calcMetrics(x).pnl || 0), 0);

    const totalCapInr = personalCapital(settings);
    const dayCombined = todayInrPnl + todayUsdPnl * USD_INR;
    const weekCombined = weekInrPnl + weekUsdPnl * USD_INR;
    const monthCombined = monthInrPnl + monthUsdPnl * USD_INR;
    const dayDD = totalCapInr > 0 ? (dayCombined / totalCapInr) * 100 : 0;
    const weekDD = totalCapInr > 0 ? (weekCombined / totalCapInr) * 100 : 0;
    const monthDD = totalCapInr > 0 ? (monthCombined / totalCapInr) * 100 : 0;
    const monthReturnPct = monthDD;

    // HWM lockdown: if peak >= threshold AND now <= half of peak
    // HWM: trigger lockdown if peak gain >= 5% weekly or 10% monthly, then drops to 50% of peak
    const weekLockdownActive = (settings.weekHWM || 0) >= 5 && weekDD <= (settings.weekHWM || 0) / 2;
    const monthLockdownActive = (settings.monthHWM || 0) >= 10 && monthDD <= (settings.monthHWM || 0) / 2;

    // open risk — trades at BE have riskAmt=0 from calcMetrics
    const openWithRisk = open.filter(x => !calcMetrics(x).slAtBE);
    const openInrRisk = open.filter(x => !isUsd(x)).reduce((a, x) => a + calcMetrics(x).riskAmt, 0);
    const openUsdRisk = open.filter(x => isUsd(x)).reduce((a, x) => a + calcMetrics(x).riskAmt, 0);
    const totalOpenRiskInr = openInrRisk + openUsdRisk * USD_INR;
    const totalRiskPct = totalCapInr > 0 ? (totalOpenRiskInr / totalCapInr) * 100 : 0;
    const inrRiskPct = totalCapInr > 0 ? (openInrRisk / totalCapInr) * 100 : 0;
    const usdRiskPct = totalCapInr > 0 ? (openUsdRisk * USD_INR / totalCapInr) * 100 : 0;

    const mLimit = settings.monthlyDDLimit || 10;
    let recommendedRisk = 1;
    if (monthDD <= -(mLimit * 0.7)) recommendedRisk = 0.25;
    else if (monthDD <= -(mLimit * 0.4)) recommendedRisk = 0.5;

    // breaches
    const breaches = [];
    trades.filter(x => x.status !== "Pending").forEach(x => {
      const m = calcMetrics(x);
      const riskInr = !isUsd(x) ? m.riskAmt : m.riskAmt * USD_INR;
      const pct = totalCapInr > 0 ? (riskInr / totalCapInr) * 100 : 0;
      if (pct > (settings.maxRiskPct || 2.5)) breaches.push({ msg: `${x.market}: risk ${pct.toFixed(1)}% of total > 2.5%` });
    });
    if (todayLosses >= 3) breaches.push({ msg: `${todayLosses} losses today — STOP TRADING` });
    if (dayDD <= -(settings.dailyDDLimit || 3)) breaches.push({ msg: `Daily circuit hit: ${dayDD.toFixed(1)}%` });
    if (weekDD <= -(settings.weeklyDDLimit || 6)) breaches.push({ msg: `Weekly circuit hit: ${weekDD.toFixed(1)}%` });
    if (monthDD <= -(settings.monthlyDDLimit || 10)) breaches.push({ msg: `Monthly circuit hit: ${monthDD.toFixed(1)}%` });
    if (weekLockdownActive) breaches.push({ msg: "Weekly HWM lockdown — gave back 50% of +5% gains" });
    if (monthLockdownActive) breaches.push({ msg: "Monthly HWM lockdown — gave back 50% of +10% gains" });
    if (openWithRisk.length >= 5) breaches.push({ msg: "5 trades with active risk — max reached" });

    // Review metrics — adherence (flag-based) + discipline streak
    const cleanCount = closed.filter(t => activeFlagsOf(t).length === 0).length;
    const adherence = closed.length ? (cleanCount / closed.length * 100) : null;
    const recentSorted = [...closed].sort((a,b) => ((b.exitDate||b.date)||"").localeCompare((a.exitDate||a.date)||""));
    let disciplineStreak = 0;
    for (const t of recentSorted) { if (activeFlagsOf(t).length === 0) disciplineStreak++; else break; }

    return {
      inrPnl, usdPnl, todayInrPnl, todayUsdPnl, todayLosses,
      openInrRisk, openUsdRisk, inrRiskPct, usdRiskPct, totalRiskPct, totalCapInr,
      monthInrPnl, monthUsdPnl, weekInrPnl, weekUsdPnl, dayDD, weekDD, monthDD, monthReturnPct,
      breaches, openCount: open.length, openWithRiskCount: openWithRisk.length,
      closedCount: closed.length, recommendedRisk,
      weekLockdownActive, monthLockdownActive,
      adherence, disciplineStreak, cleanCount,
    };
  }, [trades, settings]);

  // Update HWM peaks — reset at start of new week/month
  useEffect(() => {
    if (!loaded) return;
    const upd = {};
    const todayStr = today();
    const wStart = weekStart();
    const mStart = monthStart();
    // Reset weekly HWM if new week started
    if (settings.weekHWMDate && settings.weekHWMDate < wStart) { upd.weekHWM = 0; upd.weekHWMDate = wStart; }
    // Reset monthly HWM if new month started
    if (settings.monthHWMDate && settings.monthHWMDate < mStart) { upd.monthHWM = 0; upd.monthHWMDate = mStart; }
    // Update peaks
    if (metrics.weekDD > (settings.weekHWM || 0)) { upd.weekHWM = metrics.weekDD; if (!settings.weekHWMDate) upd.weekHWMDate = wStart; }
    if (metrics.monthDD > (settings.monthHWM || 0)) { upd.monthHWM = metrics.monthDD; if (!settings.monthHWMDate) upd.monthHWMDate = mStart; }
    if (Object.keys(upd).length > 0) saveSettings({ ...settings, ...upd });
  }, [metrics.weekDD, metrics.monthDD, loaded]);

  // ── Pre-compute all trade metrics once (before any early return) ──

  if (!loaded) return <div style={{ background: "#0a0a0a", color: "#525252", height: "100vh", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "monospace", fontSize: 13, letterSpacing: 2 }}>NSF<span style={{ fontSize: 8, verticalAlign: "super" }}>2</span></div>;

  const NAV = [
    { id: "dashboard", label: "Dashboard" },
    { id: "calculator", label: "Calculator" },
    { id: "trades", label: "Trades" },
    { id: "import", label: "Import" },
  ];

  const inrTotal = settings.inrCapital + metrics.inrPnl;

  _cap = metrics.totalCapInr || (personalCapital(settings)); // update global for dAmt % mode
  // Average ₹ risked per closed trade — basis for R-mode display
  (() => {
    const cl = trades.filter(t => t.status === "Closed" && !t.isPaper);
    const risks = cl.map(t => {
      const entry = +t.entry, sl = +t.stopLoss, qty = +t.qty;
      const mult = +t.multiplier || CONTRACT_MULTIPLIERS[t.market] || 1;
      if (!entry || !sl || !qty) return null;
      return Math.abs(entry - sl) * qty * mult * (isUsd(t) ? USD_INR : 1);
    }).filter(r => r && r > 0);
    _avgRiskInr = risks.length ? risks.reduce((a,b) => a+b, 0) / risks.length : 0;
  })();
  _mtfRate = settings.mtfInterestRate || 8.5;
  _exnessComm = settings.exnessCommission || 7;
  const usdTotal = settings.usdCapital + metrics.usdPnl;
  const combined = inrTotal; // personal capital (Kite + Offline) only; prop firms are tracked separately

  const exportData = () => {
    const data = { trades, fills, settings, reviews, exportedAt: new Date().toISOString(), version: 30 };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `nsf-backup-${today()}.json`; a.click();
    URL.revokeObjectURL(url);
  };
  const importData = (e) => {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        if (data.trades) saveTrades(data.trades);
        if (data.fills) saveFills(data.fills);
        if (data.settings) saveSettings(data.settings);
        if (data.reviews) saveReviews(data.reviews);
        alert("Imported successfully.");
      } catch { alert("Invalid backup file."); }
    };
    reader.readAsText(file);
  };

  const shared = { metrics, settings, trades, hideCapital, hideMode, combined, inrTotal, usdTotal, isMobile };
  const viewTrades = account === "All" ? trades : trades.filter(t => platformOf(t) === account);
  _cap = capitalFor(settings, account === "All" ? "Kite" : account) || _cap; // % mode follows the selected account
  const closeManualTrade = (t, exitPx, exitDt) => {
    const mult = +t.multiplier || 1;
    const pnl = (t.direction === "Long" ? +exitPx - +t.entry : +t.entry - +exitPx) * (+t.qty || 0) * mult;
    const next = trades.map(x => x.id === t.id ? { ...x, exitPrice: String(exitPx), exitDate: exitDt, status: "Closed", pnl: Math.round(pnl * 100) / 100 } : x);
    saveTrades(reflagAll(next, settings));
  };
  const AccountBar = () => (
    <div style={{ display: "flex", gap: 6, marginBottom: 14, overflowX: "auto", paddingBottom: 2 }}>
      {["All", ...PLATFORMS].map(a => (
        <button key={a} onClick={() => setAccount(a)} style={{ flexShrink: 0, padding: "6px 12px", borderRadius: 16, fontSize: 12, fontFamily: F_UI, fontWeight: account === a ? 700 : 500, cursor: "pointer", background: account === a ? C.accent + "22" : "transparent", color: account === a ? C.accent : C.textM, border: `1px solid ${account === a ? C.accent : C.border}` }}>{a}</button>
      ))}
    </div>
  );

  return (
    <div style={{ background: C.bg, minHeight: "100vh", color: C.text, fontFamily: F_UI, display: "flex", flexDirection: isMobile ? "column" : "row", overflow: isMobile ? "visible" : "hidden" }}>
      {quickAdd && <QuickAdd prefill={quickAdd.prefill} isMobile={isMobile} onClose={closeQuickAdd} onSave={(t) => {
        saveTrades(reflagAll([t, ...trades], settings));
        closeQuickAdd();
        setToast(t.status === "Open" ? `${t.stockName} saved as open` : `${t.stockName} saved`);
        setTimeout(() => setToast(null), 2500);
      }} />}
      {!quickAdd && (
        <button onClick={() => setQuickAdd({ prefill: null })} aria-label="Add a trade" style={{ position: "fixed", right: 18, bottom: "calc(18px + env(safe-area-inset-bottom, 0px))", zIndex: 90, width: 56, height: 56, borderRadius: 28, background: C.accent, color: C.bg, border: "none", fontSize: 30, fontWeight: 300, lineHeight: 1, cursor: "pointer", boxShadow: "0 6px 20px rgba(0,0,0,.45)" }}>+</button>
      )}
      {toast && <div role="status" style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: "calc(86px + env(safe-area-inset-bottom, 0px))", zIndex: 95, background: C.surface2, border: `1px solid ${C.green}50`, color: C.green, padding: "10px 16px", borderRadius: 8, fontSize: 13, fontWeight: 600 }}>✓ {toast}</div>}
      {showSettings && <SettingsModal settings={settings} saveSettings={saveSettings} setShowSettings={setShowSettings} exportData={exportData} importData={importData} trades={trades} saveTrades={saveTrades} />}
      {showReview && <MonthlyReviewModal trades={trades} settings={settings} saveSettings={saveSettings} reviews={reviews} saveReviews={saveReviews} setShowReview={setShowReview} />}
      {showWeekly && <WeeklyReviewModal trades={trades} settings={settings} reviews={reviews} saveReviews={saveReviews} setShowWeekly={setShowWeekly} />}
      

      {/* SIDEBAR (DESKTOP) */}
      {!isMobile && (
        <div style={{ width: 240, background: C.surface, borderRight: `1px solid ${C.border}`, height: "100vh", display: "flex", flexDirection: "column", flexShrink: 0, overflow: "hidden" }}>
          {/* Logo */}
          <div style={{ padding: "20px 20px 18px", borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: 3, color: C.text }}>NSF<span style={{ fontSize: 12, verticalAlign: "super", color: C.accent }}>2</span></div>
                <div style={{ fontSize: 9, letterSpacing: 2, color: C.textD, marginTop: 1 }}>NotSoFolio Alpha</div>
              </div>
              <button onClick={toggleHide} title={hideMode === "numbers" ? "Show in R" : hideMode === "R" ? "Show %" : hideMode === "pct" ? "Hide" : "Show ₹"} style={{ background: C.surface2, border: `1px solid ${C.border}`, borderRadius: 5, padding: "5px 10px", cursor: "pointer", color: hideMode !== "numbers" ? C.accent : C.textM, fontSize: 11, fontFamily: F_MONO, fontWeight: 600 }}>{hideMode === "numbers" ? "₹" : hideMode === "R" ? "R" : hideMode === "pct" ? "%" : "•••"}</button>
            </div>
          </div>

          {/* Live stats strip */}
          <div style={{ padding: "14px 20px", borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1, marginBottom: 4 }}>TOTAL CAPITAL</div>
              <div style={{ fontSize: 20, fontWeight: 700, color: C.text, fontFamily: F_MONO }}>{dAmt(combined, "₹", hideCapital)}</div>
              <div style={{ fontSize: 10, color: metrics.inrPnl >= 0 ? C.green : C.red, fontFamily: F_MONO, marginTop: 2 }}>
                {dAmt(metrics.inrPnl, "₹", hideCapital)} all time · Kite + Offline
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
              <div style={{ background: C.surface2, borderRadius: 5, padding: "8px 10px" }}>
                <div style={{ fontSize: 9, color: C.textD }}>Adherence</div>
                <div style={{ fontSize: 16, fontFamily: F_MONO, fontWeight: 700, color: metrics.adherence == null ? C.textD : metrics.adherence >= 80 ? C.green : metrics.adherence >= 60 ? C.amber : C.red, marginTop: 2 }}>
                  {metrics.adherence == null ? "—" : `${metrics.adherence.toFixed(0)}%`}
                </div>
              </div>
              <div style={{ background: C.surface2, borderRadius: 5, padding: "8px 10px" }}>
                <div style={{ fontSize: 9, color: C.textD }}>Discipline</div>
                <div style={{ fontSize: 16, fontFamily: F_MONO, fontWeight: 700, color: metrics.disciplineStreak >= 5 ? C.green : metrics.disciplineStreak > 0 ? C.text : C.textD, marginTop: 2 }}>
                  🛡 {metrics.disciplineStreak}
                </div>
              </div>
            </div>
          </div>

          {/* Nav */}
          <div style={{ flex: 1, overflowY: "auto", padding: "10px 0" }}>
            {NAV.map(n => (
              <button key={n.id} onClick={() => setPage(n.id)} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", textAlign: "left", padding: "10px 20px", background: page === n.id ? C.surface2 : "transparent", border: "none", borderLeft: page === n.id ? `3px solid ${C.accent}` : "3px solid transparent", color: page === n.id ? C.text : C.textM, fontSize: 13, fontFamily: F_UI, cursor: "pointer", fontWeight: page === n.id ? 600 : 400, transition: "all 0.1s", boxSizing: "border-box" }}>
                {n.label}
                {n.id === "trades" && metrics.openCount > 0 && <span style={{ background: C.accent + "25", color: C.accent, fontSize: 10, fontFamily: F_MONO, fontWeight: 700, padding: "1px 6px", borderRadius: 10 }}>{metrics.openCount}</span>}
              </button>
            ))}
          </div>

          {/* Open trades quick view */}
          {trades.filter(t => t.status === "Open").length > 0 && (
            <div style={{ padding: "12px 20px", borderTop: `1px solid ${C.border}`, flexShrink: 0 }}>
              <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1, marginBottom: 8 }}>OPEN POSITIONS</div>
              {trades.filter(t => t.status === "Open").slice(0, 4).map(t => {
                const m = calcMetrics(t);
                const cur = !isUsd(t) ? "₹" : "$";
                return (
                  <div key={t.id} onClick={() => setPage("dashboard")} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "5px 0", cursor: "pointer", borderBottom: `1px solid ${C.border}` }}>
                    <div>
                      <div style={{ fontSize: 11, color: C.text, fontWeight: 600 }}>{t.stockName || t.market.replace("MCX ", "")}</div>
                      <div style={{ fontSize: 9, color: t.direction === "Long" ? C.green : C.red }}>{t.direction} · {t.qty} lots</div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      {m.livePnl !== null ? <div style={{ fontSize: 11, color: m.livePnl >= 0 ? C.green : C.red, fontFamily: F_MONO, fontWeight: 600 }}>{dAmt(m.livePnl, cur, hideCapital)}</div> : <div style={{ fontSize: 10, color: C.textD }}>—</div>}
                      <div style={{ fontSize: 9, color: m.slAtBE ? C.green : C.textD }}>{m.slAtBE ? "BE ✓" : `SL ${t.currentSL || t.stopLoss}`}</div>
                    </div>
                  </div>
                );
              })}
              {trades.filter(t => t.status === "Open").length > 4 && (
                <div style={{ fontSize: 10, color: C.textD, marginTop: 6, textAlign: "center" }}>+{trades.filter(t => t.status === "Open").length - 4} more</div>
              )}
            </div>
          )}

          {/* Bottom buttons */}
          <div style={{ padding: "12px 20px", borderTop: `1px solid ${C.border}`, flexShrink: 0, display: "flex", flexDirection: "column", gap: 6 }}>
            <button onClick={() => setShowWeekly(true)} style={{ background: C.accent+"15", border: `1px solid ${C.accent}40`, color: C.accent, padding: "8px 12px", borderRadius: 5, fontSize: 12, fontWeight: 600, fontFamily: F_UI, cursor: "pointer", textAlign: "left" }}>🗓 Weekly Review</button>
            <button onClick={() => setShowReview(true)} style={{ background: "transparent", border: `1px solid ${C.border}`, color: C.textM, padding: "7px 12px", borderRadius: 5, fontSize: 11, fontFamily: F_UI, cursor: "pointer", textAlign: "left" }}>📋 Monthly Review</button>
            <button onClick={() => setShowSettings(true)} style={{ background: "transparent", border: `1px solid ${C.border}`, color: C.textM, padding: "7px 12px", borderRadius: 5, fontSize: 11, fontFamily: F_UI, cursor: "pointer", textAlign: "left" }}>⚙ Settings</button>
          </div>
        </div>
      )}

      {/* MOBILE TOP BAR */}
      {isMobile && (
        <div style={{ background: C.surface, borderBottom: `1px solid ${C.border}`, position: "sticky", top: 0, zIndex: 50 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px" }}>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, letterSpacing: 3, color: C.text }}>NSF<span style={{ fontSize: 9, verticalAlign: "super", color: C.accent }}>2</span></div>
              <div style={{ fontSize: 8, letterSpacing: 2, color: C.textD }}>NOTSOFOLIO</div>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button onClick={toggleHide} style={{ background: "transparent", border: `1px solid ${C.border}`, color: hideMode !== "numbers" ? C.accent : C.textM, padding: "6px 10px", borderRadius: 5, cursor: "pointer", fontSize: 12, fontFamily: F_MONO, fontWeight: 700, minWidth: 30 }}>{hideMode === "numbers" ? "₹" : hideMode === "R" ? "R" : hideMode === "pct" ? "%" : "•••"}</button>
              <button onClick={() => setShowWeekly(true)} style={{ background: C.accent+"15", border: `1px solid ${C.accent}40`, color: C.accent, padding: "6px 10px", borderRadius: 5, cursor: "pointer", fontSize: 11, fontWeight: 600, fontFamily: F_UI }}>Review</button>
              <button onClick={() => setShowSettings(true)} style={{ background: "transparent", border: `1px solid ${C.border}`, color: C.textM, padding: "6px 10px", borderRadius: 5, cursor: "pointer", fontSize: 11, fontFamily: F_UI }}>⚙</button>
            </div>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", borderTop: `1px solid ${C.border}` }}>
            {NAV.map(n => (
              <button key={n.id} onClick={() => setPage(n.id)} style={{ flexShrink: 0, padding: "11px 14px", background: page === n.id ? C.surface2 : "transparent", border: "none", borderBottom: page === n.id ? `2px solid ${C.accent}` : "2px solid transparent", color: page === n.id ? C.text : C.textM, fontSize: 12, fontFamily: F_UI, cursor: "pointer", width: "25%", textAlign: "center", boxSizing: "border-box" }}>{n.label}</button>
            ))}
          </div>
        </div>
      )}

      {/* MAIN */}
      <div style={{ flex: 1, minWidth: 0, overflowY: isMobile ? "visible" : "auto", overflowX: "hidden", height: isMobile ? "auto" : "100vh", minHeight: isMobile ? "100vh" : "auto", background: C.bg }}>
        <div style={{ padding: isMobile ? "14px 16px" : "20px 28px", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", background: C.bg, gap: 10, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: isMobile ? 17 : 20, fontWeight: 600, textTransform: "capitalize" }}>{page === "addtrade" ? "Add Trade" : page}</div>
            <div style={{ fontSize: 10, color: C.textD, marginTop: 2, fontFamily: F_MONO }}>{new Date().toLocaleDateString("en-GB", { weekday: isMobile ? "short" : "long", day: "numeric", month: isMobile ? "short" : "long", year: "numeric" })}</div>
          </div>
          <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
            {(() => {
              const cs = [...trades].filter(x => x.status === "Closed" && !x.isPaper).sort((a,b) => (a.exitDate||a.date).localeCompare(b.exitDate||b.date));
              if (cs.length === 0) return null;
              const last = calcMetrics(cs[cs.length-1]).pnl || 0;
              let s2 = 0;
              for (let i = cs.length-1; i >= 0; i--) {
                const p = calcMetrics(cs[i]).pnl || 0;
                if ((last > 0 && p > 0) || (last <= 0 && p <= 0)) s2++; else break;
              }
              const isWin = last > 0;
              return (
                <div style={{ textAlign: "right" }}>
                  <Label style={{ fontSize: 9 }}>Streak</Label>
                  <div style={{ fontSize: 13, fontWeight: 700, fontFamily: F_MONO, color: isWin ? C.green : C.red, marginTop: 2 }}>{isWin ? "+" : "-"}{s2} {isWin ? "W" : "L"}</div>
                </div>
              );
            })()}
            <div style={{ textAlign: "right" }}>
              <Label style={{ fontSize: 9 }}>Today P&L</Label>
              <div style={{ fontSize: 13, fontWeight: 600, fontFamily: F_MONO, color: (metrics.todayInrPnl + metrics.todayUsdPnl * USD_INR) >= 0 ? C.green : C.red, marginTop: 2 }}>{dAmt(metrics.todayInrPnl + metrics.todayUsdPnl * USD_INR, "₹", hideCapital)}</div>
            </div>
          </div>
        </div>

        <div style={{ padding: isMobile ? "16px" : "28px", minHeight: isMobile ? "calc(100vh - 160px)" : "auto" }}>
          {(page === "dashboard" || page === "trades") && <AccountBar />}
          {page === "dashboard" && <Dashboard metrics={metrics} settings={settings} saveSettings={saveSettings} trades={viewTrades} allTrades={trades} account={account} onCloseManual={closeManualTrade} hideCapital={hideCapital} hideMode={hideMode} combined={combined} inrTotal={inrTotal} usdTotal={usdTotal} isMobile={isMobile} setPage={setPage} setShowSettings={setShowSettings} />}
          {page === "trades" && <Journal trades={trades} account={account} saveTrades={saveTrades} settings={settings} hideCapital={hideCapital} isMobile={isMobile} />}
          {page === "import" && <Import trades={trades} saveTrades={saveTrades} setPage={setPage} settings={settings} fills={fills} onImportFills={applyKiteFills} onClearKite={clearKite} onClearAll={clearAll} />}
          {page === "calculator" && <Calculator settings={settings} trades={trades} saveTrades={saveTrades} setPage={setPage} hideCapital={hideCapital} isMobile={isMobile} recommendedRisk={metrics.recommendedRisk} onLogTrade={(pf) => setQuickAdd({ prefill: pf })} />}
        </div>
      </div>
    </div>
  );
}

// ════════════════ PRE-MARKET MODAL ════════════════
// ════════════════ DAILY BRIEF MODAL ════════════════
// ════════════════ SETTINGS MODAL ════════════════
function SettingsModal({ settings, saveSettings, setShowSettings, exportData, importData, trades, saveTrades }) {
  const [s, setS] = useState(settings);
  const importRef = useRef();
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.88)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 24, maxWidth: 560, width: "100%", maxHeight: "90vh", overflow: "auto" }}>
        <div style={{ fontSize: 11, letterSpacing: 3, color: C.accent, textTransform: "uppercase", marginBottom: 4 }}>Settings</div>
        <div style={{ fontSize: 9, color: C.textD, fontFamily: F_MONO, letterSpacing: 1.5, marginBottom: 18 }}>NSF² · v3.0</div>

        <Label style={{ marginBottom: 10 }}>Capital</Label>
        <div style={{ marginBottom: 14 }}><Label style={{ marginBottom: 6, fontSize: 9 }}>Total Capital (₹)</Label><Input type="number" value={s.totalCapital || ""} onChange={e => setS({ ...s, totalCapital: +e.target.value, inrCapital: +e.target.value, usdCapital: 0 })} placeholder="e.g. 1200000" /></div>

        <div style={{ marginBottom: 14 }}><Label style={{ marginBottom: 6, fontSize: 9 }}>Weekly loss ceiling (%) · Kite + Offline</Label><Input type="number" value={s.weeklyCeilingPct || ""} onChange={e => setS({ ...s, weeklyCeilingPct: +e.target.value })} placeholder="e.g. 2 · leave empty to hide" /></div>
        <Label style={{ marginBottom: 10, marginTop: 6 }}>Prop accounts ($)</Label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 4 }}>
          {PROP_PLATFORMS.map(p => (
            <div key={p}><Label style={{ marginBottom: 6, fontSize: 9 }}>{p} size</Label><Input type="number" value={(s.propSizes || {})[p] || ""} onChange={e => setS({ ...s, propSizes: { ...(s.propSizes || {}), [p]: +e.target.value } })} placeholder="e.g. 100000" /></div>
          ))}
        </div>
        <div style={{ fontSize: 10, color: C.textD, lineHeight: 1.5, marginBottom: 6 }}>Used for risk % on prop trades. Prop P&L converts at a fixed ₹{USD_INR} per $.</div>

        <div style={{ marginTop: 18, paddingTop: 18, borderTop: `1px solid ${C.border}` }}>
          <Label style={{ marginBottom: 10 }}>Risk Per Trade</Label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 4 }}>
            <div><Label style={{ marginBottom: 6, fontSize: 9 }}>Default Risk (%)</Label><Input type="number" value={s.defaultRiskPct ?? 1} onChange={e => setS({ ...s, defaultRiskPct: +e.target.value })} placeholder="e.g. 1" /></div>
            <div><Label style={{ marginBottom: 6, fontSize: 9 }}>Max Risk (%)</Label><Input type="number" value={s.maxRiskPct ?? 2.5} onChange={e => setS({ ...s, maxRiskPct: +e.target.value })} placeholder="e.g. 2.5" /></div>
          </div>
          <div style={{ fontSize: 10, color: C.textD, lineHeight: 1.5, marginBottom: 12 }}>Used by the Calculator to size positions and flag over-risk trades.</div>
          <Label style={{ marginBottom: 6, fontSize: 9 }}>Quick-Stop Presets (% from entry)</Label>
          <Input type="text" value={(s.stopPresets || [0.25, 0.5, 1]).join(", ")} onChange={e => { const arr = e.target.value.split(",").map(x => parseFloat(x.trim())).filter(x => !isNaN(x) && x > 0).slice(0,4); setS({ ...s, stopPresets: arr }); }} placeholder="0.25, 0.5, 1" />
          <div style={{ fontSize: 10, color: C.textD, lineHeight: 1.5, marginTop: 4 }}>The one-tap stop buttons shown when reviewing each trade. Up to 4 values.</div>
        </div>
        <div style={{ marginTop: 20, paddingTop: 20, borderTop: `1px solid ${C.border}` }}>
          <Label style={{ marginBottom: 12 }}>Data Backup</Label>
          <div style={{ display: "flex", gap: 8 }}>
            <Btn onClick={exportData} size="md" style={{ flex: 1 }}>Export JSON</Btn>
            <Btn onClick={() => importRef.current?.click()} size="md" style={{ flex: 1 }}>Import JSON</Btn>
            <input ref={importRef} type="file" accept=".json" onChange={importData} style={{ display: "none" }} />
          </div>
          <div style={{ fontSize: 10, color: C.textD, marginTop: 8, lineHeight: 1.6 }}>Export before changes. Import restores all trades + settings.</div>
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 22 }}>
          <Btn variant="ghost" onClick={() => setShowSettings(false)} size="lg" style={{ flex: 1 }}>Cancel</Btn>
          <Btn variant="primary" onClick={() => { saveSettings(s); setShowSettings(false); }} size="lg" style={{ flex: 1 }}>Save</Btn>
        </div>
      </div>
    </div>
  );
}

function MonthlyReviewModal({ trades, settings, saveSettings, reviews, saveReviews, setShowReview }) {
  const d = new Date(); d.setDate(0);
  const month = d.toISOString().slice(0, 7);
  const monthName = d.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const ex = reviews[month] || {};
  const [form, setForm] = useState({ commonMistake: ex.commonMistake || "", ruleBroke: ex.ruleBroke || "", ruleFollowed: ex.ruleFollowed || "", improvement: ex.improvement || "", notes: ex.notes || "" });
  const closed = trades.filter(t => t.status === "Closed" && (t.exitDate || "").startsWith(month));
  const totalCapInr = personalCapital(settings);
  const pnlInr = closed.reduce((a, t) => a + netInr(t), 0);
  const wins = closed.filter(t => (calcMetrics(t).pnl || 0) > 0).length;
  const winRate = closed.length > 0 ? (wins / closed.length) * 100 : 0;
  const returnPct = totalCapInr > 0 ? (pnlInr / totalCapInr) * 100 : 0;
  const avgRR = closed.length > 0 ? closed.reduce((a, t) => a + calcMetrics(t).rr, 0) / closed.length : 0;
  const mistakeCounts = {};
  closed.filter(t => t.mistakeTag).forEach(t => { mistakeCounts[t.mistakeTag] = (mistakeCounts[t.mistakeTag] || 0) + 1; });
  const topMistake = Object.entries(mistakeCounts).sort((a, b) => b[1] - a[1])[0];
  const QUESTIONS = [
    { key: "commonMistake", label: "Most common mistake this month", placeholder: topMistake ? `Suggested: "${topMistake[0]}" (${topMistake[1]}x tagged)` : "What kept showing up?" },
    { key: "ruleBroke", label: "One rule I broke", placeholder: "Be specific — which trade, which rule" },
    { key: "ruleFollowed", label: "One rule I followed well", placeholder: "What discipline showed up consistently?" },
    { key: "improvement", label: "One thing to improve next month", placeholder: "One concrete change, not a list" },
    { key: "notes", label: "Any other notes", placeholder: "Anything else worth capturing" },
  ];
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.88)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 28, maxWidth: 600, width: "100%", maxHeight: "90vh", overflow: "auto" }}>
        <div style={{ fontSize: 11, letterSpacing: 3, color: C.accent, textTransform: "uppercase", marginBottom: 6 }}>Monthly Review</div>
        <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 20 }}>{monthName}</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 20 }}>
          {[["Net P&L", fmt(pnlInr), pnlInr >= 0 ? C.green : C.red], ["Return", `${returnPct >= 0 ? "+" : ""}${returnPct.toFixed(1)}%`, returnPct >= 6 ? C.green : returnPct >= 0 ? C.text : C.red], ["Trades / Win Rate", `${closed.length} · ${winRate.toFixed(0)}%`, C.text], ["Avg R:R", `1:${avgRR.toFixed(1)}`, avgRR >= 3 ? C.green : C.amber]].map(([label, value, color]) => (
            <div key={label} style={{ background: C.surface2, borderRadius: 5, padding: 12 }}><Label>{label}</Label><div style={{ fontSize: 18, color, fontFamily: F_MONO, fontWeight: 600, marginTop: 4 }}>{value}</div></div>
          ))}
        </div>
        {QUESTIONS.map(q => (
          <div key={q.key} style={{ marginBottom: 14 }}>
            <Label style={{ marginBottom: 8 }}>{q.label}</Label>
            <textarea value={form[q.key]} onChange={e => setForm({ ...form, [q.key]: e.target.value })} placeholder={q.placeholder} style={{ width: "100%", minHeight: 64, background: C.surface2, border: `1px solid ${C.border}`, color: C.text, borderRadius: 5, padding: 12, fontSize: 13, fontFamily: F_UI, resize: "vertical", outline: "none", boxSizing: "border-box", lineHeight: 1.6 }} />
          </div>
        ))}
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <Btn variant="ghost" onClick={() => setShowReview(false)} size="lg" style={{ flex: 1 }}>Later</Btn>
          <Btn variant="primary" onClick={() => { saveReviews({ ...reviews, [month]: { ...form, completedAt: new Date().toISOString() } }); saveSettings({ ...settings, reviewShownDate: today() }); setShowReview(false); }} size="lg" style={{ flex: 2 }}>Save Review</Btn>
        </div>
      </div>
    </div>
  );
}


function WeeklyReviewModal({ trades, settings, reviews, saveReviews, setShowWeekly }) {
  const ws = weekStart();
  const wsDate = new Date(ws + "T00:00:00");
  const weDate = new Date(wsDate); weDate.setDate(weDate.getDate() + 6);
  const label = `${wsDate.toLocaleDateString("en-GB",{day:"numeric",month:"short"})} – ${weDate.toLocaleDateString("en-GB",{day:"numeric",month:"short"})}`;
  const key = "week_" + ws;
  const ex = reviews[key] || {};
  const [form, setForm] = useState({ best: ex.best || "", worst: ex.worst || "", mistake: ex.mistake || "", enforce: ex.enforce || "", notes: ex.notes || "" });

  const closed = trades.filter(t => t.status === "Closed" && !t.isPaper && (t.exitDate || t.date) >= ws);
  const getNet = t => netInr(t);
  const totalCapInr = personalCapital(settings);
  const pnl = closed.reduce((a,t)=>a+getNet(t),0);
  const wins = closed.filter(t => getNet(t) > 0);
  const winRate = closed.length ? (wins.length/closed.length*100) : 0;
  const returnPct = totalCapInr > 0 ? (pnl/totalCapInr*100) : 0;
  const avgRR = closed.length ? closed.reduce((a,t)=>a+calcMetrics(t).rr,0)/closed.length : 0;

  // Auto-surface behaviour-flag patterns this week
  const flagCounts = {};
  closed.forEach(t => activeFlagsOf(t).forEach(f => { const base = f.split(" (")[0]; flagCounts[base] = (flagCounts[base]||0)+1; }));
  // Over-default-risk trades not graded A (discipline leak)
  const wTotalCap = personalCapital(settings);
  const wDefRisk = settings.defaultRiskPct ?? 1;
  const overRiskCount = closed.filter(t => { const r = riskPctOf(t, settings); return r != null && r > wDefRisk + 0.05 && t.grade !== "A"; }).length;
  if (overRiskCount > 0) flagCounts["Over default risk (not A-setup)"] = overRiskCount;
  const topFlags = Object.entries(flagCounts).sort((a,b)=>b[1]-a[1]).slice(0,4);

  // Best / worst trade
  const sorted = [...closed].sort((a,b)=>getNet(b)-getNet(a));
  const bestT = sorted[0], worstT = sorted[sorted.length-1];
  const tName = t => t ? `${t.stockName||t.market} ${getNet(t)>=0?"+":""}₹${Math.round(getNet(t)).toLocaleString("en-IN")}` : "—";

  const QUESTIONS = [
    { key: "best", label: "Best trade this week — why did it work?", placeholder: bestT ? `e.g. ${tName(bestT)}` : "What went right?" },
    { key: "worst", label: "Worst trade — what went wrong?", placeholder: worstT ? `e.g. ${tName(worstT)}` : "What hurt the most?" },
    { key: "mistake", label: "Biggest repeated mistake", placeholder: topFlags[0] ? `Detected: "${topFlags[0][0]}" ${topFlags[0][1]}x` : "What pattern showed up?" },
    { key: "enforce", label: "One rule to enforce next week", placeholder: "One concrete change, not a list" },
    { key: "notes", label: "Anything else", placeholder: "Other observations" },
  ];

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.88)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 28, maxWidth: 600, width: "100%", maxHeight: "90vh", overflow: "auto" }}>
        <div style={{ fontSize: 11, letterSpacing: 3, color: C.accent, textTransform: "uppercase", marginBottom: 6 }}>Weekly Review</div>
        <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 20 }}>{label}</div>

        {closed.length === 0 ? (
          <div style={{ textAlign: "center", color: C.textD, padding: "30px 0", fontSize: 13 }}>No closed trades this week yet. Import your week first.</div>
        ) : (
          <>
            {/* Session progress checklist */}
            {(() => {
              const graded = closed.filter(t => t.grade).length;
              const withStop = closed.filter(t => t.stopLoss && +t.stopLoss > 0).length;
              const moodTagged = closed.filter(t => t.mood).length;
              const Row = ({ done, total, label }) => {
                const complete = done >= total;
                return (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 0" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ color: complete ? C.green : C.amber, fontSize: 13 }}>{complete ? "✓" : "○"}</span>
                      <span style={{ fontSize: 12, color: C.text }}>{label}</span>
                    </div>
                    <span style={{ fontSize: 12, fontFamily: F_MONO, color: complete ? C.green : C.textM }}>{done}/{total}</span>
                  </div>
                );
              };
              const allDone = graded >= closed.length && withStop >= closed.length;
              return (
                <div style={{ background: C.surface2, border: `1px solid ${allDone ? C.green+"40" : C.border}`, borderRadius: 6, padding: "12px 14px", marginBottom: 16 }}>
                  <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1.5, marginBottom: 8 }}>SESSION PROGRESS</div>
                  <Row done={graded} total={closed.length} label="Trades graded" />
                  <Row done={withStop} total={closed.length} label="Stops set (unlocks R)" />
                  <Row done={moodTagged} total={closed.length} label="Mood tagged" />
                  <Row done={closed.filter(t => t.setupTag).length} total={closed.length} label="Setup tagged" />
                  <Row done={closed.filter(t => t.takeAgain).length} total={closed.length} label="Review questions answered" />
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 0", borderTop: `1px solid ${C.border}`, marginTop: 4 }}>
                    <span style={{ fontSize: 12, color: C.text }}>Missed setups logged this week</span>
                    <span style={{ fontSize: 12, fontFamily: F_MONO, color: C.textM }}>{+settings.missedSetups || 0}</span>
                  </div>
                  {!allDone && <div style={{ fontSize: 10, color: C.amber, marginTop: 6 }}>Finish grading + stops in the Trades tab for accurate review.</div>}
                </div>
              );
            })()}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 16 }}>
              {[["Net P&L", `${pnl>=0?"+":""}₹${Math.round(Math.abs(pnl)).toLocaleString("en-IN")}`, pnl>=0?C.green:C.red],
                ["Trades / Win", `${closed.length} · ${winRate.toFixed(0)}%`, C.text],
                ["Avg R:R", `1:${avgRR.toFixed(1)}`, avgRR>=3?C.green:C.amber],
                ["Adherence", closed.length ? `${(closed.filter(t=>activeFlagsOf(t).length===0).length/closed.length*100).toFixed(0)}%` : "—", (closed.length && closed.filter(t=>activeFlagsOf(t).length===0).length/closed.length>=0.8)?C.green:C.amber]].map(([l,v,col]) => (
                <div key={l} style={{ background: C.surface2, borderRadius: 5, padding: 12 }}><Label>{l}</Label><div style={{ fontSize: 18, color: col, fontFamily: F_MONO, fontWeight: 600, marginTop: 4 }}>{v}</div></div>
              ))}
            </div>

            {/* Best / Worst */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 16 }}>
              <div style={{ background: C.green+"12", border: `1px solid ${C.green}30`, borderRadius: 5, padding: 12 }}>
                <Label style={{ color: C.green }}>Best Trade</Label>
                <div style={{ fontSize: 13, color: C.text, fontFamily: F_MONO, marginTop: 4 }}>{tName(bestT)}</div>
              </div>
              <div style={{ background: C.red+"12", border: `1px solid ${C.red}30`, borderRadius: 5, padding: 12 }}>
                <Label style={{ color: C.red }}>Worst Trade</Label>
                <div style={{ fontSize: 13, color: C.text, fontFamily: F_MONO, marginTop: 4 }}>{tName(worstT)}</div>
              </div>
            </div>

            {/* Auto-detected patterns */}
            {topFlags.length > 0 && (
              <div style={{ background: C.amber+"10", border: `1px solid ${C.amber}30`, borderRadius: 6, padding: 14, marginBottom: 18 }}>
                <Label style={{ color: C.amber, marginBottom: 8 }}>⚠ Patterns Detected This Week</Label>
                {topFlags.map(([f,n]) => (
                  <div key={f} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: C.text, padding: "4px 0" }}>
                    <span>{f}</span><span style={{ fontFamily: F_MONO, color: C.amber, fontWeight: 700 }}>{n}x</span>
                  </div>
                ))}
              </div>
            )}

            {QUESTIONS.map(q => (
              <div key={q.key} style={{ marginBottom: 14 }}>
                <Label style={{ marginBottom: 8 }}>{q.label}</Label>
                <textarea value={form[q.key]} onChange={e => setForm({ ...form, [q.key]: e.target.value })} placeholder={q.placeholder} style={{ width: "100%", minHeight: 56, background: C.surface2, border: `1px solid ${C.border}`, color: C.text, borderRadius: 5, padding: 12, fontSize: 13, fontFamily: F_UI, resize: "vertical", outline: "none", boxSizing: "border-box", lineHeight: 1.6 }} />
              </div>
            ))}
          </>
        )}

        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <Btn variant="ghost" onClick={() => setShowWeekly(false)} size="lg" style={{ flex: 1 }}>Later</Btn>
          <Btn variant="primary" onClick={() => { saveReviews({ ...reviews, [key]: { ...form, completedAt: new Date().toISOString() } }); setShowWeekly(false); }} size="lg" style={{ flex: 2 }}>Save Review</Btn>
        </div>
      </div>
    </div>
  );
}

// ════════════════ WEEKLY LOSS CEILING (Kite + Offline) ════════════════
function WeeklyCeiling({ trades, settings, hideCapital }) {
  const pct = +settings.weeklyCeilingPct || 0;
  const cap = personalCapital(settings);
  if (pct <= 0 || cap <= 0) return null;
  const ws = weekStart();
  const week = trades.filter(t => t.status === "Closed" && !t.isPaper && !PROP_PLATFORMS.includes(platformOf(t)) && (t.exitDate || t.date) >= ws);
  const pnl = week.reduce((s, t) => s + netInr(t), 0);
  const limit = cap * pct / 100;
  const used = Math.max(0, -pnl);
  const usedPct = limit > 0 ? used / limit : 0;
  const room = limit + pnl; // how much more you can lose this week before hitting the ceiling
  const col = usedPct >= 1 ? C.red : usedPct >= 0.7 ? C.amber : C.green;
  const money = (n) => dAmt(Math.abs(n), "₹", hideCapital === "pct" || hideCapital === "R" ? "numbers" : hideCapital);
  return (
    <div style={{ background: C.surface, border: `1px solid ${col}40`, borderRadius: 8, padding: 14, marginBottom: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
        <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1.5 }}>WEEKLY LOSS CEILING · KITE + OFFLINE</div>
        <div style={{ fontSize: 10, color: C.textD, fontFamily: F_MONO }}>{pct}% = {money(limit)}</div>
      </div>
      {pnl >= 0 ? (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <div><div style={{ fontSize: 10, color: C.textD }}>Banked this week</div><div style={{ fontSize: 20, fontFamily: F_MONO, fontWeight: 800, color: C.green }}>+{money(pnl)}</div></div>
          <div><div style={{ fontSize: 10, color: C.textD }}>Can give back before the ceiling</div><div style={{ fontSize: 20, fontFamily: F_MONO, fontWeight: 800, color: C.text }}>{money(room)}</div></div>
        </div>
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
            <div style={{ fontSize: 20, fontFamily: F_MONO, fontWeight: 800, color: col }}>{(usedPct * 100).toFixed(0)}% used</div>
            <div style={{ fontSize: 12, color: usedPct >= 1 ? C.red : C.textM }}>{usedPct >= 1 ? `Ceiling hit · over by ${money(-room)}` : `${money(room)} left`}</div>
          </div>
          <Bar_ pct={usedPct * 100} color={col} height={6} />
          <div style={{ fontSize: 10, color: C.textD, marginTop: 6 }}>Lost {money(used)} of {money(limit)} since Monday.</div>
        </>
      )}
    </div>
  );
}

// ════════════════ OPEN POSITIONS STRIP (read-only snapshot) ════════════════
// Floating P&L is shown for information only — it never enters your stats until the trade closes.
function OpenPositions({ trades, hideCapital, onCloseManual }) {
  const open = trades.filter(t => t.status === "Open" && !t.isPaper);
  const [closing, setClosing] = useState(null); // trade id
  const [exitPx, setExitPx] = useState("");
  const [exitDt, setExitDt] = useState(today());
  if (open.length === 0) return null;
  const ago = (iso) => { if (!iso) return ""; const m = Math.floor((Date.now() - new Date(iso)) / 60000); return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`; };
  return (
    <div style={{ background: C.surface, border: `1px solid ${C.accent}30`, borderRadius: 8, padding: 14, marginBottom: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
        <div style={{ fontSize: 9, color: C.accent, letterSpacing: 1.5 }}>OPEN POSITIONS · {open.length}</div>
        <div style={{ fontSize: 9, color: C.textD }}>not counted in stats until closed</div>
      </div>
      {open.map(t => {
        const qtyOpen = t.openQty || +t.qty || 0;
        const fl = t.floatingPnl != null ? t.floatingPnl : null;
        return (
          <div key={t.id} style={{ padding: "9px 0", borderTop: `1px solid ${C.border}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.stockName || t.market} <span style={{ fontSize: 10, color: t.direction === "Long" ? C.green : C.red }}>{t.direction}</span></div>
                <div style={{ fontSize: 10, color: C.textD, fontFamily: F_MONO, marginTop: 2 }}>{platformOf(t)} · {qtyOpen} @ {t.entry} · since {t.date}</div>
              </div>
              <div style={{ textAlign: "right", flexShrink: 0 }}>
                {fl != null
                  ? <div style={{ fontSize: 13, fontFamily: F_MONO, fontWeight: 700, color: fl >= 0 ? C.green : C.red }}>{dAmt(fl * fxOf(t), "₹", hideCapital)}</div>
                  : <div style={{ fontSize: 11, color: C.textD }}>—</div>}
                <div style={{ fontSize: 9, color: C.textD }}>{t.syncedAt ? `synced ${ago(t.syncedAt)}` : t.source === "manual" ? "manual" : "from import"}</div>
              </div>
            </div>
            {t.source === "manual" && (closing === t.id ? (
              <div style={{ display: "flex", gap: 6, marginTop: 8, alignItems: "center" }}>
                <input type="number" value={exitPx} onChange={e => setExitPx(e.target.value)} placeholder="Exit price" style={{ ...INPUT_BASE, padding: "8px 10px", flex: 1 }} />
                <input type="date" value={exitDt} onChange={e => setExitDt(e.target.value)} style={{ ...INPUT_BASE, padding: "8px 10px", flex: 1 }} />
                <Btn variant="primary" disabled={!exitPx} onClick={() => { onCloseManual(t, exitPx, exitDt); setClosing(null); setExitPx(""); }}>Close</Btn>
                <Btn variant="ghost" onClick={() => setClosing(null)}>✕</Btn>
              </div>
            ) : (
              <button onClick={() => { setClosing(t.id); setExitPx(""); setExitDt(today()); }} style={{ marginTop: 6, fontSize: 11, background: "transparent", border: `1px solid ${C.border}`, color: C.textM, borderRadius: 5, padding: "4px 10px", cursor: "pointer" }}>Close trade</button>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function Dashboard({ trades, allTrades, settings, saveSettings, hideCapital, isMobile, setPage, setShowSettings, onCloseManual, account = "All" }) {
  const [period, setPeriod] = useState("month");
  const [breakdownTab, setBreakdownTab] = useState("instrument");
  const [calMonth, setCalMonth] = useState(new Date().toISOString().slice(0,7));

  const closedTrades = trades.filter(t => t.status === "Closed" && !t.isPaper);

  // Period filter
  const now = new Date();
  const periodStart = { today: today(), week: weekStart(), month: now.toISOString().slice(0,7)+"-01", "3m": new Date(now - 90*864e5).toISOString().slice(0,10), ytd: now.getFullYear()+"-01-01", all: "2000-01-01" }[period];
  const filtered = closedTrades.filter(t => (t.exitDate || t.date) >= periodStart);

  // Stats
  const getNetPnl = t => netInr(t);
  const totalNet = filtered.reduce((s, t) => s + getNetPnl(t), 0);
  const totalGross = filtered.reduce((s, t) => s + grossInr(t), 0);
  const totalCharges = filtered.reduce((s, t) => s + chargesInr(t), 0);
  const wins = filtered.filter(t => getNetPnl(t) > 0);
  const losses = filtered.filter(t => getNetPnl(t) < 0);
  const winRate = filtered.length > 0 ? (wins.length / filtered.length * 100).toFixed(1) : 0;
  const avgWin = wins.length > 0 ? wins.reduce((s,t) => s + getNetPnl(t), 0) / wins.length : 0;
  const avgLoss = losses.length > 0 ? Math.abs(losses.reduce((s,t) => s + getNetPnl(t), 0) / losses.length) : 0;
  const profitFactor = avgLoss > 0 && losses.length > 0 ? (wins.reduce((s,t) => s+getNetPnl(t),0) / Math.abs(losses.reduce((s,t)=>s+getNetPnl(t),0))).toFixed(2) : wins.length > 0 ? "∞" : "0";
  const expectancy = ((+winRate/100 * avgWin) - ((1 - +winRate/100) * avgLoss)).toFixed(0);

  // ── Adherence (flag-based) ──
  const cleanTrades = filtered.filter(t => activeFlagsOf(t).length === 0);
  const flaggedTrades = filtered.filter(t => activeFlagsOf(t).length > 0);
  const adherence = filtered.length > 0 ? (cleanTrades.length / filtered.length * 100) : null;
  const cleanPnl = cleanTrades.reduce((s,t) => s + getNetPnl(t), 0);
  const flaggedPnl = flaggedTrades.reduce((s,t) => s + getNetPnl(t), 0);
  const cleanWR = cleanTrades.length ? (cleanTrades.filter(t => getNetPnl(t) > 0).length / cleanTrades.length * 100) : 0;
  const flaggedWR = flaggedTrades.length ? (flaggedTrades.filter(t => getNetPnl(t) > 0).length / flaggedTrades.length * 100) : 0;

  // ── Leakage counterfactuals ──
  // Closed early: winner exited short of planned target -> ₹ left on table
  let leftOnTable = 0, earlyCount = 0, stopLeak = 0, stopCount = 0, tiltLoss = 0, tiltCount = 0;
  const moodAgg = {}; // mood -> { rSum, rCount, pnl, n }
  filtered.forEach(t => {
    const entry = +t.entry, sl = +t.stopLoss, exit_ = +t.exitPrice, qty = +t.qty;
    const mult = +t.multiplier || CONTRACT_MULTIPLIERS[t.market] || 1;
    const isLong = t.direction === "Long";
    const fxMul = isUsd(t) ? USD_INR : 1;
    if (activeFlagsOf(t).some(f => f.startsWith("Closed early")) && entry && exit_ && t.target) {
      const target = +t.target;
      const captured = isLong ? exit_ - entry : entry - exit_;
      const potential = isLong ? target - entry : entry - target;
      if (potential > captured && captured > 0) { leftOnTable += (potential - captured) * qty * mult * fxMul; earlyCount++; }
    }
    if (activeFlagsOf(t).includes("SL not followed") && entry && sl && exit_) {
      const plannedLoss = Math.abs(entry - sl) * qty * mult * fxMul;
      const actualLoss = Math.max(0, -getNetPnl(t));
      if (actualLoss > plannedLoss) { stopLeak += (actualLoss - plannedLoss); stopCount++; }
    }
    // Tilt re-entry confirmed (or flagged & not yet judged) that lost money
    const isTilt = (t.reentryVerdict === "tilt") || (activeFlagsOf(t).some(f => f.startsWith("Tilt re-entry")) && t.reentryVerdict !== "genuine");
    if (isTilt) { const np = getNetPnl(t); if (np < 0) { tiltLoss += -np; tiltCount++; } }
    // Mood -> R correlation
    if (t.mood && entry && sl && exit_ && +sl > 0) {
      const sd = Math.abs(entry - +sl);
      if (sd > 0) {
        const r = isLong ? (exit_ - entry)/sd : (entry - exit_)/sd;
        const m = moodAgg[t.mood] = moodAgg[t.mood] || { rSum:0, rCount:0, pnl:0, n:0 };
        m.rSum += r; m.rCount++; m.pnl += getNetPnl(t); m.n++;
      }
    } else if (t.mood) {
      const m = moodAgg[t.mood] = moodAgg[t.mood] || { rSum:0, rCount:0, pnl:0, n:0 };
      m.pnl += getNetPnl(t); m.n++;
    }
  });
  const missedCount = +settings.missedSetups || 0;

  // ── Discipline streak (most recent consecutive clean trades) ──
  const recentSorted = [...closedTrades].sort((a,b) => ((b.exitDate||b.date)||"").localeCompare((a.exitDate||a.date)||""));
  let discStreak = 0;
  for (const t of recentSorted) { if (activeFlagsOf(t).length === 0) discStreak++; else break; }

  // Streak
  const sorted = [...closedTrades].sort((a,b) => (a.exitDate||a.date).localeCompare(b.exitDate||b.date));
  let curStreak = 0, maxWin = 0, maxLoss = 0, tempW = 0, tempL = 0;
  sorted.forEach(t => {
    const p = getNetPnl(t);
    if (p > 0) { tempW++; tempL = 0; maxWin = Math.max(maxWin, tempW); }
    else { tempL++; tempW = 0; maxLoss = Math.max(maxLoss, tempL); }
  });
  const lastTrade = sorted[sorted.length-1];
  if (lastTrade) {
    const lastP = getNetPnl(lastTrade);
    let streak = 0;
    for (let i = sorted.length-1; i >= 0; i--) {
      const p = getNetPnl(sorted[i]);
      if ((lastP > 0 && p > 0) || (lastP <= 0 && p <= 0)) streak++;
      else break;
    }
    curStreak = lastP > 0 ? streak : -streak;
  }

  // Equity curve data
  const equityData = [];
  let running = 0;
  const allSorted = [...closedTrades].sort((a,b) => (a.exitDate||a.date).localeCompare(b.exitDate||b.date));
  allSorted.forEach(t => { running += getNetPnl(t); equityData.push({ date: t.exitDate||t.date, pnl: Math.round(running) }); });

  // Calendar data
  const calData = {};
  filtered.forEach(t => { const d = t.exitDate||t.date; if (d) { calData[d] = (calData[d]||0) + getNetPnl(t); }});

  // Breakdown data
  const breakdown = {};
  const bKey = breakdownTab === 'instrument' ? (t => t.stockName || t.market)
    : breakdownTab === 'setup' ? (t => t.setupTag || 'No Tag')
    : (t => t.segment || (t.isOption ? 'F&O Options' : t.market?.includes('Nifty') || t.market?.includes('BankNifty') ? 'F&O Futures' : 'Equity'));
  filtered.forEach(t => {
    const k = bKey(t);
    if (!breakdown[k]) breakdown[k] = { trades: 0, wins: 0, pnl: 0 };
    breakdown[k].trades++;
    const p = getNetPnl(t);
    if (p > 0) breakdown[k].wins++;
    breakdown[k].pnl += p;
  });
  const bdRows = Object.entries(breakdown).sort((a,b) => b[1].pnl - a[1].pnl);

  // Calendar helpers
  const [calY, calM] = calMonth.split('-').map(Number);
  const daysInMonth = new Date(calY, calM, 0).getDate();
  const firstDay = new Date(calY, calM-1, 1).getDay();

  const PERIODS = [['today','Today'],['week','Wk'],['month','MTD'],['3m','3M'],['ytd','YTD'],['all','All']];

  return (
    <div style={{ maxWidth: 720 }}>

      {/* Open positions + weekly ceiling */}
      <OpenPositions trades={trades} hideCapital={hideCapital} onCloseManual={onCloseManual} />
      {(account === "All" || !PROP_PLATFORMS.includes(account)) && <WeeklyCeiling trades={allTrades || trades} settings={settings} hideCapital={hideCapital} />}

      {/* Period selector */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 14, background: C.surface, borderRadius: 8, padding: 4, border: `1px solid ${C.border}` }}>
        {PERIODS.map(([id, label]) => (
          <button key={id} onClick={() => setPeriod(id)} style={{ flex: 1, padding: '8px 0', background: period === id ? C.accent : 'transparent', color: period === id ? C.bg : C.textD, border: 'none', borderRadius: 5, fontSize: 11, fontWeight: 700, fontFamily: F_UI, cursor: 'pointer' }}>{label}</button>
        ))}
      </div>

      {/* Top 4 stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 8, marginBottom: 10 }}>
        {[
          { label: 'NET P&L', value: dAmt(Math.abs(totalNet), '₹', hideCapital), color: totalNet >= 0 ? C.green : C.red, prefix: totalNet < 0 ? '-' : '+' },
          { label: 'WIN RATE', value: `${winRate}%`, color: +winRate >= 55 ? C.green : +winRate >= 40 ? C.amber : C.red },
          { label: 'PROFIT FACTOR', value: profitFactor, color: +profitFactor >= 1.5 ? C.green : +profitFactor >= 1 ? C.amber : C.red },
          { label: 'TRADES', value: String(filtered.length), color: C.text },
        ].map(s => (
          <div key={s.label} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: '14px 16px' }}>
            <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1.5 }}>{s.label}</div>
            <div style={{ fontSize: 24, fontFamily: F_MONO, fontWeight: 700, color: s.color, marginTop: 4 }}>{s.prefix || ''}{s.value}</div>
          </div>
        ))}
      </div>

      {/* Adherence + Discipline streak */}
      {filtered.length > 0 && adherence !== null && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
          <div style={{ background: C.surface, border: `1px solid ${adherence >= 80 ? C.green+"40" : adherence >= 60 ? C.amber+"40" : C.red+"40"}`, borderRadius: 8, padding: "14px 16px" }}>
            <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1.5 }}>ADHERENCE</div>
            <div style={{ fontSize: 28, fontFamily: F_MONO, fontWeight: 800, color: adherence >= 80 ? C.green : adherence >= 60 ? C.amber : C.red, marginTop: 4 }}>{adherence.toFixed(0)}%</div>
            <div style={{ fontSize: 9, color: C.textD, marginTop: 2 }}>{cleanTrades.length}/{filtered.length} trades clean</div>
          </div>
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: "14px 16px" }}>
            <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1.5 }}>DISCIPLINE STREAK</div>
            <div style={{ fontSize: 28, fontFamily: F_MONO, fontWeight: 800, color: discStreak >= 5 ? C.green : discStreak > 0 ? C.text : C.textD, marginTop: 4 }}>🛡 {discStreak}</div>
            <div style={{ fontSize: 9, color: C.textD, marginTop: 2 }}>clean trades in a row</div>
          </div>
        </div>
      )}

      {/* Clean vs Flagged truth table */}
      {filtered.length > 0 && flaggedTrades.length > 0 && (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16, marginBottom: 10 }}>
          <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1.5, marginBottom: 12 }}>CLEAN vs FLAGGED</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <div style={{ background: C.green+"10", border: `1px solid ${C.green}30`, borderRadius: 6, padding: 12 }}>
              <div style={{ fontSize: 10, color: C.green, fontWeight: 700, marginBottom: 6 }}>CLEAN ({cleanTrades.length})</div>
              <div style={{ fontSize: 18, fontFamily: F_MONO, fontWeight: 700, color: cleanPnl >= 0 ? C.green : C.red }}>{cleanPnl >= 0 ? "+" : ""}{dAmt(Math.abs(cleanPnl), "₹", hideCapital)}</div>
              <div style={{ fontSize: 10, color: C.textD, marginTop: 3 }}>{cleanWR.toFixed(0)}% win rate</div>
            </div>
            <div style={{ background: C.red+"10", border: `1px solid ${C.red}30`, borderRadius: 6, padding: 12 }}>
              <div style={{ fontSize: 10, color: C.red, fontWeight: 700, marginBottom: 6 }}>FLAGGED ({flaggedTrades.length})</div>
              <div style={{ fontSize: 18, fontFamily: F_MONO, fontWeight: 700, color: flaggedPnl >= 0 ? C.green : C.red }}>{flaggedPnl >= 0 ? "+" : ""}{dAmt(Math.abs(flaggedPnl), "₹", hideCapital)}</div>
              <div style={{ fontSize: 10, color: C.textD, marginTop: 3 }}>{flaggedWR.toFixed(0)}% win rate</div>
            </div>
          </div>
          <div style={{ fontSize: 10, color: C.textD, marginTop: 10, lineHeight: 1.5 }}>
            {flaggedPnl < cleanPnl ? "Your flagged trades drag down results — discipline pays." : "Flagged trades held up this period, but the sample may be luck. Watch the trend."}
          </div>
        </div>
      )}

      {/* Fear-cost mirror — your three-stage fear loop, in rupees */}
      {filtered.length > 0 && (() => {
        const totalFear = leftOnTable + stopLeak + tiltLoss;
        return (
          <div style={{ background: C.surface, border: `1px solid ${C.red}30`, borderRadius: 8, padding: 16, marginBottom: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 12 }}>
              <div style={{ fontSize: 9, color: C.red, letterSpacing: 1.5 }}>FEAR COST — WHAT IT COST YOU</div>
              {totalFear > 0 && <div style={{ fontSize: 14, fontFamily: F_MONO, fontWeight: 800, color: C.red }}>-{dAmt(totalFear, "₹", hideCapital)}</div>}
            </div>
            {tiltLoss > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: `1px solid ${C.border}` }}>
                <div><div style={{ fontSize: 12, color: C.text }}>Tilt re-entries (after stop-out)</div><div style={{ fontSize: 10, color: C.textD }}>{tiltCount} aggressive re-entr{tiltCount !== 1 ? "ies" : "y"} that lost</div></div>
                <div style={{ fontSize: 15, fontFamily: F_MONO, fontWeight: 700, color: C.red }}>-{dAmt(tiltLoss, "₹", hideCapital)}</div>
              </div>
            )}
            {leftOnTable > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: (stopLeak>0||missedCount>0) ? `1px solid ${C.border}` : "none" }}>
                <div><div style={{ fontSize: 12, color: C.text }}>Cutting winners early (fear of giving back)</div><div style={{ fontSize: 10, color: C.textD }}>{earlyCount} trade{earlyCount !== 1 ? "s" : ""} closed short of target</div></div>
                <div style={{ fontSize: 15, fontFamily: F_MONO, fontWeight: 700, color: C.amber }}>-{dAmt(leftOnTable, "₹", hideCapital)}</div>
              </div>
            )}
            {stopLeak > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: missedCount>0 ? `1px solid ${C.border}` : "none" }}>
                <div><div style={{ fontSize: 12, color: C.text }}>Ignoring stops</div><div style={{ fontSize: 10, color: C.textD }}>{stopCount} trade{stopCount !== 1 ? "s" : ""} lost beyond planned stop</div></div>
                <div style={{ fontSize: 15, fontFamily: F_MONO, fontWeight: 700, color: C.red }}>-{dAmt(stopLeak, "₹", hideCapital)}</div>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0" }}>
              <div><div style={{ fontSize: 12, color: C.text }}>Setups missed (over-caution)</div><div style={{ fontSize: 10, color: C.textD }}>hesitation before entry — tap to log</div></div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <button onClick={() => saveSettings({ ...settings, missedSetups: Math.max(0, missedCount - 1) })} style={{ width: 26, height: 26, borderRadius: 5, cursor: "pointer", background: C.surface2, border: `1px solid ${C.border}`, color: C.textM, fontSize: 15, fontWeight: 700 }}>−</button>
                <div style={{ fontSize: 15, fontFamily: F_MONO, fontWeight: 700, color: C.textM, minWidth: 20, textAlign: "center" }}>{missedCount}</div>
                <button onClick={() => saveSettings({ ...settings, missedSetups: missedCount + 1 })} style={{ width: 26, height: 26, borderRadius: 5, cursor: "pointer", background: C.surface2, border: `1px solid ${C.border}`, color: C.textM, fontSize: 15, fontWeight: 700 }}>+</button>
              </div>
            </div>
            <div style={{ fontSize: 10, color: C.textD, marginTop: 10, lineHeight: 1.5, fontStyle: "italic" }}>Your fear shows up three ways: too timid to enter, too aggressive after a stop, too quick to exit a winner.</div>
          </div>
        );
      })()}

      {/* Mood → R mirror */}
      {filtered.length > 0 && Object.keys(moodAgg).length > 0 && (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16, marginBottom: 10 }}>
          <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1.5, marginBottom: 12 }}>HOW YOU FELT → WHAT YOU MADE</div>
          {Object.entries(moodAgg).sort((a,b)=> (b[1].rCount? b[1].rSum/b[1].rCount : -99) - (a[1].rCount? a[1].rSum/a[1].rCount : -99)).map(([mood, m]) => {
            const avgR = m.rCount ? m.rSum/m.rCount : null;
            const col = m.pnl >= 0 ? C.green : C.red;
            return (
              <div key={mood} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "7px 0" }}>
                <div style={{ fontSize: 12, color: C.text, width: 90 }}>{mood}</div>
                <div style={{ fontSize: 10, color: C.textD, fontFamily: F_MONO }}>{m.n} trade{m.n!==1?"s":""}</div>
                {avgR != null && <div style={{ fontSize: 12, fontFamily: F_MONO, color: avgR >= 0 ? C.green : C.red }}>avg {avgR >= 0 ? "+" : ""}{avgR.toFixed(2)}R</div>}
                <div style={{ fontSize: 13, fontFamily: F_MONO, fontWeight: 700, color: col, width: 90, textAlign: "right" }}>{m.pnl >= 0 ? "+" : ""}{dAmt(Math.abs(m.pnl), "₹", hideCapital)}</div>
              </div>
            );
          })}
          <div style={{ fontSize: 10, color: C.textD, marginTop: 8, lineHeight: 1.5, fontStyle: "italic" }}>Tag how you felt on each trade (in the trade view) to see which state actually makes you money.</div>
        </div>
      )}

      {/* Setup Performance Ranking */}
      {filtered.length > 0 && (() => {
        const bySetup = {};
        filtered.forEach(t => {
          const k = t.setupTag || 'No Tag';
          if (!bySetup[k]) bySetup[k] = { trades: 0, wins: 0, pnl: 0, rSum: 0, rCount: 0 };
          const p = getNetPnl(t);
          bySetup[k].trades++;
          if (p > 0) bySetup[k].wins++;
          bySetup[k].pnl += p;
          const m = calcMetrics(t);
          const sd = Math.abs(+t.entry - +(t.stopLoss||0));
          if (sd > 0 && t.exitPrice) {
            const isLong = t.direction === 'Long';
            const r = (isLong ? +t.exitPrice - +t.entry : +t.entry - +t.exitPrice) / sd;
            bySetup[k].rSum += r; bySetup[k].rCount++;
          }
        });
        const rows = Object.entries(bySetup).map(([name, d]) => ({
          name, ...d,
          winRate: d.trades ? d.wins/d.trades*100 : 0,
          avgR: d.rCount ? d.rSum/d.rCount : 0,
          expectancy: d.trades ? d.pnl/d.trades : 0,
        })).sort((a,b) => b.pnl - a.pnl);
        return (
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16, marginBottom: 10 }}>
            <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1.5, marginBottom: 12 }}>SETUP PERFORMANCE</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {rows.map(r => (
                <div key={r.name} style={{ padding: '10px 12px', background: C.surface2, borderRadius: 6, borderLeft: `3px solid ${r.pnl >= 0 ? C.green : C.red}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{r.name}</span>
                    <span style={{ fontSize: 14, fontFamily: F_MONO, fontWeight: 700, color: r.pnl >= 0 ? C.green : C.red }}>{r.pnl >= 0 ? '+' : ''}{dAmt(Math.abs(r.pnl), '₹', hideCapital)}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 14, fontSize: 10, color: C.textD, fontFamily: F_MONO }}>
                    <span>{r.trades} trades</span>
                    <span style={{ color: r.winRate >= 50 ? C.green : C.amber }}>{r.winRate.toFixed(0)}% win</span>
                    <span style={{ color: r.avgR >= 0 ? C.green : C.red }}>avg {r.avgR >= 0 ? '+' : ''}{r.avgR.toFixed(2)}R</span>
                    <span style={{ color: r.expectancy >= 0 ? C.green : C.red }}>exp {r.expectancy >= 0 ? '+' : ''}{dAmt(Math.abs(r.expectancy), '₹', hideCapital)}/trade</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Equity curve */}
      {equityData.length > 1 && (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16, marginBottom: 10 }}>
          <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1.5, marginBottom: 12 }}>EQUITY CURVE</div>
          <ResponsiveContainer width="100%" height={140}>
            <LineChart data={equityData} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
              <defs><linearGradient id="eq" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={C.green} stopOpacity={0.3}/><stop offset="100%" stopColor={C.green} stopOpacity={0}/></linearGradient></defs>
              <CartesianGrid strokeDasharray="2 4" stroke={C.border} vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 9, fill: C.textD }} tickLine={false} axisLine={false} interval="preserveStartEnd" tickFormatter={d => d?.slice(5)} />
              <YAxis tick={{ fontSize: 9, fill: C.textD }} tickLine={false} axisLine={false} tickFormatter={v => v >= 100000 ? `₹${(v/100000).toFixed(1)}L` : v >= 1000 ? `₹${(v/1000).toFixed(0)}K` : `₹${v}`} width={52} />
              <Tooltip contentStyle={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 6, fontSize: 11 }} labelStyle={{ color: C.textD }} formatter={(v) => [dAmt(Math.abs(v), '₹', hideCapital), 'Net P&L']} />
              <Line type="monotone" dataKey="pnl" stroke={equityData[equityData.length-1]?.pnl >= 0 ? C.green : C.red} strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Stats grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 6, marginBottom: 10 }}>
        {[
          { label: 'AVG WINNER', value: dAmt(avgWin, '₹', hideCapital), color: C.green },
          { label: 'AVG LOSER', value: dAmt(avgLoss, '₹', hideCapital), color: C.red },
          { label: 'EXPECTANCY', value: `₹${parseInt(expectancy).toLocaleString('en-IN')}`, color: +expectancy >= 0 ? C.green : C.red },
          { label: 'MAX W STREAK', value: String(maxWin), color: C.green },
          { label: 'MAX L STREAK', value: String(maxLoss), color: C.red },
          { label: 'CUR STREAK', value: curStreak >= 0 ? `+${curStreak}W` : `${Math.abs(curStreak)}L`, color: curStreak > 0 ? C.green : C.red },
          { label: 'GROSS P&L', value: dAmt(Math.abs(totalGross), '₹', hideCapital), color: totalGross >= 0 ? C.green : C.red },
          { label: 'CHARGES', value: dAmt(totalCharges, '₹', hideCapital), color: C.amber },
          { label: 'CHARGES %', value: totalGross > 0 ? `${(totalCharges/totalGross*100).toFixed(1)}%` : '—', color: C.amber },
        ].map(s => (
          <div key={s.label} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 6, padding: '10px 10px' }}>
            <div style={{ fontSize: 8, color: C.textD, letterSpacing: 1 }}>{s.label}</div>
            <div style={{ fontSize: 14, fontFamily: F_MONO, fontWeight: 700, color: s.color, marginTop: 3 }}>{s.value}</div>
          </div>
        ))}
      </div>

      {/* Monthly consistency score */}
      {(() => {
        const byMonth = {};
        closedTrades.forEach(t => {
          const m = (t.exitDate||t.date||"").slice(0,7);
          if (!m) return;
          if (!byMonth[m]) byMonth[m] = 0;
          byMonth[m] += getNetPnl(t);
        });
        const months = Object.entries(byMonth).sort((a,b)=>a[0].localeCompare(b[0]));
        if (months.length < 2) return null;
        const profitableMonths = months.filter(([,p]) => p > 0).length;
        const score = Math.round(profitableMonths / months.length * 100);
        const color = score >= 70 ? C.green : score >= 50 ? C.amber : C.red;
        return (
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 14, marginBottom: 10, display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1.5 }}>MONTHLY CONSISTENCY</div>
              <div style={{ fontSize: 11, color: C.textD, marginTop: 3 }}>{profitableMonths} of {months.length} months profitable</div>
            </div>
            <div style={{ fontSize: 32, fontFamily: F_MONO, fontWeight: 700, color }}>{score}%</div>
            <div style={{ display: "flex", gap: 3 }}>
              {months.slice(-6).map(([m, p]) => (
                <div key={m} title={`${m}: ${p >= 0 ? '+' : ''}₹${Math.round(p).toLocaleString('en-IN')}`} style={{ width: 8, height: 28, borderRadius: 3, background: p >= 0 ? C.green : C.red, opacity: 0.7 }} />
              ))}
            </div>
          </div>
        );
      })()}

      {/* Behaviour flags summary */}
      {(() => {
        const flagged = filtered.filter(t => t.behaviourFlags?.length > 0);
        if (flagged.length === 0) return null;
        const counts = {};
        flagged.forEach(t => t.behaviourFlags.forEach(f => { counts[f] = (counts[f]||0)+1; }));
        return (
          <div style={{ background: C.red+"08", border: `1px solid ${C.red}25`, borderRadius: 8, padding: "12px 16px", marginBottom: 10 }}>
            <div style={{ fontSize: 9, color: C.red, letterSpacing: 1.5, marginBottom: 8 }}>BEHAVIOUR FLAGS</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {Object.entries(counts).map(([flag, count]) => (
                <div key={flag} style={{ background: C.red+"15", borderRadius: 5, padding: "6px 12px", display: "flex", gap: 6, alignItems: "center" }}>
                  <span style={{ fontSize: 12, color: C.red, fontWeight: 700 }}>{count}×</span>
                  <span style={{ fontSize: 11, color: C.red }}>{flag}</span>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 10, color: C.textD, marginTop: 6 }}>
              {flagged.length} trade{flagged.length !== 1 ? 's' : ''} flagged · Tap trades tab to review
            </div>
          </div>
        );
      })()}

      {/* Breakdown */}
      {bdRows.length > 0 && (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
          <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
            {[['instrument','By Instrument'],['setup','By Setup'],['segment','By Segment']].map(([id,label]) => (
              <button key={id} onClick={() => setBreakdownTab(id)} style={{ flex: 1, padding: '7px 0', background: breakdownTab === id ? C.accent : C.surface2, color: breakdownTab === id ? C.bg : C.textD, border: 'none', borderRadius: 5, fontSize: 11, fontWeight: 600, fontFamily: F_UI, cursor: 'pointer' }}>{label}</button>
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {bdRows.slice(0,8).map(([name, d]) => (
              <div key={name} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', background: C.surface2, borderRadius: 5 }}>
                <div style={{ flex: 1, fontSize: 12, fontWeight: 600 }}>{name}</div>
                <div style={{ fontSize: 10, color: C.textD, width: 60, textAlign: 'center' }}>{d.trades}T · {d.trades > 0 ? (d.wins/d.trades*100).toFixed(0) : 0}%W{d.grades ? ` · ${d.grades}` : ''}</div>
                <div style={{ fontSize: 13, fontFamily: F_MONO, fontWeight: 700, color: d.pnl >= 0 ? C.green : C.red, width: 70, textAlign: 'right' }}>{d.pnl >= 0 ? '+' : ''}{dAmt(Math.abs(d.pnl), '₹', hideCapital)}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Best & Worst 3 trades */}
      {filtered.length >= 3 && (() => {
        const sorted = [...filtered].sort((a,b) => getNetPnl(b) - getNetPnl(a));
        const best = sorted.slice(0,3);
        const worst = sorted.slice(-3).reverse();
        return (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 10 }}>
            {[['BEST TRADES', best, C.green], ['WORST TRADES', worst, C.red]].map(([label, list, col]) => (
              <div key={label} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 14 }}>
                <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1.5, marginBottom: 8 }}>{label}</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {list.map((t,i) => {
                    const p = getNetPnl(t);
                    return (
                      <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <div style={{ fontSize: 11, fontWeight: 600, color: C.text }}>{(t.stockName||t.market||'').slice(0,14)}</div>
                          <div style={{ fontSize: 9, color: C.textD }}>{t.exitDate||t.date}</div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: 12, fontFamily: F_MONO, fontWeight: 700, color: col }}>{p >= 0 ? '+' : ''}₹{Math.round(p).toLocaleString('en-IN')}</div>
                          {t.grade && <div style={{ fontSize: 9, color: C.textD }}>Grade {t.grade}</div>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        );
      })()}

      {/* Calendar heatmap */}
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16, marginBottom: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1.5 }}>CALENDAR</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button onClick={() => { const d = new Date(calY, calM-2, 1); setCalMonth(d.toISOString().slice(0,7)); }} style={{ background: 'none', border: 'none', color: C.textD, cursor: 'pointer', fontSize: 16 }}>‹</button>
            <span style={{ fontSize: 12, color: C.text, fontWeight: 600 }}>{new Date(calY, calM-1).toLocaleString('default',{month:'long',year:'numeric'})}</span>
            <button onClick={() => { const d = new Date(calY, calM, 1); setCalMonth(d.toISOString().slice(0,7)); }} style={{ background: 'none', border: 'none', color: C.textD, cursor: 'pointer', fontSize: 16 }}>›</button>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 3, marginBottom: 4 }}>
          {['S','M','T','W','T','F','S'].map((d,i) => <div key={i} style={{ textAlign: 'center', fontSize: 9, color: C.textD, padding: '2px 0' }}>{d}</div>)}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 3 }}>
          {Array.from({ length: firstDay }).map((_,i) => <div key={`e${i}`} />)}
          {Array.from({ length: daysInMonth }).map((_,i) => {
            const day = i+1;
            const dateStr = `${calY}-${String(calM).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
            const pnl = calData[dateStr];
            const isToday = dateStr === today();
            return (
              <div key={day} title={pnl ? `${dateStr}: ₹${Math.round(pnl).toLocaleString('en-IN')}` : dateStr} style={{ aspectRatio: '1', borderRadius: 4, background: pnl > 0 ? C.green+'40' : pnl < 0 ? C.red+'40' : C.surface2, border: isToday ? `1px solid ${C.accent}` : `1px solid transparent`, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', cursor: pnl ? 'pointer' : 'default' }}>
                <div style={{ fontSize: 9, color: pnl ? (pnl > 0 ? C.green : C.red) : C.textD, fontWeight: 600 }}>{day}</div>
                {pnl && <div style={{ fontSize: 7, color: pnl > 0 ? C.green : C.red, lineHeight: 1 }}>{pnl > 0 ? '+' : ''}{Math.abs(pnl) >= 1000 ? `${(pnl/1000).toFixed(0)}K` : Math.round(pnl)}</div>}
              </div>
            );
          })}
        </div>
      </div>

      {/* R-Multiple Distribution + Week-over-Week */}
      {filtered.length > 0 && (() => {
        // R-multiple buckets
        const buckets = [
          { label: '≤-2R', min: -Infinity, max: -2, color: C.red },
          { label: '-2 to -1R', min: -2, max: -1, color: C.red+'cc' },
          { label: '-1 to 0R', min: -1, max: 0, color: C.red+'88' },
          { label: '0 to 1R', min: 0, max: 1, color: C.green+'88' },
          { label: '1 to 2R', min: 1, max: 2, color: C.green+'cc' },
          { label: '2 to 3R', min: 2, max: 3, color: C.green },
          { label: '≥3R', min: 3, max: Infinity, color: C.green },
        ].map(b => ({ ...b, count: 0 }));
        filtered.forEach(t => {
          const sd = Math.abs(+t.entry - +(t.stopLoss||0));
          if (sd > 0 && t.exitPrice) {
            const isLong = t.direction === 'Long';
            const r = (isLong ? +t.exitPrice - +t.entry : +t.entry - +t.exitPrice) / sd;
            const bk = buckets.find(b => r > b.min && r <= b.max) || (r <= -2 ? buckets[0] : buckets[buckets.length-1]);
            bk.count++;
          }
        });
        const maxCount = Math.max(1, ...buckets.map(b => b.count));

        // Week over week (last 4 weeks)
        const now = new Date();
        const weeks = [];
        for (let w = 0; w < 4; w++) {
          const start = new Date(now); start.setDate(start.getDate() - now.getDay() - w*7);
          start.setHours(0,0,0,0);
          const end = new Date(start); end.setDate(end.getDate() + 7);
          const ws = start.toISOString().slice(0,10), we = end.toISOString().slice(0,10);
          const wt = closedTrades.filter(t => { const d = t.exitDate||t.date; return d >= ws && d < we; });
          const pnl = wt.reduce((a,t) => a + getNetPnl(t), 0);
          weeks.push({ label: w === 0 ? 'This wk' : w === 1 ? 'Last wk' : `${w}w ago`, pnl, trades: wt.length });
        }
        weeks.reverse();
        const maxAbs = Math.max(1, ...weeks.map(w => Math.abs(w.pnl)));

        return (
          <>
            <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16, marginBottom: 10 }}>
              <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1.5, marginBottom: 12 }}>R-MULTIPLE DISTRIBUTION</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {buckets.map(b => (
                  <div key={b.label} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 10, color: C.textD, width: 64, fontFamily: F_MONO, textAlign: 'right' }}>{b.label}</span>
                    <div style={{ flex: 1, height: 16, background: C.surface2, borderRadius: 3, overflow: 'hidden' }}>
                      <div style={{ width: `${b.count/maxCount*100}%`, height: '100%', background: b.color, transition: 'width 0.4s', minWidth: b.count > 0 ? 3 : 0 }} />
                    </div>
                    <span style={{ fontSize: 11, color: C.text, fontFamily: F_MONO, width: 24, textAlign: 'right' }}>{b.count}</span>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16, marginBottom: 10 }}>
              <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1.5, marginBottom: 12 }}>WEEK OVER WEEK (last 4)</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {weeks.map(w => (
                  <div key={w.label} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ fontSize: 11, color: C.textD, width: 56 }}>{w.label}</span>
                    <div style={{ flex: 1, height: 18, background: C.surface2, borderRadius: 3, position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <div style={{ width: `${Math.abs(w.pnl)/maxAbs*100}%`, height: '100%', background: w.pnl >= 0 ? C.green : C.red, borderRadius: 3, transition: 'width 0.4s' }} />
                    </div>
                    <span style={{ fontSize: 11, fontFamily: F_MONO, fontWeight: 700, color: w.pnl >= 0 ? C.green : C.red, width: 70, textAlign: 'right' }}>{w.pnl >= 0 ? '+' : ''}{dAmt(Math.abs(w.pnl), '₹', hideCapital)}</span>
                  </div>
                ))}
              </div>
            </div>
          </>
        );
      })()}

      {filtered.length === 0 && (
        <div style={{ textAlign: 'center', color: C.textD, fontSize: 13, padding: 40 }}>
          No closed trades for this period.<br/>
          <button onClick={() => setPage('import')} style={{ marginTop: 12, background: C.accent, color: C.bg, border: 'none', borderRadius: 6, padding: '8px 16px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Import from Kite →</button>
        </div>
      )}
    </div>
  );
}


const PARTIAL_REASONS = ["Hit partial target", "Protecting profit", "Reducing size before news", "Trailing stop hit", "Uncertain — just reducing"];

const JOURNAL_QUESTIONS = [
  { key: "whyEntered", label: "Why did you enter?", placeholder: "Setup, trigger, bias…" },
  { key: "whatWentWrong", label: "What went wrong / right?", placeholder: "Execution, timing, size…" },
  { key: "whatLearned", label: "Key lesson", placeholder: "What would you do differently?" },
];

function Journal({ trades, saveTrades, settings, hideCapital, isMobile, account = "All" }) {
  const [search, setSearch] = useState("");
  const [filterSetup, setFilterSetup] = useState("All");
  const [filterResult, setFilterResult] = useState("All");
  const [filterFlag, setFilterFlag] = useState("All");
  const [reviewOnly, setReviewOnly] = useState(false);
  const [overRiskOnly, setOverRiskOnly] = useState(false);
  const [expanded, setExpanded] = useState(null);

  const update = (id, fields) => saveTrades(trades.map(t => t.id === id ? { ...t, ...fields } : t));
  // Active flags = detected flags the user has NOT dismissed as false positives
  const activeFlags = (t) => activeFlagsOf(t);
  const toggleDismiss = (t, f) => {
    const dis = t.dismissedFlags || [];
    update(t.id, { dismissedFlags: dis.includes(f) ? dis.filter(x => x !== f) : [...dis, f] });
  };

  const closedTrades = trades.filter(t => t.status === "Closed" && !t.isPaper && (account === "All" || platformOf(t) === account));

  // Risk taken on a trade as % of total capital (entry-SL distance × qty × mult)
  const totalCap = personalCapital(settings);
  const defRisk = settings.defaultRiskPct ?? 1;
  const maxRisk = settings.maxRiskPct ?? 2.5;
  const tradeRiskPct = (t) => riskPctOf(t, settings); // vs the trade's own account capital
  const overDefault = (t) => { const r = tradeRiskPct(t); return r != null && r > defRisk + 0.05; };
  const overMax = (t) => { const r = tradeRiskPct(t); return r != null && r > maxRisk; };

  const list = closedTrades.filter(t => {
    if (search && !(t.stockName||t.market||"").toLowerCase().includes(search.toLowerCase())) return false;
    if (filterSetup !== "All" && t.setupTag !== filterSetup) return false;
    if (filterResult === "Win" && (t.pnl||0) <= 0) return false;
    if (filterResult === "Loss" && (t.pnl||0) >= 0) return false;
    if (filterFlag !== "All" && !activeFlags(t).includes(filterFlag)) return false;
    if (reviewOnly && t.grade) return false;
    if (overRiskOnly && !overDefault(t)) return false;
    return true;
  }).sort((a,b) => ((b.exitDate||b.date)||"").localeCompare((a.exitDate||a.date)||""));

  const needsReviewCount = closedTrades.filter(t => !t.grade).length;
  const overRiskUnjustified = closedTrades.filter(t => overDefault(t) && t.grade !== "A").length;

  // All unique flags for filter
  const allFlags = [...new Set(closedTrades.flatMap(t => activeFlags(t)))];

  // Top mistakes
  const mistakeCounts = {};
  closedTrades.filter(t => t.mistakeTag).forEach(t => {
    const tag = t.mistakeTag;
    if (tag) mistakeCounts[tag] = (mistakeCounts[tag]||0)+1;
  });
  const topMistakes = Object.entries(mistakeCounts).sort((a,b)=>b[1]-a[1]).slice(0,3);

  const getNet = t => netInr(t);
  const gradeColors = { A: C.green, B: C.amber, C: C.red };
  const sel = { background: C.surface, color: C.text, border: `1px solid ${C.border}`, borderRadius: 5, padding: "6px 10px", fontSize: 12, fontFamily: F_UI };

  return (
    <div style={{ maxWidth: 720 }}>
      {/* Top mistakes */}
      {topMistakes.length > 0 && (
        <div style={{ background: C.red+"10", border: `1px solid ${C.red}30`, borderRadius: 8, padding: "10px 14px", marginBottom: 12, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: 10, color: C.red, fontWeight: 700, letterSpacing: 1 }}>TOP MISTAKES</span>
          {topMistakes.map(([tag, count]) => (
            <span key={tag} style={{ fontSize: 11, background: C.red+"20", color: C.red, borderRadius: 4, padding: "2px 8px" }}>{tag} ×{count}</span>
          ))}
        </div>
      )}

      {/* Filters */}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search symbol…" style={{ ...sel, flex: 1, minWidth: 120 }} />
        <select value={filterSetup} onChange={e => setFilterSetup(e.target.value)} style={sel}>
          <option value="All">All setups</option>
          {SETUP_TAGS.map(s => <option key={s}>{s}</option>)}
        </select>
        <select value={filterResult} onChange={e => setFilterResult(e.target.value)} style={sel}>
          <option value="All">All results</option>
          <option value="Win">Wins</option>
          <option value="Loss">Losses</option>
        </select>
        {allFlags.length > 0 && (
          <select value={filterFlag} onChange={e => setFilterFlag(e.target.value)} style={sel}>
            <option value="All">All flags</option>
            {allFlags.map(f => <option key={f} value={f}>{f}</option>)}
          </select>
        )}
        <button onClick={() => setReviewOnly(!reviewOnly)} style={{ ...sel, cursor: "pointer", background: reviewOnly ? C.accent : C.surface, color: reviewOnly ? C.bg : (needsReviewCount > 0 ? C.accent : C.textD), border: `1px solid ${reviewOnly || needsReviewCount > 0 ? C.accent : C.border}`, fontWeight: 600 }}>
          Needs review{needsReviewCount > 0 ? ` (${needsReviewCount})` : ""}
        </button>
        <button onClick={() => setOverRiskOnly(!overRiskOnly)} style={{ ...sel, cursor: "pointer", background: overRiskOnly ? C.amber : C.surface, color: overRiskOnly ? C.bg : (overRiskUnjustified > 0 ? C.amber : C.textD), border: `1px solid ${overRiskOnly || overRiskUnjustified > 0 ? C.amber : C.border}`, fontWeight: 600 }}>
          Over risk{overRiskUnjustified > 0 ? ` (${overRiskUnjustified})` : ""}
        </button>
        <span style={{ fontSize: 11, color: C.textD, alignSelf: "center" }}>{list.length} trades</span>
      </div>

      {list.length === 0 ? (
        <div style={{ textAlign: "center", color: C.textD, padding: 40, fontSize: 13 }}>No trades match — import from Kite CSV to populate journal</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {list.map(t => {
            const net = getNet(t);
            const isOpen = expanded === t.id;
            const daysHeld = t.exitDate && t.date ? Math.round((new Date(t.exitDate)-new Date(t.date))/864e5) : null;
            const achievedR = t.entry && t.exitPrice && t.stopLoss && +t.stopLoss > 0 ? (() => {
              const sd = Math.abs(+t.entry - +t.stopLoss);
              return sd > 0 ? ((t.direction==="Long" ? +t.exitPrice-+t.entry : +t.entry-+t.exitPrice)/sd).toFixed(1) : null;
            })() : null;

            return (
              <div key={t.id} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
                {/* Header */}
                <div onClick={() => setExpanded(isOpen ? null : t.id)} style={{ padding: "14px 16px", cursor: "pointer" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <span style={{ fontSize: 14, fontWeight: 700 }}>{t.stockName||t.market}</span>
                        <span style={{ fontSize: 10, color: t.direction==="Long" ? C.green : C.red, fontWeight: 700 }}>{t.direction}</span>
                        {t.setupTag && <span style={{ fontSize: 9, background: C.accent+"20", color: C.accent, borderRadius: 3, padding: "1px 6px" }}>{t.setupTag}</span>}
                        {t.grade && <span style={{ fontSize: 9, background: gradeColors[t.grade]+"20", color: gradeColors[t.grade], borderRadius: 3, padding: "1px 6px", fontWeight: 700 }}>Grade {t.grade}</span>}
                        {activeFlags(t).map(f => <span key={f} style={{ fontSize: 8, background: C.red+"20", color: C.red, borderRadius: 3, padding: "1px 5px" }}>{f.split('(')[0].trim()}</span>)}
                        {((t.entryLegs||[]).length > 1 || (t.exitLegs||[]).length > 1) && <span style={{ fontSize: 8, background: C.accent+"20", color: C.accent, borderRadius: 3, padding: "1px 5px", fontWeight: 700 }}>⛰ scaled</span>}
                        {overMax(t) ? <span style={{ fontSize: 8, background: C.red+"30", color: C.red, borderRadius: 3, padding: "1px 5px", fontWeight: 700 }}>OVER MAX {tradeRiskPct(t)?.toFixed(1)}%</span>
                          : overDefault(t) ? <span style={{ fontSize: 8, background: C.amber+"25", color: C.amber, borderRadius: 3, padding: "1px 5px", fontWeight: 700 }}>{tradeRiskPct(t)?.toFixed(1)}% risk{t.grade === "A" ? " ✓" : ""}</span> : null}
                      </div>
                      <div style={{ fontSize: 10, color: C.textD, marginTop: 4, display: "flex", gap: 10, flexWrap: "wrap" }}>
                        <span>{t.date}{t.exitDate && t.exitDate !== t.date ? ` → ${t.exitDate}` : ""}</span>
                        {daysHeld !== null && <span>{daysHeld}d held</span>}
                        <span>{platformOf(t)}</span>
                      </div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: 15, fontWeight: 700, fontFamily: F_MONO, color: net >= 0 ? C.green : C.red }}>{net >= 0 ? "+" : ""}₹{Math.round(net).toLocaleString("en-IN")}</div>
                      <div style={{ fontSize: 10, color: C.textD, marginTop: 2 }}>
                        {achievedR !== null && <span style={{ color: +achievedR >= 3 ? C.green : +achievedR >= 0 ? C.amber : C.red }}>Got {achievedR}R</span>}
                      </div>
                      {/* Quick-grade — no need to expand */}
                      <div onClick={e => e.stopPropagation()} style={{ display: "flex", gap: 4, justifyContent: "flex-end", marginTop: 6 }}>
                        {["A","B","C"].map(g => (
                          <button key={g} onClick={() => update(t.id, { grade: t.grade === g ? null : g })} style={{ width: 24, height: 24, borderRadius: 4, cursor: "pointer", fontSize: 11, fontWeight: 700, background: t.grade === g ? gradeColors[g]+"25" : C.surface2, border: `1px solid ${t.grade === g ? gradeColors[g] : C.border}`, color: t.grade === g ? gradeColors[g] : C.textD }}>{g}</button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Expanded */}
                {isOpen && (
                  <div style={{ padding: "0 16px 16px", borderTop: `1px solid ${C.border}` }}>
                    {/* Setup + Grade + Mistake */}
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 14 }}>
                      <div>
                        <div style={{ fontSize: 9, color: C.textD, marginBottom: 4 }}>SETUP</div>
                        <select value={t.setupTag||""} onChange={e => update(t.id, { setupTag: e.target.value })} style={{ ...sel, width: "100%", fontSize: 11, color: t.setupTag ? C.text : C.amber }}>
                          <option value="">Pick setup</option>
                          {SETUP_TAGS.map(s => <option key={s}>{s}</option>)}
                        </select>
                      </div>
                      <div>
                        <div style={{ fontSize: 9, color: C.textD, marginBottom: 4 }}>GRADE</div>
                        <div style={{ display: "flex", gap: 4 }}>
                          {["A","B","C"].map(g => (
                            <button key={g} onClick={() => update(t.id, { grade: t.grade===g ? null : g })} style={{ flex: 1, padding: "6px 0", background: t.grade===g ? gradeColors[g]+"20" : C.surface2, border: `1px solid ${t.grade===g ? gradeColors[g] : C.border}`, borderRadius: 4, color: t.grade===g ? gradeColors[g] : C.textD, fontSize: 12, fontWeight: 700, cursor: "pointer" }}>{g}</button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: 9, color: C.textD, marginBottom: 4 }}>MISTAKE</div>
                        <select value={t.mistakeTag||""} onChange={e => update(t.id, { mistakeTag: e.target.value })} style={{ ...sel, width: "100%", fontSize: 11 }}>
                          <option value="">None</option>
                          {MISTAKE_TAGS.map(tag => <option key={tag} value={tag}>{tag}</option>)}
                        </select>
                      </div>
                    </div>

                    {/* Emotional state — one tap, correlates with R */}
                    <div style={{ marginBottom: 14 }}>
                      <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1, marginBottom: 6 }}>HOW I FELT</div>
                      <div style={{ display: "flex", gap: 5 }}>
                        {[["Calm", C.green], ["Hesitant", C.amber], ["Tilt", C.red], ["Fear-exit", C.accent]].map(([mood, col]) => (
                          <button key={mood} onClick={() => update(t.id, { mood: t.mood === mood ? null : mood })} style={{ flex: 1, padding: "7px 0", fontSize: 11, borderRadius: 4, cursor: "pointer", background: t.mood === mood ? col+"20" : C.surface2, border: `1px solid ${t.mood === mood ? col : C.border}`, color: t.mood === mood ? col : C.textD, fontWeight: 600 }}>{mood}</button>
                        ))}
                      </div>
                    </div>

                    {/* Review questions */}
                    <div style={{ display: "grid", gap: 10, marginBottom: 14 }}>
                      {REVIEW_FIELDS.map(rf => (
                        <div key={rf.key}>
                          <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1, marginBottom: 5 }}>{rf.label}</div>
                          <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                            {rf.options.map(([opt, colKey]) => {
                              const col = C[colKey] || C.accent, on = t[rf.key] === opt;
                              return <button key={opt} onClick={() => update(t.id, { [rf.key]: on ? null : opt })} style={{ flex: "1 1 auto", padding: "7px 10px", fontSize: 11, borderRadius: 4, cursor: "pointer", background: on ? col + "20" : C.surface2, border: `1px solid ${on ? col : C.border}`, color: on ? col : C.textD, fontWeight: 600 }}>{opt}</button>;
                            })}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Fast inputs: stop & target */}
                    <div style={{ marginBottom: 14 }}>
                      {/* Editable stop & target — fast entry to unlock R metrics */}
                      {(() => {
                        const entry = +t.entry || 0;
                        const isLong = (t.direction||"Long") === "Long";
                        const presets = (settings.stopPresets && settings.stopPresets.length ? settings.stopPresets : [0.25, 0.5, 1]);
                        const setStopPct = (pct) => {
                          if (!entry) return;
                          const sl = isLong ? entry * (1 - pct/100) : entry * (1 + pct/100);
                          update(t.id, { stopLoss: String(Math.round(sl * 100) / 100) });
                        };
                        // live R that current stop implies
                        let impliedR = null;
                        if (entry && t.stopLoss && t.exitPrice) {
                          const sd = Math.abs(entry - +t.stopLoss);
                          if (sd > 0) impliedR = ((isLong ? +t.exitPrice - entry : entry - +t.exitPrice) / sd);
                        }
                        const curPct = entry && t.stopLoss ? (Math.abs(entry - +t.stopLoss) / entry * 100) : null;
                        return (
                          <div style={{ marginBottom: 6 }}>
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 6 }}>
                              <div style={{ background: C.surface2, borderRadius: 5, padding: "6px 10px", border: `1px solid ${t.stopLoss ? C.border : C.amber+"40"}` }}>
                                <div style={{ fontSize: 8, color: t.stopLoss ? C.textD : C.amber }}>STOP LOSS {t.stopLoss ? (curPct != null ? `· ${curPct.toFixed(2)}%` : "") : "· tap % or type"}</div>
                                <input type="number" value={t.stopLoss||""} onChange={e => update(t.id, { stopLoss: e.target.value })} placeholder="your stop" style={{ width: "100%", background: "transparent", border: "none", color: C.text, fontSize: 13, fontFamily: F_MONO, fontWeight: 600, outline: "none", marginTop: 2 }} />
                              </div>
                              <div style={{ background: C.surface2, borderRadius: 5, padding: "6px 10px" }}>
                                <div style={{ fontSize: 8, color: C.textD }}>TARGET {impliedR != null ? `· got ${impliedR.toFixed(1)}R` : ""}</div>
                                <input type="number" value={t.target||""} onChange={e => update(t.id, { target: e.target.value })} placeholder="planned target" style={{ width: "100%", background: "transparent", border: "none", color: C.text, fontSize: 13, fontFamily: F_MONO, fontWeight: 600, outline: "none", marginTop: 2 }} />
                              </div>
                            </div>
                            {/* Fast stop % presets */}
                            <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
                              <span style={{ fontSize: 8, color: C.textD, letterSpacing: 0.5 }}>QUICK STOP:</span>
                              {presets.map(p => {
                                const sl = entry ? (isLong ? entry*(1-p/100) : entry*(1+p/100)) : 0;
                                const active = t.stopLoss && Math.abs(+t.stopLoss - sl) < 0.01;
                                return (
                                  <button key={p} onClick={() => setStopPct(p)} disabled={!entry} style={{ flex: 1, padding: "5px 0", fontSize: 11, borderRadius: 4, cursor: entry ? "pointer" : "not-allowed", background: active ? C.accent+"25" : C.surface2, border: `1px solid ${active ? C.accent : C.border}`, color: active ? C.accent : C.textM, fontFamily: F_MONO, fontWeight: 600 }}>{p}%</button>
                                );
                              })}
                              {t.stopLoss && <button onClick={() => update(t.id, { stopLoss: "" })} style={{ padding: "5px 10px", fontSize: 10, borderRadius: 4, cursor: "pointer", background: "transparent", border: `1px solid ${C.border}`, color: C.textD }}>clear</button>}
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Tilt re-entry confirm — only when flagged */}
                    {(t.behaviourFlags||[]).some(f => f.startsWith("Tilt re-entry")) && (
                      <div style={{ background: (t.reentryVerdict==="genuine"?C.green:C.red)+"10", border: `1px solid ${(t.reentryVerdict==="genuine"?C.green:C.red)}30`, borderRadius: 6, padding: "10px 12px", marginBottom: 14 }}>
                        <div style={{ fontSize: 11, color: t.reentryVerdict==="genuine"?C.green:C.red, fontWeight: 700, marginBottom: 6 }}>⚠ Flagged as possible tilt re-entry</div>
                        <div style={{ fontSize: 11, color: C.textM, marginBottom: 8, lineHeight: 1.5 }}>3rd+ entry on this instrument, soon after a stop. Was it a genuine fresh setup or tilt?</div>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button onClick={() => update(t.id, { reentryVerdict: "genuine" })} style={{ flex: 1, padding: "7px 0", fontSize: 11, borderRadius: 4, cursor: "pointer", background: t.reentryVerdict==="genuine"?C.green+"20":C.surface2, border: `1px solid ${t.reentryVerdict==="genuine"?C.green:C.border}`, color: t.reentryVerdict==="genuine"?C.green:C.textM, fontWeight: 600 }}>Genuine setup</button>
                          <button onClick={() => update(t.id, { reentryVerdict: "tilt" })} style={{ flex: 1, padding: "7px 0", fontSize: 11, borderRadius: 4, cursor: "pointer", background: t.reentryVerdict==="tilt"?C.red+"20":C.surface2, border: `1px solid ${t.reentryVerdict==="tilt"?C.red:C.border}`, color: t.reentryVerdict==="tilt"?C.red:C.textM, fontWeight: 600 }}>It was tilt</button>
                        </div>
                      </div>
                    )}

                    {/* Over-risk justification prompt */}
                    {overDefault(t) && (
                      <div style={{ background: (overMax(t) ? C.red : C.amber)+"12", border: `1px solid ${(overMax(t) ? C.red : C.amber)}30`, borderRadius: 6, padding: "10px 12px", marginBottom: 14 }}>
                        <div style={{ fontSize: 11, color: overMax(t) ? C.red : C.amber, fontWeight: 700 }}>
                          {overMax(t) ? `⛔ Risked ${tradeRiskPct(t)?.toFixed(1)}% — over max ${maxRisk}%` : `⚠ Risked ${tradeRiskPct(t)?.toFixed(1)}% — over default ${defRisk}%`}
                        </div>
                        <div style={{ fontSize: 11, color: C.textM, marginTop: 4, lineHeight: 1.5 }}>
                          {t.grade === "A" ? "Graded A — justified as a premium setup." : "Was this an A+ setup that justified extra size? If yes, grade it A. If not, this is a discipline leak."}
                        </div>
                      </div>
                    )}

                    {/* Behaviour flags detail — with dismiss for false positives */}
                    {(t.behaviourFlags||[]).length > 0 && (
                      <div style={{ background: C.red+"10", border: `1px solid ${C.red}25`, borderRadius: 6, padding: "10px 12px", marginBottom: 14 }}>
                        <div style={{ fontSize: 9, color: C.red, letterSpacing: 1, marginBottom: 8 }}>BEHAVIOUR FLAGS</div>
                        {(t.behaviourFlags||[]).map(f => {
                          const dismissed = (t.dismissedFlags||[]).includes(f);
                          return (
                            <div key={f} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 4 }}>
                              <span style={{ fontSize: 11, color: dismissed ? C.textD : C.red, textDecoration: dismissed ? "line-through" : "none" }}>• {f}</span>
                              <button onClick={() => toggleDismiss(t, f)} style={{ fontSize: 9, padding: "2px 8px", borderRadius: 4, cursor: "pointer", background: dismissed ? C.surface2 : "transparent", border: `1px solid ${dismissed ? C.border : C.red+"40"}`, color: dismissed ? C.textM : C.red }}>
                                {dismissed ? "↺ restore" : "✕ not a mistake"}
                              </button>
                            </div>
                          );
                        })}
                        {(t.dismissedFlags||[]).length > 0 && <div style={{ fontSize: 9, color: C.textD, marginTop: 8 }}>Dismissed flags don't count against your adherence score.</div>}
                      </div>
                    )}

                    {/* Scaled position review — entry + exit ladders */}
                    {((t.entryLegs||[]).length > 1 || (t.exitLegs||[]).length > 1) && (() => {
                      const isLong = (t.direction||"Long") === "Long";
                      const eLegs = t.entryLegs || [];
                      const xLegs = t.exitLegs || [];
                      const sFlags = scalingFlagsOf(t);
                      const addedInLoss = sFlags.includes("Added in loss");
                      const sizeBad = sFlags.includes("Size not decreasing");
                      const notTrailed = sFlags.includes("Stop not trailed after add");
                      const scaledIn = eLegs.length > 1;
                      const trailed = t.pyramidTrailed;
                      const allGood = sFlags.filter(f => !(t.dismissedFlags||[]).includes(f)).length === 0;
                      const Rule = ({ ok, label }) => (
                        <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: ok ? C.green : C.red }}>
                          <span>{ok ? "✓" : "✗"}</span><span>{label}</span>
                        </div>
                      );
                      const fmtP = p => (+p).toLocaleString("en-IN");
                      return (
                        <div style={{ background: C.accent+"08", border: `1px solid ${allGood ? C.green : C.accent}30`, borderRadius: 6, padding: "12px 14px", marginBottom: 14 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                            <div style={{ fontSize: 9, color: C.accent, letterSpacing: 1.5, fontWeight: 700 }}>SCALED POSITION · {eLegs.length} in / {xLegs.length} out</div>
                            <div style={{ fontSize: 10, fontWeight: 700, color: allGood ? C.green : C.amber }}>{allGood ? "DISCIPLINED" : "REVIEW"}</div>
                          </div>
                          {/* Entry ladder */}
                          <div style={{ marginBottom: 8 }}>
                            <div style={{ fontSize: 8, color: C.textD, letterSpacing: 1, marginBottom: 3 }}>ENTRIES ({isLong ? "long" : "short"})</div>
                            {eLegs.map((l, i) => {
                              const smaller = i===0 || l.qty < eLegs[i-1].qty;
                              const better = i===0 || (isLong ? l.price > eLegs[i-1].price : l.price < eLegs[i-1].price);
                              return (
                                <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 11, fontFamily: F_MONO, color: C.text, padding: "2px 0" }}>
                                  <span style={{ color: C.textD, width: 50 }}>{i===0 ? "Base" : `Add ${i}`}</span>
                                  <span>{l.qty} @ {fmtP(l.price)}</span>
                                  <span style={{ color: i>0 && !smaller ? C.red : C.textD, fontSize: 9 }}>{i>0 ? (smaller ? "smaller ✓" : "bigger ✗") : ""}</span>
                                  <span style={{ color: i>0 && !better ? C.red : C.green, fontSize: 9 }}>{i>0 ? (better ? "in profit" : "in loss") : ""}</span>
                                </div>
                              );
                            })}
                          </div>
                          {/* Exit ladder */}
                          {xLegs.length > 0 && (
                            <div style={{ marginBottom: 8 }}>
                              <div style={{ fontSize: 8, color: C.textD, letterSpacing: 1, marginBottom: 3 }}>EXITS {xLegs.length > 1 ? "(scaled out)" : ""}</div>
                              {xLegs.map((l, i) => (
                                <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 11, fontFamily: F_MONO, color: C.text, padding: "2px 0" }}>
                                  <span style={{ color: C.textD, width: 50 }}>{xLegs.length===1 ? "Exit" : i===xLegs.length-1 ? "Final" : `Partial ${i+1}`}</span>
                                  <span>{l.qty} @ {fmtP(l.price)}</span>
                                  <span style={{ fontSize: 9, color: C.textD }}>{l.date}</span>
                                </div>
                              ))}
                            </div>
                          )}
                          {/* Rule checks */}
                          <div style={{ display: "flex", flexDirection: "column", gap: 4, paddingTop: 8, borderTop: `1px solid ${C.border}` }}>
                            {scaledIn && <Rule ok={!addedInLoss} label="All adds in profit (never averaged down)" />}
                            {scaledIn && <Rule ok={!sizeBad} label="Each add smaller than the last (pyramid)" />}
                            {scaledIn && (
                              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                                <Rule ok={!!trailed} label="Trailed stop after adding" />
                                <button onClick={() => update(t.id, { pyramidTrailed: !trailed })} style={{ fontSize: 9, padding: "3px 10px", borderRadius: 4, cursor: "pointer", background: trailed ? C.green+"20" : "transparent", border: `1px solid ${trailed ? C.green : C.border}`, color: trailed ? C.green : C.textM }}>
                                  {trailed ? "✓ Yes" : "Mark trailed"}
                                </button>
                              </div>
                            )}
                            {xLegs.length > 1 && <Rule ok={true} label={`Took ${xLegs.length-1} partial${xLegs.length>2?"s":""} — scaled out`} />}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Trade details */}
                    <div style={{ marginTop: 14, marginBottom: 14 }}>
                      <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1, marginBottom: 8, opacity: 0.7 }}>TRADE DETAILS · reference</div>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 6 }}>
                        {[
                          { label: "ENTRY DATE", val: t.date||"—" },
                          { label: "ENTRY", val: t.entry||"—" },
                          { label: "EXIT", val: t.exitPrice||"—" },
                          { label: "EXIT DATE", val: t.exitDate||"—" },
                          { label: "QTY", val: t.qty||"—" },
                          { label: "GROSS P&L", val: `${curOf(t)}${Math.round(t.pnl||0).toLocaleString("en-IN")}` },
                          { label: "NET P&L", val: `₹${Math.round(net).toLocaleString("en-IN")}`, color: net >= 0 ? C.green : C.red },
                        ].map(s => (
                          <div key={s.label} style={{ background: C.surface2, borderRadius: 5, padding: "8px 10px" }}>
                            <div style={{ fontSize: 8, color: C.textD }}>{s.label}</div>
                            <div style={{ fontSize: 12, fontWeight: 600, fontFamily: F_MONO, color: s.color||C.text, marginTop: 2 }}>{s.val}</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Journal notes */}
                    {JOURNAL_QUESTIONS.map(q => (
                      <div key={q.key} style={{ marginBottom: 10 }}>
                        <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1, marginBottom: 4 }}>{q.label.toUpperCase()}</div>
                        <textarea value={t[q.key]||""} onChange={e => update(t.id, { [q.key]: e.target.value })} rows={2} placeholder={q.placeholder} style={{ width: "100%", background: C.surface2, border: `1px solid ${C.border}`, borderRadius: 5, padding: "8px 10px", color: C.text, fontSize: 12, fontFamily: F_UI, resize: "vertical", boxSizing: "border-box" }} />
                      </div>
                    ))}

                    {/* Delete this trade */}
                    <div style={{ marginTop: 6, paddingTop: 12, borderTop: `1px solid ${C.border}`, display: "flex", justifyContent: "flex-end" }}>
                      <button onClick={() => { if (window.confirm(`Delete this ${t.stockName||t.market} trade? This cannot be undone.`)) { saveTrades(trades.filter(x => x.id !== t.id)); setExpanded(null); } }} style={{ fontSize: 11, padding: "7px 16px", borderRadius: 5, cursor: "pointer", background: C.red+"12", border: `1px solid ${C.red}30`, color: C.red, fontWeight: 600 }}>
                        🗑 Delete trade
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}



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
const kiteLotSize = (s) => {
  const base = s.replace(/\d{2}[A-Z]{3}.+$/, '').toUpperCase();
  return ({ NIFTY: 25, BANKNIFTY: 15, FINNIFTY: 40, MIDCPNIFTY: 75, SENSEX: 10 })[base] || 1;
};
const fillKey = (src, exchange, tradeId) => `${src}:${(exchange || '').toUpperCase()}:${tradeId}`;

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
    out.push({ key: fillKey('kite', r.exchange, tid), source: 'kite', sym, side, qty, price, date, time, ts: dt || date, orderId: r.order_id || tid, exchange: r.exchange || '', segment: r.segment || '' });
  });
  return out;
};

// Rebuild positions from fills: collapse each order into one leg, then walk legs FIFO per symbol.
const buildKitePositions = (fills) => {
  const legsBySym = {};
  const orders = {};
  fills.forEach(f => {
    const k = `${f.sym}|${f.orderId}|${f.side}`;
    const o = orders[k] = orders[k] || { sym: f.sym, side: f.side, qty: 0, val: 0, date: f.date, time: f.time, ts: f.ts, keys: [], segment: f.segment };
    o.qty += f.qty; o.val += f.qty * f.price; o.keys.push(f.key);
    if ((f.ts || '') < (o.ts || '')) { o.ts = f.ts; o.date = f.date; o.time = f.time; }
  });
  Object.values(orders).forEach(o => { (legsBySym[o.sym] = legsBySym[o.sym] || []).push({ ...o, price: o.val / o.qty }); });

  const positions = [];
  Object.entries(legsBySym).forEach(([sym, legs]) => {
    legs.sort((a, b) => (a.ts || a.date).localeCompare(b.ts || b.date));
    const lot = kiteIsOpt(sym) ? kiteLotSize(sym) : 1;
    let pos = null;
    const emit = () => {
      if (!pos || !pos.entry.length) { pos = null; return; }
      const eQty = pos.entry.reduce((s, l) => s + l.qty, 0), xQty = pos.exit.reduce((s, l) => s + l.qty, 0);
      const avgE = pos.entry.reduce((s, l) => s + l.qty * l.price, 0) / eQty;
      const avgX = xQty ? pos.exit.reduce((s, l) => s + l.qty * l.price, 0) / xQty : 0;
      const closedQty = Math.min(eQty, xQty);
      const perUnit = pos.dir === 'Long' ? avgX - avgE : avgE - avgX;
      const isOpen = pos.openQty > 1e-7;
      const keys = [...pos.entry, ...pos.exit].flatMap(l => l.keys);
      const r2 = n => Math.round(n * 100) / 100;
      positions.push({
        id: 'kite_' + keys[0].replace(/[^A-Za-z0-9]/g, '_'),
        tradeId: keys[0], fillKeys: keys,
        date: pos.entry[0].date, entryTime: pos.entry[0].time,
        exitDate: pos.exit.length ? pos.exit[pos.exit.length - 1].date : '',
        market: sym, stockName: sym, segment: kiteIsOpt(sym) ? 'FO' : (pos.entry[0].segment || 'COM'),
        direction: pos.dir, entry: String(r2(avgE)), exitPrice: avgX ? String(r2(avgX)) : '',
        qty: String(eQty), openQty: isOpen ? r2(pos.openQty) : 0, multiplier: lot,
        status: isOpen ? 'Open' : 'Closed',
        pnl: avgX ? r2(perUnit * closedQty * lot) : 0,
        isOption: kiteIsOpt(sym), source: 'kite_import', platform: 'Kite',
        entryLegs: pos.entry.map(l => ({ qty: l.qty, price: r2(l.price), date: l.date, time: l.time })),
        exitLegs: pos.exit.map(l => ({ qty: l.qty, price: r2(l.price), date: l.date, time: l.time })),
      });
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
const KITE_COMPUTED = ['tradeId', 'fillKeys', 'date', 'entryTime', 'exitDate', 'market', 'stockName', 'segment', 'direction', 'entry', 'exitPrice', 'qty', 'openQty', 'multiplier', 'status', 'pnl', 'isOption', 'source', 'platform', 'entryLegs', 'exitLegs'];
const mergeKitePositions = (trades, rebuilt) => {
  const others = trades.filter(t => t.source !== 'kite_import');
  const oldKite = trades.filter(t => t.source === 'kite_import' && t.fillKeys);
  const byKey = {};
  oldKite.forEach(t => t.fillKeys.forEach(k => { byKey[k] = t; }));
  const merged = rebuilt.map(p => {
    const prev = p.fillKeys.map(k => byKey[k]).find(Boolean);
    const base = prev ? Object.fromEntries(Object.entries(prev).filter(([k]) => !KITE_COMPUTED.includes(k))) : { stopLoss: '', target: '', setupTag: '', checklist: {}, mistakeTag: null };
    return { ...base, ...p, id: prev ? prev.id : p.id };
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

function Import({ trades, saveTrades, setPage, compact, settings = {}, fills = [], onImportFills, onClearKite, onClearAll }) {
  const [status, setStatus] = useState(null);
  const [pending, setPending] = useState(null); // { fills, newCount, preview }
  const legacyCount = trades.filter(t => t.source === 'kite_import' && !t.fillKeys).length;

  const handleFile = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = parseKiteCsvFills(ev.target.result);
        const have = new Set(fills.map(f => f.key));
        const fresh = parsed.filter(f => !have.has(f.key));
        const freshKeys = new Set(fresh.map(f => f.key));
        const all = [...fills.filter(f => f.source === 'kite'), ...fresh];
        const preview = buildKitePositions(all).filter(p => p.fillKeys.some(k => freshKeys.has(k)));
        setPending({ fills: parsed, newCount: fresh.length, preview });
        setStatus(parsed.length === 0 ? 'Error: no trades found in this file. Is it a Kite tradebook CSV?' : fresh.length ? `Found ${fresh.length} new fill${fresh.length !== 1 ? 's' : ''} (${parsed.length - fresh.length} already in the app)` : `All ${parsed.length} fills are already in the app — nothing new`);
      } catch (err) { setStatus('Error reading file: ' + err.message); }
      e.target.value = '';
    };
    reader.readAsText(file);
  };

  const doImport = () => {
    if (!pending || !onImportFills) return;
    const n = onImportFills(pending.fills);
    setStatus(`✓ Added ${n} new fill${n !== 1 ? 's' : ''}. Positions rebuilt.`);
    setPending(null);
  };

  return (
    <div style={{ maxWidth: compact ? "100%" : 720 }}>
      <div style={{ background: compact ? "transparent" : C.surface, border: compact ? "none" : `1px solid ${C.border}`, borderRadius: 8, padding: compact ? 0 : 20, marginBottom: 12 }}>
        {!compact && <div style={{ fontSize: 14, fontWeight: 700, color: C.text, marginBottom: 6 }}>Import from Zerodha Kite</div>}
        {(() => {
          const kf = fills.filter(f => f.source === "kite");
          if (kf.length === 0 && legacyCount === 0) return null;
          const latest = kf.map(f => f.date).sort().pop();
          return (
            <div style={{ fontSize: 11, color: C.textM, marginBottom: 12, padding: "8px 12px", background: C.surface2, borderRadius: 6, border: `1px solid ${C.border}` }}>
              {kf.length > 0 && <>Currently in app: <span style={{ color: C.text, fontWeight: 600 }}>{kf.length} Kite fill{kf.length !== 1 ? "s" : ""}</span>{latest ? ` · latest ${latest}` : ""}. Overlapping uploads are fine; fills already here are skipped.</>}
              {legacyCount > 0 && <div style={{ color: C.amber, marginTop: kf.length ? 6 : 0 }}>{legacyCount} Kite trade{legacyCount !== 1 ? "s" : ""} from the old importer will be replaced when you import. Their grades, stops and notes won't carry over.</div>}
            </div>
          );
        })()}
        <div style={{ fontSize: 12, color: C.textD, marginBottom: 16, lineHeight: 1.6 }}>
          1. Open Zerodha Console → Reports → Tradebook<br/>
          2. Select date range → Download CSV<br/>
          3. Upload the CSV file below
        </div>
        <label style={{ display: 'block', padding: '20px', border: `2px dashed ${C.border}`, borderRadius: 8, textAlign: 'center', cursor: 'pointer', background: C.surface2 }}>
          <div style={{ fontSize: 13, color: C.textD, marginBottom: 8 }}>📁 Tap to select Kite Tradebook CSV</div>
          <div style={{ fontSize: 10, color: C.textD }}>tradebook.csv</div>
          <input type="file" accept=".csv,.txt" onChange={handleFile} style={{ display: 'none' }} />
        </label>
        {status && (
          <div style={{ marginTop: 12, padding: '10px 14px', background: status.includes('✓') ? C.green+'15' : status.includes('Error') ? C.red+'15' : C.amber+'15', border: `1px solid ${status.includes('✓') ? C.green : status.includes('Error') ? C.red : C.amber}40`, borderRadius: 6, fontSize: 12, color: status.includes('✓') ? C.green : status.includes('Error') ? C.red : C.amber }}>
            {status}
          </div>
        )}
      </div>

      {pending && pending.newCount > 0 && (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16, marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 10 }}>
            <div style={{ fontSize: 12, color: C.textD }}>{pending.preview.length} position{pending.preview.length !== 1 ? 's' : ''} new or updated</div>
            <button onClick={doImport} style={{ background: C.green, color: '#fff', border: 'none', borderRadius: 6, padding: '10px 20px', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Import</button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 300, overflowY: 'auto' }}>
            {pending.preview.slice(0, 30).map((t, i) => (
              <div key={i} style={{ display: 'flex', gap: 10, padding: '8px 10px', background: C.surface2, borderRadius: 5, fontSize: 11, alignItems: 'center' }}>
                <span style={{ flex: 1, fontWeight: 600 }}>{t.stockName}</span>
                <span style={{ color: t.direction === 'Long' ? C.green : C.red }}>{t.direction}</span>
                <span style={{ color: C.textD }}>{t.date}</span>
                {t.status === 'Open'
                  ? <span style={{ fontSize: 10, color: C.accent, fontWeight: 700 }}>OPEN</span>
                  : <span style={{ fontFamily: F_MONO, color: (t.pnl||0) >= 0 ? C.green : C.red, fontWeight: 700 }}>{(t.pnl||0) >= 0 ? '+' : ''}₹{Math.round(t.pnl||0).toLocaleString('en-IN')}</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: C.text }}>Existing data</div>
          <button onClick={() => {
            saveTrades(reflagAll(trades, settings));
            setStatus("✓ Behaviour flags re-analysed");
          }} style={{ fontSize: 11, background: C.amber+"15", border: `1px solid ${C.amber}30`, color: C.amber, borderRadius: 5, padding: "5px 12px", cursor: "pointer" }}>Re-analyse flags</button>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div style={{ flex: 1, background: C.surface2, borderRadius: 6, padding: '10px 14px' }}>
            <div style={{ fontSize: 9, color: C.textD }}>TOTAL TRADES</div>
            <div style={{ fontSize: 20, fontFamily: F_MONO, fontWeight: 700, color: C.text }}>{trades.length}</div>
          </div>
          <div style={{ flex: 1, background: C.surface2, borderRadius: 6, padding: '10px 14px' }}>
            <div style={{ fontSize: 9, color: C.textD }}>FROM KITE</div>
            <div style={{ fontSize: 20, fontFamily: F_MONO, fontWeight: 700, color: C.accent }}>{trades.filter(t => t.source === 'kite_import').length}</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <div style={{ display: 'flex', gap: 8, flex: 1 }}>
            <button onClick={() => { if (window.confirm('Delete all Kite trades and fills? Manually added trades stay.')) { onClearKite && onClearKite(); setStatus('Kite trades cleared'); }}} style={{ flex: 1, padding: '10px 14px', background: C.red+'15', border: `1px solid ${C.red}30`, borderRadius: 6, color: C.red, fontSize: 11, cursor: 'pointer' }}>Clear imports</button>
            <button onClick={() => { if (window.confirm('Delete ALL trades? This wipes everything and cannot be undone.')) { onClearAll && onClearAll(); setStatus('All trades cleared'); }}} style={{ flex: 1, padding: '10px 14px', background: C.red+'25', border: `1px solid ${C.red}50`, borderRadius: 6, color: C.red, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>Clear ALL</button>
          </div>
        </div>
      </div>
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
const nowHHMM = () => { const d = new Date(); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };

function QuickAdd({ prefill, onSave, onClose, isMobile }) {
  const [f, setF] = useState(() => ({
    platform: "", instrument: "", market: "", multiplier: "", direction: "",
    entry: "", stopLoss: "", target: "", exitPrice: "", qty: "", pnl: "", pnlEdited: false,
    date: today(), exitDate: today(), ...(prefill || {}),
  }));
  const STEPS = ["account", "instrument", "direction", "prices", "size", "pnl"];
  const [step, setStep] = useState(prefill ? 3 : 0);
  const usd = PROP_PLATFORMS.includes(f.platform);
  const cur = usd ? "$" : "₹";
  const isOpen = !f.exitPrice;
  const mult = +f.multiplier || 1;
  const autoPnl = (f.entry && f.exitPrice && f.qty) ? ((f.direction === "Long" ? +f.exitPrice - +f.entry : +f.entry - +f.exitPrice) * +f.qty * mult) : null;
  const pnlVal = f.pnlEdited ? f.pnl : (autoPnl == null ? "" : String(Math.round(autoPnl * 100) / 100));
  const up = (patch) => setF(prev => ({ ...prev, ...patch }));

  const canNext = [
    !!f.platform,
    !!f.instrument && (!!f.multiplier || f.multiplier === 0),
    !!f.direction,
    !!f.entry && !!f.date && (isOpen || !!f.exitDate),
    +f.qty > 0,
    true,
  ][step];
  const lastStep = isOpen ? 4 : 5; // still-open trades skip the P&L screen
  const next = () => { if (!canNext) return; if (step >= lastStep) return save(); setStep(step + 1); };
  const back = () => step > 0 ? setStep(step - 1) : onClose();
  const save = () => {
    const pnlNum = isOpen ? 0 : (pnlVal === "" ? 0 : +pnlVal);
    onSave({
      id: "m_" + Date.now(), source: "manual", platform: f.platform,
      market: f.market || f.instrument, stockName: f.instrument, direction: f.direction,
      entry: f.entry, stopLoss: f.stopLoss || "", target: f.target || "", exitPrice: isOpen ? "" : f.exitPrice,
      qty: String(f.qty), multiplier: mult, pnl: pnlNum,
      status: isOpen ? "Open" : "Closed", date: f.date, exitDate: isOpen ? "" : f.exitDate, entryTime: f.entryTime || nowHHMM(),
      segment: usd ? "" : (f.market || "").startsWith("MCX") ? "COM" : f.market === "Stocks" ? "EQ_DELIVERY" : "FO",
      isOption: !!f.isOption, setupTag: "", checklist: {}, mistakeTag: null,
    });
  };

  const big = (active, col = C.accent) => ({ padding: "16px 12px", borderRadius: 10, cursor: "pointer", fontSize: 16, fontWeight: 700, fontFamily: F_UI, background: active ? col + "22" : C.surface2, color: active ? col : C.text, border: `1.5px solid ${active ? col : C.border}`, textAlign: "center" });
  const lbl = { fontSize: 12, color: C.textM, marginBottom: 6, display: "block" };
  const Q = ({ children }) => <div style={{ fontSize: 22, fontWeight: 700, marginBottom: 6, lineHeight: 1.25 }}>{children}</div>;
  const Hint = ({ children }) => <div style={{ fontSize: 12, color: C.textD, marginBottom: 18 }}>{children}</div>;
  const onKey = (e) => { if (e.key === "Enter") { e.preventDefault(); next(); } };

  return (
    <div style={{ position: "fixed", inset: 0, background: C.bg, zIndex: 200, display: "flex", flexDirection: "column", paddingTop: "env(safe-area-inset-top, 0px)", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
      {/* progress */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 18px" }}>
        <button onClick={onClose} aria-label="Close" style={{ background: "transparent", border: "none", color: C.textM, fontSize: 22, cursor: "pointer", padding: 4 }}>✕</button>
        <div style={{ flex: 1, height: 4, background: C.dim, borderRadius: 4, overflow: "hidden" }}>
          <div style={{ width: `${((step + 1) / (lastStep + 1)) * 100}%`, height: "100%", background: C.accent, transition: "width .25s" }} />
        </div>
        <div style={{ fontSize: 11, color: C.textD, fontFamily: F_MONO }}>{step + 1}/{lastStep + 1}</div>
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: "18px 20px", maxWidth: 560, width: "100%", margin: "0 auto", boxSizing: "border-box" }} onKeyDown={onKey}>
        {STEPS[step] === "account" && <>
          <Q>Which account?</Q><Hint>Kite and Offline are in ₹. Prop firms are in $.</Hint>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            {PLATFORMS.map(p => <button key={p} onClick={() => { up({ platform: p, ...(PROP_PLATFORMS.includes(p) !== usd || !f.platform ? { instrument: "", market: "", multiplier: "" } : {}) }); setStep(1); }} style={big(f.platform === p)}>{p}</button>)}
          </div>
        </>}

        {STEPS[step] === "instrument" && <>
          <Q>What did you trade?</Q><Hint>{f.platform}</Hint>
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "1fr 1fr 1fr", gap: 8 }}>
            {QA_INSTRUMENTS[usd ? "USD" : "INR"].map(it => (
              <button key={it.label} onClick={() => { up({ instrument: it.custom ? "" : it.label, market: it.market, multiplier: it.mult, customPick: !!it.custom }); if (!it.custom) setStep(2); }} style={{ ...big(f.market === it.market && (it.custom ? f.customPick : f.instrument === it.label)), fontSize: 14, padding: "14px 8px" }}>{it.label}</button>
            ))}
          </div>
          {f.customPick && (
            <div style={{ marginTop: 16, display: "grid", gap: 12 }}>
              <div><span style={lbl}>Name</span><Input value={f.instrument} onChange={e => up({ instrument: e.target.value })} placeholder={usd ? "e.g. GER40" : "e.g. RELIANCE"} /></div>
              <div><span style={lbl}>{cur} per 1 point per lot</span><Input type="number" value={f.multiplier} onChange={e => up({ multiplier: e.target.value })} placeholder="1" /></div>
            </div>
          )}
        </>}

        {STEPS[step] === "direction" && <>
          <Q>Long or short?</Q><Hint>{f.instrument} · {f.platform}</Hint>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <button onClick={() => { up({ direction: "Long" }); setStep(3); }} style={big(f.direction === "Long", C.green)}>Long</button>
            <button onClick={() => { up({ direction: "Short" }); setStep(3); }} style={big(f.direction === "Short", C.red)}>Short</button>
          </div>
        </>}

        {STEPS[step] === "prices" && <>
          <Q>Prices</Q><Hint>{f.direction} {f.instrument} · {f.platform}. Leave exit empty if the trade is still open.</Hint>
          <div style={{ display: "grid", gap: 14 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div><span style={lbl}>Entry</span><Input type="number" value={f.entry} onChange={e => up({ entry: e.target.value })} placeholder="0.00" /></div>
              <div><span style={lbl}>Entry date</span><Input type="date" value={f.date} onChange={e => up({ date: e.target.value })} /></div>
            </div>
            <div><span style={lbl}>Stop loss <span style={{ color: C.textD }}>· unlocks R, can add later</span></span><Input type="number" value={f.stopLoss} onChange={e => up({ stopLoss: e.target.value })} placeholder="0.00" /></div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div><span style={lbl}>Exit</span><Input type="number" value={f.exitPrice} onChange={e => up({ exitPrice: e.target.value, pnlEdited: false })} placeholder="still open" /></div>
              <div><span style={lbl}>Exit date</span><Input type="date" value={isOpen ? "" : f.exitDate} onChange={e => up({ exitDate: e.target.value })} /></div>
            </div>
          </div>
        </>}

        {STEPS[step] === "size" && <>
          <Q>How many lots?</Q><Hint>{f.instrument} moves {cur}{mult.toLocaleString("en-IN")} per point per lot. Change it below if your contract differs.</Hint>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div><span style={lbl}>Lots / quantity</span><Input type="number" value={f.qty} onChange={e => up({ qty: e.target.value, pnlEdited: false })} placeholder="0" /></div>
            <div><span style={lbl}>{cur} per point per lot</span><Input type="number" value={f.multiplier} onChange={e => up({ multiplier: e.target.value, pnlEdited: false })} /></div>
          </div>
          {isOpen && <div style={{ marginTop: 14, fontSize: 12, color: C.accent }}>Still open: it will appear in Open positions on the Dashboard, where you can close it later.</div>}
        </>}

        {STEPS[step] === "pnl" && <>
          <Q>Profit or loss</Q><Hint>Worked out from your prices, before charges. Edit it if your broker shows a different figure.</Hint>
          <span style={lbl}>P&L ({cur})</span>
          <Input type="number" value={pnlVal} onChange={e => up({ pnl: e.target.value, pnlEdited: true })} placeholder="0" style={{ fontSize: 26, padding: "16px 14px", color: (+pnlVal || 0) >= 0 ? C.green : C.red }} />
          {usd && pnlVal !== "" && <div style={{ fontSize: 12, color: C.textD, marginTop: 8 }}>= ₹{Math.round((+pnlVal || 0) * USD_INR).toLocaleString("en-IN")} at ₹{USD_INR}/$</div>}
        </>}
      </div>

      <div style={{ display: "flex", gap: 10, padding: "14px 20px 18px", maxWidth: 560, width: "100%", margin: "0 auto", boxSizing: "border-box" }}>
        <Btn variant="ghost" size="lg" onClick={back} style={{ flex: 1, padding: "14px 0", fontSize: 15 }}>{step === 0 ? "Cancel" : "Back"}</Btn>
        <Btn variant="primary" size="lg" onClick={next} disabled={!canNext} style={{ flex: 2, padding: "14px 0", fontSize: 15 }}>{step >= lastStep ? "Save trade" : "Next"}</Btn>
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
  const plus30 = () => { const d = new Date(); d.setDate(d.getDate() + 30); return d.toISOString().slice(0, 10); };
  const DEF = { mode: "long", type: "call", spot: "1000", k1: "1000", k2: "1050", lot: "1", lots: "1", expiry: plus30(), ivMode: "manual", iv: "20", prem: "25", target: "1010", stop: "970", expDays: "15", ivTarget: "15" };
  const [o, setO] = useState(() => { try { const s = JSON.parse(localStorage.getItem("nsf_optbs") || "null"); return s ? { ...DEF, ...s } : DEF; } catch (e) { return DEF; } });
  const [tab, setTab] = useState("decay");
  useEffect(() => { try { localStorage.setItem("nsf_optbs", JSON.stringify(o)); } catch (e) {} }, [o]);
  const set = (k) => (e) => setO({ ...o, [k]: e.target.value });

  const S = +o.spot || 0, K1 = +o.k1 || 0, K2 = +o.k2 || 0;
  const mult = (+o.lot || 1) * (+o.lots || 1);
  const isCall = o.type === "call", spread = o.mode === "spread";
  const T_days = (() => { const n = new Date(); n.setHours(0, 0, 0, 0); return Math.max(0, Math.round((new Date(o.expiry + "T00:00:00") - n) / 864e5)); })();
  const T = T_days / 365;
  const sigma = o.ivMode === "manual" ? (+o.iv || 20) / 100 : bsImpliedVol(+o.prem || 0, S, K1, T, isCall);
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

  const target = +o.target || S, stopPx = +o.stop || S;
  const expDays = +o.expDays || 0;
  const ivT = (+o.ivTarget || sigma * 100) / 100;
  const sigOnDay = (d) => sigma + (ivT - sigma) * (T_days > 0 ? d / T_days : 0); // IV drifts from entry IV to IV-at-target
  const pnlsAtTarget = [];
  for (let d = 0; d <= T_days; d++) pnlsAtTarget.push((posPrice(target, (T_days - d) / 365, sigOnDay(d)) - entry) * mult);
  let safeDays = T_days;
  for (let d = 0; d <= T_days; d++) if (pnlsAtTarget[d] < 0) { safeDays = Math.max(0, d - 1); break; }
  const tight = safeDays < expDays;
  const dUse = Math.min(expDays, T_days);
  const pnlT = pnlsAtTarget[dUse] ?? 0;
  const pnlS = (posPrice(stopPx, (T_days - dUse) / 365, sigma) - entry) * mult;
  const rr = pnlS < 0 && pnlT > 0 ? pnlT / Math.abs(pnlS) : null;

  const money = (n) => (n < 0 ? "-" : "") + "₹" + Math.abs(Math.round(n)).toLocaleString("en-IN");
  const money2 = (n) => (n < 0 ? "-" : "") + "₹" + Math.abs(n).toFixed(2);
  const field = { marginBottom: 12 };
  const hint = { fontSize: 10, color: C.textD, marginTop: 4, lineHeight: 1.4 };
  const card = { background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16, marginBottom: 10 };
  const toggle = (active, col = C.accent) => ({ flex: 1, padding: "10px 0", background: active ? col + "20" : C.surface2, color: active ? col : C.textM, border: `1.5px solid ${active ? col : C.border}`, borderRadius: 6, fontSize: 13, fontWeight: 700, fontFamily: F_UI, cursor: "pointer" });
  const statBox = (k, v, col) => (
    <div key={k} style={{ background: C.surface2, borderRadius: 6, padding: "10px 12px" }}>
      <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1, marginBottom: 4 }}>{k}</div>
      <div style={{ fontSize: 16, fontFamily: F_MONO, fontWeight: 700, color: col || C.text }}>{v}</div>
    </div>
  );

  // ── charts ──
  const W = 640, H = 300, pl = 54, pr = 14, pt = 14, pb = 30;
  const decaySvg = (() => {
    if (T_days === 0) return null;
    const minY = Math.min(0, ...pnlsAtTarget), maxY = Math.max(0, ...pnlsAtTarget), span = (maxY - minY) || 1;
    const x = (i) => pl + (W - pl - pr) * (i / Math.max(1, T_days));
    const y = (v) => pt + (H - pt - pb) * (1 - (v - minY) / span);
    const path = pnlsAtTarget.map((v, i) => `${i ? "L" : "M"} ${x(i)} ${y(v)}`).join(" ");
    const step = Math.max(1, Math.round(T_days / 6));
    return (
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="P&L at target versus days held">
        {[0, 1, 2, 3, 4].map(i => { const gy = pt + (H - pt - pb) * i / 4, val = maxY - span * i / 4; return <g key={i}><line x1={pl} y1={gy} x2={W - pr} y2={gy} stroke={C.border} /><text x={4} y={gy + 3} fill={C.textD} fontSize="10" fontFamily="monospace">{val >= 0 ? "+" : ""}{Math.round(val)}</text></g>; })}
        {minY < 0 && maxY > 0 && <line x1={pl} y1={y(0)} x2={W - pr} y2={y(0)} stroke={C.borderH} strokeDasharray="3 3" />}
        {Array.from({ length: Math.floor(T_days / step) + 1 }, (_, k) => k * step).map(d => <text key={d} x={x(d) - 8} y={H - 8} fill={C.textD} fontSize="10" fontFamily="monospace">{d}d</text>)}
        <path d={`${path} L ${x(T_days)} ${y(0)} L ${x(0)} ${y(0)} Z`} fill={C.green} opacity="0.08" />
        <path d={path} fill="none" stroke={C.green} strokeWidth="2.5" />
        {expDays <= T_days && <><line x1={x(expDays)} y1={pt} x2={x(expDays)} y2={H - pb} stroke={C.amber} strokeWidth="1.5" strokeDasharray="4 3" /><circle cx={x(expDays)} cy={y(pnlsAtTarget[expDays])} r="4" fill={C.amber} /></>}
      </svg>
    );
  })();
  const payoffSvg = (() => {
    if (S <= 0) return null;
    const lo = S * 0.7, hi = S * 1.3, N = 80, today = [], atExp = [];
    for (let i = 0; i <= N; i++) { const px = lo + (hi - lo) * i / N; today.push((posPrice(px, T, sigma) - entry) * mult); atExp.push((posPrice(px, 0, sigma) - entry) * mult); }
    const all = [...today, ...atExp, 0], minY = Math.min(...all), maxY = Math.max(...all), span = (maxY - minY) || 1;
    const x = (i) => pl + (W - pl - pr) * (i / N), y = (v) => pt + (H - pt - pb) * (1 - (v - minY) / span);
    const line = (arr) => arr.map((v, i) => `${i ? "L" : "M"} ${x(i)} ${y(v)}`).join(" ");
    return (
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Payoff diagram">
        {[0, 1, 2, 3, 4].map(i => { const gy = pt + (H - pt - pb) * i / 4, val = maxY - span * i / 4, px = lo + (hi - lo) * i / 4; return <g key={i}><line x1={pl} y1={gy} x2={W - pr} y2={gy} stroke={C.border} /><text x={4} y={gy + 3} fill={C.textD} fontSize="10" fontFamily="monospace">{val >= 0 ? "+" : ""}{Math.round(val)}</text><text x={x(N * i / 4) - 14} y={H - 8} fill={C.textD} fontSize="10" fontFamily="monospace">{Math.round(px)}</text></g>; })}
        {minY < 0 && maxY > 0 && <line x1={pl} y1={y(0)} x2={W - pr} y2={y(0)} stroke={C.borderH} strokeDasharray="3 3" />}
        <line x1={x(N * (S - lo) / (hi - lo))} y1={pt} x2={x(N * (S - lo) / (hi - lo))} y2={H - pb} stroke={C.textD} strokeDasharray="2 3" />
        <path d={line(atExp)} fill="none" stroke={C.textD} strokeWidth="2" />
        <path d={line(today)} fill="none" stroke={C.accent} strokeWidth="2.5" />
      </svg>
    );
  })();

  const grid2 = isMobile ? "1fr" : "1fr 1fr";
  return (
    <div>
      <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
        <button onClick={() => setO({ ...o, mode: "long" })} style={toggle(o.mode === "long")}>Long option</button>
        <button onClick={() => setO({ ...o, mode: "spread" })} style={toggle(o.mode === "spread")}>Debit spread</button>
      </div>

      <div style={card}>
        <Label style={{ marginBottom: 12 }}>Position</Label>
        <div style={{ display: "grid", gridTemplateColumns: grid2, gap: 12 }}>
          <div><Label style={{ marginBottom: 6, fontSize: 9 }}>Underlying spot</Label><Input type="number" value={o.spot} onChange={set("spot")} /></div>
          <div><Label style={{ marginBottom: 6, fontSize: 9 }}>Option type</Label>
            <div style={{ display: "flex", gap: 6 }}>
              <button onClick={() => setO({ ...o, type: "call" })} style={toggle(isCall, C.green)}>Call</button>
              <button onClick={() => setO({ ...o, type: "put" })} style={toggle(!isCall, C.red)}>Put</button>
            </div>
          </div>
          <div><Label style={{ marginBottom: 6, fontSize: 9 }}>{spread ? "Long strike (you buy)" : "Strike"}</Label><Input type="number" value={o.k1} onChange={set("k1")} /></div>
          {spread && <div><Label style={{ marginBottom: 6, fontSize: 9 }}>Short strike (you sell)</Label><Input type="number" value={o.k2} onChange={set("k2")} /><div style={hint}>Calls: above the long strike. Puts: below it.</div></div>}
          <div><Label style={{ marginBottom: 6, fontSize: 9 }}>Lot size</Label><Input type="number" value={o.lot} onChange={set("lot")} /></div>
          <div><Label style={{ marginBottom: 6, fontSize: 9 }}>Lots</Label><Input type="number" value={o.lots} onChange={set("lots")} /></div>
          <div><Label style={{ marginBottom: 6, fontSize: 9 }}>Expiry date · {T_days}d left</Label><Input type="date" value={o.expiry} onChange={set("expiry")} /></div>
          <div><Label style={{ marginBottom: 6, fontSize: 9 }}>Volatility</Label>
            <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
              <button onClick={() => setO({ ...o, ivMode: "manual" })} style={{ ...toggle(o.ivMode === "manual"), padding: "6px 0", fontSize: 11 }}>Enter IV</button>
              <button onClick={() => setO({ ...o, ivMode: "premium" })} style={{ ...toggle(o.ivMode === "premium"), padding: "6px 0", fontSize: 11 }}>From premium</button>
            </div>
            {o.ivMode === "manual"
              ? <Input type="number" value={o.iv} onChange={set("iv")} placeholder="IV % annual" />
              : <><Input type="number" value={o.prem} onChange={set("prem")} placeholder={spread ? "Long leg premium" : "Premium"} /><div style={hint}>Implied volatility: {(sigma * 100).toFixed(1)}%</div></>}
          </div>
        </div>
      </div>

      <div style={card}>
        <Label style={{ marginBottom: 12 }}>Your trade plan</Label>
        <div style={{ display: "grid", gridTemplateColumns: grid2, gap: 12 }}>
          <div><Label style={{ marginBottom: 6, fontSize: 9 }}>Target (underlying)</Label><Input type="number" value={o.target} onChange={set("target")} /></div>
          <div><Label style={{ marginBottom: 6, fontSize: 9 }}>Stop (underlying)</Label><Input type="number" value={o.stop} onChange={set("stop")} /></div>
          <div><Label style={{ marginBottom: 6, fontSize: 9 }}>Expected days to target</Label><Input type="number" value={o.expDays} onChange={set("expDays")} /><div style={hint}>Your honest estimate. Make it longer and watch the P&L.</div></div>
          <div><Label style={{ marginBottom: 6, fontSize: 9 }}>IV at target %</Label><Input type="number" value={o.ivTarget} onChange={set("ivTarget")} /><div style={hint}>IV often drops after a sharp reversal. Lower this to model it.</div></div>
        </div>
      </div>

      <div style={card}>
        <Label style={{ marginBottom: 12 }}>Entry snapshot</Label>
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(4,1fr)", gap: 8, marginBottom: 8 }}>
          {statBox("NET PREMIUM", money(netDebit), C.red)}
          {statBox("MAX LOSS", money(netDebit), C.red)}
          {statBox("MAX PROFIT", maxProfit === Infinity ? "Unlimited" : money(maxProfit), C.green)}
          {statBox("BREAKEVEN AT EXPIRY", breakeven.toFixed(2))}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(3,1fr)", gap: 8, marginBottom: 8 }}>
          {statBox(`P&L AT TARGET (DAY ${dUse})`, money(pnlT), pnlT >= 0 ? C.green : C.red)}
          {statBox(`P&L AT STOP (DAY ${dUse})`, money(pnlS), pnlS >= 0 ? C.green : C.red)}
          {statBox("REWARD : RISK", rr == null ? "—" : "1 : " + rr.toFixed(2), rr != null && rr >= 2 ? C.green : C.amber)}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(4,1fr)", gap: 8 }}>
          {[["Delta", g.delta.toFixed(3), "Value change per ₹1 move"], ["Theta", money2(g.theta * mult) + "/day", "Lost per day, all else equal"], ["Gamma", g.gamma.toFixed(4), "How fast delta changes"], ["Vega", money2(g.vega * mult) + " /1% IV", "Change per 1% IV move"]].map(([n, v, d]) => (
            <div key={n} style={{ background: C.surface2, borderRadius: 6, padding: "10px 12px" }}>
              <div style={{ fontSize: 10, color: C.textD }}>{n}</div>
              <div style={{ fontSize: 14, fontFamily: F_MONO, fontWeight: 700, marginTop: 2 }}>{v}</div>
              <div style={{ fontSize: 9, color: C.textD, marginTop: 3 }}>{d}</div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ ...card, border: `1px solid ${(tight ? C.red : C.green)}40`, background: (tight ? C.red : C.green) + "0d", display: "flex", gap: 14, alignItems: "center" }}>
        <div style={{ fontSize: 28, fontWeight: 800, fontFamily: F_MONO, color: tight ? C.red : C.green }}>{safeDays}d</div>
        <div style={{ fontSize: 12, color: C.textM, lineHeight: 1.5 }}>
          Time budget: you can hold <b style={{ color: C.text }}>{safeDays} day{safeDays === 1 ? "" : "s"}</b> with price at <b style={{ color: C.text }}>{target}</b> before decay erases the gain. You expect <b style={{ color: C.text }}>{expDays} day{expDays === 1 ? "" : "s"}</b>, {tight ? <b style={{ color: C.red }}>{expDays - safeDays} over budget. Right on direction, still losing money.</b> : <b style={{ color: C.green }}>inside the budget.</b>}
        </div>
      </div>

      <div style={card}>
        <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
          {[["decay", "P&L vs days held"], ["payoff", "Payoff diagram"]].map(([id, l]) => <button key={id} onClick={() => setTab(id)} style={{ ...toggle(tab === id), padding: "7px 0", fontSize: 12 }}>{l}</button>)}
        </div>
        {tab === "decay" ? (decaySvg || <div style={{ color: C.textD, fontSize: 12, padding: 20, textAlign: "center" }}>Pick an expiry date in the future.</div>) : payoffSvg}
        <div style={{ fontSize: 10, color: C.textD, marginTop: 8, lineHeight: 1.5 }}>
          {tab === "decay" ? <>P&L if price reaches your target on each day. Green line: P&L. Amber marker: your expected day. The curve bends faster near expiry because decay accelerates.</> : <>P&L across underlying prices. Gold line: today. Grey line: at expiry. The gap between them is the time value you pay for.</>}
        </div>
      </div>
    </div>
  );
}

function Calculator({ settings, trades, saveTrades, setPage, hideCapital, isMobile, recommendedRisk, onLogTrade }) {
  const [calcMode, setCalcMode] = useState("size"); // "size" | "options"

  // ── State ──
  const [platform, setPlatform] = useState(() => {
    let p = "Kite";
    try { p = localStorage.getItem("nsf_calc_platform") || "Kite"; } catch(e) {}
    if (p === "AB") p = "Kite"; if (p === "Exness") p = "FundingPips";
    return PLATFORMS.includes(p) ? p : "Kite";
  });
  const [tradeType, setTradeType] = useState(() => { try { return localStorage.getItem("nsf_calc_tradetype") || "futures"; } catch(e) { return "futures"; } });
  const [mode, setMode] = useState(() => { try { return JSON.parse(localStorage.getItem("nsf_calc_mode") || '"auto"'); } catch(e) { return "auto"; } });
  const [c, setC] = useState(() => {
    const def = {
      entry: "", sl: "", target: "", riskPct: settings.defaultRiskPct ?? recommendedRisk ?? 1, rr: 3,
      market: "MCX Gold Mini", direction: "Long",
      multiplier: CONTRACT_MULTIPLIERS["MCX Gold Mini"], marginPerLot: "",
      manualLots: "", stockName: "", customMarket: "", exnessCustomMult: 1,
      optionSubmarket: "Nifty Options", strike: "", optionSide: "CE", expiry: "", isWriter: false,
    };
    try { const s = JSON.parse(localStorage.getItem("nsf_calc_state") || "null"); return s ? { ...def, ...s } : def; } catch(e) { return def; }
  });

  // ── Persist calculator state ──
  useEffect(() => { try { localStorage.setItem("nsf_calc_state", JSON.stringify(c)); } catch(e) {} }, [c]);
  useEffect(() => { try { localStorage.setItem("nsf_calc_mode", JSON.stringify(mode)); } catch(e) {} }, [mode]);
  useEffect(() => { try { localStorage.setItem("nsf_calc_platform", platform); } catch(e) {} }, [platform]);
  useEffect(() => { try { localStorage.setItem("nsf_calc_tradetype", tradeType); } catch(e) {} }, [tradeType]);

  // ── Market change handlers ──
  const onTradeTypeChange = (type) => {
    setTradeType(type);
    if (type === "options") setC(prev => ({ ...prev, market: "Nifty Options", multiplier: OPTIONS_MULTIPLIERS["Nifty Options"] || 65, optionSubmarket: "Nifty Options" }));
    else if (type === "stocks") setC(prev => ({ ...prev, market: "Stocks", multiplier: 1 }));
    else { const mkt = MARKETS_INR[0]; setC(prev => ({ ...prev, market: mkt, multiplier: CONTRACT_MULTIPLIERS[mkt] || 1 })); }
  };
  const onMarketChange = (mkt) => {
    let mult;
    if (tradeType === "options") mult = OPTIONS_MULTIPLIERS[mkt] || 0;
    else if (PROP_PLATFORMS.includes(platform)) mult = EXNESS_MULTIPLIERS[mkt] !== undefined ? EXNESS_MULTIPLIERS[mkt] : 1;
    else mult = mkt === "Stocks" ? 1 : (CONTRACT_MULTIPLIERS[mkt] !== undefined ? CONTRACT_MULTIPLIERS[mkt] : 1);
    setC(prev => ({ ...prev, market: mkt, multiplier: mult, stockName: "", customMarket: "", optionSubmarket: tradeType === "options" ? mkt : prev.optionSubmarket }));
  };
  const onPlatformChange = (p) => {
    const wasUsd = PROP_PLATFORMS.includes(platform), nowUsd = PROP_PLATFORMS.includes(p);
    setPlatform(p);
    if (wasUsd === nowUsd) return; // same currency group — keep the market you picked
    if (nowUsd) { const mkt = MARKETS_USD.includes("XAU/USD (Gold)") ? "XAU/USD (Gold)" : MARKETS_USD[0]; setC(prev => ({ ...prev, market: mkt, multiplier: EXNESS_MULTIPLIERS[mkt] || 1, stockName: "", customMarket: "" })); setTradeType("futures"); }
    else { const mkt = MARKETS_INR[0]; setC(prev => ({ ...prev, market: mkt, multiplier: CONTRACT_MULTIPLIERS[mkt] || 1, stockName: "", customMarket: "" })); }
  };

  // ── Derived values ──
  const isExness = PROP_PLATFORMS.includes(platform); // prop firms: USD instruments
  const isAB = !isExness;                              // Kite / Offline: INR instruments
  const isOptions = isAB && tradeType === "options";
  const isStocksType = isAB && tradeType === "stocks";
  const isStocksCalc = c.market === "Stocks";
  const isStockFutCalc = c.market === "Stock Futures";
  const isForex = FOREX_PAIRS.includes(c.market);
  const isCustom = c.market === "Custom";
  const totalCapInr = capitalFor(settings, platform);
  const cur = isExness ? "$" : "₹";
  const riskAmtInr = (totalCapInr * c.riskPct) / 100;
  const riskAmt = isExness ? riskAmtInr / USD_INR : riskAmtInr;
  const mult = isExness ? (isCustom ? (+c.exnessCustomMult || 1) : (EXNESS_MULTIPLIERS[c.market] || +c.multiplier || 1)) : (+c.multiplier || 1);
  const diff = c.entry && c.sl ? Math.abs(+c.entry - +c.sl) : 0;
  const wholeLotMarkets = ["MCX Gold","MCX Gold Mini","MCX Silver","MCX Silver Mini","MCX Crude Oil", "MCX Natural Gas", "MCX Copper", "MCX Aluminium", "Nifty 50", "BankNifty", "Stock Futures"];
  const needsWholeLot = wholeLotMarkets.includes(c.market) || isOptions;
  const roundLot = (n) => (n - Math.floor(n)) >= 0.75 ? Math.ceil(n) : Math.floor(n);

  // Options buyer: risk = premium × lots × mult (not diff × lots)
  const optionPremiumRisk = isOptions && !c.isWriter && c.entry ? +c.entry * 1 * mult : 0;
  const riskPerLot = isOptions && !c.isWriter ? optionPremiumRisk : (diff * mult);

  const rawQtyAuto = riskPerLot > 0 ? (riskAmt / riskPerLot) : 0;
  const qtyAuto = needsWholeLot ? roundLot(rawQtyAuto) : +rawQtyAuto.toFixed(2);
  const qtyManual = +c.manualLots || 0;
  const qty = mode === "auto" ? qtyAuto : qtyManual;

  const actualRisk = isOptions && !c.isWriter ? qty * (+c.entry || 0) * mult : qty * mult * diff;
  const actualRiskPct = totalCapInr > 0 ? (actualRisk * (isExness ? USD_INR : 1)) / totalCapInr * 100 : 0;

  const marginPerLot = +c.marginPerLot || 0;
  const posVal = marginPerLot > 0 ? qty * marginPerLot : qty * mult * (+c.entry || 0);
  const notionalVal = qty * mult * (+c.entry || 0);
  const effectiveLeverage = marginPerLot > 0 && qty > 0 ? (notionalVal / (qty * marginPerLot)).toFixed(1) : "—";

  const targetPrice = c.target ? +c.target : 0;
  const targetDiffFromEntry = targetPrice && c.entry ? Math.abs(targetPrice - +c.entry) : 0;
  const rrFromTarget = diff > 0 && targetDiffFromEntry > 0 ? Math.round(targetDiffFromEntry / diff * 100) / 100 : 0; // exact
  const effectiveRR = targetPrice ? rrFromTarget : c.rr;
  const calcTarget = targetPrice || (diff > 0 && c.entry ? (c.direction === "Long" ? +c.entry + diff * effectiveRR : +c.entry - diff * effectiveRR) : 0);
  const target = calcTarget;
  const oneRLevel = diff > 0 && c.entry ? (c.direction === "Long" ? +c.entry + diff : +c.entry - diff) : 0;
  const partialTarget = calcTarget ? (c.direction === "Long" ? +c.entry + (calcTarget - +c.entry) * 0.6 : +c.entry - (+c.entry - calcTarget) * 0.6) : 0;

  const multLocked = ["MCX Gold","MCX Gold Mini","MCX Silver","MCX Silver Mini","MCX Crude Oil","MCX Natural Gas","MCX Copper","MCX Aluminium","Nifty 50","BankNifty"].includes(c.market);
  const showMultiplier = isAB && !isStocksCalc && !isOptions;
  const grid2 = isMobile ? "1fr" : "1fr 1fr";

  // ── Open risk + today ──
  const openTrades = trades.filter(t => t.status === "Open" && platformOf(t) === platform);
  const openRiskInr = openTrades.reduce((a, t) => {
    const m = calcMetrics(t);
    return a + (!isUsd(t) ? m.riskAmt : m.riskAmt * USD_INR);
  }, 0);
  const openRiskPct = totalCapInr > 0 ? (openRiskInr / totalCapInr) * 100 : 0;
  const newTotalRiskPct = openRiskPct + actualRiskPct;
  const maxRiskPct = settings.maxRiskPct || 2.5;
  const todayStr = today();
  const todayClosedTrades = trades.filter(t => t.status === "Closed" && platformOf(t) === platform && (t.exitDate === todayStr || t.date === todayStr));
  const todayPnlInr = todayClosedTrades.reduce((a, t) => { const m = calcMetrics(t); return a + (!isUsd(t) ? (m.pnl || 0) : (m.pnl || 0) * USD_INR); }, 0);
  const dailyLimit = settings.dailyDDLimit || 3;
  const dailyHeadroom = totalCapInr * (dailyLimit / 100) + Math.min(0, todayPnlInr);
  const sameMarketOpen = openTrades.filter(t => t.market === c.market);
  const todayPnlPct = totalCapInr > 0 ? (todayPnlInr / totalCapInr) * 100 : 0;

  // ── Log this trade: hands the sized trade to the quick-add form ──
  const logThisTrade = () => {
    if (!onLogTrade) return;
    const name = isOptions ? `${c.optionSubmarket.replace(" Options","")} ${c.strike} ${c.optionSide}` : (c.stockName || (isCustom ? c.customMarket : "") || c.market);
    onLogTrade({
      platform, instrument: name, market: isOptions ? name : c.market, multiplier: mult,
      direction: c.direction, entry: c.entry, stopLoss: c.sl,
      target: calcTarget > 0 ? calcTarget.toFixed(2) : "",
      qty: needsWholeLot ? String(qty) : qty.toFixed(2), isOption: isOptions,
    });
  };

  const optionMarketName = isOptions && c.strike && c.optionSide
    ? `${c.optionSubmarket.replace(" Options","")} ${c.strike} ${c.optionSide}`
    : (c.optionSubmarket || "Nifty Options");

  return (
    <div style={{ maxWidth: 720 }}>
      {/* Sub-tab toggle */}
      <div style={{ display: "flex", gap: 6, marginBottom: 14, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 6 }}>
        {[["size","Position Size"],["options","Options"]].map(([id, label]) => (
          <button key={id} onClick={() => setCalcMode(id)} style={{ flex: 1, padding: "9px 0", background: calcMode === id ? C.accent : "transparent", color: calcMode === id ? C.bg : C.textM, border: "none", borderRadius: 5, fontSize: 13, fontWeight: 700, fontFamily: F_UI, cursor: "pointer" }}>{label}</button>
        ))}
      </div>

      {calcMode === "options" && <OptionsBS isMobile={isMobile} />}
      {calcMode === "size" && <>
      {recommendedRisk < 1 && (
        <div style={{ background: C.amber + "15", border: `1px solid ${C.amber}40`, borderRadius: 6, padding: 12, marginBottom: 14, fontSize: 12, color: C.amber }}>
          ⚠ Drawdown active — recommended risk {recommendedRisk}%
        </div>
      )}

      {/* ── STEP 1: PLATFORM ── */}
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16, marginBottom: 10 }}>
        <Label style={{ marginBottom: 10 }}>Account</Label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {PLATFORMS.map(val => [val, val]).map(([val, label]) => (
            <button key={val} onClick={() => onPlatformChange(val)} style={{ padding: "12px 0", background: platform === val ? C.accent : C.surface2, color: platform === val ? C.bg : C.textM, border: `1px solid ${platform === val ? C.accent : C.border}`, borderRadius: 6, fontSize: 14, fontWeight: 700, fontFamily: F_UI, cursor: "pointer" }}>{label}</button>
          ))}
        </div>
      </div>

      {/* ── STEP 2: TRADE TYPE (AB only) ── */}
      {isAB && (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16, marginBottom: 10 }}>
          <Label style={{ marginBottom: 10 }}>Trade Type</Label>
          <div style={{ display: "flex", gap: 8 }}>
            {[["futures","Futures"],["options","Options"],["stocks","Stocks"]].map(([val, label]) => (
              <button key={val} onClick={() => onTradeTypeChange(val)} style={{ flex: 1, padding: "10px 0", background: tradeType === val ? C.accent + "20" : C.surface2, color: tradeType === val ? C.accent : C.textM, border: `1.5px solid ${tradeType === val ? C.accent : C.border}`, borderRadius: 6, fontSize: 13, fontWeight: tradeType === val ? 700 : 400, fontFamily: F_UI, cursor: "pointer" }}>{label}</button>
            ))}
          </div>
        </div>
      )}

      {/* ── STEP 3: INPUTS ── */}
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 18, marginBottom: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <Label>Position Size Calculator</Label>
          <div style={{ fontSize: 10, color: totalCapInr > 0 ? C.textD : C.amber }}>{totalCapInr > 0 ? <>Risk on {isExness ? dAmt(totalCapInr / USD_INR, "$", hideCapital) : dAmt(totalCapInr, "₹", hideCapital)} {platform}</> : `Set ${platform} ${isExness ? "account size" : "capital"} in Settings`}</div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: grid2, gap: 12 }}>
          {/* Market */}
          <div style={{ gridColumn: isMobile ? "auto" : "span 2" }}>
            <Label style={{ marginBottom: 6 }}>Market</Label>
            <Select value={c.market} onChange={e => onMarketChange(e.target.value)} options={
              isExness ? MARKETS_USD :
              isOptions ? [...OPTIONS_NSE, ...OPTIONS_MCX] :
              isStocksType ? ["Stocks"] :
              MARKETS_INR
            } />
          </div>

          {/* Stock name for Stocks / Stock Futures / Options on equities */}
          {(isStocksCalc || isStockFutCalc || (isOptions && (c.optionSubmarket === "Stock Options"))) && (
            <div style={{ gridColumn: isMobile ? "auto" : "span 2" }}>
              <Label style={{ marginBottom: 6 }}>Stock Name</Label>
              <Input value={c.stockName || ""} onChange={e => setC({ ...c, stockName: e.target.value })} placeholder="e.g. Reliance, HDFC Bank" />
            </div>
          )}

          {/* Exness custom market */}
          {isCustom && isExness && (
            <div>
              <Label style={{ marginBottom: 6 }}>Instrument Name</Label>
              <Input value={c.customMarket || ""} onChange={e => setC({ ...c, customMarket: e.target.value })} placeholder="e.g. US30, DE40" />
            </div>
          )}
          {isCustom && isExness && (
            <div>
              <Label style={{ marginBottom: 6 }}>Contract Size</Label>
              <Input type="number" value={c.exnessCustomMult || ""} onChange={e => setC({ ...c, exnessCustomMult: +e.target.value || 1 })} placeholder="e.g. 100" />
            </div>
          )}

          {/* Options-specific fields */}
          {isOptions && <>
            <div>
              <Label style={{ marginBottom: 6 }}>Strike Price</Label>
              <Input type="number" value={c.strike || ""} onChange={e => setC({ ...c, strike: e.target.value })} placeholder="e.g. 24000" />
            </div>
            <div>
              <Label style={{ marginBottom: 6 }}>Option Type</Label>
              <div style={{ display: "flex", gap: 8 }}>
                {["CE","PE"].map(side => (
                  <button key={side} onClick={() => setC({ ...c, optionSide: side })} style={{ flex: 1, padding: "11px 0", background: c.optionSide === side ? (side==="CE" ? C.green+"20" : C.red+"20") : C.surface2, color: c.optionSide === side ? (side==="CE" ? C.green : C.red) : C.textD, border: `1.5px solid ${c.optionSide === side ? (side==="CE" ? C.green : C.red) : C.border}`, borderRadius: 6, fontSize: 14, fontWeight: 700, fontFamily: F_MONO, cursor: "pointer" }}>{side}</button>
                ))}
              </div>
            </div>
            <div>
              <Label style={{ marginBottom: 6 }}>Expiry Date</Label>
              <Input type="date" value={c.expiry || ""} onChange={e => setC({ ...c, expiry: e.target.value })} />
            </div>
            <div>
              <Label style={{ marginBottom: 6 }}>Action</Label>
              <div style={{ display: "flex", gap: 8 }}>
                {[["false","Buy"],["true","Write"]].map(([val, label]) => (
                  <button key={val} onClick={() => setC({ ...c, isWriter: val === "true", direction: val === "true" ? "Short" : "Long" })} style={{ flex: 1, padding: "10px 0", background: String(c.isWriter) === val ? C.amber+"20" : C.surface2, color: String(c.isWriter) === val ? C.amber : C.textD, border: `1.5px solid ${String(c.isWriter) === val ? C.amber : C.border}`, borderRadius: 6, fontSize: 12, fontWeight: 600, fontFamily: F_UI, cursor: "pointer" }}>{label}</button>
                ))}
              </div>
            </div>
          </>}

          {/* Direction */}
          <div>
            <Label style={{ marginBottom: 6 }}>Direction</Label>
            <div style={{ display: "flex", gap: 8 }}>
              {["Long","Short"].map(d => (
                <button key={d} onClick={() => setC({ ...c, direction: d })} style={{ flex: 1, padding: "11px 0", background: c.direction === d ? (d==="Long" ? C.green+"20" : C.red+"20") : C.surface2, color: c.direction === d ? (d==="Long" ? C.green : C.red) : C.textD, border: `1.5px solid ${c.direction === d ? (d==="Long" ? C.green : C.red) : C.border}`, borderRadius: 6, fontSize: 13, fontWeight: 700, fontFamily: F_UI, cursor: "pointer" }}>{d}</button>
              ))}
            </div>
          </div>

          {/* Risk % */}
          <div>
            <Label style={{ marginBottom: 6 }}>Risk %</Label>
            <div style={{ display: "flex", gap: 3 }}>
              {[0.25, 0.5, 1, 1.5, 2, 2.5].map(r => (
                <button key={r} onClick={() => setC({ ...c, riskPct: r })} style={{ flex: 1, padding: "9px 0", background: c.riskPct === r ? C.accent : C.surface2, color: c.riskPct === r ? C.bg : C.textM, border: `1px solid ${c.riskPct === r ? C.accent : C.border}`, borderRadius: 4, fontSize: 10, fontFamily: F_MONO, cursor: "pointer", fontWeight: 600 }}>{r}%</button>
              ))}
            </div>
          </div>

          {/* Entry + SL */}
          <div>
            <Label style={{ marginBottom: 6 }}>{isOptions ? "Premium (per unit)" : "Entry Price"}</Label>
            <Input type="number" value={c.entry} onChange={e => setC({ ...c, entry: e.target.value })} placeholder="0.00" />
            {isOptions && !c.isWriter && <div style={{ fontSize: 10, color: C.textD, marginTop: 3 }}>Max loss = premium × lots × {mult}</div>}
          </div>
          {!isOptions || !c.isWriter ? (
            <div>
              <Label style={{ marginBottom: 6 }}>{isOptions ? "Exit Premium (target)" : "Stop Loss"}</Label>
              <Input type="number" value={c.sl} onChange={e => setC({ ...c, sl: e.target.value })} placeholder="0.00" />
            </div>
          ) : <div />}

          {/* Target price */}
          <div>
            <Label style={{ marginBottom: 6 }}>Target <span style={{ fontSize: 9, color: C.textD }}>optional · auto R:R</span></Label>
            <Input type="number" value={c.target || ""} onChange={e => setC({ ...c, target: e.target.value })} placeholder="Enter to auto-calc R:R" />
            {targetPrice > 0 && diff > 0 && <div style={{ fontSize: 11, color: C.accent, marginTop: 4, fontFamily: F_MONO }}>R:R = 1:{rrFromTarget}</div>}
          </div>

          {/* Lots toggle */}
          <div style={{ gridColumn: isMobile ? "auto" : "span 2" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <Label>{isStocksCalc ? "Shares" : "Lots"}</Label>
              <div style={{ display: "flex", gap: 0, border: `1px solid ${C.border}`, borderRadius: 5, overflow: "hidden" }}>
                <button onClick={() => setMode("auto")} style={{ padding: "5px 14px", background: mode === "auto" ? C.accent : C.surface2, color: mode === "auto" ? C.bg : C.textM, border: "none", fontSize: 11, fontFamily: F_UI, cursor: "pointer", fontWeight: mode === "auto" ? 600 : 400 }}>Auto</button>
                <button onClick={() => setMode("manual")} style={{ padding: "5px 14px", background: mode === "manual" ? C.accent : C.surface2, color: mode === "manual" ? C.bg : C.textM, border: "none", fontSize: 11, fontFamily: F_UI, cursor: "pointer", fontWeight: mode === "manual" ? 600 : 400 }}>Manual</button>
              </div>
            </div>
            {mode === "manual" ? (
              <Input type="number" value={c.manualLots} onChange={e => setC({ ...c, manualLots: e.target.value })} placeholder={`e.g. ${needsWholeLot ? "4" : "0.5"} lots`} />
            ) : (
              <div style={{ background: C.surface2, borderRadius: 5, padding: "10px 12px", fontSize: 12, color: C.textM }}>
                Auto-calculated from risk% and stop.
                {qty > 0 ? <span style={{ color: C.accent, fontWeight: 600, marginLeft: 6 }}>{needsWholeLot ? qty : qty.toFixed(2)} {isStocksCalc ? "shares" : "lots"}</span> : <span style={{ color: C.textD, marginLeft: 6 }}>Fill entry + SL</span>}
              </div>
            )}
          </div>

          {/* Margin per lot (futures only) */}
          {!isStocksCalc && !isOptions && !isExness && (
            <div style={{ gridColumn: isMobile ? "auto" : "span 2" }}>
              <Label style={{ marginBottom: 6 }}>Margin per Lot <span style={{ color: C.textD, fontSize: 9 }}>optional</span></Label>
              <Input type="number" value={c.marginPerLot || ""} onChange={e => setC({ ...c, marginPerLot: e.target.value })} placeholder="e.g. 55000" />
            </div>
          )}

          {/* Contract multiplier */}
          {showMultiplier && (
            <div style={{ gridColumn: isMobile ? "auto" : "span 2" }}>
              <Label style={{ marginBottom: 6 }}>Contract Multiplier {multLocked && <span style={{ color: C.textD, fontSize: 9, marginLeft: 6 }}>auto-set</span>}</Label>
              <Input type="number" value={c.multiplier} onChange={e => setC({ ...c, multiplier: +e.target.value || 1 })} style={{ opacity: multLocked ? 0.7 : 1 }} />
            </div>
          )}

          {/* R:R presets */}
          <div style={{ gridColumn: isMobile ? "auto" : "span 2" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <Label>Target R:R</Label>
              {targetPrice > 0 ? <span style={{ fontSize: 11, color: C.accent, fontFamily: F_MONO }}> Auto: 1:{rrFromTarget}</span> : <span style={{ fontSize: 10, color: C.textD }}>or enter target above</span>}
            </div>
            <div style={{ display: "flex", gap: 3, opacity: targetPrice > 0 ? 0.4 : 1 }}>
              {[3,4,5,7,10,15].map(r => (
                <button key={r} onClick={() => { if (!targetPrice) setC({ ...c, rr: r }); }} style={{ flex: 1, padding: "9px 0", background: effectiveRR === r ? C.accent : C.surface2, color: effectiveRR === r ? C.bg : C.textM, border: `1px solid ${effectiveRR === r ? C.accent : C.border}`, borderRadius: 4, fontSize: 11, fontFamily: F_MONO, cursor: "pointer", fontWeight: 600 }}>1:{r}</button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ── OPEN RISK + TODAY ── */}
      {(c.entry && c.sl) && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
          <div style={{ background: C.surface, border: `1px solid ${newTotalRiskPct > maxRiskPct ? C.red+"60" : C.border}`, borderRadius: 7, padding: "10px 14px" }}>
            <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1, marginBottom: 4 }}>OPEN RISK</div>
            <div style={{ fontSize: 15, fontFamily: F_MONO, fontWeight: 700, color: newTotalRiskPct > maxRiskPct ? C.red : newTotalRiskPct > maxRiskPct*0.7 ? C.amber : C.green }}>
              {openRiskPct.toFixed(1)}% + <span style={{ color: actualRiskPct > 0 ? C.accent : C.textD }}>{actualRiskPct.toFixed(1)}%</span>
            </div>
            <div style={{ fontSize: 9, color: newTotalRiskPct > maxRiskPct ? C.red : C.textD, marginTop: 2 }}>
              {newTotalRiskPct > maxRiskPct ? `⚠ ${newTotalRiskPct.toFixed(1)}% — over ${maxRiskPct}%` : `= ${newTotalRiskPct.toFixed(1)}% total`}
            </div>
            {sameMarketOpen.length > 0 && <div style={{ fontSize: 9, color: C.amber, marginTop: 2 }}>⚠ {sameMarketOpen.length} {c.market.replace("MCX ","")} already open</div>}
          </div>
          <div style={{ background: C.surface, border: `1px solid ${todayPnlPct < -(dailyLimit*0.6) ? C.red+"60" : C.border}`, borderRadius: 7, padding: "10px 14px" }}>
            <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1, marginBottom: 4 }}>TODAY</div>
            <div style={{ fontSize: 15, fontFamily: F_MONO, fontWeight: 700, color: todayPnlInr > 0 ? C.green : todayPnlInr < 0 ? C.red : C.textD }}>
              {todayPnlInr === 0 ? "—" : dAmt(todayPnlInr, "₹", hideCapital)}
            </div>
            <div style={{ fontSize: 9, color: C.textD, marginTop: 2 }}>{dAmt(Math.max(0, dailyHeadroom), "₹", hideCapital)} left</div>
          </div>
        </div>
      )}

      {/* ── PRIMARY LOT RESULT ── */}
      {qty > 0 && diff > 0 && (
        <div style={{ background: C.surface, border: `2px solid ${C.accent}40`, borderRadius: 10, padding: "20px 24px", marginBottom: 10, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
          <div>
            <div style={{ fontSize: 10, color: C.textD, letterSpacing: 1.5, textTransform: "uppercase", marginBottom: 6 }}>{mode === "auto" ? "Calculated" : "Manual"} {isStocksCalc ? "Shares" : "Lots"}</div>
            <div style={{ fontSize: 48, fontWeight: 800, color: C.accent, fontFamily: F_MONO, lineHeight: 1 }}>{needsWholeLot ? qty : qty.toFixed(2)}</div>
            {mode === "auto" && needsWholeLot && rawQtyAuto > 0 && rawQtyAuto !== qty && (
              <div style={{ fontSize: 11, color: C.textD, fontFamily: F_MONO, marginTop: 4 }}>Exact: {rawQtyAuto.toFixed(3)} → rounded</div>
            )}
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 10, color: C.textD, letterSpacing: 1 }}>ACTUAL RISK</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: actualRiskPct > 2 ? C.red : actualRiskPct > 1 ? C.amber : C.green, fontFamily: F_MONO }}>{dAmt(actualRisk, cur, hideCapital)}</div>
            <div style={{ fontSize: 11, color: C.textM, fontFamily: F_MONO }}>{actualRiskPct.toFixed(1)}%</div>
          </div>
        </div>
      )}

      {/* ── RESULT CARDS ── */}
      {qty > 0 && diff > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 2 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div style={{ background: C.surface, border: `1px solid ${isExness ? C.accent+"30" : marginPerLot > 0 ? C.amber+"50" : C.border}`, borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1, marginBottom: 6 }}>CAPITAL REQUIRED</div>
              {isExness ? (
                <>
                  <div style={{ fontSize: 22, fontFamily: F_MONO, fontWeight: 700, color: C.accent }}>{dAmt(actualRisk, cur, hideCapital)}</div>
                  <div style={{ fontSize: 10, color: C.textD, marginTop: 4 }}>capital = risk · unlimited leverage</div>
                </>
              ) : (
                <>
                  <div style={{ fontSize: 22, fontFamily: F_MONO, fontWeight: 700, color: marginPerLot > 0 ? C.amber : C.textM }}>{dAmt(posVal, cur, hideCapital)}</div>
                  <div style={{ fontSize: 10, color: C.textD, marginTop: 4 }}>{marginPerLot > 0 ? `${effectiveLeverage}× leverage · ${qty} lots` : "enter margin/lot above"}</div>
                </>
              )}
            </div>
            <div style={{ background: C.surface, border: `1px solid ${actualRiskPct > 2 ? C.red+"60" : C.border}`, borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1, marginBottom: 6 }}>RISK</div>
              <div style={{ fontSize: 22, fontFamily: F_MONO, fontWeight: 700, color: actualRiskPct > 2 ? C.red : actualRiskPct > 1 ? C.amber : C.green }}>{dAmt(actualRisk, cur, hideCapital)}</div>
              <div style={{ fontSize: 10, color: C.textD, marginTop: 4 }}>{actualRiskPct.toFixed(1)}% · budget {dAmt(riskAmt, cur, hideCapital)}</div>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div style={{ background: C.surface, border: `1px solid ${effectiveRR >= 3 ? C.green+"30" : effectiveRR > 0 ? C.red+"30" : C.border}`, borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1, marginBottom: 6 }}>R:R</div>
              <div style={{ fontSize: 22, fontFamily: F_MONO, fontWeight: 700, color: effectiveRR >= 3 ? C.green : effectiveRR > 0 ? C.amber : C.textD }}>1:{effectiveRR ? (+effectiveRR).toFixed(1) : "—"}</div>
              <div style={{ fontSize: 10, color: C.textD, marginTop: 4 }}>{targetPrice > 0 ? "from target" : "preset"} · 1R @ {oneRLevel > 0 ? oneRLevel.toFixed(2) : "—"}</div>
            </div>
            <div style={{ background: C.surface, border: `1px solid ${target > 0 ? C.green+"30" : C.border}`, borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1, marginBottom: 6 }}>TARGET PROFIT</div>
              <div style={{ fontSize: 22, fontFamily: F_MONO, fontWeight: 700, color: C.green }}>{target > 0 ? dAmt(actualRisk * effectiveRR, cur, hideCapital) : "—"}</div>
              <div style={{ fontSize: 10, color: C.textD, marginTop: 4 }}>
                {target > 0 ? `@ ${target.toFixed(2)}` : "enter target"}
                {partialTarget > 0 && ` · 60%: ${dAmt(actualRisk * effectiveRR * 0.6, cur, hideCapital)}`}
              </div>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8 }}>
            <div style={{ background: C.surface2, borderRadius: 6, padding: "8px 12px" }}>
              <div style={{ fontSize: 9, color: C.textD, marginBottom: 3 }}>ENTRY</div>
              <div style={{ fontSize: 14, fontFamily: F_MONO, fontWeight: 600 }}>{c.entry || "—"}</div>
            </div>
            <div style={{ background: C.surface2, borderRadius: 6, padding: "8px 12px" }}>
              <div style={{ fontSize: 9, color: C.green, marginBottom: 3 }}>1R LEVEL</div>
              <div style={{ fontSize: 14, fontFamily: F_MONO, fontWeight: 600, color: C.green }}>{oneRLevel > 0 ? oneRLevel.toFixed(2) : "—"}</div>
            </div>
            <div style={{ background: C.surface2, borderRadius: 6, padding: "8px 12px" }}>
              <div style={{ fontSize: 9, color: C.amber, marginBottom: 3 }}>PARTIAL 60%</div>
              <div style={{ fontSize: 14, fontFamily: F_MONO, fontWeight: 600, color: C.amber }}>{partialTarget > 0 ? partialTarget.toFixed(2) : "—"}</div>
            </div>
          </div>
        </div>
      )}

      <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
        <Btn variant="primary" onClick={logThisTrade} size="lg" style={{ flex: 1 }} disabled={qty <= 0}>
          {qty <= 0 && diff > 0 ? "Stop too small" : qty <= 0 ? "Fill entry + SL" : `Log this trade · ${needsWholeLot ? qty : qty.toFixed(2)} ${isStocksCalc ? "shares" : "lots"}`}
        </Btn>
      </div>
      </>}
    </div>
  );
}

// Memoized page components — only re-render when their own props change
