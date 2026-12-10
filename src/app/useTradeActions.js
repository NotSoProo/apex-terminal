import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { accountById } from "../lib/accounts.js";
import { DEFAULT_SETTINGS } from "../lib/constants.js";
import { isDay } from "../lib/dates.js";
import { reflagAll } from "../lib/flags.js";
import { hasKiteFills, rebuildKite, normalizeKiteData } from "../lib/kite.js";
import { addCoverage } from "../lib/coverage.js";
import { monthPrint } from "../lib/monthClose.js";
import { foldTwin, loggedTwins } from "../lib/twins.js";
import { goneKeys, ignoreKey, isPropKey, pasteIgnoreKey } from "../lib/mt5.js";
import { commissionPerLot, usdMove } from "../lib/prop.js";
import { tidyLinks, cancelPlan, editPlan, isPlan, linkPlan, newPlan, reopenPlan, unlinkPlan, withStop } from "../lib/plans.js";
import { isUsd, multOf, platformOf, readableTrades, tradeDatesOk } from "../lib/trades.js";
import { labelOf } from "../lib/instruments.js";

// Edits to trades and fills: flags, plans, deletes, Kite fixes, stops, backups (from App.jsx, #84 3a)
export function useTradeActions({ latest: latestRef, settings, setSettings, trades, setTrades, fills, setFills, ignored, setIgnored, setReviews, kiteLive, notify, syncFns: syncFnsRef, setQuickAdd, applyKiteFills, exportData, cloud, forceNextPush, setForce }) {
  // ── Data actions ──
  // Stable functions for the journal (they read the latest data when called), so editing one trade redraws only
  // that trade's row. reflag takes a list, or a function of the current list.
  const settingsRef = useRef(settings);
  useEffect(() => { settingsRef.current = settings; }, [settings]);
  const reflag = useCallback((next) => setTrades(prev => reflagAll(typeof next === "function" ? next(prev) : next, settingsRef.current)), [setTrades]);
  const editTrade = useCallback((t) => setQuickAdd({ prefill: null, editing: t }), [setQuickAdd]);
  // ── Plans (lib/plans.js): made in the calculator, kept with your trades, every change timestamped ──
  const [planEditing, setPlanEditing] = useState(null); // plan id
  const plans = useMemo(() => ({
    lock: (fields) => {
      const p = newPlan(fields);
      setTrades(prev => [p, ...prev]);
      syncFnsRef.current.notify(`Plan locked · ${labelOf(p)} ${p.direction.toLowerCase()}`);
      return p;
    },
    edit: (id) => setPlanEditing(id),
    cancel: (id, reason) => { setTrades(prev => prev.map(x => x.id === id && isPlan(x) ? cancelPlan(x, reason) : x)); syncFnsRef.current.notify("Plan marked not taken"); },
    reopen: (id) => setTrades(prev => prev.map(x => x.id === id && isPlan(x) ? reopenPlan(x) : x)),
    remove: (id) => setTrades(prev => prev.filter(x => x.id !== id)),
    // Logging the entry of a plan on a manual account: the quick-add form opens with the plan's numbers
    enter: (p) => setQuickAdd({ planId: p.id, prefill: { platform: p.platform, instrument: p.stockName, market: p.market, multiplier: String(p.multiplier || 1), customPick: true,
      direction: p.direction, entry: p.entry, stopLoss: p.stopLoss, target: p.target, qty: p.qty, isOption: !!p.isOption, entryTime: new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(11, 16) } }),
    link: (planId, tradeId) => reflag(prev => linkPlan(prev, planId, tradeId)),
    unlink: (tradeId) => reflag(prev => unlinkPlan(prev, tradeId)),
  }), [reflag, setPlanEditing, setQuickAdd, setTrades, syncFnsRef]);
  // Plans are retired (#84 4f): a new trade never links itself to an old open plan; a trade already linked keeps its plan,
  // on one trade only when its position is rebuilt into parts
  useEffect(() => {
    const tidy = tidyLinks(trades);
    if (tidy !== trades) setTrades(reflagAll(tidy, settingsRef.current));
  }, [trades, setTrades]);
  const deleteTrade = useCallback((t) => {
    const { trades: prevTrades, ignored: prevIgnored } = latestRef.current.data;
    const list = t.parts || [t]; // a combined trade: every order in it
    // a prop trade is also kept out when it comes back the other way (report ↔ paste): mt5.js goneKeys
    const keys = [];
    for (const x of list) {
      if (x.source === "kite_import") keys.push(...(x.fillKeys || []));
      else if (x.source === "mt5_import") keys.push(...(x.positions || []).map(p => ignoreKey(x.login, p)), ...goneKeys(x, [...prevIgnored, ...keys]));
      else if (x.source === "paste") keys.push(...(x.positions || []).map(p => pasteIgnoreKey(x.platform, p)), ...goneKeys(x, [...prevIgnored, ...keys]));
    }
    if (keys.length) setIgnored([...new Set([...prevIgnored, ...keys])]); // stays deleted on re-import
    const gone = new Set(list.map(x => x.id));
    setTrades(reflagAll(prevTrades.filter(x => !gone.has(x.id)), settingsRef.current));
    syncFnsRef.current.notify(`${labelOf(t)}${t.parts ? ` (${t.parts.length} orders)` : ""} deleted`, { label: "Undo", fn: () => { setTrades(prevTrades); setIgnored(prevIgnored); } });
  }, [latestRef, setIgnored, setTrades, syncFnsRef]);
  // Kite's restore and clear only touch Kite: deleted prop trades (mt5:, paste:, gone: keys) stay deleted
  // The tradebook as the final word (coverage.js): its fills, and the days it covers per segment, in one step
  const importTradebook = (book, spans) => {
    const d = latestRef.current?.data || { trades, fills, ignored, settings };
    let cov = d.settings?.kiteCoverage;
    // spans: [[segment, from, to]…], one per file (a range across several files would claim the days between them)
    for (const [seg, a, z] of spans || []) if (seg && a && z && a <= z) cov = addCoverage(cov, seg, a, z);
    const s1 = { ...d.settings, kiteCoverage: cov };
    const map = new Map(d.fills.map(f => [f.key, f]));
    let added = 0;
    for (const f of book || []) if (!map.has(f.key)) { map.set(f.key, f); added++; }
    const all = added ? [...map.values()] : d.fills;
    setSettings(s1);
    if (added) setFills(all);
    setTrades(rebuildKite(d.trades, all, d.ignored, s1));
    return added;
  };
  // A month's check: restore real fills you deleted, remove ones Kite's tradebook doesn't have (both undoable)
  const setKiteIgnored = (add = [], remove = []) => {
    const d = latestRef.current?.data || { trades, fills, ignored, settings };
    const rm = new Set(remove), next = [...new Set([...d.ignored.filter(k => !rm.has(k)), ...add])];
    setIgnored(next); setTrades(rebuildKite(d.trades, d.fills, next, d.settings));
  };
  // Your answer where Kite's later record fits two stories (kite.js reconcileKite): "old" or "new"
  const answerKite = (key, answer) => {
    const d = latestRef.current?.data || { trades, fills, ignored, settings };
    const s1 = { ...d.settings, kiteAnswers: { ...(d.settings?.kiteAnswers || {}), [key]: answer } };
    setSettings(s1); setTrades(rebuildKite(d.trades, d.fills, d.ignored, s1));
  };
  // A month's status: ok (fills and month-end positions match Kite), or fills (the fills match; no Kite record of the
  // next open to check positions against)
  // It holds for the journal as it is now (print): a later change to that month's fills makes it unchecked again
  const markMonth = (month, res) => {
    const d = latestRef.current?.data || { fills, ignored };
    const print = monthPrint(d.fills, d.ignored, month);
    setSettings(s => ({ ...s, kiteMonths: { ...(s.kiteMonths || {}), [month]: { ok: !!res.ok, fills: !!res.fillsOk, at: Date.now(), issues: res.issues || 0, print } } }));
  };
  const restoreDeletedKite = () => { const keep = ignored.filter(isPropKey); setIgnored(keep); setTrades(rebuildKite(trades, fills, keep, settings)); notify("Deleted Kite trades restored"); };
  // Both clears download a backup first: grades and notes on the cleared trades can't be re-imported
  const clearKite = () => {
    exportData("before-clear"); setFills(fills.filter(f => f.source !== "kite")); setIgnored(ignored.filter(isPropKey)); setTrades(trades.filter(t => t.source !== "kite_import"));
    // What was proven about those fills goes with them
    setSettings(s => { const rest = { ...s }; delete rest.kiteCoverage; delete rest.kiteMonths; delete rest.kiteAnswers; return rest; });
  };
  const clearAll = () => { exportData("before-clear"); setFills([]); setIgnored([]); setTrades([]); };
  // Adds the exit Kite never sent (expiry settlement, or a close outside the uploaded dates) as a fill, so the rebuild closes it
  // kind: "expired" (settled at expiry: no order, so no brokerage) or "gone" (closed outside the synced days: an order)
  const settleKitePosition = (t, price, date, kind = "gone") => {
    if (String(price).trim() === "" || !(+price >= 0) || !isDay(date)) { notify("Enter a price of 0 or more and a date"); return; }
    const qty = t.openQty || +t.qty || 0;
    const f = { key: `settle:${(t.exchange || "").toUpperCase()}:${t.stockName}:${date}:${qty}`, source: "kite", sym: t.stockName, side: t.direction === "Long" ? "sell" : "buy",
      qty, price: +price, date, time: "15:30", ts: `${date}T15:30:00`, orderId: `settle-${t.stockName}-${date}`, exchange: t.exchange || "", segment: t.segment || "", expiry: t.expiry || "", via: "settlement",
      ...(kind === "expired" ? { atExpiry: true } : {}) };
    applyKiteFills([f]);
    notify(`${labelOf(t)} closed at ${price}`);
  };
  // A Kite trade you also logged by hand (lib/twins.js): Kite's record stays with your review (and, for a position Kite
  // no longer has, your exit); your copy goes. Sure pairs fold by themselves. "Keep both" puts things back and marks
  // your copy as a different trade, so it isn't folded again.
  const foldLogged = useCallback((pairs) => {
    const { trades: prevTrades, fills: prevFills, ignored: ign } = latestRef.current.data;
    let next = prevTrades; const add = [];
    for (const p of pairs) { const r = foldTwin(next, p); next = r.trades; if (r.fill) add.push(r.fill); }
    const have = new Set(prevFills.map(f => f.key));
    const all = add.some(f => !have.has(f.key)) ? [...prevFills, ...add.filter(f => !have.has(f.key))] : prevFills;
    if (all !== prevFills) setFills(all);
    setTrades(hasKiteFills(all) ? rebuildKite(next, all, ign, settingsRef.current) : reflagAll(next, settingsRef.current));
    const one = pairs[0];
    const text = pairs.length > 1 ? `${pairs.length} trades were in Kite and logged by hand: kept once each, with your review`
      : one.kite.status === "Open" ? `${labelOf(one.kite)} closed at ${one.logged.exitPrice}, the exit you logged: kept as one trade`
      : `${labelOf(one.kite)} was in Kite and logged by hand: kept as one, with your review`;
    const mine = new Set(pairs.map(p => p.logged.id));
    syncFnsRef.current.notify(text, { label: "Keep both", fn: () => { setFills(prevFills); setTrades(prevTrades.map(t => mine.has(t.id) ? { ...t, notTwin: true } : t)); } });
  }, [latestRef, setFills, setTrades, syncFnsRef]);
  const twins = useMemo(() => loggedTwins(trades, kiteLive), [trades, kiteLive]);
  useEffect(() => {
    const sure = twins.filter(p => p.sure);
    if (sure.length) foldLogged(sure);
  }, [twins, foldLogged]);
  const closeManualTrade = (t, exitPx, exitDt) => {
    // as the trade form works it out: a dollar-based pair (USDJPY) earns yen, converted at the exit; a prop trade pays
    // its commission on closing (the form charges it only on a closed trade)
    const mult = multOf(t), qty = +t.qty || 0, usd = isUsd(t);
    const move = (t.direction === "Long" ? +exitPx - +t.entry : +t.entry - +exitPx) * qty * mult;
    const pnl = usd ? usdMove(t.stockName || t.market, t.direction, +t.entry, +exitPx, qty, mult) ?? move : move;
    const acct = accountById(settings, platformOf(t));
    const costs = usd && acct?.kind === "prop" && !(+t.commission) ? { commission: -(Math.round(commissionPerLot(acct, t.stockName || t.market) * qty * 100) / 100) } : {};
    reflag(trades.map(x => x.id === t.id ? { ...x, exitPrice: String(exitPx), exitDate: exitDt, status: "Closed", pnl: Math.round(pnl * 100) / 100, ...costs } : x));
    notify(`${labelOf(t)} closed`);
  };
  // A stop for an open position that had none (the calculator and Open positions): its risk is known from then on (LG1)
  // A stop: the first (stopLoss, what R is measured from) and/or where it stands now (stopNow, trailed or at
  // breakeven). v is the first stop's value, or a patch { stopLoss?, stopNow? }. Undo puts both back.
  const setStop = (id, v) => {
    const patch = v && typeof v === "object" ? v : { stopLoss: v };
    const prev = (latestRef.current?.data?.trades || trades).find(x => x.id === id);
    if (!prev) return;
    const before = { stopLoss: prev.stopLoss ?? "", stopNow: prev.stopNow ?? "" };
    // (only a first stop that changes is logged, so Breakeven then Undo isn't a plan edit)
    const apply = (x, p) => { let y = "stopLoss" in p && String(p.stopLoss ?? "") !== String(x.stopLoss ?? "") ? withStop(x, p.stopLoss) : x; if ("stopNow" in p) y = { ...y, stopNow: p.stopNow }; return y; };
    reflag(list => list.map(x => x.id === id ? apply(x, patch) : x));
    const e = +prev.entry, sNow = +(patch.stopNow ?? 0);
    const msg = "stopNow" in patch && sNow > 0 ? (sNow === e ? "Stop at breakeven" : "Stop moved") : "stopLoss" in patch && "stopNow" in patch ? "Stop corrected" : "Stop saved";
    notify(msg, { label: "Undo", fn: () => reflag(list => list.map(x => x.id === id ? apply(x, before) : x)) });
  };
  // An open option's delta (#54): its size in Exposure by idea is strike × delta
  const setDelta = (id, v) => { setTrades(prev => prev.map(x => x.id === id ? { ...x, delta: v } : x)); notify("Delta saved"); };
  // Restore is two steps (see RestoreBackup): read and show what's in the file, then replace, after downloading
  // a copy of what's being replaced.
  const backup = {
    cloudOn: cloud.enabled,
    read: (file) => new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const data = JSON.parse(ev.target.result);
          if (!data || typeof data !== "object" || (!Array.isArray(data.trades) && !data.settings)) throw new Error("not a backup");
          // An add-only file ({ nsf: "add-trades", trades }): trades to put in alongside yours, nothing replaced
          // Trades whose dates aren't YYYY-MM-DD are left out (and counted): the app can't place them on a day
          if (data.nsf === "add-trades") {
            const have = new Set((latestRef.current?.data.trades || []).map(t => t.id));
            const { ok: list, bad } = readableTrades((Array.isArray(data.trades) ? data.trades : []).filter(t => t && typeof t === "object" && t.id && !isPlan(t)));
            resolve({ ok: true, add: true, data: { trades: list }, trades: list.length, fresh: list.filter(t => !have.has(t.id)).length, skipped: bad });
            return;
          }
          const { ok: list, bad } = readableTrades(Array.isArray(data.trades) ? data.trades : []);
          resolve({ ok: true, data: Array.isArray(data.trades) ? { ...data, trades: list } : data, trades: list.length, exportedAt: data.exportedAt || null, skipped: bad });
        } catch { resolve({ ok: false }); }
      };
      reader.onerror = () => resolve({ ok: false });
      reader.readAsText(file);
    }),
    apply: (data) => {
      exportData("before-restore");
      const arr = (v, ok) => Array.isArray(v) ? v.filter(ok) : null;
      const bt = arr(data.trades, t => t && typeof t === "object" && t.id && tradeDatesOk(t)), bf = arr(data.fills, f => f && typeof f === "object" && f.key), bi = arr(data.ignored, k => typeof k === "string");
      const norm = normalizeKiteData({ trades: bt ?? trades, fills: bf ?? fills, ignored: bi ?? ignored }, settings);
      if (bt || bf) { setTrades(norm.trades); setFills(norm.fills); setIgnored(norm.ignored); }
      if (data.settings && typeof data.settings === "object") setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
      if (data.reviews && typeof data.reviews === "object") setReviews(data.reviews);
      // "Replace everything" means the cloud copy too: the next upload overwrites it rather than combining with it, so
      // trades another device added since this one last synced don't survive the restore (D7)
      if (latestRef.current?.cloud?.enabled) setForce(forceNextPush.current + 1);
      notify("Backup restored. Your previous data downloaded first.");
    },
    // An add-only file: the trades it has that you don't, nothing else touched
    add: (data) => {
      const have = new Set((latestRef.current?.data.trades || []).map(t => t.id));
      const fresh = data.trades.filter(t => !have.has(t.id) && tradeDatesOk(t));
      if (fresh.length) reflag(prev => { const ids = new Set(prev.map(t => t.id)); return [...fresh.filter(t => !ids.has(t.id)), ...prev]; });
      notify(fresh.length ? `${fresh.length} trade${fresh.length !== 1 ? "s" : ""} added` : "Those trades are already in");
    },
  };
  const updateTrade = (id, fields) => setTrades(prev => prev.map(t => t.id === id ? { ...t, ...fields } : t));
  const updateTradeAndReflag = (id, fields) => reflag(prev => prev.map(t => t.id === id ? { ...t, ...fields } : t));
  const editingPlan = planEditing ? trades.find(x => x.id === planEditing && isPlan(x)) || null : null;
  const savePlanEdit = (patch) => {
    if (!editingPlan) return;
    setTrades(prev => prev.map(x => x.id === editingPlan.id && isPlan(x) ? editPlan(x, patch) : x));
    setPlanEditing(null);
    notify("Plan updated");
  };
  return { reflag, settingsRef, editTrade, planEditing, setPlanEditing, plans, deleteTrade, importTradebook, setKiteIgnored, answerKite, markMonth, restoreDeletedKite, clearKite, clearAll, settleKitePosition, foldLogged, twins, closeManualTrade, setStop, setDelta, backup, updateTrade, updateTradeAndReflag, editingPlan, savePlanEdit };
}
