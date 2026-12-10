import { useState, useEffect } from "react";
import { accountFees, accountShares, ownUsdIds } from "../lib/accounts.js";
import { DISPLAY_MODES, DEFAULT_SETTINGS } from "../lib/constants.js";
import { addDays, today, weekStart, shiftMonth, istDayOfMonth, istWeekday } from "../lib/dates.js";
import { ENGINE_VERSION, hasKiteFills, rebuildKite, normalizeKiteData } from "../lib/kite.js";
import { BIAS_MARKETS_FROM_KEY, setBiasSettings } from "../lib/bias.js";
import { store, storageMode } from "../lib/storage.js";
import { setAccountFees, setAccountShares, setOwnUsdAccounts } from "../lib/trades.js";

// Moved from App.jsx (#84 phase 3a): pages, the first load, the new-version check
export const PAGES = {
  dashboard: { label: "Dashboard", icon: "grid" },
  trades: { label: "Trades", icon: "list" },
  insights: { label: "Insights", icon: "bars" }, // #84 4b: a book's analysis cards
  calculator: { label: "Calculator", icon: "calc" },
  import: { label: "Import", icon: "upload" },
  review: { label: "Review", icon: "review" }, // today's review, the weekly and the monthly in one place (PH2)
  invest: { label: "Invest", icon: "bars" },   // #84 4a: holdings and MTF
  tools: { label: "Tools", icon: "calc" },     // #84 4a: the calculators
};
export const MAIN_NAV = ["dashboard", "trades", "calculator", "import"];

// big = { nsf_trades, nsf_fills, nsf_ignored } read from IndexedDB before the first render (see main.jsx)
export const loadInitial = (big = {}) => {
  const settings = { ...DEFAULT_SETTINGS, ...store.get("nsf_settings", {}) };
  // The daily bias is required from the day this arrived (#51): a history reviewed before stays reviewed
  if (!settings.dailyBiasFrom) settings.dailyBiasFrom = today();
  // EURUSD, Nasdaq / S&P and BTC read their own bias from the day after this arrived (#75): trades before, including
  // today's already reviewed on the old version, keep theirs
  if (!settings[BIAS_MARKETS_FROM_KEY]) settings[BIAS_MARKETS_FROM_KEY] = addDays(today(), 1);
  setAccountFees(accountFees(settings)); setAccountShares(accountShares(settings)); setOwnUsdAccounts(ownUsdIds(settings)); setBiasSettings(settings);
  // Stored data is checked on the way in: one damaged record must never take the app down
  const arr = (v) => Array.isArray(v) ? v : [];
  let fills = arr(big.nsf_fills).filter(f => f && typeof f === "object" && f.key);
  let ignored = arr(big.nsf_ignored).filter(k => typeof k === "string");
  let trades = arr(big.nsf_trades).filter(t => t && typeof t === "object" && t.id);
  // Rebuild Kite positions when the engine changed, or when another version's copy just came in (see storage.js)
  if ((store.get("nsf_engine", 1) < ENGINE_VERSION || big.foreign) && hasKiteFills(fills)) trades = rebuildKite(trades, fills, ignored, settings);
  ({ trades, fills, ignored } = normalizeKiteData({ trades, fills, ignored }, settings));
  // Rolled back past the mirror and forward again (storage.js "union"): the older version started from nothing and may
  // have uploaded a near-empty journal, so upload the combined copy (its first merge deletes nothing this device has).
  // (An upgrade or an ordinary rollback leaves the device exactly where that version's syncing left it.)
  const cloudCfg = store.get("nsf_cloud", null);
  if (big.foreign === "union" && cloudCfg?.enabled) store.set("nsf_cloud_pending", true);
  // A device with no trades and no fills never claims to match the cloud (its storage may have been cleared): forget
  // the version it last synced, so the next check loads the cloud copy instead of uploading an empty journal over it.
  if (storageMode() !== "degraded" && !trades.length && !fills.length && cloudCfg?.enabled && cloudCfg.version && !store.get("nsf_cloud_pending", false)) {
    store.set("nsf_cloud", { ...cloudCfg, version: null, etag: null });
  }
  const reviews = store.get("nsf_reviews", {});
  // Gentle review nudges: the 1st of the month opens on Review's Month, Sunday on its Week (#84 4f: they're Review's
  // tabs now), once that day, and only when the app opens where you left off (an address you opened wins)
  const modal = null;
  const lastMonth = shiftMonth(today().slice(0, 7), -1);
  const nudge = istDayOfMonth() === 1 && !reviews[lastMonth] && settings.reviewShownDate !== today() && store.get("nsf_monthly_snooze", "") !== today() ? "month"
    : istWeekday() === 0 && !reviews["week_" + weekStart()] && store.get("nsf_weekly_snooze", "") !== today() ? "week" : null;
  if (nudge && (typeof window === "undefined" || window.location.pathname === "/")) {
    store.set("nsf_page", "review"); store.set("nsf_review_at", { tab: nudge, at: null });
    store.set(nudge === "month" ? "nsf_monthly_snooze" : "nsf_weekly_snooze", today());
  }
  const h = store.get("nsf_hide", "numbers");
  const hideMode = h === true ? "hidden" : h === "pct" ? "R" : DISPLAY_MODES.some(([m]) => m === h) ? h : "numbers"; // % and R are one now (1R = 1%)
  return { settings, fills, ignored, trades, reviews, modal, hideMode };
};

// A tab left open keeps running the version it loaded. When you come back to it (and every half hour while it's open),
// look for a newer deploy: the page's script is named by its content, so another name means a new version, offered
// with a Reload. The query skips the offline copy the service worker keeps of the page.
const NEW_VERSION_EVERY_MS = 30 * 60e3;
export function useNewVersion() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!import.meta.env.PROD) return;
    const mine = document.querySelector('script[type="module"][src*="/assets/"]')?.getAttribute("src");
    if (!mine) return;
    let busy = false, last = 0;
    const look = async () => {
      if (busy || document.visibilityState === "hidden" || Date.now() - last < 60e3) return;
      busy = true; last = Date.now();
      try {
        const html = await (await fetch(`/?v=${Date.now()}`, { cache: "no-store" })).text();
        const theirs = /<script[^>]*type="module"[^>]*src="(\/assets\/[^"]+)"/.exec(html)?.[1];
        if (theirs && theirs !== mine) setReady(true);
      } catch { /* offline: next time */ } finally { busy = false; }
    };
    const t = setInterval(look, NEW_VERSION_EVERY_MS);
    document.addEventListener("visibilitychange", look); window.addEventListener("focus", look);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", look); window.removeEventListener("focus", look); };
  }, []);
  return { ready, later: () => setReady(false) };
}

