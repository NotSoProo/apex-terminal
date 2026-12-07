import { calcCharges } from "./charges.js";
import { CONTRACT_MULTIPLIERS, DEFAULT_SETTINGS, REVIEW_KEYS, USD_PLATFORMS } from "./constants.js";
import { USD_INR } from "./money.js";
import { cmp, isDay } from "./dates.js";

// A trade from a file is usable only with dates the app can place on a day: "YYYY-MM-DD" (and the server times an
// import writes, "YYYY-MM-DD HH:MM:SS"). One written another way (03/11/2026) is left out rather than guessed at.
const dayPart = (v) => v == null || v === "" || isDay(String(v).slice(0, 10));
export const tradeDatesOk = (t) => !!t && isDay(t.date) && dayPart(t.exitDate) && dayPart(t.srvOpen) && dayPart(t.srvClose);
export const readableTrades = (list) => { const ok = list.filter(tradeDatesOk); return { ok, bad: list.length - ok.length }; };

// Review work from trades that became part of one (a Kite position whose open part closed, a report that joins
// positions): the trade keeps its own, and takes from the others what it doesn't have yet. What you wrote down in
// words is kept from all of them. Only review work moves (the fields a review sets): never a plan link, a group,
// a skipped-review mark or anything an import computes. `skip`: review fields to leave out as well.
const blank = (v) => v == null || v === "" || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length);
const REVIEW_WORK = [...new Set(["grade", "setupTag", "mistakeTag", "mood", "stopLoss", "target", "chart", "afterExit", "flagAnswers", "dismissedFlags", ...REVIEW_KEYS])];
const JOIN_TEXT = ["whatLearned", "whyEntered", "whatWentWrong", "dailyNote", "ltfNote"];
export const fillReview = (into, others, skip = []) => {
  if (!others.length) return into;
  const out = { ...into }, no = new Set(skip);
  delete out.plannedRisk; // one position's planned risk isn't the joined trade's (#84 3e): back to its stop or 1%
  for (const o of others) for (const k of REVIEW_WORK) {
    const v = o?.[k];
    if (no.has(k) || blank(v)) continue;
    if (k === "checklistAt") { if (blank(out[k]) || String(v) < String(out[k])) out[k] = v; continue; } // the earliest (#84 3e)
    if (k === "plannedRisk") continue; // one order's planned risk isn't the joined trade's: it goes back to its stop or 1%
    if (blank(out[k])) out[k] = v;
    else if (JOIN_TEXT.includes(k) && typeof v === "string" && typeof out[k] === "string" && !out[k].includes(v)) out[k] = `${out[k]}\n\n${v}`;
  }
  return out;
};

// A trade is in $ when its account is: prop firms (and the old Exness account). Trades on accounts you add later
// carry their currency (cur: "$") since the account list lives in settings.
export const isUsd = (t) => t.cur === "$" || (!t.cur && USD_PLATFORMS.includes(t.platform));
export const platformOf = (t) => !t.platform || t.platform === "AB" ? "Kite" : t.platform; // legacy "AB" → Kite
// $ accounts that hold your own money (Exness, in the Personal world) rather than a prop firm's. The account list
// lives in settings, so the app hands their ids in (accounts.js ownUsdIds), the way it does the fees.
let ownUsd = new Set();
export const setOwnUsdAccounts = (ids) => { ownUsd = new Set(ids || []); };
export const isOwnUsdTrade = (t) => isUsd(t) && ownUsd.has(platformOf(t));
export const fxOf = (t) => isUsd(t) ? USD_INR : 1;
export const curOf = (t) => isUsd(t) ? "$" : "₹";

// Trades are never changed in place (every edit makes a new object), so per-trade results can be remembered for
// as long as the object lives. The dashboard asks for each trade's net P&L dozens of times per render; with years of
// history that was most of the time spent drawing it.
let memo = new WeakMap();
export const remember = (t, key, fn) => {
  if (!t || typeof t !== "object") return fn();
  let m = memo.get(t);
  if (!m) memo.set(t, m = {});
  return key in m ? m[key] : (m[key] = fn());
};
// Broker accounts that charge a flat commission per lot instead of Zerodha's rate card (Offline): { [account]: { perLot,
// per: "trade" | "side" } }, set from your accounts whenever they change. A change forgets every remembered result.
let fees = {};
export const setAccountFees = (next) => {
  const n = next && typeof next === "object" ? next : {};
  if (JSON.stringify(n) === JSON.stringify(fees)) return false;
  fees = n; memo = new WeakMap();
  return true;
};
export const feeOf = (t) => fees[platformOf(t)] || null;
// Accounts you own only part of (Offline: half is a friend's): { [account]: your share, 0–1 }, set from your accounts
// whenever they change. Every trade there is stored as the account traded it; its money counts at your share: P&L,
// charges, net, R and the money at its stop. Sizing and discipline stay on the whole position (riskOf, riskPctOf): you
// size it whole, so "risk per trade" and the over-risk checks judge the whole position.
let shares = {};
export const setAccountShares = (next) => {
  const n = next && typeof next === "object" ? next : {};
  if (JSON.stringify(n) === JSON.stringify(shares)) return false;
  shares = n; memo = new WeakMap();
  return true;
};
/** Your share of a trade's account, 0–1 (1 for an account that's all yours) */
export const shareOf = (t) => { const s = shares[platformOf(t)]; return s > 0 && s < 1 ? s : 1; };
// A combined trade's P&L and charges are added up from its orders, each already at your share
const moneyShare = (t) => t?.parts ? 1 : shareOf(t);
const scaleCharges = (c, k) => !c || k === 1 ? c : Object.fromEntries(Object.entries(c).map(([key, v]) => [key, typeof v === "number" ? v * k : v]));
// The flat commission: per lot traded, once for the round trip ("trade") or on each side ("side"; an open trade has
// paid one). Nothing else: no STT, exchange charges, GST or stamp duty.
/** ₹ (or $) per point per unit of quantity: the trade's own multiplier, else its market's contract size, else 1. The one
 *  rule for P&L, risk, charges and lots, so a trade's charges are never worked out on a size its P&L isn't. */
export const multOf = (t) => +t?.multiplier || CONTRACT_MULTIPLIERS[t?.market] || 1;
// Lots: trades added here keep lots with the contract's ₹ per point as the multiplier; older ones may keep units with a
// multiplier of 1. Quantity × multiplier over the contract's size gives lots either way (else the quantity as entered).
export const lotsOf = (t) => {
  const qty = Math.abs(+t.qty || 0), mult = multOf(t), contract = CONTRACT_MULTIPLIERS[t.market];
  return contract > 0 ? Math.round(qty * mult / contract * 100) / 100 : qty;
};
const flatCharges = (t, f) => {
  const lots = lotsOf(t), closed = t.status ? t.status !== "Open" : !!(+t.exitPrice);
  const total = f.perLot * lots * (f.per === "side" ? (closed ? 2 : 1) : 1);
  return { seg: "FLAT", brokerage: total, stt: 0, exchange: 0, sebi: 0, gst: 0, stamp: 0, dp: 0, totalInr: total, flat: true };
};
export const chargesOf = (t) => remember(t, "c", () => isUsd(t) ? null : t.combinedCharges ? t.combinedCharges : scaleCharges(feeOf(t) ? flatCharges(t, feeOf(t)) : calcCharges(t), moneyShare(t))); // itemised Indian charges (null for USD), your share
export const chargesInr = (t) => remember(t, "ch", () => chargesOf(t)?.totalInr || 0);
// In the trade's own currency: ₹ for broker accounts, $ for prop accounts (whose P&L is the firm's, never converted)
export const grossOf = (t) => remember(t, "go", () => (+calcMetrics(t).pnl || 0) * moneyShare(t));
/** The trade as the account traded it, before your share (the same as grossOf/netOf on an account that's all yours) */
export const accountNetOf = (t) => {
  if (Array.isArray(t?.parts)) return t.parts.reduce((s, p) => s + accountNetOf(p), 0); // combined: each order at its account's whole
  const k = moneyShare(t); return k === 1 ? netOf(t) : netOf(t) / k;
};
// What a $ trade cost on top of its price move: the broker's commission and the overnight swap (MT5 reports both;
// commission comes as a negative number, swap either way)
export const usdCostsOf = (t) => -((+t.commission || 0) + (+t.swap || 0)) * moneyShare(t);
/** Costs in the trade's own currency: Indian charges & taxes, or commission and swap */
export const costsOf = (t) => isUsd(t) ? usdCostsOf(t) : chargesInr(t);
export const netOf = (t) => remember(t, "no", () => grossOf(t) - costsOf(t));
// Converted to ₹ at the fixed rate: only where a sign or a ratio is needed across accounts (behaviour flags)
export const netInr = (t) => netOf(t) * fxOf(t);
export const personalCapital = (s) => +s.totalCapital || +s.inrCapital || 0; // starting capital, before the ledger
// Money at risk at the stop, in the trade's own currency. A stop on the wrong side of the entry (above a long's,
// below a short's) risks nothing, so there's no risk to show.
// A forex cross (EURGBP, GBPJPY): its $ per point needs a rate the app doesn't have, so it's typed or taken from the P&L
const FX = "EUR|GBP|AUD|NZD|CAD|CHF|JPY";
const isCrossSym = (s) => new RegExp(`^(${FX})(${FX})`).test(String(s || "").toUpperCase());
export const riskOf = (t) => {
  const entry = +t.entry, sl = +t.stopLoss, qty = +t.qty;
  const mult = multOf(t);
  if (!entry || !sl || !qty) return null;
  if (isUsd(t) && isCrossSym(t.stockName || t.market) && !(+t.multiplier > 1)) return null; // its $ per point isn't known: unknown, not $0.002
  if ((t.direction === "Long" && sl >= entry) || (t.direction === "Short" && sl <= entry)) return null;
  return Math.abs(entry - sl) * qty * mult;
};
/** The stop that risks pct% of the capital behind the trade (cap, in the trade's currency): the other way round from
 *  riskPctOf. A prop pair keeps its 5 decimals. null when the size or the capital isn't known, or the stop would be ≤ 0. */
export const stopForRisk = (t, pct, cap) => {
  const entry = +t.entry, qty = +t.qty, mult = multOf(t);
  if (!(entry > 0) || !(qty > 0) || !(cap > 0) || !(pct > 0)) return null;
  const dist = pct / 100 * cap / (qty * mult), stop = t.direction === "Short" ? entry + dist : entry - dist;
  // a price the market can show: ₹ to 2 decimals; $ to the fewest (2 to 5) that keep the risk within 0.5% of the aim
  // (USDJPY 157.855, EURUSD 1.098, gold 2490.5)
  let dp = 2;
  if (isUsd(t)) while (dp < 5 && Math.abs(Math.round(stop * 10 ** dp) / 10 ** dp - stop) > dist * 0.005) dp++;
  const f = 10 ** dp, out = Math.round(stop * f) / f;
  return out > 0 && out !== entry ? out : null;
};
// The one-tap stops: % of the capital risked. A list saved while they still meant "% from entry" (no stopPresetsRisk)
// and left at that default (0.25, 0.5, 1) reads as today's default; one saved since is yours, whatever it is.
export const presetsOf = (settings) => {
  const p = settings?.stopPresets;
  return p?.length && (settings.stopPresetsRisk || p.join(",") !== "0.25,0.5,1") ? p : DEFAULT_SETTINGS.stopPresets;
};

/** A losing trade that went out at the price it was stopped at: its exit as the stop (null for a winner or an open
 *  trade). Closed in parts (or combined from several orders), the worst fill, not the average: the stop is where
 *  the last of it would have gone out. */
export const exitAsStop = (t) => {
  const entry = +t.entry, short = t.direction === "Short";
  // every fill: its exit legs, or a combined trade's parts' (each its legs, else its exit)
  const legsOf = (x) => { const l = (Array.isArray(x?.exitLegs) ? x.exitLegs : []).map(g => +g?.price).filter(v => v > 0); return l.length ? l : [+x?.exitPrice].filter(v => v > 0); };
  const fills = Array.isArray(t.parts) && t.parts.length ? t.parts.flatMap(legsOf) : legsOf(t);
  const exit = fills.length > 1 ? (short ? Math.max(...fills) : Math.min(...fills)) : +t.exitPrice;
  if (!(entry > 0) || !(exit > 0)) return null;
  return (short ? exit > entry : exit < entry) ? exit : null;
};
/** Your money at the stop: the whole position's, at your share of the account */
export const yourRiskOf = (t) => { const r = riskOf(t); return r == null ? null : r * shareOf(t); };
// ── The stop where it stands now ──
// stopLoss is the first stop: R, the review and the grade are measured from it. A stop moved since (trailed, or to
// breakeven) is stopNow, and what's at risk now — the phone strip, exposure, the prop room — goes by it.
export const stopNowOf = (t) => (+t?.stopNow > 0 ? t.stopNow : t?.stopLoss);
/** What the trade would lose at its stop now: null at breakeven or better, or with no stop */
export const riskNowOf = (t) => riskOf({ ...t, stopLoss: stopNowOf(t) });
export const yourRiskNowOf = (t) => { const r = riskNowOf(t); return r == null ? null : r * shareOf(t); };
/** Risk as % of the capital behind the trade. capOf(t) gives that capital in the trade's currency (capital.js). */
export const riskPctOf = (t, capOf) => { const r = riskOf(t); const cap = capOf ? capOf(t) : 0; return r != null && cap > 0 ? r / cap * 100 : null; };
// The move against the trade's own stop (reward : risk). Not your R: that's 1% of capital, below.
export const rMultipleOf = (t) => {
  const sd = Math.abs(+t.entry - +(t.stopLoss || 0));
  if (!(+t.stopLoss > 0) || !(sd > 0) || !t.exitPrice) return null;
  return (t.direction === "Short" ? +t.entry - +t.exitPrice : +t.exitPrice - +t.entry) / sd;
};
// R, your unit: 1% of the capital behind a trade (capital.js rUnits: its account's capital at the start of the day it was
// entered, or a prop account's size), handed in by the app the way the fees are. Risking 2.5% of capital is risking 2.5R.
// The ₹ / R / Hide switch shows amounts in this unit.
let unitOf = () => 0;
export const setRUnit = (fn) => { unitOf = typeof fn === "function" ? fn : () => 0; };
export const rUnitOf = (t) => { const u = unitOf(t); return u > 0 ? u : null; };
// ── A trade's R (#84 3e) ──
// Kite, Offline and Exness: 1% of the capital behind the trade (rUnitOf), as before. Prop: the risk planned at entry,
// from the entry to the first stop (stopLoss; a stop moved later is stopNow and never changes it) times the size. A
// prop trade with no stop, or one whose $ per point isn't known, counts 1% of the account size; you can set its
// planned risk yourself (plannedRisk, in $), which then wins.
export const isPropTrade = (t) => isUsd(t) && !isOwnUsdTrade(t);
/** A prop trade's planned risk in $: { amount, from: "set" | "stop" | "default" }; null off prop or with no account size */
export const plannedRiskOf = (t) => {
  if (!t || !isPropTrade(t)) return null;
  if (+t.plannedRisk > 0) return { amount: +t.plannedRisk, from: "set" };
  // a stop the MT5 report only had on the position (added or trailed after the fill, mt5.js) isn't the planned risk
  // while it's still the one imported; one you set or changed is yours
  const unsure = t.imp?.slFrom === "position" && String(t.stopLoss ?? "") === String(t.imp.sl ?? "");
  const r = unsure ? null : riskOf(t);
  if (r != null && r > 0) return { amount: r, from: "stop" };
  const u = rUnitOf(t);
  return u ? { amount: u, from: unsure ? "unsure" : "default" } : null;
};
/** What 1R is for this trade, in its own money: the planned risk on prop, 1% of capital elsewhere */
export const tradeRUnitOf = (t) => isPropTrade(t) ? plannedRiskOf(t)?.amount || null : rUnitOf(t);
/** What a trade made, in R: its net P&L over its 1R (tradeRUnitOf) */
export const rOf = (t) => { const u = tradeRUnitOf(t); return u ? netOf(t) / u : null; };
/** What it risked, in R: the money at its stop over the same 1% (null without a stop) */
export const riskedROf = (t) => { const r = yourRiskOf(t), u = rUnitOf(t); return r != null && u ? r / u : null; };
/** "+6R" · "−1.25R" · "+12.3R": two decimals under 10R (one above), trailing zeros dropped */
export const fmtR = (r, signed = true) => r == null || !isFinite(r) ? "—" : `${r < 0 ? "−" : signed && r > 0 ? "+" : ""}${+Math.abs(r).toFixed(Math.abs(r) >= 10 ? 1 : 2)}R`;
// Early exits show what the trade actually made in your R ("Cut before stop (−1.25R)"), worked out when shown, so it
// follows the capital of the trade's day. Older saved texts ("… (0.5R of 1R)", "… (out at 50% of the stop)") read the same.
const R_FLAGS = new Set(["Cut before stop", "Closed early"]);
export const flagText = (t, f) => {
  const l = flagLabel(f);
  if (!R_FLAGS.has(l)) return f;
  const r = rOf(t);
  return r == null ? l : `${l} (${fmtR(r)})`;
};
export const nameOf = (t) => t.stockName || t.market || "Trade";
// A chart link on a trade: https only. TradingView snapshot pages (tradingview.com/x/ID) also give the picture itself.
export const chartOf = (url) => {
  const u = String(url || "").trim();
  if (!/^https:\/\/[^\s"'<>]+$/i.test(u)) return null;
  const tv = /^https:\/\/(?:www\.|in\.)?tradingview\.com\/x\/([A-Za-z0-9]{6,12})\/?$/i.exec(u);
  return { href: u, img: tv ? `https://s3.tradingview.com/snapshots/${tv[1][0].toLowerCase()}/${tv[1]}.png` : null };
};
export const closedDate = (t) => t.exitDate || t.date || "";
export const isClosed = (t) => t.status === "Closed" && !t.isPaper;
export const isOpen = (t) => t.status === "Open" && !t.isPaper;
/** Open positions without a stop: their risk isn't zero, it's unknown (LG1) */
export const noStopOf = (open) => open.filter(t => !(+t.stopLoss > 0));

// Scaling discipline flags from a trade's own entry/exit ladders
export const scalingFlagsOf = (t) => {
  const flags = [];
  if (t.parts) return flags; // orders combined into one trade were split by size limits, not scaled in
  const eLegs = t.entryLegs || [];
  const xLegs = t.exitLegs || [];
  const isLong = (t.direction || "Long") === "Long";
  if (eLegs.length > 1) {
    for (let i = 1; i < eLegs.length; i++) {
      const better = isLong ? eLegs[i].price > eLegs[i - 1].price : eLegs[i].price < eLegs[i - 1].price;
      if (!better) { flags.push("Added in loss"); break; }
    }
    for (let i = 1; i < eLegs.length; i++) {
      if (eLegs[i].qty >= eLegs[i - 1].qty) { flags.push("Size not decreasing"); break; }
    }
    if (!t.pyramidTrailed) flags.push("Stop not trailed after add");
  }
  // Scale-out: flag only if the WHOLE runner was closed in one go below the first partial R
  if (xLegs.length === 1 && t.stopLoss && +t.stopLoss > 0 && t.exitPrice && t.entry) {
    const stopDist = Math.abs(+t.entry - +t.stopLoss);
    if (stopDist > 0) {
      const achievedR = isLong ? (+t.exitPrice - +t.entry) / stopDist : (+t.entry - +t.exitPrice) / stopDist;
      const minR = +t.firstPartialR || 1;
      if (achievedR > 0 && achievedR < minR) flags.push(`Whole runner closed < ${minR}R`);
    }
  }
  return flags;
};
export const activeFlagsOf = (t) => remember(t, "f", () => activeFlagsUncached(t));
/** When on its close day a trade closed: its last exit order's time (Kite fills carry it), else the exit time typed,
 *  else its entry time ("00:00" is "not known") */
export const closedAt = (t) => {
  const legs = Array.isArray(t.exitLegs) ? t.exitLegs : [];
  const ok = (x) => x && x !== "00:00" ? x : "";
  return ok(legs.length ? legs[legs.length - 1]?.time : "") || ok(t.exitTime) || ok(t.entryTime);
};
/** Closed trades, newest first: by close date, then the time each closed. The one order every streak and run reads (DB3) */
export const newestFirst = (closed) => [...closed].sort((a, b) => cmp(closedDate(b), closedDate(a)) || cmp(closedAt(b), closedAt(a)));
/** Clean trades in a row, from the newest back: no active behaviour flag */
export const cleanStreakOf = (closed) => { let n = 0; for (const t of newestFirst(closed)) { if (activeFlagsOf(t).length) break; n++; } return n; };
/** Your last result and how many in a row went the same way: { win, n }, or null with no closed trades */
export const resultRunOf = (closed) => {
  const recent = newestFirst(closed);
  if (!recent.length) return null;
  const win = netOf(recent[0]) > 0;
  let n = 0;
  for (const t of recent) { if ((netOf(t) > 0) !== win) break; n++; }
  return { win, n };
};
// A flag you answered "No, I had a reason" (or dismissed before flags were questions) no longer counts
const activeFlagsUncached = (t) => {
  const dis = new Set((t.dismissedFlags || []).map(flagLabel)), ans = t.flagAnswers || {};
  const keep = (f) => !dis.has(flagLabel(f)) && ans[flagLabel(f)]?.a !== "no"; // by name: "Overtrading (5 trades)" is still the one you dismissed
  let base = (t.behaviourFlags || []).filter(keep);
  if (t.reentryVerdict === "genuine") base = base.filter(f => !f.startsWith("Tilt re-entry"));
  return [...base, ...scalingFlagsOf(t).filter(keep)];
};
/** Every flag on a trade, answered or not: the review asks about each */
export const allFlagsOf = (t) => [...(t.behaviourFlags || []), ...scalingFlagsOf(t)];
export const flagLabel = (f) => f.split(" (")[0].trim();

export const calcMetrics = (t) => {
  const entry = +t.entry, sl = +t.stopLoss, target = +t.target, qty = +t.qty;
  const mult = multOf(t);
  const isLong = t.direction === "Long";
  let pnl = t.pnl;
  // Trust stored P&L (Kite is authoritative). Recompute only when none exists.
  if ((pnl === undefined || pnl === null || pnl === "") && t.status === "Closed" && t.exitPrice && entry) {
    pnl = (isLong ? +t.exitPrice - entry : entry - +t.exitPrice) * qty * mult;
  }
  if (!entry || !sl || !qty || Math.abs(entry - sl) < 0.0001) return { rr: 0, riskAmt: 0, posVal: entry * qty * mult, pnl, mult, stopDist: 0, slAtBE: false };
  const stopDist = Math.abs(entry - sl);
  const targetDist = target ? Math.abs(target - entry) : 0;
  const rr = stopDist > 0 ? Math.round(targetDist / stopDist * 100) / 100 : 0;
  const slAtBE = t.currentSL ? (isLong ? +t.currentSL >= entry - 0.01 : +t.currentSL <= entry + 0.01) : false;
  const isOptionBuyer = !!t.isOption && !t.isWriter;
  const isSpread = !!(t.optionStrategy && t.optionStrategy !== "naked");
  const riskAmt = slAtBE ? 0 : isOptionBuyer
    ? (+t.optionRiskAmt > 0 ? +t.optionRiskAmt : isSpread ? stopDist * 0.30 * qty * mult : entry * qty * mult)
    : stopDist * qty * mult;
  return { rr, riskAmt, posVal: entry * qty * mult, pnl, stopDist, mult, slAtBE };
};
