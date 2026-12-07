import { useState, useEffect, useMemo, useRef } from "react";
import { autoAllowance, cloudCall, cloudError, startKiteLogin, SYNC_TIMING } from "../lib/cloud.js";
import { STUDENT } from "../lib/edition.js";
import { withPledgedLog } from "../lib/capital.js";
import { kiteSyncedToday } from "../lib/needs.js";
import { today } from "../lib/dates.js";
import { carryFills, rebuildKite } from "../lib/kite.js";
import { pledgedMarginOf, withInvestLog } from "../lib/investments.js";
import { mtfHoldings, withMtfLog } from "../lib/mtf.js";
import { usePersisted } from "../ui/hooks.js";

// Kite: login, the daily sync, fills into positions, the pledged margin and MTF log (from App.jsx, #84 3a)
export function useKite({ latest, degraded, propOnly, notify, setModal, pushPolicy, setSyncFns, push, pull, settings, setSettings, fills, setFills, setTrades, kiteLive, setKiteLive }) {
  const [kiteBusy, setKiteBusy] = useState(false);
  const [kiteNeedsLogin, setKiteNeedsLogin] = useState(false);
  const kiteNeedsLoginRef = useRef(false);
  useEffect(() => { kiteNeedsLoginRef.current = kiteNeedsLogin; }, [kiteNeedsLogin]);
  const [kiteSnooze, setKiteSnooze] = usePersisted("nsf_kite_snooze", "");
  const lastAutoKite = useRef(0);
  const kiteInFlight = useRef(false);
  // charges: { [orderId]: exact charges } from Kite's charges API, put on every fill of that order (CSV ones too)
  const applyKiteFills = (newFills, charges = null) => {
    const { fills, trades, ignored } = latest.current?.data || { fills: [], trades: [], ignored: [] };
    const map = new Map(fills.map(f => [f.key, f]));
    let added = 0, priced = 0, carried = 0;
    newFills.forEach(f => { if (!map.has(f.key)) { map.set(f.key, f); if (f.source === "kite_carry") carried++; else added++; } });
    if (charges && typeof charges === "object") {
      for (const [k, f] of map) {
        const oc = f.source === "kite" ? charges[String(f.orderId)] : null;
        if (oc && JSON.stringify(oc) !== JSON.stringify(f.oc)) { map.set(k, { ...f, oc }); priced++; }
      }
    }
    if (!added && !priced && !carried) return 0; // nothing new: leave the data (and the cloud) untouched
    const all = [...map.values()];
    setFills(all);
    setTrades(rebuildKite(trades, all, ignored, settings));
    return added;
  };
  // ── Kite daily sync (today's fills + open positions, via /api/kite/sync) ──
  const kiteLogin = async () => {
    if (STUDENT) return; // NSF² Learn has no Kite (an old #kite=start link lands here too)
    const cur = latest.current;
    if (!cur?.cloud.enabled) { notify("Turn on cloud sync first — Kite login uses the same passcode"); setModal("settings"); return; }
    const err = await startKiteLogin(cur.cloud.passcode);
    if (err) notify(err);
  };
  // auto = background sync on open / return to the app: never redirects, never nags, at most every few minutes
  // (every quarter hour while a login is needed) and within a daily allowance
  const kiteSync = async ({ auto = false } = {}) => {
    const cur = latest.current;
    if (degraded || propOnly) return; // Kite is the owner's
    if (!cur?.cloud.enabled) { if (!auto) { notify("Turn on cloud sync first — Kite sync uses the same passcode"); setModal("settings"); } return; }
    if (auto) {
      const gap = kiteNeedsLoginRef.current || pushPolicy.current.slow ? SYNC_TIMING.kiteLogin : SYNC_TIMING.kite;
      if (Date.now() - lastAutoKite.current < gap || kiteInFlight.current || !autoAllowance("kite")) return;
      lastAutoKite.current = Date.now();
    }
    kiteInFlight.current = true;
    if (!auto) setKiteBusy(true);
    const res = await cloudCall("GET", cur.cloud.passcode, null, "/api/kite/sync");
    kiteInFlight.current = false;
    setKiteBusy(false);
    if (res.status === 200 && res.needLogin) { if (auto) setKiteNeedsLogin(true); else kiteLogin(); return; }
    if (res.status !== 200) { if (!auto) notify(res.notConfigured ? "Kite isn't set up yet — add your Kite API key in Vercel" : cloudError(res)); return; }
    setKiteNeedsLogin(false);
    const known = new Set(cur.data.fills.filter(f => f.source === "kite").map(f => f.sym));
    // What Kite says you carried into today: fills in an entry missing from your history (kite.js withCarries)
    const carried = carryFills(res.carried, today());
    const covered = new Set(carried.map(c => c.sym));
    const missing = (res.positions || []).filter(p => p.overnight && p.product !== "CNC" && !known.has(p.sym) && !covered.has(p.sym)).map(p => p.sym);
    const added = applyKiteFills([...(res.fills || []), ...carried], res.charges || null);
    // Holdings and funds ride along with the snapshot; if Kite didn't send them this time, the last ones stay
    const prev = latest.current?.data.kiteLive || {};
    setKiteLive({ syncedAt: Date.parse(res.syncedAt) || Date.now(), positions: res.positions || [], missing,
      ...(res.holdings || prev.holdings ? { holdings: res.holdings || prev.holdings } : {}), ...(res.margins || prev.margins ? { margins: res.margins || prev.margins } : {}),
      // when the margins were read (#84 3d): a sync that couldn't read them keeps the last ones, but never as today's
      ...(res.margins ? { marginsAt: Date.parse(res.syncedAt) || Date.now() } : prev.marginsAt ? { marginsAt: prev.marginsAt } : {}),
      // …and the holdings (#84 3e): the day's Invest record is only ever from holdings read that day
      ...(res.holdings ? { holdingsAt: Date.parse(res.syncedAt) || Date.now() } : prev.holdingsAt ? { holdingsAt: prev.holdingsAt } : {}) });
    if (!auto || added) notify(added ? `Kite synced · ${added} new fill${added !== 1 ? "s" : ""}` : "Kite synced · nothing new");
  };
  useEffect(() => { setSyncFns({ push, pull, kiteSync, kiteLogin, notify }); });
  // Record the pledged margin each Kite sync reports (when it changes), by day: risk and R on Kite trades use the margin
  // their day had (capital.js pledgedOn)
  // ...and what's borrowed on MTF (lib/mtf.js), for the interest it costs day by day. Only from a sync that read the
  // holdings: one that couldn't isn't read as everything sold.
  const mtfSet = settings.mtf;
  useEffect(() => {
    const margins = !!kiteLive?.margins, holdings = Array.isArray(kiteLive?.holdings);
    if (!margins && !holdings) return;
    // a persisted record that follows an outside snapshot; unchanged amounts return the same settings (no re-render)
    setSettings(s => {
      // only from today's sync (#84 3d): yesterday's snapshot, still on the device, must never become today's figure
      const p = margins && kiteSyncedToday({ syncedAt: kiteLive.marginsAt ?? kiteLive.syncedAt }) ? withPledgedLog(s, today(), pledgedMarginOf(kiteLive)) : s;
      const q = holdings ? withMtfLog(p, today(), mtfHoldings(kiteLive, p)) : p;
      // Invest's day (#84 3e): the day's first sync that read the holdings records them, the loan and the interest
      return holdings ? withInvestLog(q, today(), kiteLive, latest.current?.data?.fills || []) : q;
    });
  }, [kiteLive, mtfSet, setSettings, latest]);
  // Your MTF buys, for when each MTF holding started paying interest
  const mtfBuys = useMemo(() => fills.filter(f => f.side === "buy" && String(f.product || "").toUpperCase() === "MTF"), [fills]);
  return { kiteBusy, kiteNeedsLogin, kiteSnooze, setKiteSnooze, applyKiteFills, kiteLogin, kiteSync, mtfBuys };
}
