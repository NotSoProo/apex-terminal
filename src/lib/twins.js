// A Kite trade you also logged by hand. You log a trade yourself (the sync hadn't run, or to journal it straight away)
// and Kite brings the same one: the journal would hold it twice. Kite's record wins, since its fills are exact; your
// review work (stop, target, grade, notes, plan…) moves onto it and your copy goes. A position Kite no longer has
// (closed on a day that never synced) also takes the exit you logged, as an exit fill that steps aside once real fills
// close it (kite.js trimStandIns).
//
// The same trade: Kite account, same contract (or its instrument, when you logged only that), same side, same size in
// units, the same entry day (on or before it, for a position carried in from before your history here) and, for a
// closed one, the same exit day. Each side must have just the one match. Sure pairs fold by themselves: a closed one,
// or a position without an exit when your entry is Kite's. Otherwise you choose (the Open positions row).
import { KITE_COMPUTED } from "./kite.js";
import { staleOf } from "./needs.js";
import { isPlan, planKey, symbolKey } from "./plans.js";
import { closedDate, isClosed, platformOf } from "./trades.js";

const norm = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9&]/g, "");
const units = (t) => (t.status === "Open" ? +t.openQty || +t.qty || 0 : +t.qty || 0) * (+t.multiplier || 1);
const near = (a, b, tol) => a > 0 && b > 0 && Math.abs(a - b) <= b * tol;

const sameInstrument = (m, k) => {
  if (norm(m.stockName) && norm(m.stockName) === norm(k.stockName)) return true;
  const a = planKey(m), b = symbolKey(k.stockName);
  if (!a.root || a.root !== norm(b.root)) return false;
  if (a.side || b.side) return a.side === b.side && (!a.strike || a.strike === b.strike);
  return true;
};
const loggedByHand = (t) => t.source === "manual" && platformOf(t) === "Kite" && isClosed(t) && !isPlan(t) && +t.exitPrice > 0 && !t.notTwin;

const fits = (m, k, kiteLive) => {
  if (k.direction !== m.direction || !near(units(m), units(k), 0.005) || !sameInstrument(m, k)) return false;
  const entryDay = k.carriedIn ? (m.date || "") <= k.date : m.date === k.date;
  if (!entryDay) return false;
  if (k.status === "Open") return !!staleOf(k, kiteLive) && closedDate(m) >= k.date;
  return isClosed(k) && closedDate(m) === closedDate(k);
};

/** [{ kite, logged, sure }]: each a Kite trade and the trade you logged by hand that is the same one */
export const loggedTwins = (trades, kiteLive) => {
  const mine = (trades || []).filter(loggedByHand);
  if (!mine.length) return [];
  const kite = trades.filter(t => t.source === "kite_import" && t.fillKeys?.length && !t.isPaper && (t.status === "Open" || isClosed(t)));
  const edges = [];
  for (const k of kite) for (const m of mine) if (fits(m, k, kiteLive)) edges.push([k, m]);
  const count = (i, x) => edges.filter(e => e[i] === x).length;
  return edges.filter(([k, m]) => count(0, k) === 1 && count(1, m) === 1)
    .map(([k, m]) => ({ kite: k, logged: m, sure: k.status !== "Open" || near(+m.entry, +k.entry, 0.0005) }));
};

// What moves from your copy: everything but what Kite's fills decide, and the numbers only your copy had
const STAYS = new Set([...KITE_COMPUTED, "id", "cur", "commission", "swap", "charges", "entryTime", "exitTime", "floatingPnl", "behaviourFlags", "notTwin"]);
const filled = (v) => v != null && v !== "" && !(Array.isArray(v) && !v.length) && !(typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length);

/** The exit you logged, as a fill closing a Kite position Kite no longer has */
export const loggedExitFill = (k, m) => {
  const qty = +k.openQty || +k.qty || 0, date = closedDate(m), time = /^\d{1,2}:\d{2}$/.test(m.exitTime || "") ? m.exitTime.padStart(5, "0") : "15:30";
  return { key: `logged:${String(k.exchange || "").toUpperCase()}:${k.stockName}:${date}:${qty}`, source: "kite", sym: k.stockName, side: k.direction === "Long" ? "sell" : "buy",
    qty, price: +m.exitPrice, date, time, ts: `${date}T${time}:00`, orderId: `logged-${m.id}`, exchange: k.exchange || "", segment: k.segment || "", expiry: k.expiry || "", via: "logged" };
};

/** One pair folded: { trades, fill? } (the fill only for a position without an exit). Rebuild the Kite trades after. */
export const foldTwin = (trades, { kite: k, logged: m }) => {
  const moved = Object.fromEntries(Object.entries(m).filter(([key, v]) => !STAYS.has(key) && filled(v)));
  return {
    trades: trades.filter(t => t.id !== m.id).map(t => t.id === k.id ? { ...t, ...moved } : t),
    ...(k.status === "Open" ? { fill: loggedExitFill(k, m) } : {}),
  };
};
