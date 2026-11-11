// Trade plans: written before the entry, so the journal can compare what you meant to do with what you did.
//
// A plan is a record in the trade list ({ source: "plan" }), so it's saved, synced and backed up with your trades.
//   status  "Planned" (waiting for the entry) → "Filled" (a trade points at it: trade.planId) or "Cancelled"
//   history every save of the plan's numbers, with its time: [{ at, entry, stopLoss, target, qty, confidence }]
// Nothing is ever frozen; every change is kept with its time, so "planned before the entry" stays checkable.
//
// Kite trades link to their plan by themselves when the fill comes in (same instrument and direction, entered after
// the plan was made, and only when that's unambiguous). Other accounts link when you log the entry from the plan.
import { underlyingOf } from "./kite.js";
import { cmp, fmtDay, istYmd } from "./dates.js";
import { isClosed, platformOf } from "./trades.js";

// Changes to a planned trade's stop and target are kept with their time (quick edits within a minute count as one)
export const logEdit = (edits, f, v, now = Date.now()) => {
  const list = Array.isArray(edits) ? edits : [];
  const last = list[list.length - 1];
  if (last && last.f === f && now - last.at < 60e3) return [...list.slice(0, -1), { at: last.at, f, v }];
  return [...list, { at: now, f, v }];
};
/** A trade's stop set to v: on a planned trade, logged with its time */
export const withStop = (t, v) => ({ ...t, stopLoss: v, ...(t.planId ? { edits: logEdit(t.edits, "stopLoss", v) } : {}) });
export const PLAN_FIELDS = ["entry", "stopLoss", "target", "qty", "confidence"];
export const CANCEL_REASONS = ["Hesitated", "Price ran away", "Setup changed", "Other"];
export const isPlan = (t) => t?.source === "plan";
export const openPlans = (trades) => trades.filter(t => isPlan(t) && t.status === "Planned");
const pick = (o) => Object.fromEntries(PLAN_FIELDS.map(k => [k, o[k] ?? ""]));
const same = (a, b) => PLAN_FIELDS.every(k => String(a[k] ?? "") === String(b[k] ?? ""));
const conf = (v) => { const n = Math.round(+v); return n >= 1 && n <= 5 ? n : ""; };
const omit = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

// IST wall-clock stamp "YYYY-MM-DDTHH:MM", comparable with trade dates and entry times as strings. A time that isn't
// one (a damaged or hand-edited record) gives "" rather than throwing: one bad plan must never take the app down.
export const istStamp = (ms) => {
  const n = typeof ms === "number" ? ms : typeof ms === "string" && ms ? Date.parse(ms) : NaN;
  return Number.isFinite(n) ? new Date(n + 5.5 * 3600e3).toISOString().slice(0, 16) : "";
};
// "13 Oct, 10:42" in Indian time
export const fmtStamp = (ms) => { const s = istStamp(ms); return s ? `${fmtDay(s.slice(0, 10))}, ${s.slice(11, 16)}` : "—"; };
const entryStamp = (t) => `${t.date || ""}T${t.entryTime && t.entryTime !== "00:00" ? t.entryTime.slice(0, 5) : "00:00"}`;
const hasTime = (t) => !!t.entryTime && t.entryTime !== "00:00";

/** A new plan from the calculator: { platform, cur, stockName, market, multiplier, direction, isOption, entry, stopLoss, target, qty, confidence } */
export const newPlan = (f, now = Date.now()) => {
  const p = {
    id: "p_" + now.toString(36) + Math.random().toString(36).slice(2, 6), source: "plan", status: "Planned",
    platform: f.platform || "Kite", ...(f.cur === "$" ? { cur: "$" } : {}),
    stockName: String(f.stockName || f.market || "").trim(), market: f.market || f.stockName || "", multiplier: +f.multiplier || 1,
    direction: f.direction === "Short" ? "Short" : "Long", isOption: !!f.isOption,
    entry: String(f.entry ?? ""), stopLoss: String(f.stopLoss ?? ""), target: String(f.target ?? ""), qty: String(f.qty ?? ""),
    confidence: conf(f.confidence), date: istYmd(now), plannedAt: now,
    // An option bought for a futures setup also keeps the futures levels it was planned on, and its delta (#54)
    ...(f.under && typeof f.under === "object" ? { under: f.under } : {}),
    ...(f.isOption && +f.delta > 0 ? { delta: +f.delta } : {}),
  };
  return { ...p, history: [{ at: now, ...pick(p) }] };
};
/** Change a plan's numbers. Every real change adds a timestamped entry to its history; no change, no new object. */
export const editPlan = (p, patch, now = Date.now()) => {
  const next = { ...p, ...patch, ...("confidence" in patch ? { confidence: conf(patch.confidence) } : {}) };
  if (same(next, p)) return p;
  return { ...next, history: [...(p.history || [{ at: p.plannedAt, ...pick(p) }]), { at: now, ...pick(next) }] };
};
export const cancelPlan = (p, reason = "", now = Date.now()) => ({ ...p, status: "Cancelled", cancelledAt: now, cancelReason: reason });
export const reopenPlan = (p) => ({ ...omit(p, ["cancelledAt", "cancelReason", "tradeId", "filledAt"]), status: "Planned" });

// ── matching a Kite position to a plan ──
// What the calculator calls a market, as the root of Kite's symbol (GOLDM26DECFUT → GOLDM)
const KITE_ROOT = {
  "MCX Gold": "GOLD", "MCX Gold Mini": "GOLDM", "MCX Silver": "SILVER", "MCX Silver Mini": "SILVERM", "MCX Crude Oil": "CRUDEOIL",
  "MCX Natural Gas": "NATURALGAS", "MCX Copper": "COPPER", "MCX Aluminium": "ALUMINIUM", "Nifty 50": "NIFTY", "BankNifty": "BANKNIFTY",
  "Nifty": "NIFTY", "BankNifty Options": "BANKNIFTY", "Nifty Options": "NIFTY", "MCX Gold Options": "GOLD", "MCX Silver Options": "SILVER", "MCX Crude Options": "CRUDEOIL",
};
const norm = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9&]/g, "");
const rootOf = (name) => KITE_ROOT[String(name || "").trim()] || norm(name);
/** { root, strike?, side? } for a plan. Option plans are named like "Nifty 24000 CE". */
export const planKey = (p) => {
  const o = /^(.*?)\s+(\d+(?:\.\d+)?)\s*(CE|PE)$/i.exec(String(p.stockName || "").trim());
  if (o) return { root: rootOf(o[1]), strike: +o[2], side: o[3].toUpperCase() };
  const generic = ["Stocks", "Stock Futures", "Custom", ""].includes(p.market || "");
  return { root: generic ? norm(p.stockName) : rootOf(p.market) || norm(p.stockName) };
};
/** { root, strike?, side? } for a Kite symbol: NIFTY26OCT24000CE, NIFTY2660923900CE (weekly), DIXON26OCTFUT */
export const symbolKey = (sym) => {
  const s = String(sym || "").toUpperCase();
  const m = /^[A-Z&]+\d{2}(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d+(?:\.\d+)?)(CE|PE)$/.exec(s)
    || /^[A-Z&]+\d{2}[1-9OND]\d{2}(\d+(?:\.\d+)?)(CE|PE)$/.exec(s);
  return m ? { root: underlyingOf(s), strike: +m[1], side: m[2] } : { root: underlyingOf(s) };
};
export const planMatches = (p, t) => {
  if (platformOf(p) !== platformOf(t) || p.direction !== t.direction) return false;
  const a = planKey(p), b = symbolKey(t.stockName || t.market);
  if (!a.root || a.root !== norm(b.root)) return false;
  if (a.side || b.side) return a.side === b.side && (!a.strike || a.strike === b.strike);
  return true;
};

/** Plans a trade could be linked to by hand: same account and direction, same instrument. */
export const planFits = (p, t) => planMatches(p, t) || (platformOf(p) === platformOf(t) && p.direction === t.direction && !!planKey(p).root && planKey(p).root === planKey(t).root);

/**
 * Links Kite positions to open plans, by themselves. The result depends only on the data (no clock), so two devices
 * doing it reach the same records. Returns the same list when there's nothing to link.
 * A position the person unlinked (noPlan) is left alone, and so is any plan or position with more than one candidate.
 */
// Imported trades link themselves: Kite positions to Kite plans, MT5 trades to plans on their prop account
const AUTO = new Set(["kite_import", "mt5_import"]);
export const autoLinkPlans = (trades) => {
  trades = tidyLinks(trades);
  const plans = trades.filter(p => isPlan(p) && p.status === "Planned" && (platformOf(p) === "Kite" || p.cur === "$"));
  if (!plans.length) return trades;
  const free = trades.filter(t => AUTO.has(t.source) && !t.planId && !t.noPlan && !t.isPaper);
  const pairs = new Map(), claims = new Map();
  for (const p of plans) {
    const stamp = istStamp(p.plannedAt || 0);
    const c = free.filter(t => planMatches(p, t) && (hasTime(t) ? entryStamp(t) >= stamp : t.date > stamp.slice(0, 10)))
      .sort((a, b) => cmp(entryStamp(a), entryStamp(b)) || cmp(a.id, b.id));
    if (!c.length) continue;
    // A position partly closed is two records sharing the entry: the closed part carries the plan
    const firstStamp = entryStamp(c[0]);
    const atFirst = c.filter(t => entryStamp(t) === firstStamp);
    const pickT = atFirst.find(isClosed) || atFirst[0];
    pairs.set(p.id, pickT.id);
    claims.set(pickT.id, (claims.get(pickT.id) || 0) + 1);
  }
  let out = trades;
  for (const [pid, tid] of pairs) if (claims.get(tid) === 1) out = linkPlan(out, pid, tid);
  return out;
};

// Kite positions are rebuilt from fills, and a rebuilt position inherits its review work, plan link included. When a
// position splits (part closed, part still open) or flips direction, more than one record can end up pointing at the
// same plan: the link stays on one trade only (closed before open, then the earliest entry), and never on a trade going
// the other way. Returns the same list when nothing needs tidying.
const tidyLinks = (trades) => {
  const linked = trades.filter(t => t.planId && !isPlan(t));
  if (!linked.length) return trades;
  const byId = new Map(trades.filter(isPlan).map(p => [p.id, p]));
  const keep = new Map();
  for (const t of linked) {
    const p = byId.get(t.planId);
    if (!p || p.direction !== t.direction) continue;
    const cur = keep.get(t.planId);
    const better = !cur || (isClosed(t) && !isClosed(cur)) || (isClosed(t) === isClosed(cur) && (cmp(entryStamp(t), entryStamp(cur)) || cmp(t.id, cur.id)) < 0);
    if (better) keep.set(t.planId, t);
  }
  const drop = linked.filter(t => keep.get(t.planId) !== t);
  if (!drop.length) return trades;
  const ids = new Set(drop.map(t => t.id));
  return trades.map(t => ids.has(t.id) ? omit(t, ["planId"]) : t);
};

/** Point a trade at a plan: the plan is marked filled, and the trade picks up the plan's stop and target if it has none,
 *  and an option the delta it was planned at (its leverage on the idea, #54). */
export const linkPlan = (trades, planId, tradeId) => {
  const p = trades.find(x => x.id === planId), t = trades.find(x => x.id === tradeId);
  if (!p || !t) return trades;
  return trades.map(x => {
    if (x.id === planId) return { ...x, status: "Filled", tradeId, filledAt: entryStamp(t) };
    if (x.id === tradeId) return { ...omit(x, ["noPlan"]), planId, stopLoss: +x.stopLoss > 0 ? x.stopLoss : p.stopLoss || "", target: +x.target > 0 ? x.target : p.target || "",
      ...(+p.delta > 0 && !(+x.delta > 0) ? { delta: p.delta } : {}) };
    if (x.planId === planId) return omit(x, ["planId"]); // one trade per plan
    return x;
  });
};
/** Undo a link: the plan goes back to waiting, and the trade is never linked automatically again. */
export const unlinkPlan = (trades, tradeId) => {
  const t = trades.find(x => x.id === tradeId);
  if (!t?.planId) return trades;
  return trades.map(x => {
    if (x.id === tradeId) return { ...omit(x, ["planId"]), noPlan: true };
    if (x.id === t.planId && x.status === "Filled") return reopenPlan(x);
    return x;
  });
};

// ── plan vs what happened ──
/** Plan numbers as they stood when the trade was entered (later edits are listed separately). */
export const planAtEntry = (p, t) => {
  const hist = p.history?.length ? p.history : [{ at: p.plannedAt, ...pick(p) }];
  const stamp = entryStamp(t);
  const before = hist.filter(h => istStamp(h.at) <= stamp);
  return { ...(before.length ? before[before.length - 1] : hist[0]) };
};
/** true: planned before the entry · false: written after it · null: the entry time isn't known (same day). */
export const plannedBefore = (p, t) => {
  const stamp = istStamp(p.plannedAt || 0);
  if (!hasTime(t)) return stamp.slice(0, 10) < (t.date || "") ? true : stamp.slice(0, 10) > (t.date || "") ? false : null;
  return stamp <= entryStamp(t);
};
/**
 * Compare a trade with its plan. Money in the trade's own currency. Sizes are compared in units (lots × lot size),
 * since Kite reports units and the calculator plans in lots.
 */
export const planVsActual = (p, t) => {
  const plan = planAtEntry(p, t);
  const long = t.direction !== "Short";
  const units = (q, m) => (+q || 0) * (+m || 1);
  const pUnits = units(plan.qty, p.multiplier), aUnits = units(t.qty, t.multiplier);
  const pe = +plan.entry || 0, ae = +t.entry || 0, psl = +plan.stopLoss || 0, asl = +t.stopLoss || 0, ptg = +plan.target || 0, ax = +t.exitPrice || 0;
  const slip = pe && ae ? (long ? ae - pe : pe - ae) : null; // + = paid more than planned
  const slMove = psl && asl && Math.abs(psl - asl) > 1e-9 ? ((long ? asl < psl : asl > psl) ? "wider" : "tighter") : null;
  const riskPlanned = pe && psl ? Math.abs(pe - psl) * pUnits : null;
  const riskTaken = ae && psl ? Math.abs(ae - psl) * aUnits : null; // the plan's stop, from where you really got in
  // How the trade ended against the plan: "target" / "beyond" it, "stop", "past stop", or "early" (between the two)
  let exit = null;
  if (t.status === "Closed" && ax) {
    const toTarget = ptg ? (long ? ax - ptg : ptg - ax) : null;
    const tol = ptg && pe ? Math.abs(ptg - pe) * 0.02 : 0;
    const pastStop = psl ? (long ? ax < psl : ax > psl) : false;
    const nearStop = psl && pe ? Math.abs(ax - psl) <= Math.abs(pe - psl) * 0.05 : false;
    if (toTarget != null && toTarget >= -tol) exit = toTarget > tol ? "beyond" : "target";
    else if (nearStop) exit = "stop";
    else if (pastStop) exit = "past stop";
    else if (ptg || psl) exit = "early";
  }
  const inProfit = ax && ae ? (long ? ax > ae : ax < ae) : false;
  const after = (p.history || []).filter(h => istStamp(h.at) > entryStamp(t));
  return {
    plan, slip, slipMoney: slip != null ? slip * aUnits : null, slMove, riskPlanned, riskTaken,
    size: pUnits && aUnits ? aUnits / pUnits : null, exit,
    leftBeforeTarget: exit === "early" && inProfit && ptg ? Math.max(0, long ? ptg - ax : ax - ptg) * aUnits : 0,
    pastStopCost: exit === "past stop" ? Math.abs(ax - psl) * aUnits : 0,
    editsAfterEntry: after.length, before: plannedBefore(p, t),
  };
};
