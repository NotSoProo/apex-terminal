import { useState, useEffect, useMemo, useRef } from "react";
import { LineChart, Line, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell } from "recharts";

// ════════════════ TOKENS ════════════════
const C = { bg: "#0a0a0a", surface: "#111111", surface2: "#161616", surface3: "#1a1a1a", border: "#202020", borderH: "#2a2a2a", text: "#fafafa", textM: "#a3a3a3", textD: "#525252", dim: "#262626", accent: "#d4a574", green: "#10b981", greenD: "#065f46", red: "#ef4444", redD: "#7f1d1d", amber: "#f59e0b" };
const F_UI = "'Inter', -apple-system, BlinkMacSystemFont, sans-serif";
const F_MONO = "'JetBrains Mono', 'SF Mono', Menlo, monospace";

const DEFAULT_SETTINGS = {
  // Capital architecture
  totalCapital: 12000000,    // ₹1.2Cr total
  inrCapital: 8500000,       // AB ₹85L
  usdCapital: 35000,         // Exness $35,000
  totalCapital: 12000000,    // single capital field for review app
  defaultRiskPct: 1,         // default risk per trade %
  maxRiskPct: 2.5,           // max risk per trade %
  stopPresets: [0.25, 0.5, 1], // one-tap stop % presets in trade review
  missedSetups: 0,           // over-caution: setups missed from hesitation
  fxRate: 100,               // 1 USD = ₹100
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
const MARKETS_INR = ["Stocks", "Stock Futures", "Nifty 50", "BankNifty", "MCX Gold Mini", "MCX Silver Mini", "MCX Crude Oil", "MCX Natural Gas", "MCX Copper", "MCX Aluminium"];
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
  "MCX Gold Mini": 10,        // 100g lot, quote per 10g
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
const SETUP_TAGS = ["NSP", "Gene", "Jackey", "Yuvraj", "Other"];
const MISTAKE_TAGS = ["Setup didn't play out", "Broke a rule", "Random market noise", "Wrong timeframe", "News event", "FOMO entry", "Late entry", "Stop too wide", "Stop too tight"];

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
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [reviews, setReviews] = useState({});
  const [showReview, setShowReview] = useState(false);
  const [showWeekly, setShowWeekly] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [hideMode, setHideMode] = useState("numbers"); // "numbers" | "pct" | "hidden"
  const hideCapital = hideMode; // pass string so dAmt pct mode works
  const [isMobile, setIsMobile] = useState(false);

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
  const saveSettings = (next) => { setSettings(next); try { localStorage.setItem("nsf_settings", JSON.stringify(next)); } catch (e) {} };
  const saveReviews = (next) => { setReviews(next); try { localStorage.setItem("nsf_reviews", JSON.stringify(next)); } catch (e) {} };
  const toggleHide = () => { const order = ["numbers", "R", "pct", "hidden"]; const next = order[(order.indexOf(hideMode) + 1) % 4]; setHideMode(next); try { localStorage.setItem("nsf_hide", JSON.stringify(next)); } catch (e) {} };

  // ════════════════ METRICS ════════════════
  const metrics = useMemo(() => {
    const closed = trades.filter(t => t.status === "Closed" && !t.isPaper);
    const open = trades.filter(t => t.status === "Open" && !t.isPaper);
    const t = today(); const ws = weekStart(); const ms = monthStart();

    const inrPnl = closed.filter(x => x.platform === "AB").reduce((a, x) => a + (calcMetrics(x).pnl || 0), 0);
    const usdPnl = closed.filter(x => x.platform === "Exness").reduce((a, x) => a + (calcMetrics(x).pnl || 0), 0);

    const todayInrPnl = closed.filter(x => x.platform === "AB" && x.exitDate === t).reduce((a, x) => a + (calcMetrics(x).pnl || 0), 0);
    const todayUsdPnl = closed.filter(x => x.platform === "Exness" && x.exitDate === t).reduce((a, x) => a + (calcMetrics(x).pnl || 0), 0);
    const todayLosses = closed.filter(x => x.exitDate === t && (calcMetrics(x).pnl || 0) < 0).length;

    const weekInrPnl = closed.filter(x => x.platform === "AB" && (x.exitDate || "") >= ws).reduce((a, x) => a + (calcMetrics(x).pnl || 0), 0);
    const weekUsdPnl = closed.filter(x => x.platform === "Exness" && (x.exitDate || "") >= ws).reduce((a, x) => a + (calcMetrics(x).pnl || 0), 0);

    const monthClosed = closed.filter(x => (x.exitDate || "") >= ms);
    const monthInrPnl = monthClosed.filter(x => x.platform === "AB").reduce((a, x) => a + (calcMetrics(x).pnl || 0), 0);
    const monthUsdPnl = monthClosed.filter(x => x.platform === "Exness").reduce((a, x) => a + (calcMetrics(x).pnl || 0), 0);

    const totalCapInr = settings.inrCapital + settings.usdCapital * settings.fxRate;
    const dayCombined = todayInrPnl + todayUsdPnl * settings.fxRate;
    const weekCombined = weekInrPnl + weekUsdPnl * settings.fxRate;
    const monthCombined = monthInrPnl + monthUsdPnl * settings.fxRate;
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
    const openInrRisk = open.filter(x => x.platform === "AB").reduce((a, x) => a + calcMetrics(x).riskAmt, 0);
    const openUsdRisk = open.filter(x => x.platform === "Exness").reduce((a, x) => a + calcMetrics(x).riskAmt, 0);
    const totalOpenRiskInr = openInrRisk + openUsdRisk * settings.fxRate;
    const totalRiskPct = totalCapInr > 0 ? (totalOpenRiskInr / totalCapInr) * 100 : 0;
    const inrRiskPct = totalCapInr > 0 ? (openInrRisk / totalCapInr) * 100 : 0;
    const usdRiskPct = totalCapInr > 0 ? (openUsdRisk * settings.fxRate / totalCapInr) * 100 : 0;

    const mLimit = settings.monthlyDDLimit || 10;
    let recommendedRisk = 1;
    if (monthDD <= -(mLimit * 0.7)) recommendedRisk = 0.25;
    else if (monthDD <= -(mLimit * 0.4)) recommendedRisk = 0.5;

    // breaches
    const breaches = [];
    trades.filter(x => x.status !== "Pending").forEach(x => {
      const m = calcMetrics(x);
      const riskInr = x.platform === "AB" ? m.riskAmt : m.riskAmt * settings.fxRate;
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

  _cap = metrics.totalCapInr || (settings.inrCapital + settings.usdCapital * settings.fxRate); // update global for dAmt % mode
  // Average ₹ risked per closed trade — basis for R-mode display
  (() => {
    const cl = trades.filter(t => t.status === "Closed" && !t.isPaper);
    const risks = cl.map(t => {
      const entry = +t.entry, sl = +t.stopLoss, qty = +t.qty;
      const mult = +t.multiplier || CONTRACT_MULTIPLIERS[t.market] || 1;
      if (!entry || !sl || !qty) return null;
      return Math.abs(entry - sl) * qty * mult * (t.platform === "Exness" ? (settings.fxRate || 100) : 1);
    }).filter(r => r && r > 0);
    _avgRiskInr = risks.length ? risks.reduce((a,b) => a+b, 0) / risks.length : 0;
  })();
  _mtfRate = settings.mtfInterestRate || 8.5;
  _exnessComm = settings.exnessCommission || 7;
  const usdTotal = settings.usdCapital + metrics.usdPnl;
  const combined = inrTotal + usdTotal * settings.fxRate;

  const exportData = () => {
    const data = { trades, settings, reviews, exportedAt: new Date().toISOString(), version: 10 };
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
        if (data.settings) saveSettings(data.settings);
        if (data.reviews) saveReviews(data.reviews);
        alert("Imported successfully.");
      } catch { alert("Invalid backup file."); }
    };
    reader.readAsText(file);
  };

  const shared = { metrics, settings, trades, hideCapital, hideMode, combined, inrTotal, usdTotal, isMobile };

  return (
    <div style={{ background: C.bg, minHeight: "100vh", color: C.text, fontFamily: F_UI, display: "flex", flexDirection: isMobile ? "column" : "row", overflow: isMobile ? "visible" : "hidden" }}>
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
              <div style={{ fontSize: 10, color: metrics.inrPnl + metrics.usdPnl * settings.fxRate >= 0 ? C.green : C.red, fontFamily: F_MONO, marginTop: 2 }}>
                {dAmt(metrics.inrPnl + metrics.usdPnl * (settings.fxRate||100), "₹", hideCapital)} all time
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
                const cur = t.platform === "AB" ? "₹" : "$";
                return (
                  <div key={t.id} onClick={() => setPage("positions")} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "5px 0", cursor: "pointer", borderBottom: `1px solid ${C.border}` }}>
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
              <div style={{ fontSize: 13, fontWeight: 600, fontFamily: F_MONO, color: (metrics.todayInrPnl + metrics.todayUsdPnl * settings.fxRate) >= 0 ? C.green : C.red, marginTop: 2 }}>{dAmt(metrics.todayInrPnl + metrics.todayUsdPnl * settings.fxRate, "₹", hideCapital)}</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <Label style={{ fontSize: 9 }}>USD/INR</Label>
              <input type="number" value={settings.fxRate} onChange={e => saveSettings({ ...settings, fxRate: +e.target.value })} style={{ background: "transparent", border: "none", color: C.text, fontSize: 13, fontFamily: F_MONO, width: 56, textAlign: "right", outline: "none", marginTop: 2 }} />
            </div>
          </div>
        </div>

        <div style={{ padding: isMobile ? "16px" : "28px", minHeight: isMobile ? "calc(100vh - 160px)" : "auto" }}>
          {page === "dashboard" && <Dashboard metrics={metrics} settings={settings} saveSettings={saveSettings} trades={trades} hideCapital={hideCapital} hideMode={hideMode} combined={combined} inrTotal={inrTotal} usdTotal={usdTotal} isMobile={isMobile} setPage={setPage} setShowSettings={setShowSettings} />}
          {page === "trades" && <Journal trades={trades} saveTrades={saveTrades} settings={settings} hideCapital={hideCapital} isMobile={isMobile} />}
          {page === "import" && <Import trades={trades} saveTrades={saveTrades} setPage={setPage} settings={settings} />}
          {page === "calculator" && <Calculator settings={settings} trades={trades} saveTrades={saveTrades} setPage={setPage} hideCapital={hideCapital} isMobile={isMobile} recommendedRisk={metrics.recommendedRisk} />}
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
        <div style={{ fontSize: 9, color: C.textD, fontFamily: F_MONO, letterSpacing: 1.5, marginBottom: 18 }}>NSF² · v11</div>

        <Label style={{ marginBottom: 10 }}>Capital</Label>
        <div style={{ marginBottom: 14 }}><Label style={{ marginBottom: 6, fontSize: 9 }}>Total Capital (₹)</Label><Input type="number" value={s.totalCapital || ""} onChange={e => setS({ ...s, totalCapital: +e.target.value, inrCapital: +e.target.value, usdCapital: 0 })} placeholder="e.g. 1200000" /></div>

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
  const totalCapInr = settings.inrCapital + settings.usdCapital * settings.fxRate;
  const pnlInr = closed.reduce((a, t) => { const m = calcMetrics(t); return a + (t.platform === "AB" ? (m.pnl || 0) : (m.pnl || 0) * settings.fxRate); }, 0);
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
  const getNet = t => { const m = calcMetrics(t); const p = t.platform === "AB" ? (m.pnl||0) : (m.pnl||0)*settings.fxRate; return p - (calcCharges(t)?.totalInr||0); };
  const totalCapInr = settings.inrCapital + settings.usdCapital * settings.fxRate;
  const pnl = closed.reduce((a,t)=>a+getNet(t),0);
  const wins = closed.filter(t => getNet(t) > 0);
  const winRate = closed.length ? (wins.length/closed.length*100) : 0;
  const returnPct = totalCapInr > 0 ? (pnl/totalCapInr*100) : 0;
  const avgRR = closed.length ? closed.reduce((a,t)=>a+calcMetrics(t).rr,0)/closed.length : 0;

  // Auto-surface behaviour-flag patterns this week
  const flagCounts = {};
  closed.forEach(t => activeFlagsOf(t).forEach(f => { const base = f.split(" (")[0]; flagCounts[base] = (flagCounts[base]||0)+1; }));
  // Over-default-risk trades not graded A (discipline leak)
  const wTotalCap = (settings.totalCapital || settings.inrCapital || 0) + (settings.usdCapital || 0) * (settings.fxRate || 100);
  const wDefRisk = settings.defaultRiskPct ?? 1;
  const overRiskCount = closed.filter(t => {
    const entry = +t.entry, sl = +t.stopLoss, qty = +t.qty;
    const mult = +t.multiplier || CONTRACT_MULTIPLIERS[t.market] || 1;
    if (!entry || !sl || !qty || wTotalCap <= 0) return false;
    const riskInr = Math.abs(entry - sl) * qty * mult * (t.platform === "Exness" ? (settings.fxRate || 100) : 1);
    return (riskInr / wTotalCap) * 100 > wDefRisk + 0.05 && t.grade !== "A";
  }).length;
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

function Dashboard({ trades, settings, saveSettings, hideCapital, isMobile, setPage, setShowSettings }) {
  const [period, setPeriod] = useState("month");
  const [breakdownTab, setBreakdownTab] = useState("instrument");
  const [calMonth, setCalMonth] = useState(new Date().toISOString().slice(0,7));

  const closedTrades = trades.filter(t => t.status === "Closed" && !t.isPaper);

  // Period filter
  const now = new Date();
  const periodStart = { today: today(), week: weekStart(), month: now.toISOString().slice(0,7)+"-01", "3m": new Date(now - 90*864e5).toISOString().slice(0,10), ytd: now.getFullYear()+"-01-01", all: "2000-01-01" }[period];
  const filtered = closedTrades.filter(t => (t.exitDate || t.date) >= periodStart);

  // Stats
  const getNetPnl = t => {
    const gross = (t.pnl || 0);
    const ch = calcCharges(t);
    return gross - (ch?.totalInr || 0);
  };
  const totalNet = filtered.reduce((s, t) => s + getNetPnl(t), 0);
  const totalGross = filtered.reduce((s, t) => s + (t.pnl || 0), 0);
  const totalCharges = filtered.reduce((s, t) => s + (calcCharges(t)?.totalInr || 0), 0);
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
    const fxMul = t.platform === "Exness" ? (settings.fxRate || 100) : 1;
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


function PreTradeChecklistPopup({ trade, onConfirm, onCancel, isPaper }) {
  const [preTrade, setPreTrade] = useState(PRE_TRADE_CHECKLIST.reduce((a, c) => ({ ...a, [c.key]: false }), {}));
  const [tmplName, setTmplName] = useState("");
  const [showTmplInput, setShowTmplInput] = useState(false);
  const [conviction, setConviction] = useState(trade.conviction || 7);
  const count = Object.values(preTrade).filter(Boolean).length;
  const allChecked = count === PRE_TRADE_CHECKLIST.length;

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.92)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: 24, maxWidth: 480, width: "100%", maxHeight: "90vh", overflow: "auto" }}>
        <div style={{ fontSize: 11, letterSpacing: 3, color: isPaper ? C.textD : C.accent, textTransform: "uppercase", marginBottom: 4 }}>{isPaper ? "Paper Trade" : "Pre-Trade Check"}</div>
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>{trade.stockName || trade.market} · {trade.direction}</div>
        <div style={{ fontSize: 11, color: C.textD, fontFamily: F_MONO, marginBottom: 20 }}>Entry {trade.entry} · SL {trade.stopLoss} · {trade.qty} lots</div>

        {!isPaper && (
          <>
            <Label style={{ marginBottom: 12 }}>Checklist <span style={{ color: count === PRE_TRADE_CHECKLIST.length ? C.green : C.textD, fontFamily: F_MONO, fontSize: 10 }}>{count}/{PRE_TRADE_CHECKLIST.length}</span></Label>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 18 }}>
              {PRE_TRADE_CHECKLIST.map(c => (
                <div key={c.key} onClick={() => setPreTrade({ ...preTrade, [c.key]: !preTrade[c.key] })} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", background: preTrade[c.key] ? C.green + "10" : C.surface2, border: `1px solid ${preTrade[c.key] ? C.green + "40" : C.border}`, borderRadius: 6, cursor: "pointer" }}>
                  <div style={{ width: 16, height: 16, border: `2px solid ${preTrade[c.key] ? C.green : C.borderH}`, background: preTrade[c.key] ? C.green : "transparent", borderRadius: 3, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>{preTrade[c.key] && <span style={{ color: C.bg, fontSize: 10, fontWeight: 700 }}>✓</span>}</div>
                  <span style={{ fontSize: 13, color: preTrade[c.key] ? C.text : C.textM }}>{c.label}</span>
                </div>
              ))}
            </div>
          </>
        )}

        <Label style={{ marginBottom: 10 }}>Conviction</Label>
        <div style={{ display: "flex", gap: 4, marginBottom: 20 }}>
          {[1,2,3,4,5,6,7,8,9,10].map(n => (
            <button key={n} onClick={() => setConviction(n)} style={{ flex: 1, padding: "8px 0", background: conviction >= n ? (n >= 8 ? C.green + "30" : n >= 6 ? C.amber + "20" : C.red + "20") : C.surface2, color: conviction >= n ? (n >= 8 ? C.green : n >= 6 ? C.amber : C.red) : C.textD, border: `1px solid ${conviction >= n ? (n >= 8 ? C.green : n >= 6 ? C.amber : C.red) + "50" : C.border}`, borderRadius: 4, fontSize: 11, fontFamily: F_MONO, cursor: "pointer", fontWeight: 600 }}>{n}</button>
          ))}
        </div>
        <div style={{ fontSize: 11, color: conviction >= 8 ? C.green : conviction >= 6 ? C.amber : C.red, marginBottom: 20 }}>
          {conviction < 6 && !isPaper ? "⚠ Low conviction — consider skipping. Save as paper trade instead?" : conviction >= 8 ? "High conviction — go ahead" : "Medium conviction — double-check your setup"}
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <Btn variant="ghost" onClick={onCancel} size="lg" style={{ flex: 1 }}>Cancel</Btn>
          {!isPaper && conviction < 6 && (
            <Btn onClick={() => onConfirm({ preTrade, conviction, asPaper: true })} size="lg" style={{ flex: 1, color: C.textM, borderColor: C.border }}>Save as Paper</Btn>
          )}
          <Btn variant="primary" onClick={() => onConfirm({ preTrade, conviction, asPaper: isPaper })} size="lg" style={{ flex: 2 }} disabled={!isPaper && !allChecked}>
            {isPaper ? "Save Paper Trade" : allChecked ? "Save Real Trade" : `${count}/${PRE_TRADE_CHECKLIST.length} checked`}
          </Btn>
        </div>
      </div>
    </div>
  );
}

const PARTIAL_REASONS = ["Hit partial target", "Protecting profit", "Reducing size before news", "Trailing stop hit", "Uncertain — just reducing"];

const JOURNAL_QUESTIONS = [
  { key: "whyEntered", label: "Why did you enter?", placeholder: "Setup, trigger, bias…" },
  { key: "whatWentWrong", label: "What went wrong / right?", placeholder: "Execution, timing, size…" },
  { key: "whatLearned", label: "Key lesson", placeholder: "What would you do differently?" },
];

function Journal({ trades, saveTrades, settings, hideCapital, isMobile }) {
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

  const closedTrades = trades.filter(t => t.status === "Closed" && !t.isPaper);

  // Risk taken on a trade as % of total capital (entry-SL distance × qty × mult)
  const totalCap = (settings.totalCapital || settings.inrCapital || 0) + (settings.usdCapital || 0) * (settings.fxRate || 100);
  const defRisk = settings.defaultRiskPct ?? 1;
  const maxRisk = settings.maxRiskPct ?? 2.5;
  const tradeRiskPct = (t) => {
    const entry = +t.entry, sl = +t.stopLoss, qty = +t.qty;
    const mult = +t.multiplier || CONTRACT_MULTIPLIERS[t.market] || 1;
    if (!entry || !sl || !qty || totalCap <= 0) return null;
    const riskInr = Math.abs(entry - sl) * qty * mult * (t.platform === "Exness" ? (settings.fxRate || 100) : 1);
    return (riskInr / totalCap) * 100;
  };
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

  const getNet = t => (t.pnl||0) - (calcCharges(t)?.totalInr||0);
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
                        <span>{t.platform||"Kite"}</span>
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
                        <select value={t.setupTag||"NSP"} onChange={e => update(t.id, { setupTag: e.target.value })} style={{ ...sel, width: "100%", fontSize: 11 }}>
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
                          { label: "GROSS P&L", val: `₹${Math.round(t.pnl||0).toLocaleString("en-IN")}` },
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

  const getNet = t => (t.pnl||0) - (calcCharges(t)?.totalInr||0);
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

function Import({ trades, saveTrades, setPage, compact, settings = {} }) {
  const [tab, setTab] = useState("kite");
  const [status, setStatus] = useState(null);
  const [preview, setPreview] = useState([]);

  const parseKiteTradebook = (csvText) => {
    const lines = csvText.trim().split('\n');
    const headers = lines[0].split(',').map(h => h.trim().replace(/"/g,'').toLowerCase().replace(/ /g,'_'));
    const rows = lines.slice(1).map(line => {
      const vals = line.split(',').map(v => v.trim().replace(/"/g,''));
      return Object.fromEntries(headers.map((h,i) => [h, vals[i] || '']));
    });

    const getLotSize = (s) => {
      const base = s.replace(/\d{2}[A-Z]{3}.+$/, '').toUpperCase();
      const lots = { 'NIFTY':25,'BANKNIFTY':15,'FINNIFTY':40,'MIDCPNIFTY':75,'SENSEX':10 };
      return lots[base] || 1;
    };
    const isOpt = (s) => /\d+(CE|PE)$/i.test(s);

    // 1. Aggregate fills by order_id (collapse broker splits into one logical leg)
    const orders = {};
    rows.forEach(r => {
      const sym = r.symbol || r.trading_symbol || '';
      if (!sym) return;
      const qty = Math.abs(+r.quantity || 0);
      const price = +r.price || 0;
      if (!qty || !price) return;
      const tt = (r.trade_type || r.transaction_type || '').toUpperCase();
      const side = (tt === 'B' || tt === 'BUY') ? 'buy' : 'sell';
      const oid = r.order_id || r.trade_id || Math.random().toString(36);
      const dt = (r.order_execution_time || r.trade_date || '');
      const date = (r.trade_date || dt).slice(0,10);
      const time = dt.length > 10 ? dt.slice(11,16) : '00:00';
      const key = sym + '|' + oid + '|' + side;
      if (!orders[key]) orders[key] = { sym, side, qty: 0, val: 0, date, time, oid };
      orders[key].qty += qty;
      orders[key].val += qty * price;
      if ((date + time) < (orders[key].date + orders[key].time)) { orders[key].date = date; orders[key].time = time; }
    });

    // 2. Build chronological legs per symbol
    const bySym = {};
    Object.values(orders).forEach(o => {
      const leg = { sym: o.sym, side: o.side, qty: o.qty, price: o.val / o.qty, date: o.date, time: o.time };
      (bySym[o.sym] = bySym[o.sym] || []).push(leg);
    });

    const newTrades = [];
    const existingTradeIds = new Set(trades.map(t => t.tradeId).filter(Boolean));

    // 3. FIFO position reconstruction per symbol
    Object.entries(bySym).forEach(([sym, legs]) => {
      legs.sort((a,b) => (a.date + a.time).localeCompare(b.date + b.time));
      const lot = isOpt(sym) ? getLotSize(sym) : 1;
      let pos = null;
      const flush = () => {
        if (!pos || pos.entryLadder.length === 0) { pos = null; return; }
        const dir = pos.dir;
        const totEntryQty = pos.entryLadder.reduce((s,l)=>s+l.qty,0);
        const totExitQty = pos.exitLadder.reduce((s,l)=>s+l.qty,0);
        const avgEntry = pos.entryLadder.reduce((s,l)=>s+l.qty*l.price,0)/totEntryQty;
        const avgExit = totExitQty>0 ? pos.exitLadder.reduce((s,l)=>s+l.qty*l.price,0)/totExitQty : 0;
        const closedQty = Math.min(totEntryQty, totExitQty);
        const pnlPerUnit = dir === 'Long' ? (avgExit - avgEntry) : (avgEntry - avgExit);
        const pnl = avgExit ? pnlPerUnit * closedQty * lot : 0;
        const tradeId = (dir==='Long'?'L':'S') + '_' + sym + '_' + pos.entryLadder[0].date + '_' + pos.entryLadder[0].time + '_' + Math.round(avgEntry);
        if (!existingTradeIds.has(tradeId)) {
          newTrades.push({
            id: 'kite_' + Date.now() + '_' + Math.random().toString(36).slice(2),
            tradeId,
            date: pos.entryLadder[0].date,
            exitDate: pos.exitLadder.length ? pos.exitLadder[pos.exitLadder.length-1].date : pos.entryLadder[0].date,
            market: sym, stockName: sym, segment: isOpt(sym)?'FO':'COM',
            direction: dir,
            entry: String(Math.round(avgEntry*100)/100),
            exitPrice: avgExit ? String(Math.round(avgExit*100)/100) : '',
            stopLoss: '', target: '',
            qty: String(totEntryQty),
            multiplier: lot,
            setupTag: 'NSP', status: avgExit ? 'Closed' : 'Open',
            pnl: Math.round(pnl*100)/100,
            isOption: isOpt(sym), source: 'kite_import', platform: 'AB',
            conviction: 7, checklist: {}, mistakeTag: null, exitReason: 'Kite import',
            entryLegs: pos.entryLadder.map(l => ({ qty: l.qty, price: Math.round(l.price*100)/100, date: l.date, time: l.time })),
            exitLegs: pos.exitLadder.map(l => ({ qty: l.qty, price: Math.round(l.price*100)/100, date: l.date, time: l.time })),
            entryTime: pos.entryLadder[0].time,
          });
        }
        pos = null;
      };
      legs.forEach(leg => {
        if (!pos) { pos = { dir: leg.side === 'buy' ? 'Long' : 'Short', entryLadder: [leg], exitLadder: [], openQty: leg.qty }; return; }
        const adding = (pos.dir === 'Long' && leg.side === 'buy') || (pos.dir === 'Short' && leg.side === 'sell');
        if (adding) { pos.entryLadder.push(leg); pos.openQty += leg.qty; }
        else {
          pos.exitLadder.push(leg); pos.openQty -= leg.qty;
          if (pos.openQty <= 0.0000001) {
            const leftover = -pos.openQty;
            flush();
            if (leftover > 0.0000001) pos = { dir: leg.side === 'buy' ? 'Long' : 'Short', entryLadder: [{ ...leg, qty: leftover }], exitLadder: [], openQty: leftover };
          }
        }
      });
      flush();
    });

    return newTrades;
  };

  const handleFile = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const text = ev.target.result;
        const parsed = parseKiteTradebook(text);
        setPreview(parsed);
        setStatus(parsed.length > 0 ? `Found ${parsed.length} new trades to import` : 'No new trades found (duplicates skipped)');
      } catch(err) {
        setStatus('Error reading file: ' + err.message);
      }
    };
    reader.readAsText(file);
  };

  const doImport = () => {
    if (preview.length === 0) return;
    const flagged = detectBehaviourFlags(preview, trades, settings);
    saveTrades([...flagged, ...trades]);
    setStatus(`✓ Imported ${preview.length} trades successfully`);
    setPreview([]);
    if (setPage) setTimeout(() => setPage('dashboard'), 1500);
  };

  return (
    <div style={{ maxWidth: compact ? "100%" : 720 }}>
      <div style={{ background: compact ? "transparent" : C.surface, border: compact ? "none" : `1px solid ${C.border}`, borderRadius: 8, padding: compact ? 0 : 20, marginBottom: 12 }}>
        {!compact && <div style={{ fontSize: 14, fontWeight: 700, color: C.text, marginBottom: 6 }}>Import from Zerodha Kite</div>}
        {(() => {
          const imported = trades.filter(t => t.source === "kite_import");
          if (imported.length === 0) return null;
          const dates = imported.map(t => t.exitDate || t.date).filter(Boolean).sort();
          const latest = dates[dates.length - 1];
          return (
            <div style={{ fontSize: 11, color: C.textM, marginBottom: 12, padding: "8px 12px", background: C.surface2, borderRadius: 6, border: `1px solid ${C.border}` }}>
              Currently in app: <span style={{ color: C.text, fontWeight: 600 }}>{imported.length} imported trade{imported.length !== 1 ? "s" : ""}</span>{latest ? ` · latest ${latest}` : ""}. New uploads are added; duplicates are skipped automatically.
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

      {preview.length > 0 && (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16, marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div style={{ fontSize: 12, color: C.textD }}>{preview.length} trades ready to import</div>
            <button onClick={doImport} style={{ background: C.green, color: '#fff', border: 'none', borderRadius: 6, padding: '10px 20px', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Import All</button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 300, overflowY: 'auto' }}>
            {preview.slice(0, 20).map((t, i) => (
              <div key={i} style={{ display: 'flex', gap: 10, padding: '8px 10px', background: C.surface2, borderRadius: 5, fontSize: 11 }}>
                <span style={{ flex: 1, fontWeight: 600 }}>{t.stockName}</span>
                <span style={{ color: t.direction === 'Long' ? C.green : C.red }}>{t.direction}</span>
                <span style={{ color: C.textD }}>{t.date}</span>
                <span style={{ fontFamily: F_MONO, color: (t.pnl||0) >= 0 ? C.green : C.red, fontWeight: 700 }}>{(t.pnl||0) >= 0 ? '+' : ''}₹{Math.round(t.pnl||0).toLocaleString('en-IN')}</span>
              </div>
            ))}
            {preview.length > 20 && <div style={{ textAlign: 'center', color: C.textD, fontSize: 11, padding: 8 }}>+{preview.length - 20} more trades</div>}
          </div>
        </div>
      )}

      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: C.text }}>Existing data</div>
          <button onClick={() => {
            const closed = trades.filter(t => t.status === "Closed");
            const flagged = detectBehaviourFlags(closed, [], settings);
            saveTrades([...flagged, ...trades.filter(t => t.status !== "Closed")]);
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
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => { if (window.confirm('Delete all Kite imported trades?')) { saveTrades(trades.filter(t => t.source !== 'kite_import')); setStatus('Kite imports cleared'); }}} style={{ padding: '10px 14px', background: C.red+'15', border: `1px solid ${C.red}30`, borderRadius: 6, color: C.red, fontSize: 11, cursor: 'pointer' }}>Clear imports</button>
            <button onClick={() => { if (window.confirm('Delete ALL trades? This wipes everything and cannot be undone.')) { saveTrades([]); setStatus('All trades cleared'); }}} style={{ padding: '10px 14px', background: C.red+'25', border: `1px solid ${C.red}50`, borderRadius: 6, color: C.red, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>Clear ALL</button>
          </div>
        </div>
      </div>
    </div>
  );
}


function OptionsCalculator({ settings, hideCapital, isMobile, trades, saveTrades, setPage }) {
  const INSTRUMENTS = {
    "Nifty 50":    { lotSize: 65,  unit: "pts",   label: "Nifty 50",    priceLabel: "Index pts" },
    "BankNifty":   { lotSize: 15,  unit: "pts",   label: "Bank Nifty",  priceLabel: "Index pts" },
    "MCX Gold":    { lotSize: 100, unit: "₹/10g", label: "MCX Gold",    priceLabel: "₹ per 10g" },
    "MCX Silver":  { lotSize: 30,  unit: "₹/kg",  label: "MCX Silver",  priceLabel: "₹ per kg"  },
    "MCX Crude":   { lotSize: 100, unit: "₹/bbl", label: "MCX Crude",   priceLabel: "₹ per bbl" },
  };
  const STRATEGIES = [
    { id: "naked",   label: "Naked Buy",            legs: 1, dir: "both",    desc: "Buy 1 CE (bullish) or PE (bearish). Full upside, limited to premium paid.", best: "High conviction, wide moves, quick trades" },
    { id: "bcs",     label: "Bull Call Spread",     legs: 2, dir: "bullish", desc: "Buy lower CE + sell higher CE. Reduces cost, caps upside.", best: "Moderate bullish move, reduce premium outflow" },
    { id: "bps",     label: "Bear Put Spread",      legs: 2, dir: "bearish", desc: "Buy higher PE + sell lower PE. Reduces cost, caps downside profit.", best: "Moderate bearish move, reduce premium outflow" },
    { id: "bups",    label: "Bull Put Spread",      legs: 2, dir: "bullish", desc: "Sell higher PE + buy lower PE. Collect premium if bullish or sideways.", best: "Sideways to mildly bullish, income strategy" },
    { id: "becs",    label: "Bear Call Spread",     legs: 2, dir: "bearish", desc: "Sell lower CE + buy higher CE. Collect premium if bearish or sideways.", best: "Sideways to mildly bearish, income strategy" },
    { id: "bwb",     label: "Broken Wing Butterfly",legs: 3, dir: "both",    desc: "Buy + sell 2x at target + buy far protection. Skewed reward.", best: "Strong directional move to specific target" },
    { id: "ratio",   label: "Ratio Spread",         legs: 2, dir: "both",    desc: "Buy 1 + sell 2 higher strike. Lower cost, unlimited risk beyond 2nd strike.", best: "Strong move expected, willing to manage risk" },
  ];

  const [tab, setTab] = useState("setup");
  const [sizingMode, setSizingMode] = useState("inr");
  const [sizingRiskPct, setSizingRiskPct] = useState(1);
  const [manualLots, setManualLots] = useState("");
  const [lotsMode, setLotsMode] = useState("auto"); // "auto" | "manual"
  const [warnToggles, setWarnToggles] = useState(() => {
    try { return JSON.parse(localStorage.getItem("nsf_opt_warns") || '{"soldStrike":true,"rr":true,"theta":true}'); } catch(e) { return { soldStrike: true, rr: true, theta: true }; }
  });
  const saveWarnToggles = (t) => { setWarnToggles(t); try { localStorage.setItem("nsf_opt_warns", JSON.stringify(t)); } catch(e) {} };
  const [inst, setInst] = useState("Nifty 50");
  const [dir, setDir] = useState("Bullish");
  const [entry, setEntry] = useState("23500");
  const [sl, setSl] = useState("23255");
  const [target, setTarget] = useState("24600");
  const [strategy, setStrategy] = useState("bcs");
  const [daysHold, setDaysHold] = useState(14);
  const [maxLoss, setMaxLoss] = useState("200000");
  const [prems, setPrems] = useState({ leg1: "640", leg2: "145", leg3: "30" });
  const [strikes, setStrikes] = useState({ leg1: "23500", leg2: "24500", leg3: "25000" });
  const [sliderPrice, setSliderPrice] = useState(23500);

  const info = INSTRUMENTS[inst];
  const entryN = +entry || 0, slN = +sl || 0, targetN = +target || 0;
  const slDist = Math.abs(entryN - slN);
  const targetDist = Math.abs(targetN - entryN);
  const rrPts = slDist > 0 ? (targetDist / slDist).toFixed(1) : "—";
  const effectiveRR = +rrPts || 0; // numeric version for comparisons
  const optionMarketName = `${inst} ${strategy.toUpperCase()} ${dir === "Bullish" ? "CE" : "PE"}`;
  const isCall = dir === "Bullish";

  // Delta estimator
  const getDelta = (optionStrike, underlying) => {
    const dist = Math.abs(optionStrike - underlying);
    if (dist < 200) return 0.50;
    if (dist < 500) return 0.32;
    if (dist < 1000) return 0.17;
    return 0.07;
  };

  // P&L for a price level
  const calcPnlAtPrice = (price, expiry = false) => {
    const p1 = +prems.leg1 || 0, p2 = +prems.leg2 || 0, p3 = +prems.leg3 || 0;
    const s1 = +strikes.leg1 || entryN, s2 = +strikes.leg2 || (entryN + 1000), s3 = +strikes.leg3 || (entryN + 1500);
    const d1 = getDelta(s1, price), d2 = getDelta(s2, price);
    const slDistMove = Math.abs(price - entryN);

    if (strategy === "naked") {
      if (expiry) return isCall ? Math.max(0, price - s1) - p1 : Math.max(0, s1 - price) - p1;
      return isCall ? d1 * (price - entryN) * 0.85 - (p1 * 0.08) : d1 * (entryN - price) * 0.85 - (p1 * 0.08);
    }
    if (strategy === "bcs") {
      const longPnl = expiry ? Math.max(0, price - s1) - p1 : d1 * (price - entryN) * 0.85;
      const shortPnl = expiry ? p2 - Math.max(0, price - s2) : p2 - (d2 * (price - entryN) * 0.5 + (p2 * 0.05));
      return longPnl + shortPnl;
    }
    if (strategy === "bps") {
      const longPnl = expiry ? Math.max(0, s1 - price) - p1 : d1 * (entryN - price) * 0.85;
      const shortPnl = expiry ? p2 - Math.max(0, s2 - price) : p2 - (d2 * (entryN - price) * 0.5 + (p2 * 0.05));
      return longPnl + shortPnl;
    }
    if (strategy === "ratio") {
      const longPnl = expiry ? Math.max(0, price - s1) - p1 : d1 * (price - entryN) * 0.85;
      const shortPnl = expiry ? 2 * (p2 - Math.max(0, price - s2)) : 2 * (p2 - d2 * (price - entryN) * 0.5);
      return longPnl + shortPnl;
    }
    if (strategy === "bups") {
      // Bull Put Spread: sell higher PE + buy lower PE (credit spread)
      const creditRecvd = p1 - p2; // net credit received
      const shortPut = expiry ? p1 - Math.max(0, s1 - price) : p1 - d1 * Math.max(0, entryN - price) * 0.5;
      const longPut = expiry ? Math.max(0, s2 - price) - p2 : d2 * Math.max(0, entryN - price) * 0.85 - p2;
      return shortPut - longPut;
    }
    if (strategy === "becs") {
      // Bear Call Spread: sell lower CE + buy higher CE (credit spread)
      const shortCall = expiry ? p1 - Math.max(0, price - s1) : p1 - d1 * Math.max(0, price - entryN) * 0.5;
      const longCall = expiry ? Math.max(0, price - s2) - p2 : d2 * Math.max(0, price - entryN) * 0.85 - p2;
      return shortCall - longCall;
    }
    if (strategy === "bwb") {
      const longPnl = expiry ? Math.max(0, price - s1) - p1 : d1 * (price - entryN) * 0.85;
      const shortPnl = expiry ? 2 * (p2 - Math.max(0, price - s2)) : 2 * (p2 - d2 * (price - entryN) * 0.5);
      const protPnl = expiry ? Math.max(0, price - s3) - p3 : getDelta(s3, price) * (price - entryN) * 0.6;
      return longPnl + shortPnl + protPnl;
    }
    return 0;
  };

  // Net cost per unit
  const netCost = (() => {
    const p1 = +prems.leg1 || 0, p2 = +prems.leg2 || 0, p3 = +prems.leg3 || 0;
    let raw;
    if (strategy === "naked") raw = p1;
    else if (strategy === "bcs" || strategy === "bps") raw = p1 - p2;
    else if (strategy === "bups" || strategy === "becs") raw = -(p1 - p2);
    else if (strategy === "ratio") raw = p1 - 2 * p2;
    else if (strategy === "bwb") raw = p1 + p3 - 2 * p2;
    else raw = p1;
    return Math.round(raw * 100) / 100; // fix floating point
  })();

  const capitalPerLot = netCost * info.lotSize;
  const maxLossN = +maxLoss || 0;

  // Lot sizing
  const slPnlPerUnit = Math.abs(calcPnlAtPrice(slN, false));
  const slPnlPerLot = slPnlPerUnit * info.lotSize;
  const lotsRecAuto = slPnlPerLot > 0 ? Math.floor(maxLossN / slPnlPerLot) : 0;
  const lotsRec = lotsMode === "manual" && +manualLots > 0 ? +manualLots : lotsRecAuto;
  const totalCapital = lotsRec * capitalPerLot;
  const actualSLLoss = lotsRec * slPnlPerLot;
  const targetProfitTotal = lotsRec * Math.abs(calcPnlAtPrice(targetN, false)) * info.lotSize;

  // P&L table levels
  const levels = [
    { label: "Stop Loss", price: slN },
    { label: "Entry", price: entryN },
    { label: "25% to Target", price: entryN + (targetN - entryN) * 0.25 },
    { label: "50% to Target", price: entryN + (targetN - entryN) * 0.5 },
    { label: "75% to Target", price: entryN + (targetN - entryN) * 0.75 },
    { label: "Target", price: targetN },
    { label: "+20% Beyond", price: entryN + (targetN - entryN) * 1.2 },
  ];

  // Theta burn
  const daysToExpiry = 30;
  const thetaPerDay = ((netCost * 0.6) / daysToExpiry).toFixed(1);
  const daysTo30pct = netCost > 0 ? Math.floor((netCost * 0.3) / (+thetaPerDay || 1)) : 0;
  const capitalEff = capitalPerLot > 0 ? ((Math.abs(calcPnlAtPrice(targetN, false)) * info.lotSize) / capitalPerLot * 100).toFixed(0) : 0;

  // Warnings (toggleable)
  const warnings = [];
  const s2 = +strikes.leg2;
  if (warnToggles.soldStrike && (strategy === "bcs" || strategy === "ratio") && s2 > 0 && s2 < targetN) warnings.push({ type: "red", msg: `⚠ Sold strike ${s2} is below your target ${targetN}. Gains capped at ₹${((s2 - entryN) * info.lotSize).toLocaleString("en-IN")} per lot.` });
  if (warnToggles.rr && +rrPts > 0 && +rrPts < 2) warnings.push({ type: "amber", msg: `⚠ R:R is only 1:${rrPts}. Consider adjusting target or strategy.` });
  if (warnToggles.theta && daysHold > 21) warnings.push({ type: "amber", msg: `⚠ Holding ${daysHold} days — theta decay accelerates in last 21 days before expiry.` });

  const fmtInr = (n) => {
    const abs = Math.abs(n);
    const formatted = abs >= 100000 ? `₹${(abs/100000).toFixed(1)}L` : abs >= 1000 ? `₹${(abs/1000).toFixed(1)}K` : `₹${abs.toFixed(0)}`;
    return n < 0 ? `-${formatted}` : formatted;
  };

  const pnlColor = (n) => n > 0 ? C.green : n < 0 ? C.red : C.textD;
  const numLegs = { naked: 1, bcs: 2, bps: 2, ratio: 2, bwb: 3 };
  const legLabels = {
    naked: ["Buy CE/PE"],
    bcs:   ["Buy CE (lower strike)", "Sell CE (higher strike)"],
    bps:   ["Buy PE (higher strike)", "Sell PE (lower strike)"],
    bups:  ["Sell PE (higher strike)", "Buy PE (lower strike, protection)"],
    becs:  ["Sell CE (lower strike)", "Buy CE (higher strike, protection)"],
    ratio: ["Buy CE", "Sell 2× CE (higher)"],
    bwb:   ["Buy CE", "Sell 2× CE (at target)", "Buy CE (far protection)"],
  };

  const TABS = [
    { id: "setup", label: "Setup" },
    { id: "strategy", label: "Strategy" },
    { id: "sizing", label: "Sizing" },
    { id: "pnl", label: "P&L" },
    { id: "whatif", label: "What-if" },
  ];

  return (
    <div style={{ maxWidth: 720, paddingBottom: 80 }}>
      {/* Tab navigation */}
      <div style={{ display: "flex", gap: 4, marginBottom: 14, overflowX: "auto", paddingBottom: 2 }}>
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)} style={{ padding: "8px 14px", background: tab === t.id ? C.accent : C.surface, color: tab === t.id ? C.bg : C.textM, border: `1px solid ${tab === t.id ? C.accent : C.border}`, borderRadius: 20, fontSize: 12, fontFamily: F_UI, cursor: "pointer", fontWeight: tab === t.id ? 700 : 400, whiteSpace: "nowrap", flexShrink: 0 }}>{t.label}</button>
        ))}
      </div>

      {/* Warnings */}
      {warnings.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
          {warnings.map((w, i) => (
            <div key={i} style={{ background: w.type === "red" ? C.red+"15" : C.amber+"15", border: `1px solid ${w.type === "red" ? C.red+"60" : C.amber+"60"}`, borderRadius: 6, padding: "10px 14px", fontSize: 12, color: w.type === "red" ? C.red : C.amber }}>{w.msg}</div>
          ))}
        </div>
      )}

      {/* ── SETUP TAB ── */}
      {tab === "setup" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
            <Label style={{ marginBottom: 10 }}>Instrument</Label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {Object.keys(INSTRUMENTS).map(k => (
                <button key={k} onClick={() => setInst(k)} style={{ padding: "9px 14px", background: inst === k ? C.accent : C.surface2, color: inst === k ? C.bg : C.textM, border: `1px solid ${inst === k ? C.accent : C.border}`, borderRadius: 6, fontSize: 12, fontFamily: F_UI, cursor: "pointer", fontWeight: inst === k ? 700 : 400 }}>{INSTRUMENTS[k].label}</button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              {["Bullish","Bearish"].map(d => (
                <button key={d} onClick={() => setDir(d)} style={{ flex: 1, padding: "11px 0", background: dir === d ? (d==="Bullish" ? C.green+"20" : C.red+"20") : C.surface2, color: dir === d ? (d==="Bullish" ? C.green : C.red) : C.textD, border: `1.5px solid ${dir === d ? (d==="Bullish" ? C.green : C.red) : C.border}`, borderRadius: 6, fontSize: 13, fontWeight: 700, fontFamily: F_UI, cursor: "pointer" }}>{d}</button>
              ))}
            </div>
          </div>

          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
            <Label style={{ marginBottom: 12 }}>Trade Parameters ({info.priceLabel})</Label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
              {[["Entry", entry, setEntry], ["Stop Loss", sl, setSl], ["Target", target, setTarget]].map(([label, val, setter]) => (
                <div key={label}>
                  <Label style={{ marginBottom: 5, fontSize: 10 }}>{label}</Label>
                  <Input type="number" value={val} onChange={e => setter(e.target.value)} placeholder="0" />
                </div>
              ))}
            </div>
            {entryN > 0 && slN > 0 && targetN > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8, marginTop: 12 }}>
                {[
                  { label: "SL Distance", value: `${slDist} pts` },
                  { label: "Target Dist", value: `${targetDist} pts` },
                  { label: "R:R", value: `1:${rrPts}`, color: +rrPts >= 3 ? C.green : C.amber },
                ].map(s => (
                  <div key={s.label} style={{ background: C.surface2, borderRadius: 6, padding: "8px 10px" }}>
                    <div style={{ fontSize: 9, color: C.textD }}>{s.label}</div>
                    <div style={{ fontSize: 14, color: s.color || C.text, fontFamily: F_MONO, fontWeight: 700, marginTop: 2 }}>{s.value}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <Label>Days to Hold</Label>
              <span style={{ fontSize: 16, color: C.accent, fontFamily: F_MONO, fontWeight: 700 }}>{daysHold}d</span>
            </div>
            <input type="range" min="1" max="45" value={daysHold} onChange={e => setDaysHold(+e.target.value)} style={{ width: "100%", accentColor: C.accent }} />
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: C.textD, marginTop: 4 }}>
              <span>1d</span><span style={{ color: C.amber }}>21d (theta risk)</span><span>45d</span>
            </div>
          </div>
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 14 }}>
            <Label style={{ marginBottom: 10 }}>Active Warnings</Label>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {[
                { key: "soldStrike", label: "Sold strike below target", desc: "Warns when your sold strike caps your profit before target" },
                { key: "rr", label: "Low R:R (below 1:2)", desc: "Warns when risk-reward is below minimum" },
                { key: "theta", label: "Theta decay (>21 days)", desc: "Warns when holding period risks heavy time decay" },
              ].map(w => (
                <div key={w.key} onClick={() => saveWarnToggles({ ...warnToggles, [w.key]: !warnToggles[w.key] })} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", background: C.surface2, borderRadius: 6, cursor: "pointer" }}>
                  <div style={{ width: 36, height: 20, borderRadius: 10, background: warnToggles[w.key] ? C.accent : C.surface3, border: `1px solid ${C.border}`, position: "relative", flexShrink: 0, transition: "background 0.2s" }}>
                    <div style={{ width: 14, height: 14, borderRadius: 7, background: C.text, position: "absolute", top: 2, left: warnToggles[w.key] ? 18 : 2, transition: "left 0.2s" }} />
                  </div>
                  <div>
                    <div style={{ fontSize: 12, color: C.text, fontWeight: 600 }}>{w.label}</div>
                    <div style={{ fontSize: 10, color: C.textD, marginTop: 1 }}>{w.desc}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <Btn variant="primary" onClick={() => setTab("strategy")} size="lg" style={{ minWidth: 140 }}>Next: Strategy →</Btn>
          </div>
        </div>
      )}

      {/* ── STRATEGY TAB ── */}
      {tab === "strategy" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>

          {/* Auto-recommendation */}
          {(() => {
            const rec = +rrPts >= 3
              ? (dir === "Bullish" ? "bcs" : "bps")
              : (dir === "Bullish" ? "bups" : "becs");
            const recLabel = STRATEGIES.find(s => s.id === rec)?.label;
            return (
              <div style={{ background: C.green+"10", border: `1px solid ${C.green}40`, borderRadius: 8, padding: "12px 16px", display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ fontSize: 20 }}>✦</div>
                <div>
                  <div style={{ fontSize: 11, color: C.green, fontWeight: 700, letterSpacing: 1 }}>RECOMMENDED FOR YOUR SETUP</div>
                  <div style={{ fontSize: 15, color: C.text, fontWeight: 700, marginTop: 2 }}>{recLabel}</div>
                  <div style={{ fontSize: 11, color: C.textD, marginTop: 2 }}>
                    {+rrPts >= 3 ? "Your R:R is strong — debit spread locks in defined risk with good reward" : "Moderate R:R — credit spread lets you profit from time decay + direction"}
                  </div>
                </div>
              </div>
            );
          })()}

          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
            <Label style={{ marginBottom: 4 }}>All Strategies</Label>
            <div style={{ fontSize: 10, color: C.textD, marginBottom: 12 }}>Tap to select · ✦ = recommended for your setup</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {STRATEGIES.filter(s => s.dir === "both" || s.dir === (dir === "Bullish" ? "bullish" : "bearish")).map(s => {
                const isRec = (+rrPts >= 3 ? (dir === "Bullish" ? "bcs" : "bps") : (dir === "Bullish" ? "bups" : "becs")) === s.id;
                const isSelected = strategy === s.id;
                // Compute quick metrics for this strategy
                const p1est = +prems.leg1 || 100, p2est = +prems.leg2 || 40;
                const netC = Math.round((s.id === "naked" ? p1est : (s.id === "bups" || s.id === "becs") ? -(p1est - p2est) : p1est - p2est) * 100) / 100;
                const maxProfit = s.id === "naked" ? "Unlimited" : s.id === "bups" || s.id === "becs" ? `₹${((p1est - p2est) * info.lotSize).toFixed(0)}` : `₹${((slDist * effectiveRR || (p1est * 2)) * info.lotSize).toFixed(0)}`;
                const maxLossLabel = s.id === "bups" || s.id === "becs" ? `₹${((slDist || 200) * info.lotSize).toFixed(0)}` : `₹${(netC * info.lotSize).toFixed(0)}`;
                const be = s.id === "bcs" ? `${entryN + netC}` : s.id === "bps" ? `${entryN - netC}` : s.id === "bups" ? `${(+strikes.leg1 || entryN) - (p1est - p2est)}` : s.id === "becs" ? `${(+strikes.leg1 || entryN) + (p1est - p2est)}` : s.id === "naked" ? `${dir === "Bullish" ? entryN + p1est : entryN - p1est}` : "—";
                return (
                  <button key={s.id} onClick={() => setStrategy(s.id)} style={{ background: isSelected ? C.accent+"18" : C.surface2, border: `2px solid ${isSelected ? C.accent : isRec ? C.green+"60" : C.border}`, borderRadius: 8, padding: "12px 14px", cursor: "pointer", textAlign: "left" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 6 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        {isRec && <span style={{ fontSize: 12, color: C.green }}>✦</span>}
                        <span style={{ fontSize: 14, color: isSelected ? C.accent : C.text, fontWeight: 700 }}>{s.label}</span>
                        <span style={{ fontSize: 10, color: C.textD, background: C.surface, borderRadius: 4, padding: "2px 6px" }}>{s.legs} leg{s.legs > 1 ? "s" : ""}</span>
                      </div>
                      {isSelected && <span style={{ fontSize: 10, color: C.accent, fontWeight: 700 }}>SELECTED</span>}
                    </div>
                    <div style={{ fontSize: 11, color: C.textD, marginBottom: 8 }}>{s.desc}</div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 6 }}>
                      <div style={{ background: C.surface, borderRadius: 4, padding: "5px 8px" }}>
                        <div style={{ fontSize: 9, color: C.textD }}>NET COST</div>
                        <div style={{ fontSize: 11, color: netC <= 0 ? C.green : C.amber, fontFamily: F_MONO, fontWeight: 600 }}>{netC <= 0 ? `+₹${Math.abs(netC).toFixed(2)}` : `₹${netC.toFixed(2)}`}/unit</div>
                      </div>
                      <div style={{ background: C.surface, borderRadius: 4, padding: "5px 8px" }}>
                        <div style={{ fontSize: 9, color: C.textD }}>BREAKEVEN</div>
                        <div style={{ fontSize: 11, color: C.text, fontFamily: F_MONO, fontWeight: 600 }}>{be}</div>
                      </div>
                      <div style={{ background: C.surface, borderRadius: 4, padding: "5px 8px" }}>
                        <div style={{ fontSize: 9, color: C.textD }}>BEST FOR</div>
                        <div style={{ fontSize: 10, color: C.textD, lineHeight: 1.3 }}>{s.best.split(",")[0]}</div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
            <Label style={{ marginBottom: 12 }}>Enter Premiums</Label>
            {(legLabels[strategy] || []).map((leg, i) => {
              const key = `leg${i+1}`;
              return (
                <div key={key} style={{ marginBottom: 12 }}>
                  <Label style={{ marginBottom: 6, fontSize: 10 }}>{leg}</Label>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <div>
                      <Label style={{ marginBottom: 4, fontSize: 9 }}>Strike</Label>
                      <Input type="number" value={strikes[key]} onChange={e => setStrikes(prev => ({ ...prev, [key]: e.target.value }))} placeholder="Strike" />
                    </div>
                    <div>
                      <Label style={{ marginBottom: 4, fontSize: 9 }}>Premium ₹</Label>
                      <div style={{ display: "flex", gap: 4 }}>
                        <button onClick={() => {
                          const cur = +prems[key] || 0;
                          const step = cur < 50 ? 1 : cur < 200 ? 5 : 10;
                          setPrems(prev => ({ ...prev, [key]: String(Math.max(0, cur - step)) }));
                        }} style={{ padding: "11px 14px", background: C.surface2, border: `1px solid ${C.border}`, borderRadius: 5, color: C.textM, cursor: "pointer", fontSize: 16, lineHeight: 1, fontWeight: 700 }}>−</button>
                        <Input type="number" value={prems[key]} onChange={e => setPrems(prev => ({ ...prev, [key]: e.target.value }))} placeholder="₹" style={{ textAlign: "center" }} />
                        <button onClick={() => {
                          const cur = +prems[key] || 0;
                          const step = cur < 50 ? 1 : cur < 200 ? 5 : 10;
                          setPrems(prev => ({ ...prev, [key]: String(cur + step) }));
                        }} style={{ padding: "11px 14px", background: C.surface2, border: `1px solid ${C.border}`, borderRadius: 5, color: C.textM, cursor: "pointer", fontSize: 16, lineHeight: 1, fontWeight: 700 }}>+</button>
                      </div>
                      <div style={{ fontSize: 9, color: C.textD, marginTop: 3 }}>step: {(+prems[key]||0) < 50 ? "±1" : (+prems[key]||0) < 200 ? "±5" : "±10"}</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {(netCost !== 0 || strategy === "bups" || strategy === "becs") && (
            <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1, marginBottom: 10 }}>STRATEGY SUMMARY</div>
              {/* Breakeven */}
              {entryN > 0 && (
                <div style={{ background: C.amber+"10", border: `1px solid ${C.amber}30`, borderRadius: 6, padding: "10px 14px", marginBottom: 12 }}>
                  <div style={{ fontSize: 10, color: C.amber, fontWeight: 700, marginBottom: 2 }}>BREAKEVEN AT EXPIRY</div>
                  <div style={{ fontSize: 18, color: C.text, fontFamily: F_MONO, fontWeight: 700 }}>
                    {strategy === "bcs" ? (entryN + Math.abs(netCost)).toFixed(0) :
                     strategy === "bps" ? (entryN - Math.abs(netCost)).toFixed(0) :
                     strategy === "bups" ? ((+strikes.leg1 || entryN) - (+prems.leg1 - +prems.leg2 || 0)).toFixed(0) :
                     strategy === "becs" ? ((+strikes.leg1 || entryN) + (+prems.leg1 - +prems.leg2 || 0)).toFixed(0) :
                     strategy === "naked" ? (dir === "Bullish" ? entryN + (+prems.leg1||0) : entryN - (+prems.leg1||0)).toFixed(0) : "—"}
                  </div>
                  <div style={{ fontSize: 10, color: C.textD, marginTop: 2 }}>
                    {strategy === "bups" || strategy === "becs" ? "You profit if underlying stays on correct side" : `${inst} needs to move ${Math.abs(netCost).toFixed(0)} pts from entry`}
                  </div>
                </div>
              )}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                {[
                  { label: "Net Cost / Unit", value: `₹${netCost}` },
                  { label: "Per Lot", value: fmtInr(capitalPerLot) },
                  { label: "Theta / Day", value: `₹${thetaPerDay}/unit`, color: C.red },
                  { label: "Days before 30% lost", value: `${daysTo30pct}d`, color: daysTo30pct < daysHold ? C.amber : C.green },
                  { label: "Capital Efficiency", value: `${capitalEff}%`, color: +capitalEff >= 50 ? C.green : C.textM },
                  { label: "Margin saving (basket)", value: "~40-60%", color: C.green },
                ].map(s => (
                  <div key={s.label} style={{ background: C.surface2, borderRadius: 6, padding: "10px 12px" }}>
                    <div style={{ fontSize: 9, color: C.textD }}>{s.label}</div>
                    <div style={{ fontSize: 14, color: s.color || C.text, fontFamily: F_MONO, fontWeight: 700, marginTop: 3 }}>{s.value}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <Btn variant="primary" onClick={() => setTab("sizing")} size="lg" style={{ minWidth: 140 }}>Next: Sizing →</Btn>
          </div>
        </div>
      )}

      {/* ── SIZING TAB ── */}
      {tab === "sizing" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <Label>Max Loss</Label>
              <div style={{ display: "flex", gap: 0, border: `1px solid ${C.border}`, borderRadius: 5, overflow: "hidden" }}>
                <button onClick={() => setSizingMode("inr")} style={{ padding: "5px 12px", background: sizingMode === "inr" ? C.accent : C.surface2, color: sizingMode === "inr" ? C.bg : C.textM, border: "none", fontSize: 11, fontFamily: F_UI, cursor: "pointer", fontWeight: sizingMode === "inr" ? 700 : 400 }}>₹ Amount</button>
                <button onClick={() => setSizingMode("pct")} style={{ padding: "5px 12px", background: sizingMode === "pct" ? C.accent : C.surface2, color: sizingMode === "pct" ? C.bg : C.textM, border: "none", fontSize: 11, fontFamily: F_UI, cursor: "pointer", fontWeight: sizingMode === "pct" ? 700 : 400 }}>Risk %</button>
              </div>
            </div>
            {sizingMode === "pct" ? (
              <div>
                <div style={{ display: "flex", gap: 4, marginBottom: 8 }}>
                  {[0.25, 0.5, 1, 1.5, 2, 2.5].map(r => {
                    const capInr = (settings.inrCapital || 0) + (settings.usdCapital || 0) * (settings.fxRate || 100);
                    const isActive = sizingRiskPct === r;
                    return (
                      <button key={r} onClick={() => { setSizingRiskPct(r); setMaxLoss(String(Math.round(capInr * r / 100))); }} style={{ flex: 1, padding: "9px 0", background: isActive ? C.accent : C.surface2, color: isActive ? C.bg : C.textM, border: `1px solid ${isActive ? C.accent : C.border}`, borderRadius: 4, fontSize: 10, fontFamily: F_MONO, cursor: "pointer", fontWeight: 600 }}>{r}%</button>
                    );
                  })}
                </div>
                <div style={{ background: C.surface2, borderRadius: 6, padding: "10px 14px", fontSize: 14, color: C.accent, fontFamily: F_MONO, fontWeight: 700 }}>
                  Max Loss = ₹{parseInt(maxLoss || 0).toLocaleString("en-IN")}
                </div>
              </div>
            ) : (
              <Input type="number" value={maxLoss} onChange={e => setMaxLoss(e.target.value)} placeholder="e.g. 200000" style={{ fontSize: 18 }} />
            )}
            <div style={{ fontSize: 11, color: C.textD, marginTop: 6 }}>Position sized so SL hits exactly this loss</div>
          </div>

          {/* Manual lot override */}
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <Label>Lots</Label>
              <div style={{ display: "flex", gap: 0, border: `1px solid ${C.border}`, borderRadius: 5, overflow: "hidden" }}>
                <button onClick={() => setLotsMode("auto")} style={{ padding: "5px 12px", background: lotsMode === "auto" ? C.accent : C.surface2, color: lotsMode === "auto" ? C.bg : C.textM, border: "none", fontSize: 11, fontFamily: F_UI, cursor: "pointer", fontWeight: lotsMode === "auto" ? 700 : 400 }}>Auto</button>
                <button onClick={() => setLotsMode("manual")} style={{ padding: "5px 12px", background: lotsMode === "manual" ? C.accent : C.surface2, color: lotsMode === "manual" ? C.bg : C.textM, border: "none", fontSize: 11, fontFamily: F_UI, cursor: "pointer", fontWeight: lotsMode === "manual" ? 700 : 400 }}>Manual</button>
              </div>
            </div>
            {lotsMode === "manual" ? (
              <Input type="number" value={manualLots} onChange={e => setManualLots(e.target.value)} placeholder={`Auto: ${lotsRecAuto} lots`} style={{ fontSize: 18 }} />
            ) : (
              <div style={{ background: C.surface2, borderRadius: 6, padding: "12px 14px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 11, color: C.textD }}>From max loss ÷ loss per lot</span>
                <span style={{ fontSize: 28, color: C.accent, fontFamily: F_MONO, fontWeight: 700 }}>{lotsRecAuto}</span>
              </div>
            )}
          </div>

          {lotsRec > 0 && (
            <>
              <div style={{ background: C.surface, border: `2px solid ${C.accent}40`, borderRadius: 10, padding: 20 }}>
                <div style={{ fontSize: 10, color: C.textD, letterSpacing: 1.5, marginBottom: 12 }}>RECOMMENDED POSITION</div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  {[
                    { label: "Lots", value: String(lotsRec), color: C.accent, big: true },
                    { label: "Total Capital", value: fmtInr(totalCapital), color: C.amber },
                    { label: "Max Loss at SL", value: fmtInr(-actualSLLoss), color: C.red },
                    { label: "Target Profit", value: fmtInr(targetProfitTotal), color: C.green },
                    { label: "Lot Size", value: `${info.lotSize} units`, color: C.textM },
                    { label: "Loss per Lot", value: fmtInr(-slPnlPerLot), color: C.red },
                  ].map(s => (
                    <div key={s.label} style={{ background: C.surface2, borderRadius: 8, padding: "12px 14px" }}>
                      <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1 }}>{s.label}</div>
                      <div style={{ fontSize: s.big ? 32 : 18, color: s.color, fontFamily: F_MONO, fontWeight: 700, marginTop: 4 }}>{s.value}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Add to Positions */}
          <div style={{ background: C.surface, border: `1px solid ${C.accent}40`, borderRadius: 8, padding: 16 }}>
            <div style={{ fontSize: 9, color: C.accent, letterSpacing: 1, marginBottom: 10 }}>ADD TO POSITIONS</div>
            <div style={{ fontSize: 12, color: C.textD, marginBottom: 12 }}>
              Save this as an options trade in Positions — {lotsRec} lot{lotsRec !== 1 ? "s" : ""} of {optionMarketName || (inst + " options")} @ {dir === "Bullish" ? "CE" : "PE"}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
              <div style={{ background: C.surface2, borderRadius: 6, padding: "8px 12px" }}>
                <div style={{ fontSize: 9, color: C.textD }}>STRATEGY</div>
                <div style={{ fontSize: 12, color: C.text, fontWeight: 600, marginTop: 2 }}>{STRATEGIES.find(s => s.id === strategy)?.label}</div>
              </div>
              <div style={{ background: C.surface2, borderRadius: 6, padding: "8px 12px" }}>
                <div style={{ fontSize: 9, color: C.textD }}>NET PREMIUM</div>
                <div style={{ fontSize: 12, color: C.text, fontWeight: 600, fontFamily: F_MONO, marginTop: 2 }}>₹{netCost.toFixed(2)}/unit</div>
              </div>
            </div>
            <Btn variant="primary" size="lg" style={{ width: "100%", opacity: lotsRec <= 0 ? 0.5 : 1 }} onClick={() => {
              try {
              if (!saveTrades || lotsRec <= 0) { alert("Enter max loss above to calculate lots"); return; }
              const mktName = `${inst} ${STRATEGIES.find(s => s.id === strategy)?.label} ${dir === "Bullish" ? "CE" : "PE"}`;
              const newTrade = {
                id: "trade_" + Date.now(),
                date: today(),
                market: ALL_OPTIONS.includes(inst + " Options") ? inst + " Options" : "Stock Options",
                platform: "AB",
                direction: dir === "Bullish" ? "Long" : "Short",
                entry: prems.leg1,
                stopLoss: (Math.max(0, +prems.leg1 - (slDist > 0 ? slDist * 0.3 : +prems.leg1 * 0.5))).toFixed(1),
                target: (calcPnlAtPrice(targetN, true) > 0 ? (+prems.leg1 + calcPnlAtPrice(targetN, true)).toFixed(0) : ""),
                qty: String(lotsRec),
                multiplier: info.lotSize,
                stockName: mktName,
                setupTag: SETUP_TAGS[0],
                status: "Pending",
                isOption: true,
                optionSubmarket: inst + " Options",
                optionSide: dir === "Bullish" ? "CE" : "PE",
                optionStrategy: strategy,
                netPremium: netCost,
                capitalUsed: String(Math.round(Math.abs(netCost) * lotsRec * info.lotSize)),
                optionRiskAmt: String(Math.round(slPnlPerLot * lotsRec)),
                  optionTargetAmt: String(Math.round(targetProfitTotal)),
                optionTargetAmt: String(Math.round(Math.abs(calcPnlAtPrice(targetN, false)) * info.lotSize * lotsRec)),
                legPremiums: legPremiumsArr,
                legStrikes: legStrikesArr,
                legCMPs: legPremiumsArr.map(() => null),
                conviction: 7,
                checklist: {},
                pnl: null, exitPrice: null, exitDate: null, mistakeTag: null, exitReason: null,
              };
              saveTrades([newTrade, ...(trades || [])]);
              if (setPage) setPage("positions");
              } catch(e) { alert("Save error: " + e.message); }
            }}>
              {lotsRec <= 0 ? "Enter max loss above" : `Save ${lotsRec} lot${lotsRec !== 1 ? "s" : ""} → Positions`}
            </Btn>
          </div>

          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
                <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1, marginBottom: 10 }}>SOLD STRIKE OPTIMIZER</div>
                <div style={{ fontSize: 11, color: C.textD, marginBottom: 10 }}>Current sell strike: {strikes.leg2} @ ₹{prems.leg2}</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {[50, 100, 150, 200].map(prem => {
                    const sellStrike = +strikes.leg2 || (entryN + 1000);
                    const earlyPnl = ((+prems.leg1||0) - prem) + (prem - getDelta(sellStrike, targetN) * targetDist * 0.5);
                    const expiryPnl = Math.min(sellStrike - entryN, targetDist) - (+prems.leg1||0) + prem;
                    const isBest = earlyPnl > (((+prems.leg1||0) - +prems.leg2) + ((+prems.leg2) - getDelta(sellStrike, targetN) * targetDist * 0.5));
                    return (
                      <div key={prem} style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, background: C.surface2, borderRadius: 6, padding: "10px 12px" }}>
                        <div>
                          <div style={{ fontSize: 9, color: C.textD }}>Sell @ ₹{prem}</div>
                          <div style={{ fontSize: 12, color: C.text, fontFamily: F_MONO }}>Rcvd: ₹{prem}</div>
                        </div>
                        <div>
                          <div style={{ fontSize: 9, color: C.textD }}>Early exit</div>
                          <div style={{ fontSize: 12, color: pnlColor(earlyPnl), fontFamily: F_MONO }}>₹{earlyPnl.toFixed(0)}</div>
                        </div>
                        <div>
                          <div style={{ fontSize: 9, color: C.textD }}>At expiry</div>
                          <div style={{ fontSize: 12, color: pnlColor(expiryPnl), fontFamily: F_MONO }}>₹{expiryPnl.toFixed(0)}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── P&L TABLE TAB ── */}
      {tab === "pnl" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
            <div style={{ padding: "12px 16px", borderBottom: `1px solid ${C.border}`, display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 8 }}>
              <div style={{ fontSize: 10, color: C.textD, letterSpacing: 1 }}>PRICE LEVEL</div>
              <div style={{ fontSize: 10, color: C.textD, letterSpacing: 1 }}>EARLY EXIT</div>
              <div style={{ fontSize: 10, color: C.textD, letterSpacing: 1 }}>AT EXPIRY</div>
            </div>
            {levels.map((lvl, i) => {
              const early = calcPnlAtPrice(lvl.price, false) * info.lotSize * Math.max(1, lotsRec);
              const expiry = calcPnlAtPrice(lvl.price, true) * info.lotSize * Math.max(1, lotsRec);
              const returnPct = totalCapital > 0 ? (early / totalCapital * 100).toFixed(1) : "—";
              const isSL = i === 0, isTarget = i === 5;
              return (
                <div key={lvl.label} style={{ padding: "12px 16px", borderBottom: i < levels.length-1 ? `1px solid ${C.border}` : "none", background: isSL ? C.red+"08" : isTarget ? C.green+"08" : "transparent", display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 8, alignItems: "center" }}>
                  <div>
                    <div style={{ fontSize: 12, color: isSL ? C.red : isTarget ? C.green : C.text, fontWeight: 600 }}>{lvl.label}</div>
                    <div style={{ fontSize: 11, color: C.textD, fontFamily: F_MONO }}>{lvl.price.toFixed(0)} · {returnPct}%</div>
                  </div>
                  <div style={{ fontSize: 14, color: pnlColor(early), fontFamily: F_MONO, fontWeight: 700 }}>{fmtInr(early)}</div>
                  <div style={{ fontSize: 14, color: pnlColor(expiry), fontFamily: F_MONO, fontWeight: 700 }}>{fmtInr(expiry)}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── WHAT-IF SLIDER TAB ── */}
      {tab === "whatif" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <Label>Underlying Price</Label>
              <span style={{ fontSize: 20, color: C.accent, fontFamily: F_MONO, fontWeight: 700 }}>{sliderPrice.toFixed(0)}</span>
            </div>
            <input type="range" min={Math.max(0, entryN - 2000)} max={entryN + 2000} step={25} value={sliderPrice} onChange={e => setSliderPrice(+e.target.value)} style={{ width: "100%", accentColor: C.accent }} />
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: C.textD, marginTop: 4 }}>
              <span style={{ color: C.red }}>−2000</span><span>Entry {entryN}</span><span style={{ color: C.green }}>+2000</span>
            </div>
          </div>

          {(() => {
            const earlyPnl = calcPnlAtPrice(sliderPrice, false) * info.lotSize * Math.max(1, lotsRec);
            const expiryPnl = calcPnlAtPrice(sliderPrice, true) * info.lotSize * Math.max(1, lotsRec);
            const pctMove = entryN > 0 ? ((sliderPrice - entryN) / entryN * 100).toFixed(2) : 0;
            const barWidth = Math.min(100, Math.abs(earlyPnl) / (maxLossN || 1) * 100);
            return (
              <div style={{ background: C.surface, border: `1px solid ${earlyPnl >= 0 ? C.green+"50" : C.red+"50"}`, borderRadius: 10, padding: 20 }}>
                <div style={{ fontSize: 11, color: C.textD, marginBottom: 6 }}>Move: {+pctMove > 0 ? "+" : ""}{pctMove}% from entry</div>
                <div style={{ height: 10, background: C.surface2, borderRadius: 5, marginBottom: 16, overflow: "hidden" }}>
                  <div style={{ height: "100%", width: `${barWidth}%`, background: earlyPnl >= 0 ? C.green : C.red, transition: "width 0.2s" }} />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div style={{ background: C.surface2, borderRadius: 8, padding: 14 }}>
                    <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1 }}>EARLY EXIT P&L</div>
                    <div style={{ fontSize: 24, color: pnlColor(earlyPnl), fontFamily: F_MONO, fontWeight: 700, marginTop: 6 }}>{fmtInr(earlyPnl)}</div>
                    <div style={{ fontSize: 10, color: C.textD, marginTop: 2 }}>{totalCapital > 0 ? `${(earlyPnl/totalCapital*100).toFixed(1)}% return` : ""}</div>
                  </div>
                  <div style={{ background: C.surface2, borderRadius: 8, padding: 14 }}>
                    <div style={{ fontSize: 9, color: C.textD, letterSpacing: 1 }}>AT EXPIRY P&L</div>
                    <div style={{ fontSize: 24, color: pnlColor(expiryPnl), fontFamily: F_MONO, fontWeight: 700, marginTop: 6 }}>{fmtInr(expiryPnl)}</div>
                    <div style={{ fontSize: 10, color: C.textD, marginTop: 2 }}>{totalCapital > 0 ? `${(expiryPnl/totalCapital*100).toFixed(1)}% return` : ""}</div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Sticky bottom bar */}
      {lotsRec > 0 && (
        <div style={{ position: "fixed", bottom: 0, left: 0, right: 0, background: C.surface, borderTop: `1px solid ${C.border}`, zIndex: 50 }}>
          {tab === "sizing" ? (
            <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 16px" }}>
              <div style={{ display: "flex", gap: 16, flex: 1 }}>
                <div>
                  <div style={{ fontSize: 9, color: C.textD }}>LOTS</div>
                  <div style={{ fontSize: 16, color: C.accent, fontFamily: F_MONO, fontWeight: 700 }}>{lotsRec}</div>
                </div>
                <div>
                  <div style={{ fontSize: 9, color: C.textD }}>MAX LOSS</div>
                  <div style={{ fontSize: 13, color: C.red, fontFamily: F_MONO, fontWeight: 700 }}>{fmtInr(-actualSLLoss)}</div>
                </div>
              </div>
              <button onClick={() => {
                try {
                  const _numLegs = {naked:1,bcs:2,bps:2,bups:2,becs:2,bwb:3,ratio:2}[strategy]||1;
                  const _legP = Array.from({length:_numLegs},(_,i)=>+(prems["leg"+(i+1)])||0);
                  const _legS = Array.from({length:_numLegs},(_,i)=>+(strikes["leg"+(i+1)])||0);
                  const _s1=_legS[0]||0, _s2=_legS[1]||0;
                  const _target = strategy==="bcs"&&_s2>_s1 ? String(_s2-_s1) : strategy==="bps"&&_s1>_s2 ? String(_s1-_s2) : strategy==="naked" ? String((netCost*3).toFixed(0)) : String(Math.abs(_s2-_s1)||(netCost*2).toFixed(0));
                  const _cap = Math.round(Math.abs(netCost) * lotsRec * info.lotSize);
                  const _risk = Math.round(slPnlPerLot * lotsRec);
                const _targetAmt = Math.round(targetProfitTotal);
                  const _tgt = Math.round(Math.abs(calcPnlAtPrice(targetN, false)) * info.lotSize * lotsRec);
                  const t0 = { id:"t_"+Date.now(), date:today(), market:inst+" Options", platform:"AB", direction:dir==="Bullish"?"Long":"Short",
                    entry: entryN > 0 ? String(entryN) : String(netCost.toFixed(2)), stopLoss: slN > 0 ? String(slN) : "0", target: targetN > 0 ? String(targetN) : _target,
                    qty:String(lotsRec), multiplier:info.lotSize,
                    stockName:((STRATEGIES.find(s=>s.id===strategy)||{}).label||strategy)+" "+inst,
                    setupTag:SETUP_TAGS[0], status:"Pending", isOption:true, optionStrategy:strategy,
                    netPremium:netCost, legPremiums:_legP, legStrikes:_legS, legCMPs:_legP.map(()=>null),
                    capitalUsed:String(_cap), optionRiskAmt:String(_risk), optionTargetAmt:String(_tgt), conviction:7, checklist:{},
                    pnl:null, exitPrice:null, exitDate:null, mistakeTag:null, exitReason:null };
                  saveTrades([t0, ...(trades||[])]);
                  setPage("positions");
                } catch(e) { alert(e.message); }
              }} style={{ background: C.accent, color: C.bg, border: "none", borderRadius: 8, padding: "12px 20px", fontSize: 14, fontWeight: 700, fontFamily: F_UI, cursor: "pointer", flexShrink: 0 }}>
                Save → Positions
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 20px" }}>
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: 9, color: C.textD }}>LOTS</div>
                <div style={{ fontSize: 18, color: C.accent, fontFamily: F_MONO, fontWeight: 700 }}>{lotsRec}</div>
              </div>
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: 9, color: C.textD }}>MAX LOSS</div>
                <div style={{ fontSize: 14, color: C.red, fontFamily: F_MONO, fontWeight: 700 }}>{fmtInr(-actualSLLoss)}</div>
              </div>
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: 9, color: C.textD }}>TARGET PROFIT</div>
                <div style={{ fontSize: 14, color: C.green, fontFamily: F_MONO, fontWeight: 700 }}>{fmtInr(targetProfitTotal)}</div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Calculator({ settings, trades, saveTrades, setPage, hideCapital, isMobile, recommendedRisk }) {
  const [calcMode, setCalcMode] = useState("size"); // "size" | "options"
  const [calcSetupTag, setCalcSetupTag] = useState(() => { try { return localStorage.getItem("nsf_calc_setup") || SETUP_TAGS[0]; } catch(e) { return SETUP_TAGS[0]; } });

  // ── State ──
  const [platform, setPlatform] = useState(() => { try { return localStorage.getItem("nsf_calc_platform") || "AB"; } catch(e) { return "AB"; } });
  const [tradeType, setTradeType] = useState(() => { try { return localStorage.getItem("nsf_calc_tradetype") || "futures"; } catch(e) { return "futures"; } });
  const [showPreTradePopup, setShowPreTradePopup] = useState(false);
  const [pendingTradeObj, setPendingTradeObj] = useState(null);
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
  useEffect(() => { try { localStorage.setItem("nsf_calc_setup", calcSetupTag); } catch(e) {} }, [calcSetupTag]);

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
    else if (platform === "Exness") mult = EXNESS_MULTIPLIERS[mkt] !== undefined ? EXNESS_MULTIPLIERS[mkt] : 1;
    else mult = mkt === "Stocks" ? 1 : (CONTRACT_MULTIPLIERS[mkt] !== undefined ? CONTRACT_MULTIPLIERS[mkt] : 1);
    setC(prev => ({ ...prev, market: mkt, multiplier: mult, stockName: "", customMarket: "", optionSubmarket: tradeType === "options" ? mkt : prev.optionSubmarket }));
  };
  const onPlatformChange = (p) => {
    setPlatform(p);
    if (p === "Exness") { const mkt = MARKETS_USD[0]; setC(prev => ({ ...prev, market: mkt, multiplier: EXNESS_MULTIPLIERS[mkt] || 1, stockName: "", customMarket: "" })); setTradeType("futures"); }
    else { const mkt = MARKETS_INR[0]; setC(prev => ({ ...prev, market: mkt, multiplier: CONTRACT_MULTIPLIERS[mkt] || 1, stockName: "", customMarket: "" })); }
  };

  // ── Derived values ──
  const isAB = platform === "AB";
  const isExness = platform === "Exness";
  const isOptions = isAB && tradeType === "options";
  const isStocksType = isAB && tradeType === "stocks";
  const isStocksCalc = c.market === "Stocks";
  const isStockFutCalc = c.market === "Stock Futures";
  const isForex = FOREX_PAIRS.includes(c.market);
  const isCustom = c.market === "Custom";
  const totalCapInr = settings.inrCapital + settings.usdCapital * settings.fxRate;
  const cur = isExness ? "$" : "₹";
  const riskAmtInr = (totalCapInr * c.riskPct) / 100;
  const riskAmt = isExness ? riskAmtInr / settings.fxRate : riskAmtInr;
  const mult = isExness ? (isCustom ? (+c.exnessCustomMult || 1) : (EXNESS_MULTIPLIERS[c.market] || +c.multiplier || 1)) : (+c.multiplier || 1);
  const diff = c.entry && c.sl ? Math.abs(+c.entry - +c.sl) : 0;
  const wholeLotMarkets = ["MCX Gold Mini","MCX Silver Mini","MCX Crude Oil", "MCX Natural Gas", "MCX Copper", "MCX Aluminium", "Nifty 50", "BankNifty", "Stock Futures"];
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
  const actualRiskPct = totalCapInr > 0 ? (actualRisk * (isExness ? settings.fxRate : 1)) / totalCapInr * 100 : 0;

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

  const multLocked = ["MCX Gold Mini","MCX Silver Mini","MCX Crude Oil","MCX Natural Gas","MCX Copper","MCX Aluminium","Nifty 50","BankNifty"].includes(c.market);
  const showMultiplier = isAB && !isStocksCalc && !isOptions;
  const grid2 = isMobile ? "1fr" : "1fr 1fr";

  // ── Open risk + today ──
  const openTrades = trades.filter(t => t.status === "Open");
  const openRiskInr = openTrades.reduce((a, t) => {
    const m = calcMetrics(t);
    return a + (t.platform === "AB" ? m.riskAmt : m.riskAmt * (settings.fxRate || 100));
  }, 0);
  const openRiskPct = totalCapInr > 0 ? (openRiskInr / totalCapInr) * 100 : 0;
  const newTotalRiskPct = openRiskPct + actualRiskPct;
  const maxRiskPct = settings.maxRiskPct || 2.5;
  const todayStr = today();
  const todayClosedTrades = trades.filter(t => t.status === "Closed" && (t.exitDate === todayStr || t.date === todayStr));
  const todayPnlInr = todayClosedTrades.reduce((a, t) => { const m = calcMetrics(t); return a + (t.platform === "AB" ? (m.pnl || 0) : (m.pnl || 0) * (settings.fxRate || 100)); }, 0);
  const dailyLimit = settings.dailyDDLimit || 3;
  const dailyHeadroom = totalCapInr * (dailyLimit / 100) + Math.min(0, todayPnlInr);
  const sameMarketOpen = openTrades.filter(t => t.market === c.market);
  const todayPnlPct = totalCapInr > 0 ? (todayPnlInr / totalCapInr) * 100 : 0;

  // ── Save handlers ──
  const buildTradeObj = (asPaper) => ({
    id: "trade_" + Date.now(), date: today(),
    market: isOptions ? `${c.optionSubmarket.replace(" Options","")} ${c.strike} ${c.optionSide}` : c.market,
    platform: platform, direction: c.direction,
    entry: c.entry, stopLoss: c.sl,
    target: calcTarget > 0 ? calcTarget.toFixed(2) : "",
    qty: needsWholeLot ? qty.toString() : qty.toFixed(2),
    marginPerLot: c.marginPerLot || "",
    stockName: c.stockName || (isCustom ? c.customMarket : "") || "",
    riskPct: c.riskPct, multiplier: mult, conviction: 7, setupTag: calcSetupTag, segment: c.segment || "EQ_INTRADAY",
    status: asPaper ? "Paper" : "Pending",
    isPaper: asPaper, isOption: isOptions,
    optionSubmarket: isOptions ? c.optionSubmarket : undefined,
    setupTag: SETUP_TAGS[0],
    checklist: RULES_CHECKLIST.reduce((a, ch) => ({ ...a, [ch.key]: false }), {}),
    pnl: null, exitPrice: null, exitDate: null, mistakeTag: null, exitReason: null,
  });

  const saveAsPending = () => {
    if (!c.entry || !c.sl) { alert("Need entry and stop loss"); return; }
    if (qty <= 0) { alert("Quantity is 0 — check entry, SL, and risk settings"); return; }
    const obj = buildTradeObj(false);
    setPendingTradeObj(obj);
    setShowPreTradePopup(true);
  };

  const saveAsPaper = () => {
    if (!c.entry || !c.sl) { alert("Need entry and stop loss"); return; }
    const obj = buildTradeObj(true);
    setPendingTradeObj(obj);
    setShowPreTradePopup(true);
  };

  const handlePreTradeConfirm = ({ preTrade, conviction, asPaper }) => {
    const finalTrade = { ...pendingTradeObj, preTrade, conviction, status: asPaper ? "Paper" : "Pending", isPaper: asPaper };
    saveTrades([finalTrade, ...trades]);
    setShowPreTradePopup(false);
    setPendingTradeObj(null);
    setPage("positions");
  };

  const optionMarketName = isOptions && c.strike && c.optionSide
    ? `${c.optionSubmarket.replace(" Options","")} ${c.strike} ${c.optionSide}`
    : (c.optionSubmarket || "Nifty Options");

  return (
    <div style={{ maxWidth: 720 }}>
      {/* Sub-tab toggle */}
      <div style={{ display: "flex", gap: 6, marginBottom: 14, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 6 }}>
        {[["size","Position Size"],["options","Options Strategy"]].map(([id, label]) => (
          <button key={id} onClick={() => setCalcMode(id)} style={{ flex: 1, padding: "9px 0", background: calcMode === id ? C.accent : "transparent", color: calcMode === id ? C.bg : C.textM, border: "none", borderRadius: 5, fontSize: 13, fontWeight: 700, fontFamily: F_UI, cursor: "pointer" }}>{label}</button>
        ))}
      </div>

      {calcMode === "options" && <OptionsCalculator settings={settings} hideCapital={hideCapital} isMobile={isMobile} trades={trades} saveTrades={saveTrades} setPage={setPage} />}
      {calcMode === "size" && <>
      {showPreTradePopup && pendingTradeObj && (
        <PreTradeChecklistPopup
          trade={pendingTradeObj} isPaper={pendingTradeObj.isPaper || false}
          onConfirm={handlePreTradeConfirm}
          onCancel={() => { setShowPreTradePopup(false); setPendingTradeObj(null); }}
        />
      )}
      {recommendedRisk < 1 && (
        <div style={{ background: C.amber + "15", border: `1px solid ${C.amber}40`, borderRadius: 6, padding: 12, marginBottom: 14, fontSize: 12, color: C.amber }}>
          ⚠ Drawdown active — recommended risk {recommendedRisk}%
        </div>
      )}

      {/* ── STEP 1: PLATFORM ── */}
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16, marginBottom: 10 }}>
        <Label style={{ marginBottom: 10 }}>Platform</Label>
        <div style={{ display: "flex", gap: 8 }}>
          {[["AB", "Aditya Birla"], ["Exness", "Exness"]].map(([val, label]) => (
            <button key={val} onClick={() => onPlatformChange(val)} style={{ flex: 1, padding: "12px 0", background: platform === val ? C.accent : C.surface2, color: platform === val ? C.bg : C.textM, border: `1px solid ${platform === val ? C.accent : C.border}`, borderRadius: 6, fontSize: 14, fontWeight: 700, fontFamily: F_UI, cursor: "pointer" }}>{label}</button>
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
          <div style={{ fontSize: 10, color: C.textD }}>Risk on {dAmt(totalCapInr, "₹", hideCapital)} total</div>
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

      {/* Setup type selector */}
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 14, marginBottom: 0 }}>
        <Label style={{ marginBottom: 8 }}>Setup Type</Label>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {SETUP_TAGS.map(tag => (
            <button key={tag} onClick={() => setCalcSetupTag(tag)} style={{ padding: "8px 12px", background: calcSetupTag === tag ? C.accent+"20" : C.surface2, color: calcSetupTag === tag ? C.accent : C.textD, border: `1px solid ${calcSetupTag === tag ? C.accent : C.border}`, borderRadius: 5, fontSize: 12, fontFamily: F_UI, cursor: "pointer", fontWeight: calcSetupTag === tag ? 700 : 400 }}>{tag}</button>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
        <Btn onClick={saveAsPaper} size="lg" style={{ flex: 1, color: C.textD, borderColor: C.border }} disabled={qty <= 0}>📋 Paper</Btn>
        <Btn variant="primary" onClick={saveAsPending} size="lg" style={{ flex: 3 }} disabled={qty <= 0}>
          {qty <= 0 && diff > 0 ? "Stop too small" : qty <= 0 ? "Fill entry + SL" : `Save ${needsWholeLot ? qty : qty.toFixed(2)} ${isStocksCalc ? "shares" : "lots"}`}
        </Btn>
      </div>
      </>}
    </div>
  );
}

// Memoized page components — only re-render when their own props change
