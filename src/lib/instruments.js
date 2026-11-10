// One name per market (JR1). A Kite trade is a contract (SILVERM26NOVFUT), a trade logged by hand names the market
// (Silver Mini, MCX Silver Mini), the options calculator names a strike (NIFTY 25000 CE), and all of them are the same
// instrument when they're the same market: key SILVERM, shown as "Silver Mini · Nov fut" with the contract code
// underneath. The key is what the weekly bias, the breakdown and the review group by. Prop symbols keep their own
// (XAUUSD, EURUSD.r → EURUSD), folded the same way where they name the same market (NATGAS.cash → Natural Gas), since
// the weekly bias is one list for both worlds.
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
  GOLDMINI: "GOLDM", SILVERMINI: "SILVERM", SILVERMICRO: "SILVERMIC", CRUDE: "CRUDEOIL", CRUDEOILMINI: "CRUDEOILM", CRUDEMINI: "CRUDEOILM",
  NATGAS: "NATURALGAS", NATURALGASMINI: "NATGASMINI", NATGASM: "NATGASMINI", ALUMINIUMMINI: "ALUMINI", NIFTY50: "NIFTY", NIFTYBANK: "BANKNIFTY",
  MIDCAPNIFTY: "MIDCPNIFTY", NIFTYMIDCAP: "MIDCPNIFTY", NIFTYNEXT50: "NIFTYNXT50", NIFTYFIN: "FINNIFTY",
};
// Market names that say what kind of trade it is, not which market: no key of their own
const GENERIC = new Set(["STOCKS", "STOCK", "STOCKFUTURES", "STOCKOPTIONS", "OPTIONS", "FUTURES", "CUSTOM", "MCX", "NSE", "BSE", "NFO"]);
const known = (k) => INSTRUMENT_NAMES[k] ? k : ALIASES[k] || "";
const compact = (s) => String(s || "").toUpperCase().replace(/^MCX\s+/, "").replace(/[^A-Z0-9&]/g, "");

// A Kite contract, read: { root, label } — NIFTY26NOV25000CE → Nifty, "Nov 25000 CE"; NIFTY2611825000CE (weekly:
// YY + month 1–9/O/N/D + DD) → "18 Jan 25000 CE"; SILVERM26NOVFUT → "Nov fut". null for anything else.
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

// A name, read: { key, root (the market part as written), tail (what it adds: "Nov fut", "25000 CE", "fut"), contract }
//   SILVERM26NOVFUT, "silverm 26 nov fut"  → SILVERM, "Nov fut" (contract only for the first: it's Kite's code)
//   NIFTY 25000 CE (the options calculator) → NIFTY, "25000 CE"
//   Nifty Fut, Nifty Options, MCX Crude Options → NIFTY "fut", NIFTY, CRUDEOIL
//   Tata Motors → TATAMOTORS, root "Tata Motors"
const parse = (name) => {
  const raw = String(name || "").trim();
  if (!raw) return null;
  const c = contractOf(raw);
  if (c) return { key: keyOfRoot(c.root), root: c.root, tail: c.label, contract: true };
  // a strike written apart (the options calculator's names) before anything else: SILVERM 152500 CE is a strike, not
  // Kite's weekly code run together
  const o = /^(.*?\S)\s+(\d+(?:\.\d+)?)\s*(CE|PE)$/i.exec(raw);
  if (o) return { key: keyOfRoot(o[1]), root: o[1].replace(/^MCX\s+/i, "").trim(), tail: `${+o[2]} ${o[3].toUpperCase()}`, contract: false };
  const k = compact(raw);
  // a monthly contract typed with spaces (SILVERM 26 NOV FUT): only with its month written out
  const cm = /\d{2}(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)/.test(k) ? contractOf(k) : null;
  if (cm) return { key: keyOfRoot(cm.root), root: cm.root, tail: cm.label, contract: false };
  if (GENERIC.has(k)) return { key: "", root: raw, tail: "", contract: false };
  if (known(k)) return { key: known(k), root: raw.replace(/^MCX\s+/i, "").trim(), tail: "", contract: false };
  // "Nifty Fut", "Crude Oil Futures", "Nifty Options", "MCX Crude Options": the market, and what kind of trade
  const sfx = /^(.+?)(FUTURES?|FUT|OPTIONS?|OPT)$/.exec(k);
  if (sfx && known(sfx[1])) return { key: known(sfx[1]), root: "", tail: sfx[2].startsWith("F") ? "fut" : "", contract: false };
  return { key: k, root: raw.replace(/^MCX\s+/i, "").trim(), tail: "", contract: false };
};
const keyOfRoot = (root) => { const k = compact(root); return known(k) || k; };

/** The instrument a stored name stands for (a weekly-bias key, a trade's name or market): GOLD MINI, Gold Mini,
 *  MCX Gold Mini, GOLDM26NOVFUT and GOLDM 75000 CE are all GOLDM; prop symbols are their own (EURUSD.r → EURUSD) */
export const keyOfName = (name, usd = false) => {
  const raw = String(name || "").trim();
  if (!raw) return "";
  if (usd) return propKey(raw);
  const p = parse(raw);
  if (p && !p.contract && !p.tail && !known(compact(raw)) && symbolInfo(raw)) return canonSymbol(raw); // XAUUSD kept as a bias key
  return p?.key || "";
};
// A prop symbol's key: the broker's suffix gone, and a market the exchange list knows by another name folded into it
const propKey = (raw) => { const s = canonSymbol(raw); return ALIASES[s] || s; };

/** A trade's instrument key: its contract's market, or the market it names */
export const instrumentKey = (t) => {
  if (!t) return "";
  if (isUsd(t)) return propKey(t.stockName || t.market || "");
  // A hand-logged option or stock with its own name keeps it; a market chosen from the list ("MCX Gold Mini") names it
  return keyOfName(t.stockName || "") || keyOfName(t.market || "");
};

/** What to call an instrument: Gold Mini for GOLDM, the symbol itself for a stock or a prop pair */
export const instrumentName = (key) => INSTRUMENT_NAMES[key] || key;

/** The market part of a trade's name, as you'd say it: Gold Mini, Tata Motors (as you wrote it), RELIANCE */
export const marketOf = (t) => {
  if (!t) return "Trade";
  if (isUsd(t)) return canonSymbol(t.stockName || t.market || "") || "Trade";
  const key = instrumentKey(t);
  if (INSTRUMENT_NAMES[key]) return INSTRUMENT_NAMES[key];
  const p = parse(t.stockName) || parse(t.market);
  return (p && (p.root || p.key)) || String(t.market || "").trim() || "Trade";
};

/** A trade as you'd say it: "Silver Mini · Nov fut", "Nifty · 25000 CE" (the contract only when the trade names one) */
export const labelOf = (t) => {
  if (!t) return "Trade";
  if (isUsd(t)) return canonSymbol(t.stockName || t.market || "") || "Trade";
  const name = marketOf(t);
  const p = parse(t.stockName) || parse(t.market);
  return p?.tail ? `${name} · ${p.tail}` : name;
};

/** The code underneath the label, when it says something the label doesn't (SILVERM26NOVFUT), else "" */
export const codeOf = (t) => {
  const s = String(t?.stockName || "").trim();
  return s && contractOf(s) ? s.toUpperCase() : "";
};
