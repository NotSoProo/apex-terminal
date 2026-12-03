import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { accountFees, accountShares, ownUsdIds } from "../lib/accounts.js";
import { today } from "../lib/dates.js";
import { ENGINE_VERSION } from "../lib/kite.js";
import { setBiasSettings } from "../lib/bias.js";
import { store, saveBig, storageMode } from "../lib/storage.js";
import { setAccountFees, setAccountShares, setOwnUsdAccounts } from "../lib/trades.js";
import { usePersisted } from "../ui/hooks.js";
import { loadInitial } from "./boot.js";

// Your data in memory and on this device: the journal's state, saving it, and a backup file (from App.jsx, #84 3a)
export function useAppData({ big }) {
  const [init] = useState(() => loadInitial(big));
  const [settings, setSettings] = useState(init.settings);
  setAccountFees(accountFees(settings)); setAccountShares(accountShares(settings)); // before anything below prices a trade (no-ops unless they changed)
  setOwnUsdAccounts(ownUsdIds(settings)); // Exness: your own $ (Personal), not a prop firm's
  setBiasSettings(settings); // the daily bias a prop trade's review asks for (#51) lives with the market and the day
  const [fills, setFills] = useState(init.fills);
  const [ignored, setIgnored] = useState(init.ignored);
  const [trades, setTrades] = useState(init.trades);
  const [reviews, setReviews] = useState(init.reviews);
  const [hideMode, setHideMode] = useState(init.hideMode);
  const [kiteLive, setKiteLive] = usePersisted("nsf_kite_live", null); // { syncedAt, positions, missing } — last Kite snapshot
  // Persist. Trades, fills and ignored keys go to IndexedDB together, a moment after edits pause (typing a note
  // doesn't rewrite megabytes per keystroke) and straight away when the app is hidden or closed.
  const [saveFailed, setSaveFailed] = useState(false);
  // The device's saved data couldn't be read this time (IndexedDB failed and there was no localStorage copy): the app
  // shows nothing and must not save or sync, or it would replace the real data with an empty journal.
  const [degraded] = useState(() => storageMode() === "degraded");
  const saveTimer = useRef(null);
  // After another version's copy was folded in, Kite positions were rebuilt in memory: save that straight away
  const savedBig = useRef(big?.foreign ? { trades: null, fills: null, ignored: null } : { trades: init.trades, fills: init.fills, ignored: init.ignored });
  const saveNow = useRef(async () => true);
  // Layout effects: a text field that commits while the app is being hidden or closed (see useDraft) renders
  // synchronously, and these must be up to date by the time the app's own hide/close handlers save.
  useLayoutEffect(() => {
    saveNow.current = async () => {
      clearTimeout(saveTimer.current); saveTimer.current = null;
      const d = { trades, fills, ignored };
      if (d.trades === savedBig.current.trades && d.fills === savedBig.current.fills && d.ignored === savedBig.current.ignored) return true;
      const ok = await saveBig({ nsf_trades: d.trades, nsf_fills: d.fills, nsf_ignored: d.ignored });
      if (ok) savedBig.current = d;
      setSaveFailed(!ok);
      return ok;
    };
  });
  useLayoutEffect(() => {
    if (trades === savedBig.current.trades && fills === savedBig.current.fills && ignored === savedBig.current.ignored) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => saveNow.current(), 400);
  }, [trades, fills, ignored]);
  useEffect(() => {
    const flush = () => { if (saveTimer.current) saveNow.current(); };
    const onHide = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => { document.removeEventListener("visibilitychange", onHide); window.removeEventListener("pagehide", flush); };
  }, []);
  useEffect(() => { store.set("nsf_settings", settings); }, [settings]);
  useEffect(() => { store.set("nsf_reviews", reviews); }, [reviews]);
  useEffect(() => { store.set("nsf_hide", hideMode); }, [hideMode]);
  useEffect(() => { store.set("nsf_engine", ENGINE_VERSION); }, []);
  const exportData = (suffix = "") => {
    const data = { trades, fills, ignored, settings, reviews, kiteLive, exportedAt: new Date().toISOString(), version: 40 };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `nsf-backup-${today()}${suffix ? "-" + suffix : ""}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return { init, settings, setSettings, fills, setFills, ignored, setIgnored, trades, setTrades, reviews, setReviews, hideMode, setHideMode, kiteLive, setKiteLive, saveFailed, degraded, saveNow, exportData };
}
