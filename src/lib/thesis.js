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
//            with no stop has no known risk: it's listed apart, never counted as 0. A trade whose stop is at its entry
//            or past it (breakeven, profit locked) has nothing left to lose at the stop and leaves the exposure.
//            The capital: your ₹ money is one pot (all of it, Kite and Offline, plus pledged margin); Exness its own;
//            prop accounts either together (the funded ones, as a % of their combined size) or one account on its own.
//   leverage the position's size against that capital (the gap risk a stop doesn't cover). Futures, pairs and metals
//            at full size (units × price: the live price from Kite where there is one, else the entry); options at
//            strike × delta (the app has no live underlying price, and near the money the strike is close to it).
//            An option without a delta yet is listed apart, like a missing stop. Hedges net off for leverage (net)
//            but not for risk: both stops can hit, so risk is always gross.
import { accountName } from "./accounts.js";
import { pledgedOn, tradeCapital } from "./capital.js";
import { today } from "./dates.js";
import { contractOf, instrumentKey } from "./instruments.js";
import { canonSymbol } from "./prop.js";
import { isOpen, isOwnUsdTrade, isUsd, platformOf, riskOf } from "./trades.js";
import { CONTRACT_MULTIPLIERS } from "./constants.js";

/** 1st, 2nd, 3rd, 4th, 11th, 21st */
export const nth = (n) => { const t = n % 100, u = n % 10; return n + (t >= 11 && t <= 13 ? "th" : ["th", "st", "nd", "rd"][u] || "th"); };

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
    // the symbol, else any word of the name (the calculator's "Oil (WTI/USOIL)")
    const words = [sym, ...String(t.stockName || t.market || "").toUpperCase().split(/[^A-Z0-9]+/)];
    if (words.some(w => GOLD.has(w))) return { thesis: "GOLD", sign: long ? 1 : -1 };
    if (words.some(w => OIL.has(w))) return { thesis: "OIL", sign: long ? 1 : -1 };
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

/** An option's delta as 0–1 (Kite's −0.38 for a put is 0.38; 40 typed is 0.4), or null when it hasn't one */
export const deltaOf = (t) => { const d = Math.abs(+t.delta); return d > 0 && d <= 1 ? d : d > 1 && d <= 100 ? d / 100 : null; };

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
    if (!isOpen(t) || stopLocked(t)) continue;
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
  }).sort((a, b) => { const d = (b.riskPct ?? -1) - (a.riskPct ?? -1); return Math.abs(d) > 1e-9 ? d : b.trades.length - a.trades.length; });
};

/** A stop at the entry or past it (breakeven, or profit locked): nothing left to lose at the stop, so the trade leaves
 *  the exposure (risk, leverage and the daily line). Only a gap past the stop could still cost. */
export const stopLocked = (t) => { const e = +t.entry, s = +t.stopLoss; return e > 0 && s > 0 && (t.direction === "Short" ? s <= e : s >= e); };

/** Prop accounts together (#54): the live funded accounts among those given (challenges aside), and their combined
 *  size: { accounts, ids, size } */
export const fundedTogether = (accounts) => {
  const list = accounts.filter(a => a.kind === "prop" && a.phase === "funded" && a.status === "active" && !a.archived);
  return { accounts: list, ids: new Set(list.map(a => a.id)), size: list.reduce((s, a) => s + (+a.size || 0), 0) };
};

/** Your limits per idea (Settings → Thesis exposure): trades a day leaning one way, risk % if every stop hits, and an
 *  optional leverage per idea (blank: no limit, only shown) */
export const thesisLimits = (settings) => ({
  trades: +settings?.thesisMaxTrades > 0 ? Math.round(+settings.thesisMaxTrades) : 2,
  riskPct: +settings?.thesisMaxRiskPct > 0 ? +settings.thesisMaxRiskPct : 2,
  lev: Object.fromEntries(THESIS_IDS.map(id => [id, +settings?.thesisMaxLev?.[id] > 0 ? +settings.thesisMaxLev[id] : null])),
});

// Past a limit means past it by more than rounding: two 1% stops (each rounded to the paisa) come to 2.00001%, which
// is at a 2% limit, not over it
const OVER = 0.005;
const past = (x, lim) => lim != null && x != null && x > lim + OVER;

/** What's over your limits in a group: { risk, lev } booleans */
export const overLimits = (g, limits) => ({ risk: past(g.riskPct, limits.riskPct), lev: past(g.levNet, limits.lev[g.thesis]) });

/** How many trades were entered on a day in a world leaning one way on an idea, open or closed, as the same-thesis
 *  flag counts them: plans, paper trades and positions carried in from before your history aside */
export const enteredOn = (trades, day, world, thesis, sign) => trades.filter(t => {
  if (t.date !== day || t.carriedIn || t.source === "plan" || t.isPaper || !t.direction || worldKey(t) !== world) return false;
  const l = leanOf(t);
  return l?.thesis === thesis && l.sign === sign;
}).length;

/**
 * What exposure() needs, the same on the Dashboard card and the 🔔:
 *   poolOf / capOf  your ₹ money is one pot: all your ₹ capital at today's open (Kite and Offline, split or not) plus
 *                   the margin pledged holdings give. Exness: its own capital at today's open. Prop: with propTotal
 *                   (the funded accounts together) one pool of that size; without it, each account its own size.
 *   liveOf          Kite's last price for a position, where a sync has one
 */
export const exposureOpts = (settings, capital, kiteLive = null, { propTotal = null } = {}) => {
  const live = new Map((kiteLive?.positions || []).map(p => [p.sym, p.last]));
  const usdCap = tradeCapital(settings, capital || { on: () => 0 }), day = today();
  const prop = (t) => isUsd(t) && !isOwnUsdTrade(t);
  // today's open, not the capital on the trade's own entry day (an older trade would lift the capital behind the idea)
  const openOf = (m) => m?.on ? m.on(day) : 0;
  return {
    capOf: (t) => !isUsd(t) ? openOf(capital) + pledgedOn(settings, day)
      : !prop(t) ? openOf(capital?.of ? capital.of(platformOf(t)) : capital)
      : propTotal != null ? propTotal : usdCap(t),
    poolOf: (t) => !isUsd(t) ? "₹" : !prop(t) ? platformOf(t) : propTotal != null ? "prop" : `prop:${platformOf(t)}`,
    liveOf: (t) => platformOf(t) === "Kite" ? live.get(t.stockName) ?? null : null,
  };
};

/** A prop account's daily loss limit if every open stop on it hits today: today's closed result (a profit gives room)
 *  less every stop, against the limit. st is the account's state (prop.js accountState). null with nothing open. */
export const dailyIfStopsHit = (open, st) => {
  open = open.filter(t => !stopLocked(t)); // breakeven or better: nothing to lose at the stop
  if (!open.length || !(st?.dailyAmt > 0)) return null;
  const risk = open.reduce((v, t) => v + (riskOf(t) || 0), 0);
  const used = Math.max(0, risk - (st.todayPnl || 0));
  return { used, of: st.dailyAmt, share: used / st.dailyAmt, noStop: open.filter(t => riskOf(t) == null).length, pct: st.rules?.daily, size: st.size };
};

const oneDp = (x) => (Math.round(x * 10 + 1e-6) / 10).toFixed(1);
// Past a limit, a figure never rounds back onto it ("1.6×, over your 1.6×" read wrong): two decimals then, rounded up
const shown = (x, lim, unit) => {
  if (x == null) return "—";
  const t = x < 10 ? oneDp(x) : String(Math.round(x));
  return `${past(x, lim) && +t <= lim ? (Math.ceil(x * 100 - 1e-9) / 100).toFixed(2) : t}${unit}`;
};
export const levText = (x, lim = null) => shown(x, lim, "×");
export const pctText = (p, lim = null) => shown(p, lim, "%");

/**
 * For the 🔔: each idea with open trades past one of your limits (risk if every stop hits, leverage, trades today on
 * it), and each prop account whose daily loss limit every open stop would break. Percentages only: the bell shows no
 * money, so it reads the same with amounts hidden. ideaTrades: the trades the ideas are judged on (on prop, the funded
 * accounts together); trades: all of them, for each account's daily limit (a challenge fails on it too).
 *   [{ key, text, level: "red" | "amber" }]
 */
export const ideasOver = ({ trades, ideaTrades = trades, settings, opts, day, propStates = [] }) => {
  const limits = thesisLimits(settings), out = [];
  for (const g of exposure(ideaTrades, opts)) {
    const over = overLimits(g, limits), n = enteredOn(ideaTrades, day, g.world, g.thesis, g.sign);
    const parts = [
      over.risk && `${pctText(g.riskPct, limits.riskPct)} at risk, over your ${limits.riskPct}%`,
      over.lev && `${levText(g.levNet, limits.lev[g.thesis])} leverage, over your ${limits.lev[g.thesis]}×`,
      n > limits.trades && `${nth(n)} trade today, over your ${limits.trades}`,
    ].filter(Boolean);
    // Exness: named, and its tap opens Exness (the Personal view is your ₹ money)
    const own = g.world !== "₹" && g.world !== "prop";
    if (parts.length) out.push({ key: g.key, text: `${own ? `${accountName(settings, g.world)} · ` : ""}${thesisLabel(g.thesis, g.sign)}: ${parts.join(" · ")}`, level: over.risk ? "red" : "amber", ...(own ? { account: g.world } : {}) });
  }
  for (const { acct, st } of propStates) {
    const d = dailyIfStopsHit(trades.filter(t => isOpen(t) && platformOf(t) === acct.id), st);
    if (d && d.share >= 1) out.push({ key: `daily|${acct.id}`, account: acct.id, text: `${acct.name}: every open stop would break the daily limit (${Math.round(d.share * 100)}% of your ${d.pct}%)`, level: "red" });
  }
  return out;
};

/** How an idea and a lean read: "DXY ↓ (dollar down)" */
export const thesisLabel = (thesis, sign) => `${THESES[thesis]?.name || thesis} ${sign < 0 ? "↓" : "↑"}`;
export const thesisSide = (thesis, sign) => THESES[thesis]?.[sign < 0 ? "short" : "long"] || "";
