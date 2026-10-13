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

const segmentOf = (exchange) => exchange === "MCX" ? "COM" : ["NFO", "BFO", "CDS", "BCD"].includes(exchange) ? "FO" : "EQ";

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
      orderId: String(t.order_id || t.trade_id), exchange, segment: segmentOf(exchange), via: "sync",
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
  };
});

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
