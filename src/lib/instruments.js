// One name per market (JR1). A Kite trade is a contract (SILVERM26NOVFUT), a trade logged by hand names the market
// (Silver Mini, MCX Silver Mini), and both are the same instrument: key SILVERM, shown as "Silver Mini · Nov fut" with
// the contract code underneath. The key is what the weekly bias, the breakdown and the review group by; prop symbols
// keep their own (XAUUSD, EURUSD.r → EURUSD).
import { canonSymbol, symbolInfo } from "./prop.js";
import { isUsd } from "./trades.js";

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const CAP = (m) => m.charAt(0) + m.slice(1).toLowerCase();

/** Exchange names for the markets you trade */
export const INSTRUMENT_NAMES = {
  GOLD: "Gold", GOLDM: "Gold Mini", GOLDGUINEA: "Gold Guinea", GOLDPETAL: "Gold Petal", GOLDTEN: "Gold Ten",
  SILVER: "Silver", SILVERM: "Silver Mini", SILVERMIC: "Silver Micro",
  CRUDEOIL: "Crude Oil", CRUDEOILM: "Crude Oil Mini", NATURALGAS: "Natural Gas", NATGASMINI: "Natural Gas Mini",
  COPPER: "Copper", ALUMINIUM: "Aluminium", ALUMINI: "Aluminium Mini", ZINC: "Zinc", ZINCMINI: "Zinc Mini", LEAD: "Lead", LEADMINI: "Lead Mini", NICKEL: "Nickel",
  NIFTY: "Nifty", BANKNIFTY: "Bank Nifty", FINNIFTY: "Fin Nifty", MIDCPNIFTY: "Midcap Nifty", NIFTYNXT50: "Nifty Next 50", SENSEX: "Sensex", BANKEX: "Bankex",
};
// What a name typed by hand (or a calculator market) means, written without spaces: GOLD MINI → GOLDM
const ALIASES = {
  GOLDMINI: "GOLDM", SILVERMINI: "SILVERM", SILVERMICRO: "SILVERMIC", CRUDE: "CRUDEOIL", CRUDEOILMINI: "CRUDEOILM",
  NATGAS: "NATURALGAS", NATURALGASMINI: "NATGASMINI", ALUMINIUMMINI: "ALUMINI", NIFTY50: "NIFTY", NIFTYBANK: "BANKNIFTY",
  FINNIFTY: "FINNIFTY", MIDCAPNIFTY: "MIDCPNIFTY",
};
const compact = (s) => String(s || "").toUpperCase().replace(/^MCX\s+/, "").replace(/[^A-Z0-9&]/g, "");

// A Kite contract, read: { root, label } — NIFTY26NOV25000CE → Nifty, "Nov 25000 CE"; NIFTY2611825000CE (weekly:
// YY + month 1–9/O/N/D + DD) → "18 Nov 25000 CE"; SILVERM26NOVFUT → "Nov fut". null for anything else.
export const contractOf = (sym) => {
  const s = String(sym || "").trim().toUpperCase();
  const m = /^(.+?)\d{2}(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(?:(FUT)|(\d+(?:\.\d+)?)(CE|PE))$/.exec(s);
  if (m) return { root: m[1], label: m[3] ? `${CAP(m[2])} fut` : `${CAP(m[2])} ${m[4]} ${m[5]}` };
  const w = /^([A-Z&]+)\d{2}([1-9OND])(\d{2})(\d+(?:\.\d+)?)(CE|PE)$/.exec(s);
  if (w) {
    const mi = "123456789OND".indexOf(w[2]);
    return { root: w[1], label: `${+w[3]} ${CAP(MONTHS[mi])} ${w[4]} ${w[5]}` };
  }
  return null;
};

/** The instrument a stored name stands for (a weekly-bias key, a trade's name or market): GOLD MINI, Gold Mini,
 *  MCX Gold Mini and GOLDM26NOVFUT are all GOLDM; prop symbols are their own (EURUSD.r → EURUSD) */
export const keyOfName = (name, usd = false) => {
  const raw = String(name || "").trim();
  if (!raw) return "";
  if (usd) return canonSymbol(raw);
  const c = contractOf(raw);
  const k = compact(c ? c.root : raw);
  if (!usd && !INSTRUMENT_NAMES[k] && !ALIASES[k] && symbolInfo(raw)) return canonSymbol(raw); // XAUUSD kept as a bias key
  return ALIASES[k] || k;
};

/** A trade's instrument key: its contract's market, or the market it names */
export const instrumentKey = (t) => {
  if (!t) return "";
  if (isUsd(t)) return canonSymbol(t.stockName || t.market || "");
  const byName = keyOfName(t.stockName || "");
  // A hand-logged option or stock with its own name keeps it; a market chosen from the list ("MCX Gold Mini") names it
  return byName || keyOfName(t.market || "");
};

/** What to call an instrument: Gold Mini for GOLDM, the symbol itself for a stock or a prop pair */
export const instrumentName = (key) => INSTRUMENT_NAMES[key] || key;

/** A trade as you'd say it: "Silver Mini · Nov fut" (the contract only when the trade names one) */
export const labelOf = (t) => {
  if (!t) return "Trade";
  if (isUsd(t)) return canonSymbol(t.stockName || t.market || "") || "Trade";
  const key = instrumentKey(t), c = contractOf(t.stockName);
  // A market the exchange names (Gold Mini); otherwise the name as you wrote it (Tata Motors stays Tata Motors), or the
  // contract's root (RELIANCE for RELIANCE26NOVFUT)
  const own = String(t.stockName || "").trim() || String(t.market || "").trim();
  const name = INSTRUMENT_NAMES[key] || (c ? c.root : own) || key || "Trade";
  return c ? `${name} · ${c.label}` : name;
};

/** The code underneath the label, when it says something the label doesn't (SILVERM26NOVFUT), else "" */
export const codeOf = (t) => {
  const s = String(t?.stockName || "").trim();
  return s && contractOf(s) ? s.toUpperCase() : "";
};
