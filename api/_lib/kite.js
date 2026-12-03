// Kite Connect (Personal API) helpers — pure functions, testable without the network.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const KITE_API = "https://api.kite.trade";
export const SESSION_PATH = "nsf/kite-session.json";

// Zerodha hands `redirect_params` back to the callback untouched. A signed, 10-minute `state` in there proves the
// login was started from NSF² by someone with the passcode, so nobody can push their own Kite session into yours.
const STATE_TTL_MS = 10 * 60e3;
const sign = (secret, exp) => createHmac("sha256", String(secret)).update("nsf-kite-login:" + exp).digest("base64url");
export const makeLoginState = (secret, nowMs) => { const exp = String(nowMs + STATE_TTL_MS); return `${exp}.${sign(secret, exp)}`; };
export const loginStateValid = (secret, state, nowMs) => {
  const [exp, sig] = String(state || "").split(".");
  if (!/^\d+$/.test(exp || "") || !sig || +exp < nowMs || +exp > nowMs + STATE_TTL_MS + 60e3) return false;
  const want = Buffer.from(sign(secret, exp)), got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
};
export const loginUrl = (apiKey, state) => `https://kite.zerodha.com/connect/login?v=3&api_key=${encodeURIComponent(apiKey)}`
  + (state ? `&redirect_params=${encodeURIComponent(`state=${state}`)}` : "");
export const checksum = (apiKey, requestToken, apiSecret) => createHash("sha256").update(apiKey + requestToken + apiSecret).digest("hex");

// Kite access tokens die at 06:00 IST (00:30 UTC) every day.
export const lastResetMs = (nowMs) => {
  const d = new Date(nowMs);
  const reset = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 30);
  return nowMs >= reset ? reset : reset - 864e5;
};
export const sessionValid = (session, nowMs) => !!(session?.accessToken && session.loginAt && session.loginAt >= lastResetMs(nowMs));

// Currency (CDS, BCD) has its own rates (charges.js), not futures'
const segmentOf = (exchange) => exchange === "MCX" ? "COM" : ["CDS", "BCD"].includes(exchange) ? "CDS" : ["NFO", "BFO"].includes(exchange) ? "FO" : "EQ";

// Units per traded quantity. Kite reports MCX quantity in lots with a separate multiplier; values are in rupees.
// Prefer the value-based ratio (works whichever way quantity is reported), then the multiplier field, else 1.
export const unitFactor = (p) => {
  if (!p) return 1;
  const ratio = (v, q, px) => (q > 0 && px > 0 && v > 0) ? v / (q * px) : null;
  const r = ratio(+p.buy_value, +p.buy_quantity, +p.buy_price) ?? ratio(+p.sell_value, +p.sell_quantity, +p.sell_price);
  if (r != null && isFinite(r)) return Math.max(1, Math.round(r));
  return +p.multiplier > 0 ? +p.multiplier : 1;
};

// Kite /trades rows → the same fill shape the CSV importer produces (same keys, so they dedupe with CSV uploads).
export const tradesToFills = (trades, positions) => {
  const byKey = new Map();
  for (const p of [...(positions?.day || []), ...(positions?.net || [])]) {
    const k = `${p.exchange}:${p.tradingsymbol}`;
    if (!byKey.has(k)) byKey.set(k, p);
  }
  return (trades || []).filter(t => t && t.trade_id && +t.quantity > 0 && +t.average_price > 0).map(t => {
    const exchange = String(t.exchange || "").toUpperCase();
    const ts = String(t.fill_timestamp || t.exchange_timestamp || t.order_timestamp || "").replace(" ", "T");
    const f = unitFactor(byKey.get(`${exchange}:${t.tradingsymbol}`));
    return {
      key: `kite:${exchange}:${t.trade_id}`, source: "kite", sym: t.tradingsymbol,
      side: String(t.transaction_type).toUpperCase() === "BUY" ? "buy" : "sell",
      qty: +t.quantity * f, price: +t.average_price,
      date: ts.slice(0, 10), time: ts.length > 10 ? ts.slice(11, 16) : "00:00", ts,
      orderId: String(t.order_id || t.trade_id), exchange, segment: segmentOf(exchange), via: "sync", ...(t.product ? { product: String(t.product).toUpperCase() } : {}),
    };
  });
};

// Open positions snapshot (read-only; floating P&L never enters stats).
export const openPositions = (positions) => (positions?.net || []).filter(p => +p.quantity !== 0).map(p => {
  const f = unitFactor(p);
  return {
    sym: p.tradingsymbol, exchange: p.exchange, product: p.product,
    qty: +p.quantity * f, avg: +p.average_price, last: +p.last_price,
    pnl: p.unrealised != null ? +p.unrealised : +p.pnl, overnight: +p.overnight_quantity * f,
    // the move since the last close: a future's part not yet settled into the cash (setting trading capital, #77)
    ...(p.m2m != null ? { m2m: +p.m2m } : {}),
    // yesterday's close and whether it traded today (#84 3d): today's move on what's still open, apart from what was
    // closed today (which Kite's m2m also holds)
    ...(+p.close_price > 0 ? { close: +p.close_price } : {}),
    tradedToday: (+p.day_buy_quantity || 0) + (+p.day_sell_quantity || 0) > 0,
  };
});

// Positions carried into today from an earlier day (overnight_quantity ≠ 0), whether still open or closed today: what
// was held at the open and at what price. The app needs them when the fill that opened the position never reached it
// (Kite's /trades only has today's): without them, selling a long bought before your synced history reads as a new
// short. The price of the carried part is its traded price (buy_value is at traded prices; Kite keeps the
// mark-to-market value separately as buy_m2m_value): buy value less today's buys, over the quantity carried. If
// Kite's numbers don't allow that, the position's average (while all of it is the carried part) or yesterday's close.
export const carriedPositions = (positions) => (positions?.net || []).filter(p => p && p.tradingsymbol && +p.overnight_quantity !== 0).map(p => {
  const f = unitFactor(p), on = +p.overnight_quantity, long = on > 0;
  const q = long ? +p.buy_quantity - (+p.day_buy_quantity || 0) : +p.sell_quantity - (+p.day_sell_quantity || 0);
  const v = long ? +p.buy_value - (+p.day_buy_value || 0) : +p.sell_value - (+p.day_sell_value || 0);
  let price = q > 0 && v > 0 ? v / (q * f) : null, from = "traded";
  if (!(price > 0)) { price = +p.quantity === on && +p.average_price > 0 ? +p.average_price : +p.close_price; from = +p.quantity === on && +p.average_price > 0 ? "average" : "close"; }
  const exchange = String(p.exchange || "").toUpperCase();
  return { sym: p.tradingsymbol, exchange, segment: segmentOf(exchange), product: p.product, side: long ? "buy" : "sell", qty: Math.abs(on) * f,
    price: Math.round(price * 1e4) / 1e4, from };
}).filter(c => c.qty > 0 && c.price > 0);

// Your demat holdings (long-term investments) as of the sync: what you hold, at what average, worth what, and how much of
// each is pledged as collateral. Kite's `quantity` leaves out what's pledged (Kite shows a pledged stock as quantity 0
// with its pledged quantity beside it), shares bought yesterday that haven't reached the demat (T+1) and shares bought
// on MTF; all of them are yours, so the quantity held is the four together.
const heldQty = (h) => (+h.quantity || 0) + (+h.t1_quantity || 0) + (+h.collateral_quantity || 0) + (+h.mtf?.quantity || 0);
export const holdingsOf = (rows) => (rows || []).filter(h => h && h.tradingsymbol && heldQty(h) > 0).map(h => {
  const qty = heldQty(h);
  const last = +h.last_price || +h.close_price || 0;
  return {
    sym: h.tradingsymbol, exchange: String(h.exchange || "").toUpperCase(), isin: h.isin || "", qty, avg: +h.average_price || 0, last, close: +h.close_price || 0,
    pnl: h.pnl != null ? +h.pnl : (last - (+h.average_price || 0)) * qty, dayChange: +h.day_change || 0, dayChangePct: +h.day_change_percentage || 0,
    pledged: +h.collateral_quantity || 0, ...(h.collateral_type ? { pledgeType: String(h.collateral_type) } : {}), t1: +h.t1_quantity || 0,
    // MTF: bought partly with Zerodha's money. Its average and the margin you put up give what's borrowed (lib/mtf.js)
    ...(+h.mtf?.quantity > 0 ? { mtf: +h.mtf.quantity, mtfAvg: +h.mtf.average_price || 0, mtfMargin: +h.mtf.initial_margin || 0 } : {}),
  };
});
// Funds and margins: cash, the margin your pledged holdings give (after the haircut), and the F&O margin in use
// (SPAN + exposure). Exchanges want half of that margin in cash or liquid funds; pledged stocks may fund the rest.
// Kite's utilised.stock_collateral / liquid_collateral are the pledged margin split by kind, not what's in use: they
// read the full amount with no position open. The commodity segment (MCX) is kept too: since Zerodha's single ledger
// one pool of money and pledged margin funds both, and the cash rule covers commodity F&O as well.
export const marginsOf = (m) => {
  const e = m?.equity;
  if (!e || typeof e !== "object") return null;
  const a = e.available || {}, u = e.utilised || {};
  const n = (v) => Math.round((+v || 0) * 100) / 100;
  const c = m.commodity && typeof m.commodity === "object" && m.commodity.enabled !== false ? m.commodity : null;
  const ca = c?.available || {}, cu = c?.utilised || {};
  return { cash: n(a.cash), opening: n(a.opening_balance), live: n(a.live_balance), collateral: n(a.collateral), net: n(e.net),
    used: n(u.debits), span: n(u.span), exposure: n(u.exposure), premium: n(u.option_premium), stockCollateral: n(u.stock_collateral), liquidCollateral: n(u.liquid_collateral),
    ...(c ? { mcx: { cash: n(ca.cash), net: n(c.net), span: n(cu.span), exposure: n(cu.exposure), premium: n(cu.option_premium) } } : {}) };
};

// ── exact charges (Kite's "virtual contract note": POST /charges/orders) ──
// One entry per order, built from today's fills of it: quantities as Kite reports them, at the order's average price.
export const chargeOrders = (trades) => {
  const by = new Map();
  for (const t of trades || []) {
    if (!t?.order_id || !(+t.quantity > 0) || !(+t.average_price > 0)) continue;
    const id = String(t.order_id);
    const o = by.get(id) || { order_id: id, exchange: t.exchange, tradingsymbol: t.tradingsymbol, transaction_type: String(t.transaction_type || "").toUpperCase(),
      variety: "regular", product: t.product || "NRML", order_type: "MARKET", quantity: 0, value: 0 };
    o.quantity += +t.quantity; o.value += +t.quantity * +t.average_price;
    by.set(id, o);
  }
  return [...by.values()].map(({ value, ...o }) => ({ ...o, average_price: Math.round(value / o.quantity * 1e4) / 1e4 }));
};
// Kite answers in the same order as asked → { [order_id]: { total, brokerage, stt, exchange, sebi, gst, stamp } }
export const chargesByOrder = (orders, data) => {
  const out = {};
  const n = (v) => Math.round((+v || 0) * 1e4) / 1e4;
  (Array.isArray(data) ? data : []).forEach((r, i) => {
    const c = r?.charges, o = orders[i];
    if (!o || !c || !(+c.total >= 0)) return;
    out[o.order_id] = { total: n(c.total), brokerage: n(c.brokerage), stt: n(c.transaction_tax), exchange: n(c.exchange_turnover_charge),
      sebi: n(c.sebi_turnover_charge), gst: n(c.gst?.total), stamp: n(c.stamp_duty) };
  });
  return out;
};
