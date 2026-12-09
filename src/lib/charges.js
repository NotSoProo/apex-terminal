import { today } from "./dates.js";
import { CONTRACT_MULTIPLIERS } from "./constants.js";

// Zerodha rate card (zerodha.com/charges). STT on F&O changed on 1 Oct 2024 and again on 1 Apr 2026
// (Budget 2026: futures 0.02% → 0.05%, options 0.1% → 0.15%), so the rate follows the date of each side.
export const FO_RATES = [
  { from: "2026-04-01", futStt: 0.0005, optStt: 0.0015, futEx: 0.0000183, optEx: 0.0003553 },
  { from: "2024-10-01", futStt: 0.0002, optStt: 0.001, futEx: 0.0000173, optEx: 0.0003503 },
  { from: "", futStt: 0.000125, optStt: 0.000625, futEx: 0.000019, optEx: 0.0005 },
];
export const foRatesOn = (d) => FO_RATES.find(r => (d || today()) >= r.from);
const EQ_EXCHANGE = 0.0000307;  // NSE equity transaction charge
const DP_PER_SELL = 15.34;      // CDSL + Zerodha DP fee incl. GST, per scrip on a delivery sell

// Which rate card applies. The broker's segment decides; names are only a fallback for old manual trades that
// carry none, and they must start with the commodity (so HINDCOPPER futures are never priced as MCX copper).
const COMMODITY = /^(MCX|CRUDE|NATURALGAS|SILVER|GOLD|COPPER|ZINC|LEAD|NICKEL|ALUMIN)/i;
// An option is on a commodity when MCX traded it; without an exchange, when its segment or name says so
const commodityOption = (t) => {
  const ex = String(t.exchange || "").toUpperCase(), seg = String(t.segment || "").toUpperCase();
  if (ex) return ex === "MCX";
  if (seg === "COM" || seg === "MCX") return true;
  if (["FO", "NFO", "BFO", "OPT"].includes(seg)) return false;
  return COMMODITY.test(String(t.stockName || t.market || ""));
};
export const segOf = (t) => {
  if (t.isOption) {
    const ex = String(t.exchange || "").toUpperCase(), sg = String(t.segment || "").toUpperCase();
    if (["CDS", "BCD"].includes(ex) || sg === "CDS") return "CDS_OPT";
    return commodityOption(t) ? "COM_OPT" : "OPT";
  }
  const seg = String(t.segment || "").toUpperCase();
  if (["EQ_DELIVERY", "EQ_INTRADAY", "EQ_FUT", "OPT", "COM", "COM_OPT", "CDS", "CDS_OPT"].includes(seg)) return seg;
  if (seg === "MCX") return "COM";
  if (["FO", "NFO", "BFO"].includes(seg)) return "EQ_FUT";
  if (["BCD"].includes(seg)) return "CDS";
  // Kite equity: closed the same day = intraday (MIS); otherwise delivery (CNC)
  if (["EQ", "NSE", "BSE"].includes(seg)) return t.exitDate && t.exitDate === t.date ? "EQ_INTRADAY" : "EQ_DELIVERY";
  const m = String(t.market || "");
  if (COMMODITY.test(m)) return "COM";
  if (/FUT$/i.test(m) || /\b(Nifty|BankNifty|Futures)\b/i.test(m)) return "EQ_FUT";
  if (m === "Stocks") return "EQ_DELIVERY";
  return "EQ_INTRADAY";
};

// Exact charges from Zerodha (Kite's charges API, fetched with each daily sync and shared out over the positions each
// order built) win over the estimate below. Only positions whose every order came with them have them.
export const exactChargesOf = (t) => {
  const x = t.exactCharges;
  if (!x || typeof x !== "object" || !(+x.total >= 0)) return null;
  const n = (v) => +v || 0;
  // Kite's order charges never carry DP; the funds statement's own DP charge for the day's sale does (#77)
  const dp = +t.dpCharge > 0 ? +t.dpCharge : 0;
  return { seg: segOf(t), brokerage: n(x.brokerage), stt: n(x.stt), exchange: n(x.exchange), sebi: n(x.sebi), gst: n(x.gst), stamp: n(x.stamp), dp, totalInr: n(x.total) + dp, exact: true };
};

export const calcCharges = (t) => {
  const exact = exactChargesOf(t);
  if (exact) return exact;
  const qty = +t.qty || 0;
  const entry = +t.entry || 0;
  const exit_ = +t.exitPrice || 0;
  const mult = +t.multiplier || CONTRACT_MULTIPLIERS[t.market] || 1; // as trades.js multOf (which imports this file)
  const seg = segOf(t);
  const short = t.direction === "Short";
  // Charges follow the side, not the order: a short's entry is the sell.
  const entryVal = entry * qty * mult, exitVal = exit_ * qty * mult;
  const buyVal = short ? exitVal : entryVal, sellVal = short ? entryVal : exitVal;
  const buyDate = short ? (t.exitDate || t.date) : t.date, sellDate = short ? t.date : (t.exitDate || t.date);
  const turnover = buyVal + sellVal;
  // Brokerage is per executed order. Kite trades keep one leg per order; manual trades count one order a side.
  // Settling at expiry isn't an order, so it carries none.
  const legs = [...(t.entryLegs || []), ...(t.exitLegs || [])];
  const orders = legs.length ? legs.filter(l => !l?.atExpiry).map(l => (+l.qty || 0) * (+l.price || 0) * mult) : [entryVal, exitVal].filter(v => v > 0);
  const perOrder = (cap) => orders.reduce((s, v) => s + Math.min(v * 0.0003, cap), 0);
  let brokerage, stt, exchange, stampRate, dp = 0;

  if (seg === "EQ_DELIVERY") {
    brokerage = 0; stt = turnover * 0.001; exchange = turnover * EQ_EXCHANGE; stampRate = 0.00015;
    if (sellVal > 0) dp = +t.dpCharge > 0 ? +t.dpCharge : DP_PER_SELL; // the statement's figure, once it's in (#77)
  } else if (seg === "EQ_INTRADAY") {
    brokerage = perOrder(20); stt = sellVal * 0.00025; exchange = turnover * EQ_EXCHANGE; stampRate = 0.00003;
  } else if (seg === "EQ_FUT") {
    const rb = foRatesOn(buyDate), rs = foRatesOn(sellDate);
    brokerage = perOrder(20); stt = sellVal * rs.futStt; exchange = buyVal * rb.futEx + sellVal * rs.futEx; stampRate = 0.00002;
  } else if (seg === "COM") {
    // MCX: CTT 0.01% on sell (non-agri), exchange 0.0021%
    brokerage = perOrder(20); stt = sellVal * 0.0001; exchange = turnover * 0.000021; stampRate = 0.00002;
  } else if (seg === "COM_OPT") {
    // MCX options: flat ₹20 an order, CTT 0.05% on the sell premium, MCX 0.0418% on premium, stamp 0.003% on the buy
    brokerage = orders.length * 20; stt = sellVal * 0.0005; exchange = turnover * 0.000418; stampRate = 0.00003;
  } else if (seg === "CDS_OPT") {
    // Currency options: flat ₹20 an order, no STT, NSE 0.0311% on premium, stamp 0.0001% on the buy
    brokerage = orders.length * 20; stt = 0; exchange = turnover * 0.000311; stampRate = 0.000001;
  } else if (seg === "CDS") {
    // Currency futures: no STT, NSE exchange 0.00035%
    brokerage = perOrder(20); stt = 0; exchange = turnover * 0.0000035; stampRate = 0.000001;
  } else { // OPT: flat ₹20 an order, STT on sell premium
    const rb = foRatesOn(buyDate), rs = foRatesOn(sellDate);
    brokerage = orders.length * 20; stt = sellVal * rs.optStt; exchange = buyVal * rb.optEx + sellVal * rs.optEx; stampRate = 0.00003;
  }
  const sebi = turnover * 0.000001;
  const gst = (brokerage + exchange + sebi) * 0.18;
  const stamp = buyVal * stampRate;
  const total = brokerage + stt + exchange + sebi + gst + stamp + dp;
  return { seg, brokerage, stt, exchange, sebi, gst, stamp, dp, totalInr: total };
};
/** Delivery charges for a day's buys and sells of one stock (the rate card above, as calcCharges' EQ_DELIVERY): STT on
 *  both sides, exchange and SEBI on the turnover, GST on those, stamp duty on the buy, one DP charge when it sells. No
 *  brokerage on delivery. For Invest (#84 4e), whose round trips aren't trades. */
export const deliveryChargesOf = (buyVal, sellVal) => {
  const turnover = buyVal + sellVal, exchange = turnover * EQ_EXCHANGE, sebi = turnover * 0.000001;
  const stt = turnover * 0.001, gst = (exchange + sebi) * 0.18, stamp = buyVal * 0.00015, dp = sellVal > 0 ? DP_PER_SELL : 0;
  return { stt, exchange, sebi, gst, stamp, dp, total: stt + exchange + sebi + gst + stamp + dp };
};
export const CHARGE_PARTS = [["stt", "STT"], ["exchange", "Exchange charges"], ["gst", "GST"], ["stamp", "Stamp duty"], ["brokerage", "Brokerage"], ["dp", "DP charges"], ["sebi", "SEBI fee"]];
