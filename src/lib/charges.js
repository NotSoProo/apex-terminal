import { today } from "./dates.js";

// Zerodha rate card (zerodha.com/charges). STT on F&O changed on 1 Oct 2024 and again on 1 Apr 2026
// (Budget 2026: futures 0.02% → 0.05%, options 0.1% → 0.15%), so the rate follows the date of each side.
const FO_RATES = [
  { from: "2026-04-01", futStt: 0.0005, optStt: 0.0015, futEx: 0.0000183, optEx: 0.0003553 },
  { from: "2024-10-01", futStt: 0.0002, optStt: 0.001, futEx: 0.0000173, optEx: 0.0003503 },
  { from: "", futStt: 0.000125, optStt: 0.000625, futEx: 0.000019, optEx: 0.0005 },
];
const foRatesOn = (d) => FO_RATES.find(r => (d || today()) >= r.from);
const segOf = (t) => {
  const m = t.market || "";
  if (t.isOption) return 'OPT';
  if (t.segment === 'COM' || /MCX|CRUDE|SILVER|GOLD|NATURALGAS|COPPER/.test(m)) return 'COM';
  if (t.segment === 'FO' || /FUT$/i.test(m) || /Nifty|BankNifty|Futures/.test(m)) return 'EQ_FUT';
  return t.segment || 'EQ_INTRADAY';
};
export const calcCharges = (t) => {
  const qty = +t.qty || 0;
  const entry = +t.entry || 0;
  const exit_ = +t.exitPrice || 0;
  const mult = +t.multiplier || 1;
  const seg = segOf(t);
  const short = t.direction === "Short";
  // Charges follow the side, not the order: a short's entry is the sell.
  const entryVal = entry * qty * mult, exitVal = exit_ * qty * mult;
  const buyVal = short ? exitVal : entryVal, sellVal = short ? entryVal : exitVal;
  const buyDate = short ? (t.exitDate || t.date) : t.date, sellDate = short ? t.date : (t.exitDate || t.date);
  const turnover = buyVal + sellVal;
  // Brokerage is per executed order. Kite trades keep one leg per order; manual trades count one order a side.
  const legs = [...(t.entryLegs || []), ...(t.exitLegs || [])];
  const orders = legs.length ? legs.map(l => (+l.qty || 0) * (+l.price || 0) * mult) : [entryVal, exitVal].filter(v => v > 0);
  const perOrder = (cap) => orders.reduce((s, v) => s + Math.min(v * 0.0003, cap), 0);
  let brokerage, stt, exchange, stampRate;

  if (seg === 'EQ_DELIVERY') {
    brokerage = 0; stt = turnover * 0.001; exchange = turnover * 0.0000297; stampRate = 0.00015;
  } else if (seg === 'EQ_INTRADAY') {
    brokerage = perOrder(20); stt = sellVal * 0.00025; exchange = turnover * 0.0000297; stampRate = 0.00003;
  } else if (seg === 'EQ_FUT') {
    const rb = foRatesOn(buyDate), rs = foRatesOn(sellDate);
    brokerage = perOrder(20); stt = sellVal * rs.futStt; exchange = buyVal * rb.futEx + sellVal * rs.futEx; stampRate = 0.00002;
  } else if (seg === 'COM') {
    // MCX: CTT 0.01% on sell (non-agri), exchange ~0.0021% (varies by commodity)
    brokerage = perOrder(20); stt = sellVal * 0.0001; exchange = turnover * 0.000021; stampRate = 0.00002;
  } else { // OPT: flat ₹20 an order, STT on sell premium
    const rb = foRatesOn(buyDate), rs = foRatesOn(sellDate);
    brokerage = orders.length * 20; stt = sellVal * rs.optStt; exchange = buyVal * rb.optEx + sellVal * rs.optEx; stampRate = 0.00003;
  }
  const sebi = turnover * 0.000001;
  const gst = (brokerage + exchange + sebi) * 0.18;
  const stamp = buyVal * stampRate;
  const total = brokerage + stt + exchange + sebi + gst + stamp;
  return { brokerage, stt, exchange, sebi, gst, stamp, totalInr: total };
};
export const CHARGE_PARTS = [["stt", "STT"], ["exchange", "Exchange charges"], ["gst", "GST"], ["stamp", "Stamp duty"], ["brokerage", "Brokerage"], ["sebi", "SEBI fee"]];
