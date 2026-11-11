// Thesis exposure (#54): which macro idea a trade leans on, and how much is riding on each idea right now.
//
// Four ideas, each with an "up" side:
//   DXY   the dollar. A pair quoted in dollars (EURUSD, GBPUSD, AUDUSD, NZDUSD, XAU… excluded) bought is the dollar sold;
//         a pair priced from the dollar (USDJPY, USDCAD, USDCHF) bought is the dollar bought. Crosses (EURJPY) lean on
//         neither side.
//   GOLD  gold and silver: XAUUSD, XAGUSD and MCX's Gold / Silver contracts.
//   OIL   crude: USOIL, UKOIL, XTIUSD and MCX's Crude Oil.
//   NIFTY the Nifty 50's own futures and options (index F&O only: no stock beta, as agreed).
// An option leans with its type and side: a call bought or a put sold is bullish; a put bought or a call sold bearish.
//
// Per idea and per world (your ₹ accounts, Exness on its own, prop accounts together), two numbers:
//   risk     what every open stop on that idea would lose, in money and % of the capital behind those trades. A trade
//            with no stop has no known risk: it's listed apart, never counted as 0.
//   leverage the position's size against that capital (the gap risk a stop doesn't cover). Futures, pairs and metals
//            at full size (units × price: the live price from Kite where there is one, else the entry); options at
//            strike × delta (the app has no live underlying price, and near the money the strike is close to it).
//            An option without a delta yet is listed apart, like a missing stop. Hedges net off for leverage (net)
//            but not for risk: both stops can hit, so risk is always gross.
import { contractOf, instrumentKey } from "./instruments.js";
import { canonSymbol } from "./prop.js";
import { isOpen, isOwnUsdTrade, isUsd, platformOf, riskOf } from "./trades.js";
import { CONTRACT_MULTIPLIERS } from "./constants.js";

export const THESES = {
  DXY: { name: "DXY", long: "dollar up", short: "dollar down" },
  GOLD: { name: "Gold", long: "gold up", short: "gold down" },
  OIL: { name: "Oil", long: "oil up", short: "oil down" },
  NIFTY: { name: "Nifty 50", long: "Nifty up", short: "Nifty down" },
};
export const THESIS_IDS = Object.keys(THESES);
const FX = new Set(["EUR", "GBP", "AUD", "NZD", "USD", "JPY", "CAD", "CHF", "SEK", "NOK", "SGD", "HKD", "MXN", "ZAR", "CNH", "TRY", "PLN", "DKK"]);
const GOLD = new Set(["XAUUSD", "XAGUSD", "XAUEUR", "GOLD", "GOLDM", "GOLDGUINEA", "GOLDPETAL", "GOLDTEN", "SILVER", "SILVERM", "SILVERMIC"]);
const OIL = new Set(["USOIL", "UKOIL", "XTIUSD", "XBRUSD", "WTI", "BRENT", "USOUSD", "CRUDEOIL", "CRUDEOILM"]);

/** An option's type and strike from its name (NIFTY 25000 CE, NIFTY26N1825000CE), else null */
export const optionOf = (t) => {
  const s = String(t?.stockName || t?.market || "").trim().toUpperCase();
  const c = contractOf(s);
  const m = /(\d+(?:\.\d+)?)\s*(CE|PE)$/.exec(c ? c.label.toUpperCase() : s);
  return m ? { strike: +m[1], call: m[2] === "CE" } : null;
};

/** The idea a trade leans on: { thesis, sign } (+1 with the idea's up side, −1 against it), or null */
export const leanOf = (t) => {
  if (!t) return null;
  const long = t.direction !== "Short";
  if (isUsd(t)) {
    const sym = canonSymbol(t.stockName || t.market || "");
    if (/^[A-Z]{6}$/.test(sym) && FX.has(sym.slice(0, 3)) && FX.has(sym.slice(3))) {
      if (sym.slice(3) === "USD") return { thesis: "DXY", sign: long ? -1 : 1 };
      if (sym.slice(0, 3) === "USD") return { thesis: "DXY", sign: long ? 1 : -1 };
      return null;
    }
    if (GOLD.has(sym)) return { thesis: "GOLD", sign: long ? 1 : -1 };
    if (OIL.has(sym)) return { thesis: "OIL", sign: long ? 1 : -1 };
    return null;
  }
  const key = instrumentKey(t), opt = optionOf(t);
  const sign = (opt ? opt.call === long : long) ? 1 : -1;
  if (GOLD.has(key)) return { thesis: "GOLD", sign };
  if (OIL.has(key)) return { thesis: "OIL", sign };
  if (key === "NIFTY") return { thesis: "NIFTY", sign };
  return null;
};

/** The world a trade's exposure belongs to: "₹" (Kite, Offline), Exness's own id, or "prop" */
export const worldKey = (t) => isOwnUsdTrade(t) ? platformOf(t) : isUsd(t) ? "prop" : "₹";

const deltaOf = (t) => { const d = Math.abs(+t.delta); return d > 0 && d <= 1 ? d : d > 1 && d <= 100 ? d / 100 : null; };

/** A trade's size in its own currency (units × price; options strike × delta), or null when an option has no delta yet */
export const notionalOf = (t, livePrice = null) => {
  const units = (+t.openQty || +t.qty || 0) * (+t.multiplier || CONTRACT_MULTIPLIERS[t.market] || 1);
  const opt = optionOf(t);
  if (opt) { const d = deltaOf(t); return d == null ? null : units * opt.strike * d; }
  const px = +livePrice > 0 ? +livePrice : +t.entry || 0;
  return units * px;
};

/**
 * Exposure per idea, for the open trades given: [{ key, world, thesis, cur, trades, risk, riskPct, noStop, noDelta,
 * net, gross, capital, levNet, levGross, sign, accounts }], biggest risk first.
 *   capOf(t)  the capital behind a trade in its currency (capital.js tradeCapital); a group's capital is that of each
 *             pool it's on, added up once
 *   poolOf(t) which pool of capital that is (default: the account). Kite and Offline share one when your capital
 *             isn't split between them, so it's counted once, not twice.
 *   liveOf(t) the live price for a trade, or null (Kite's LTP)
 */
export const exposure = (trades, { capOf, liveOf = () => null, poolOf = platformOf } = {}) => {
  const groups = new Map();
  for (const t of trades) {
    if (!isOpen(t)) continue;
    const lean = leanOf(t);
    if (!lean) continue;
    const world = worldKey(t), key = `${world}|${lean.thesis}`;
    let g = groups.get(key);
    if (!g) groups.set(key, g = { key, world, thesis: lean.thesis, cur: world === "₹" ? "₹" : "$", trades: [], risk: 0, noStop: [], noDelta: [], net: 0, gross: 0, caps: new Map(), accts: [] });
    g.trades.push(t);
    const r = riskOf(t);
    if (r == null) g.noStop.push(t); else g.risk += r;
    const n = notionalOf(t, liveOf(t));
    if (n == null) g.noDelta.push(t); else { g.net += lean.sign * n; g.gross += n; }
    // one value per pool: the largest seen (Kite's includes the day's pledged margin, Offline's doesn't), so the
    // order of the list doesn't change it
    const pool = poolOf(t);
    if (capOf) g.caps.set(pool, Math.max(g.caps.get(pool) || 0, +capOf(t) || 0));
    if (!g.accts.includes(platformOf(t))) g.accts.push(platformOf(t));
  }
  return [...groups.values()].map(g => {
    const capital = [...g.caps.values()].reduce((s, v) => s + v, 0);
    const pct = (v) => capital > 0 ? v / capital * 100 : null;
    const { caps: _caps, accts, ...rest } = g; // eslint-disable-line no-unused-vars
    return {
      ...rest, capital, accounts: accts,
      riskPct: pct(g.risk), levNet: capital > 0 ? Math.abs(g.net) / capital : null, levGross: capital > 0 ? g.gross / capital : null,
      // which way it leans: the net size, else (all deltas missing) the count of trades each way
      sign: g.net !== 0 ? Math.sign(g.net) : Math.sign(g.trades.reduce((s, t) => s + (leanOf(t)?.sign || 0), 0)) || 1,
      hedged: new Set(g.trades.map(t => leanOf(t)?.sign)).size > 1,
    };
  }).sort((a, b) => (b.riskPct ?? -1) - (a.riskPct ?? -1) || b.trades.length - a.trades.length);
};

/** Your limits per idea (Settings → Thesis exposure): trades a day leaning one way, risk % if every stop hits, and an
 *  optional leverage per idea (blank: no limit, only shown) */
export const thesisLimits = (settings) => ({
  trades: +settings?.thesisMaxTrades > 0 ? Math.round(+settings.thesisMaxTrades) : 2,
  riskPct: +settings?.thesisMaxRiskPct > 0 ? +settings.thesisMaxRiskPct : 2,
  lev: Object.fromEntries(THESIS_IDS.map(id => [id, +settings?.thesisMaxLev?.[id] > 0 ? +settings.thesisMaxLev[id] : null])),
});

/** What's over your limits in a group: { risk, lev } booleans */
export const overLimits = (g, limits) => ({
  risk: g.riskPct != null && g.riskPct > limits.riskPct + 1e-9,
  lev: limits.lev[g.thesis] != null && g.levNet != null && g.levNet > limits.lev[g.thesis] + 1e-9,
});

/** How an idea and a lean read: "DXY ↓ (dollar down)" */
export const thesisLabel = (thesis, sign) => `${THESES[thesis]?.name || thesis} ${sign < 0 ? "↓" : "↑"}`;
export const thesisSide = (thesis, sign) => THESES[thesis]?.[sign < 0 ? "short" : "long"] || "";
