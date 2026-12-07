

export const DEFAULT_SETTINGS = {
  totalCapital: 12000000,      // personal capital (Kite + Offline), ₹
  inrCapital: 12000000,        // kept in sync with totalCapital for older backups
  usdCapital: 0,
  defaultRiskPct: 1,           // default risk per trade %
  maxRiskPct: 2.5,             // max risk per trade %
  stopPresets: [0.25, 0.5, 1, 2], // one-tap stops in trade review: the stop that risked this % of the capital
  missedSetups: 0,             // over-caution: setups missed from hesitation
  propSizes: { FundingPips: 0, FundedNext: 0 }, // prop account sizes in $
  weeklyCeilingPct: 0,         // weekly loss ceiling % (Kite + Offline); 0 = off
  dailyDDLimit: 3,
  monthlyDDLimit: 10,
  reviewShownDate: null,
};

export const MARKETS_INR = ["MCX Gold", "MCX Gold Mini", "MCX Silver", "MCX Silver Mini", "MCX Crude Oil", "MCX Natural Gas", "MCX Copper", "MCX Aluminium", "Nifty 50", "BankNifty", "Stock Futures", "Stocks"];
export const MARKETS_USD = ["BTC/USD", "ETH/USD", "XAU/USD (Gold)", "XAG/USD (Silver)", "Oil (WTI/USOIL)", "Natural Gas", "EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD", "NZD/USD", "USD/CHF", "USD/CAD", "GBP/JPY", "EUR/JPY", "EUR/GBP", "Custom"];
// USD contract sizes: risk = |entry − stop| × contract × lots
export const USD_MULTIPLIERS = {
  "XAU/USD (Gold)": 100, "XAG/USD (Silver)": 5000, "Oil (WTI/USOIL)": 1000, "Natural Gas": 10000,
  "EUR/USD": 100000, "GBP/USD": 100000, "AUD/USD": 100000, "NZD/USD": 100000, "USD/CHF": 100000, "USD/CAD": 100000,
  "USD/JPY": 100000, "GBP/JPY": 100000, "EUR/JPY": 100000, "EUR/GBP": 100000,
  "BTC/USD": 1, "ETH/USD": 1, "Custom": 1,
};
export const CONTRACT_MULTIPLIERS = {
  "MCX Gold": 100, "MCX Gold Mini": 10,        // quote per 10g
  "MCX Silver": 30, "MCX Silver Mini": 5,      // quote per kg
  "MCX Crude Oil": 100, "MCX Natural Gas": 1250, "MCX Copper": 2500, "MCX Aluminium": 5000,
  "Nifty 50": 65, "BankNifty": 30,             // SEBI revised Jan 2026
  "Stocks": 1, "Stock Futures": 0,             // stock futures: enter lot size
};
export const WHOLE_LOT_MARKETS = ["MCX Gold", "MCX Gold Mini", "MCX Silver", "MCX Silver Mini", "MCX Crude Oil", "MCX Natural Gas", "MCX Copper", "MCX Aluminium", "Nifty 50", "BankNifty", "Stock Futures"];

export const SETUP_TAGS = ["NSS", "Sham", "Gene", "Other"];
export const MISTAKE_TAGS = [
  "Hesitated, entered late or chased", "Entered before setup confirmed (FOMO)", "Re-entered in tilt after a stop",
  "Increased size after a loss", "Risked more than my default", "Moved stop wider / no stop",
  "Moved stop to breakeven too early", "Booked profit too early (fear)", "Added to a losing position",
  "Traded outside my trading windows",
];
export const MOODS = [["Calm", "green"], ["Hesitant", "amber"], ["Tilt", "red"], ["Fear-exit", "accent"]];
// Review-only questions (asked in Trades, never on the quick-add form). The execution checklist, one Yes/No-style
// toggle a line, in order. win / loss: asked on winning or losing trades only.
const YES_NO = [["Yes", "green"], ["No", "red"]];
export const CHECKS = [
  { key: "liquidity", label: "Clear draw on liquidity?", short: "Draw on liquidity", options: YES_NO },
  { key: "planVsImpulse", label: "Traded my plan, or impulse?", short: "Plan or impulse", options: [["Plan", "green"], ["Impulse", "red"]] },
  { key: "filterBroken", label: "Broke a no-trade / low-probability filter?", short: "Broke a filter", options: [["Yes", "red"], ["No", "green"]] },
  { key: "filterAvoid", label: "Would the filter have kept me out?", short: "Filter would've kept me out", options: [["Yes", "amber"], ["No", "textM"]], loss: true },
  { key: "managed", label: "Managed the position well?", short: "Managed well", options: YES_NO },
  { key: "profitsOk", label: "Happy with how I took profits?", short: "Happy with profits", options: YES_NO, win: true },
  { key: "takeAgain", label: "Would I take it again?", short: "Take it again", options: YES_NO },
];
export const EXIT_TYPES = [["Target", "green"], ["Stop", "red"], ["Trailed", "green"], ["Stopped at BE", "textM"], ["Closed early (fear)", "amber"], ["Closed early (plan changed)", "textM"]];
// What failed in the analysis (top-down, as the weekly review and the trade's own bias name it)
export const FAILED_PARTS = ["Macro", "Weekly", "Daily", "LTF"];
export const NOTHING_FAILED = "None";
// Every review field a trade carries, for copying a review onto combined orders. The ones no longer asked stay on
// older trades: whyEntered and whatWentWrong show there as earlier notes; riskFollowed and entryTiming are only kept.
export const REVIEW_KEYS = ["mistakes", "liquidity", "exitType", "dailyBias", "dailyNote", "ltfBias", "ltfNote", "failed", "plannedTarget", "whatLearned",
  ...CHECKS.map(c => c.key), "riskFollowed", "entryTiming", "whyEntered", "whatWentWrong",
  // #84 3e: a prop trade's planned risk you set ($), and when its checklist was first saved
  "plannedRisk", "checklistAt"];
export const OLD_NOTES = [["whyEntered", "Why did you enter?"], ["whatWentWrong", "What went wrong or right?"]];

// Prop firms report in USD (the old Exness account too)
export const USD_PLATFORMS = ["FundingPips", "FundedNext", "Exness"]; // Exness kept only for legacy trades
// R is your unit, 1% of capital (Kite: capital plus pledged margin, the base its risk is sized on): an amount in R is
// the same number as its % of that capital
export const DISPLAY_MODES = [["numbers", "₹"], ["R", "R"], ["hidden", "Hide"]];
export const DISPLAY_NAMES = { numbers: "Rupees", R: "R (1% of capital)", hidden: "Hidden" };
