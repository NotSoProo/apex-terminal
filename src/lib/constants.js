

export const DEFAULT_SETTINGS = {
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

export const MARKETS_INR = ["MCX Gold", "MCX Gold Mini", "MCX Silver", "MCX Silver Mini", "MCX Crude Oil", "MCX Natural Gas", "MCX Copper", "MCX Aluminium", "Nifty 50", "BankNifty", "Stock Futures", "Stocks"];
export const OPTIONS_NSE = ["Nifty Options", "BankNifty Options", "Stock Options"];
export const OPTIONS_MCX = ["MCX Gold Options", "MCX Silver Options", "MCX Crude Options"];
export const OPTIONS_MULTIPLIERS = {
  "Nifty Options": 65, "BankNifty Options": 30, "Stock Options": 0,
  "MCX Gold Options": 10,   // 100g lot, price per 10g
  "MCX Silver Options": 5,  // 5kg lot, price per kg
  "MCX Crude Options": 100, // 100 barrels
};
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
// Review-only questions (asked in Trades, never on the quick-add form)
export const REVIEW_FIELDS = [
  { key: "riskFollowed", label: "Followed system risk?", options: [["Yes", "green"], ["Took more", "red"], ["Took less", "amber"]] },
  { key: "exitType", label: "Exit reason", options: [["Target", "green"], ["Stop", "red"], ["Trailed", "green"], ["Stopped at BE", "textM"], ["Closed early (fear)", "amber"], ["Closed early (plan changed)", "textM"]] },
  { key: "entryTiming", label: "Entry timing", options: [["On plan", "green"], ["Early", "amber"], ["Late", "amber"]] },
  { key: "takeAgain", label: "Would I take it again?", options: [["Yes", "green"], ["No", "red"]] },
];
export const JOURNAL_QUESTIONS = [
  { key: "whyEntered", label: "Why did you enter?", placeholder: "Setup, trigger, bias…" },
  { key: "whatWentWrong", label: "What went wrong or right?", placeholder: "Execution, timing, size…" },
  { key: "whatLearned", label: "Key lesson", placeholder: "What would you do differently?" },
];

// Kite & Offline are INR accounts; prop firms report in USD, converted at a fixed ₹100.
export const PLATFORMS = ["Kite", "Offline", "FundingPips", "FundedNext"];
export const PROP_PLATFORMS = ["FundingPips", "FundedNext"];
export const USD_PLATFORMS = ["FundingPips", "FundedNext", "Exness"]; // Exness kept only for legacy trades
export const DISPLAY_MODES = [["numbers", "₹"], ["R", "R"], ["pct", "%"], ["hidden", "Hide"]];
export const DISPLAY_NAMES = { numbers: "Rupees", R: "R multiples", pct: "% of capital", hidden: "Hidden" };
