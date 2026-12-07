// Orders that were one trade: split by lot or size limits, entered one after another. Combined, they're one trade
// everywhere — the journal, stats, flags, the review — with the size-weighted average entry and exit, the total size,
// P&L and costs, and one stop, target, grade and review (kept on the first order, the "primary"). The orders stay as
// they are underneath (imports keep updating them), so splitting them again is just removing the group.
//
// Members carry { groupId, groupPrimary? }. combineGroups(trades) is the view of the list with each group as one trade.
import { chargesOf, closedDate, grossOf, isUsd, platformOf } from "./trades.js";
import { REVIEW_KEYS } from "./constants.js";

const isPlan = (t) => t.source === "plan"; // (plans.js; not imported, to keep flags → groups free of cycles)

const r2 = (n) => Math.round(n * 100) / 100;
const r5 = (n) => Math.round(n * 1e5) / 1e5;
const CHARGE_KEYS = ["brokerage", "stt", "exchange", "sebi", "gst", "stamp", "dp", "totalInr"];
const order = (a, b) => (a.date || "").localeCompare(b.date || "") || (a.entryTime || "").localeCompare(b.entryTime || "") || String(a.id).localeCompare(String(b.id));

/** Can these trades be one? Same account, instrument and direction, all closed (entries logged as a P&L only can't) */
export const canCombine = (list) => list.length >= 2 && list.every(t => t.status === "Closed" && !isPlan(t) && t.direction) &&
  new Set(list.map(t => `${platformOf(t)}|${t.stockName || t.market}|${t.direction}|${isUsd(t) ? "$" : "₹"}`)).size === 1;

const combine = (members) => {
  const parts = [...members].sort(order);
  const primary = parts.find(t => t.groupPrimary) || parts[0];
  const qty = parts.reduce((s, t) => s + (+t.qty || 0), 0);
  const wavg = (k) => parts.every(t => +t[k] > 0) && qty > 0 ? r5(parts.reduce((s, t) => s + +t[k] * (+t.qty || 0), 0) / qty) : "";
  const last = [...parts].sort((a, b) => closedDate(a).localeCompare(closedDate(b)) || (a.exitTime || "").localeCompare(b.exitTime || "")).pop();
  const usd = isUsd(primary);
  const out = {
    ...primary,
    parts, qty: String(r2(qty)), entry: String(wavg("entry")), exitPrice: String(wavg("exitPrice")),
    pnl: r2(parts.reduce((s, t) => s + grossOf(t), 0)),
    date: parts[0].date, entryTime: parts[0].entryTime, exitDate: last.exitDate, exitTime: last.exitTime,
    status: "Closed", entryLegs: undefined, exitLegs: undefined, exactCharges: undefined,
  };
  if (usd) { out.commission = r2(parts.reduce((s, t) => s + (+t.commission || 0), 0)); out.swap = r2(parts.reduce((s, t) => s + (+t.swap || 0), 0)); }
  else {
    const cs = parts.map(chargesOf).filter(Boolean);
    out.combinedCharges = { seg: cs[0]?.seg, ...Object.fromEntries(CHARGE_KEYS.map(k => [k, r2(cs.reduce((s, c) => s + (+c[k] || 0), 0))])), ...(cs.length && cs.every(c => c.exact) ? { exact: true } : {}), ...(cs.length && cs.every(c => c.flat) ? { flat: true } : {}) };
  }
  return out;
};

// The same group from the same orders gives the very same object, so rows and remembered numbers stay put
let cache = new Map();
/** The list with each group of two or more orders as one trade (id = the primary order's id) */
export const combineGroups = (trades) => {
  const groups = new Map();
  for (const t of trades) if (t.groupId && !isPlan(t)) { if (!groups.has(t.groupId)) groups.set(t.groupId, []); groups.get(t.groupId).push(t); }
  if (![...groups.values()].some(g => g.length > 1)) return trades;
  const next = new Map(), out = [], done = new Set();
  for (const t of trades) {
    const g = t.groupId && !isPlan(t) ? groups.get(t.groupId) : null;
    if (!g || g.length < 2) { out.push(t); continue; }
    if (done.has(t.groupId)) continue;
    done.add(t.groupId);
    const hit = cache.get(t.groupId);
    const c = hit && hit.members.length === g.length && hit.members.every((m, i) => m === g[i]) ? hit.c : combine(g);
    next.set(t.groupId, { members: g, c });
    out.push(c);
  }
  cache = next;
  return out;
};

// What the combined trade keeps from its orders: the first answer any of them already had
const REVIEW = [...new Set(["grade", "setupTag", "mistakeTag", "mood", "stopLoss", "target", "chart", "planId", "afterExit", ...REVIEW_KEYS])];
export const newGroupId = () => "g_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
/** Trades with these ids made one: the earliest keeps the review (any grade or stop already on another is kept too) */
export const groupTrades = (trades, ids) => {
  const set = new Set(ids), members = trades.filter(t => set.has(t.id)).sort(order);
  if (!canCombine(members)) return trades;
  const gid = newGroupId(), primaryId = members[0].id;
  const carry = {};
  for (const k of REVIEW) { const has = members.find(t => t[k] !== undefined && t[k] !== null && t[k] !== ""); if (has) carry[k] = has[k]; }
  // #84 3e: when the checklist was first saved, the earliest of them; one order's planned risk isn't the whole trade's
  const stamps = members.map(t => t.checklistAt).filter(v => typeof v === "string" && v).sort();
  if (stamps.length) carry.checklistAt = stamps[0];
  delete carry.plannedRisk;
  return trades.map(t => !set.has(t.id) ? t : t.id === primaryId ? { ...t, ...carry, plannedRisk: undefined, groupId: gid, groupPrimary: true } : { ...t, groupId: gid, groupPrimary: undefined });
};
/** The group's orders back to separate trades */
export const ungroup = (trades, groupId) => trades.map(t => {
  if (t.groupId !== groupId) return t;
  const rest = { ...t };
  delete rest.groupId; delete rest.groupPrimary;
  delete rest.plannedRisk; // set on the joined trade, it isn't one order's (#84 3e): each goes back to its stop or 1%
  return rest;
});

/**
 * Orders that look like one trade split by size limits: same account, instrument and direction, closed the same day,
 * entered within `mins` minutes of each other (or on the same day when the times aren't known). Kite and MT5 orders
 * that were open together are already one trade, so these are mostly manual and pasted ones.
 */
export const groupSuggestions = (trades, { mins = 15, dismissed = {} } = {}) => {
  const minutes = (x) => { const [h, m] = String(x || "").split(":").map(Number); return isFinite(h) && isFinite(m) && x !== "00:00" ? h * 60 + m : null; };
  const pool = trades.filter(t => t.status === "Closed" && t.direction && !isPlan(t) && !t.groupId && !t.parts && t.source !== "kite_import");
  const byKey = new Map();
  for (const t of pool) {
    const k = `${platformOf(t)}|${t.stockName || t.market}|${t.direction}|${t.date}|${closedDate(t)}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(t);
  }
  const out = [];
  for (const list of byKey.values()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort(order);
    let run = [sorted[0]];
    const flush = () => { if (run.length > 1) { const key = run.map(t => t.id).sort().join("+"); if (!dismissed[key]) out.push({ key, trades: run }); } };
    for (const t of sorted.slice(1)) {
      const a = minutes(run[run.length - 1].entryTime), b = minutes(t.entryTime);
      if (a == null || b == null || Math.abs(b - a) <= mins) run.push(t); else { flush(); run = [t]; }
    }
    flush();
  }
  return out.sort((a, b) => closedDate(b.trades[0]).localeCompare(closedDate(a.trades[0])));
};
