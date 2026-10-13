// An option bought in place of a future: your levels on the futures chart, turned into premium levels and a size.
//
// Model: Black-76 on the future (options.js). The volatility comes from the premium you see in Kite (so this strike is
// priced exactly as the market prices it); Kite's IV and delta are cross-checks. Other strikes in the strike table use
// the same volatility, so their premiums are estimates (real smiles make out-of-the-money strikes a little dearer).
// Time to expiry is counted to the hour, against the contract's expiry time in India.
import { calcCharges } from "./charges.js";
import { bsGreeks, bsPrice, impliedVol, normCdf } from "./options.js";

// Contract details as the exchanges set them at the time of writing. Every value can be changed on screen and is kept
// per instrument (settings.optionPresets), since lot sizes and strike steps get revised.
export const OPT_INSTRUMENTS = [
  { id: "CRUDEOIL", name: "Crude Oil", ex: "MCX", lot: 100, step: 50, tick: 0.1, time: "23:30", market: "MCX Crude Options", fut: "MCX Crude Oil" },
  { id: "CRUDEOILM", name: "Crude Oil Mini", ex: "MCX", lot: 10, step: 50, tick: 0.1, time: "23:30", market: "MCX Crude Options", fut: "MCX Crude Oil" },
  { id: "NATURALGAS", name: "Natural Gas", ex: "MCX", lot: 1250, step: 5, tick: 0.1, time: "23:30", market: "MCX Natural Gas Options", fut: "MCX Natural Gas" },
  { id: "NATGASMINI", name: "Natural Gas Mini", ex: "MCX", lot: 250, step: 5, tick: 0.1, time: "23:30", market: "MCX Natural Gas Options", fut: "MCX Natural Gas" },
  { id: "GOLD", name: "Gold", ex: "MCX", lot: 100, step: 100, tick: 0.5, time: "23:30", market: "MCX Gold Options", fut: "MCX Gold" },
  { id: "GOLDM", name: "Gold Mini", ex: "MCX", lot: 10, step: 100, tick: 0.5, time: "23:30", market: "MCX Gold Options", fut: "MCX Gold Mini" },
  { id: "SILVER", name: "Silver", ex: "MCX", lot: 30, step: 250, tick: 0.5, time: "23:30", market: "MCX Silver Options", fut: "MCX Silver" },
  { id: "SILVERM", name: "Silver Mini", ex: "MCX", lot: 5, step: 250, tick: 0.5, time: "23:30", market: "MCX Silver Options", fut: "MCX Silver Mini" },
  { id: "COPPER", name: "Copper", ex: "MCX", lot: 2500, step: 5, tick: 0.05, time: "23:30", market: "MCX Copper Options", fut: "MCX Copper" },
  { id: "NIFTY", name: "Nifty", ex: "NSE", lot: 65, step: 50, tick: 0.05, time: "15:30", market: "Nifty Options", fut: "Nifty 50" },
  { id: "BANKNIFTY", name: "BankNifty", ex: "NSE", lot: 30, step: 100, tick: 0.05, time: "15:30", market: "BankNifty Options", fut: "BankNifty" },
  { id: "STOCK", name: "Stock", ex: "NSE", lot: 0, step: 0, tick: 0.05, time: "15:30", market: "Stock Options", fut: "Stock Futures", custom: true },
];
export const PRESET_KEYS = ["lot", "step", "tick", "time", "margin"];
/** An instrument with your saved changes on top (settings.optionPresets[id]). */
export const presetOf = (settings, id) => {
  const base = OPT_INSTRUMENTS.find(i => i.id === id) || OPT_INSTRUMENTS[0];
  const saved = settings?.optionPresets?.[base.id] || {};
  const num = (v, d) => +v > 0 ? +v : d;
  return { ...base, lot: num(saved.lot, base.lot), step: num(saved.step, base.step), tick: num(saved.tick, base.tick), margin: num(saved.margin, 0),
    time: /^\d{2}:\d{2}$/.test(saved.time || "") ? saved.time : base.time };
};

const YEAR_MS = 365 * 864e5;
/** Years from now to the expiry (date + India time), never below zero. */
export const yearsTo = (date, time, now = Date.now()) => {
  const ms = Date.parse(`${date}T${time || "15:30"}:00+05:30`);
  return isFinite(ms) ? Math.max(0, (ms - now) / YEAR_MS) : 0;
};
export const roundTick = (x, tick) => { const t = +tick > 0 ? +tick : 0.05; return Math.round(Math.round(x / t) * t * 100) / 100; };
/** Kite shows delta as 0.62, 62 or −0.38 (puts); this is the size of it, 0 to 1. */
export const deltaOf = (v) => { const n = Math.abs(+v); return n > 1 ? n / 100 : n; };
/** Chance a driftless future touches `level` within `t` years (reflection principle). */
export const touchChance = (F, level, sigma, t) => {
  if (!(t > 0) || !(sigma > 0) || !(F > 0) || !(level > 0)) return 0;
  return Math.min(1, 2 * (1 - normCdf(Math.abs(Math.log(level / F)) / (sigma * Math.sqrt(t)))));
};
// Round-trip charges for buying `lots` and selling them at `exit` (charges.js, the option rate card)
const chargesFor = (entry, exit, lot, lots, ex, date) => lots > 0 && entry > 0
  ? calcCharges({ isOption: true, direction: "Long", entry: String(entry), exitPrice: String(Math.max(0, exit)), qty: String(lot * lots), multiplier: 1, date, exitDate: date, segment: ex === "MCX" ? "COM" : "FO" }).totalInr
  : 0;
const futChargesFor = (entry, exit, lot, lots, ex, date, long) => lots > 0
  ? calcCharges({ isOption: false, direction: long ? "Long" : "Short", entry: String(entry), exitPrice: String(exit), qty: String(lot * lots), multiplier: 1, date, exitDate: date, segment: ex === "MCX" ? "COM" : "FO", market: ex === "MCX" ? "MCX" : "FUT" }).totalInr
  : 0;
// The most lots whose loss at the stop, charges included, fits the budget
const lotsFor = (budget, perLot, chargesAt) => {
  if (!(budget > 0) || !(perLot > 0)) return 0;
  let n = Math.floor(budget / perLot);
  while (n > 0 && n * perLot + chargesAt(n) > budget) n--;
  return n;
};
// Solve f(F) = 0 for F between a and b (f changes sign there), or null
const solve = (f, a, b) => {
  let fa = f(a);
  const fb = f(b);
  if (!isFinite(fa) || !isFinite(fb) || fa * fb > 0) return null;
  for (let i = 0; i < 80; i++) { const m = (a + b) / 2, fm = f(m); if (fa * fm <= 0) b = m; else { a = m; fa = fm; } }
  return (a + b) / 2;
};

/**
 * Everything the options screen shows, from:
 *  inst (presetOf), futNow, entry ("" = now), sl, target, strike, premium, iv (%), delta, expiry (YYYY-MM-DD),
 *  speedDays (target expected in), ivAfter (% after the move, "" = unchanged), riskPct, capital (₹ now), today
 * Returns { error } when the inputs can't be priced yet, otherwise the full analysis. Money is ₹.
 */
export const analyse = (input, now = Date.now()) => {
  const { inst } = input;
  const n = (v) => (v === "" || v == null ? NaN : +v);
  const F0 = n(input.futNow), entry = n(input.entry) > 0 ? n(input.entry) : F0, sl = n(input.sl), target = n(input.target);
  const K = n(input.strike), lot = inst.lot, step = inst.step, tick = inst.tick;
  if (!(F0 > 0)) return { error: "Enter the future's price now" };
  if (!(sl > 0) || !(target > 0)) return { error: "Enter your stop and target from the futures chart" };
  if (sl === entry) return { error: "Stop and entry are the same price" };
  const long = sl < entry;
  if (long ? target <= entry : target >= entry) return { error: `For a ${long ? "long" : "short"} (stop ${long ? "below" : "above"} entry) the target must be ${long ? "above" : "below"} entry` };
  if (!(lot > 0)) return { error: "Enter the lot size (Contract details, under the instrument)" };
  if (!(K > 0)) return { error: "Enter the strike you're looking at" };
  const isCall = long, side = long ? "CE" : "PE";
  const T0 = yearsTo(input.expiry, inst.time, now);
  if (!(T0 > 0)) return { error: input.expiry ? "That expiry has passed" : "Enter the expiry date" };
  const speedDays = Math.max(0, +input.speedDays || 0), tMove = speedDays / 365;
  const tLeft = Math.max(0, T0 - tMove); // time left on the option when the target is reached
  // Volatility: from the premium you see (exact for this strike), else Kite's IV
  const premium = n(input.premium), ivIn = n(input.iv);
  let sigma = premium > 0 ? impliedVol(premium, F0, K, T0, isCall) : ivIn > 0 ? ivIn / 100 : null;
  if (premium > 0 && sigma == null) return { error: `A premium of ${premium} doesn't fit a ${K} ${side} with the future at ${F0}: check the strike, premium and expiry` };
  if (!sigma) return { error: "Enter the premium (or the IV) from Kite" };
  const sigmaAfter = n(input.ivAfter) > 0 ? n(input.ivAfter) / 100 : sigma;
  const warnings = [];
  if (premium > 0 && ivIn > 0 && Math.abs(sigma * 100 - ivIn) > 3) warnings.push({ kind: "iv", text: `This premium implies ${(sigma * 100).toFixed(1)}% IV; Kite shows ${ivIn}%. Check the expiry date and time.` });
  const g0 = bsGreeks(F0, K, T0, sigma, isCall);
  const dIn = n(input.delta);
  if (dIn > 0 || dIn < 0) {
    const want = deltaOf(dIn), got = Math.abs(g0.delta);
    if (Math.abs(want - got) > 0.07) warnings.push({ kind: "delta", text: `Kite's delta ${want.toFixed(2)} vs ${got.toFixed(2)} from this premium and expiry. One of strike, premium or expiry is probably off.` });
  }
  const price = (F, t, s = sigma) => bsPrice(F, K, t, s, isCall);
  const entryPrem = entry === F0 && premium > 0 ? premium : price(entry, T0);
  const slPrem = price(sl, tLeft);            // if the future reaches your stop by then (later = more decay)
  const tgtPrem = price(target, tLeft, sigmaAfter);
  const riskLot = (entryPrem - slPrem) * lot, rewardLot = (tgtPrem - entryPrem) * lot;
  const budget = (+input.capital || 0) * (+input.riskPct || 0) / 100;
  const day = input.today;
  const lots = lotsFor(budget, riskLot, (k) => chargesFor(entryPrem, slPrem, lot, k, inst.ex, day));
  const ch = (k, exit) => chargesFor(entryPrem, exit, lot, k, inst.ex, day);
  const g = bsGreeks(entry, K, T0, sigma, isCall);
  const option = {
    lots, capital: entryPrem * lot * lots,
    loss: lots ? lots * riskLot + ch(lots, slPrem) : riskLot + ch(1, slPrem),
    profit: lots ? lots * rewardLot - ch(lots, tgtPrem) : rewardLot - ch(1, tgtPrem),
  };
  option.rr = option.loss > 0 ? option.profit / option.loss : null;
  option.roc = option.capital > 0 ? option.profit / option.capital : null;
  // The same view with the future, sized for the same risk
  const pts = Math.abs(entry - sl), futRiskLot = pts * lot;
  const fLots = lotsFor(budget, futRiskLot, (k) => futChargesFor(entry, sl, lot, k, inst.ex, day, long));
  const fk = fLots || 1;
  const future = {
    lots: fLots, capital: inst.margin > 0 ? inst.margin * fk : null,
    loss: fk * futRiskLot + futChargesFor(entry, sl, lot, fk, inst.ex, day, long),
    profit: fk * Math.abs(target - entry) * lot - futChargesFor(entry, target, lot, fk, inst.ex, day, long),
  };
  future.rr = future.loss > 0 ? future.profit / future.loss : null;
  future.roc = future.capital > 0 ? future.profit / future.capital : null;
  // Strikes either side, priced at the same volatility (estimates), each sized for your risk
  const strikes = [];
  if (step > 0) {
    for (let i = -3; i <= 3; i++) {
      const k = K + i * step;
      if (!(k > 0)) continue;
      const p = (F, t, s = sigma) => bsPrice(F, k, t, s, isCall);
      const e = i === 0 ? entryPrem : p(entry, T0), s = p(sl, tLeft), t = p(target, tLeft, sigmaAfter);
      const rl = (e - s) * lot, wl = (t - e) * lot;
      const l = lotsFor(budget, rl, (x) => chargesFor(e, s, lot, x, inst.ex, day));
      const loss = l * rl + chargesFor(e, s, lot, l, inst.ex, day), profit = l * wl - chargesFor(e, t, lot, l, inst.ex, day);
      const gk = bsGreeks(entry, k, T0, sigma, isCall);
      strikes.push({ strike: k, chosen: i === 0, estimated: i !== 0 || !(premium > 0) || entry !== F0, premium: e, delta: Math.abs(gk.delta),
        slPrem: s, tgtPrem: t, riskLot: rl, rewardLot: wl, lots: l, capital: e * lot * l, loss, profit, decay: gk.theta * lot * Math.max(1, l),
        rr: l && loss > 0 ? profit / loss : rl > 0 ? wl / rl : null, roc: l ? profit / (e * lot * l) : null });
    }
    // The strikes worth a look: the most profit your risk allows, and the best return on the capital it ties up.
    // (With the stop and target set on the future, reward:risk comes out almost the same for every strike.)
    const sized = strikes.filter(r => r.lots > 0);
    const best = (key) => {
      if (!sized.length) return null;
      const top = sized.reduce((a, b) => (b[key] ?? -Infinity) > (a[key] ?? -Infinity) ? b : a);
      const low = Math.min(...sized.map(r => r[key] ?? Infinity));
      return top[key] - low > Math.abs(top[key]) * 0.02 ? top.strike : null; // a 2% edge or it isn't worth a badge
    };
    const bestProfit = best("profit"), bestRoc = best("roc");
    strikes.forEach(r => { r.bestProfit = r.strike === bestProfit; r.bestRoc = r.strike === bestRoc; });
  }
  // Breakeven by then, the 1R premium, and what a late move is worth
  const lotsUsed = lots || 1;
  const pnlAt = (F, t, s) => (price(F, t, s) - entryPrem) * lot * lotsUsed - ch(lotsUsed, price(F, t, s));
  const breakeven = solve((F) => pnlAt(F, tLeft, sigmaAfter), entry, target);
  const oneRPrem = entryPrem + (entryPrem - slPrem);
  const oneRFut = solve((F) => price(F, tLeft, sigmaAfter) - oneRPrem, entry, long ? entry + 10 * Math.abs(target - entry) : Math.max(1e-6, entry - 10 * Math.abs(target - entry)));
  const daysLeft = T0 * 365;
  const late = [1, 2, 3, 5].filter(d => d <= daysLeft + 1e-9).map(d => ({ days: d, profit: pnlAt(target, Math.max(0, T0 - d / 365), sigmaAfter) }));
  // Odds, the move the market expects, and decay
  const expectedMove = tMove > 0 ? entry * sigma * Math.sqrt(tMove) : 0;
  const touch = touchChance(entry, target, sigma, tMove);
  if (tMove > T0) warnings.push({ kind: "late", text: `The option expires before your target time (${(daysLeft * 24).toFixed(0)} hours left). At expiry only its intrinsic value is left.` });
  if (daysLeft < 2) warnings.push({ kind: "expiry", text: `Expiry in ${(daysLeft * 24).toFixed(0)} hours: decay is about ₹${Math.round(-g.theta * lot).toLocaleString("en-IN")} a lot per day and speeds up to the close.` });
  if (expectedMove > 0 && Math.abs(target - entry) > 1.5 * expectedMove) warnings.push({ kind: "move", text: `Your target is ${(Math.abs(target - entry) / expectedMove).toFixed(1)}× the move the market prices in by then (±${Math.round(expectedMove)} points).` });
  if (Math.abs(g.delta) < 0.3) warnings.push({ kind: "otm", text: `Delta ${Math.abs(g.delta).toFixed(2)}: this strike moves about ${Math.round(Math.abs(g.delta) * 100)}% as much as the future, and decay hurts it most.` });
  if (!lots && riskLot > 0) warnings.push({ kind: "size", text: `One lot loses about ₹${Math.round(option.loss).toLocaleString("en-IN")} at your stop, more than your risk budget of ₹${Math.round(budget).toLocaleString("en-IN")}.` });
  // P&L across futures prices, for the chart: by your target time and at expiry
  const lo = Math.min(sl, entry, target), hi = Math.max(sl, entry, target), pad = (hi - lo) * 0.35;
  const curve = Array.from({ length: 61 }, (_, i) => {
    const F = lo - pad + (hi - lo + 2 * pad) * i / 60;
    return { F, then: (price(F, tLeft, sigmaAfter) - entryPrem) * lot * lotsUsed, expiry: (price(F, 0) - entryPrem) * lot * lotsUsed };
  });
  return {
    long, side, isCall, sigma, sigmaAfter, T0, daysLeft, speedDays, tLeft, budget,
    entry, sl, target, entryPrem, slPrem, tgtPrem, riskLot, rewardLot,
    levels: { entry: roundTick(entryPrem, tick), sl: roundTick(slPrem, tick), target: roundTick(tgtPrem, tick), oneR: roundTick(oneRPrem, tick) },
    greeks: { delta: Math.abs(g.delta), thetaLot: g.theta * lot, vegaLot: g.vega * lot },
    option, future, strikes, breakeven, oneRFut, late, expectedMove, touch, warnings, curve, lotsUsed,
  };
};

/** Name of the option as a Kite symbol root + strike + side ("CRUDEOIL 8500 CE"), so a plan links to the Kite fill. */
export const optionName = (inst, strike, side, stockSymbol = "") => {
  const root = inst.custom ? String(stockSymbol || "").toUpperCase().replace(/[^A-Z0-9&-]/g, "") || "STOCK" : inst.id;
  return `${root} ${+strike} ${side}`;
};
