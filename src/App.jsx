import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from "react";
import { AccountBar } from "./components/AccountBar.jsx";
import { AccountsModal } from "./components/Accounts.jsx";
import { PropSide } from "./components/Cockpit.jsx";
import { PlanEditor } from "./components/Plans.jsx";
import { QuickAdd } from "./components/QuickAdd.jsx";
import { RiskStrip, RiskSummary } from "./components/RiskBar.jsx";
import { MonthlyReviewModal, WeeklyReviewModal } from "./components/Reviews.jsx";
import { BiasReminder, Bell, NotificationsModal, ReviewBar } from "./components/Notify.jsx";
import { SettingsModal } from "./components/Settings.jsx";
import { autoAllowance, cloudCall, cloudError, coreOf, deviceName, otherJournalMsg, PUSH_DEBOUNCE_MS, PULL_MIN_GAP_MS, sameCore, startKiteLogin, syncCore, SYNC_LABELS, SYNC_TIMING, whoOf, whoseLabel, WHOSE_KEY } from "./lib/cloud.js";
import { STUDENT } from "./lib/edition.js";
import { accountById, accountFees, accountShares, accountsOf, hiddenAccountIds, isOwnUsd, newAccountId, ownUsdIds, PERSONAL, PROP, setMemberApp, viewOf, worldAccounts, worldOfTrade, WORLDS } from "./lib/accounts.js";
import { capitalModel, ledgerOf, newLedgerId, pledgedOn, rUnits, withPledgedLog } from "./lib/capital.js";
import { riskOn } from "./lib/risk.js";
import { DISPLAY_MODES, DISPLAY_NAMES, DEFAULT_SETTINGS } from "./lib/constants.js";
import { addDays, cmp, daysBetween, isDay, today, weekStart, monthStart, shiftMonth, fmtClock, fmtDay, fmtToday, istDayOfMonth, istWeekday } from "./lib/dates.js";
import { reflagAll } from "./lib/flags.js";
import { carryFills, ENGINE_VERSION, hasKiteFills, kiteConflicts, rebuildKite, normalizeKiteData } from "./lib/kite.js";
import { addCoverage } from "./lib/coverage.js";
import { monthPrint, monthToClose } from "./lib/monthClose.js";
import { pledgedMarginOf } from "./lib/investments.js";
import { mtfHoldings, withMtfLog } from "./lib/mtf.js";
import { combineGroups } from "./lib/groups.js";
import { kiteMissed, needsYouItems } from "./lib/needs.js";
import { BIAS_MARKETS_FROM_KEY, biasReminder, setBiasSettings } from "./lib/bias.js";
import { applyStatement, capitalDue, notSorted, overKite, planStatement, setCapital, sortEntry, suggestCapital } from "./lib/kiteBook.js";
import { CapitalSheet } from "./components/KiteBook.jsx";
import { exposureOpts, fundedTogether, ideasOver, stopLocked } from "./lib/thesis.js";
import { foldTwin, loggedTwins } from "./lib/twins.js";
import { reviewOn, reviewSinceOf, toReview } from "./lib/review.js";
import { mergeData } from "./lib/merge.js";
import { buildTrades, goneKeys, ignoreKey, isPropKey, matchPayouts, mergeMt5, pasteIgnoreKey } from "./lib/mt5.js";
import { accountState, commissionPerLot, firmDaysKey, reportMs, rulesOf, srvToday, startToInclude, usdMove } from "./lib/prop.js";
import { amt, fmt, pct } from "./lib/money.js";
import { autoLinkPlans, cancelPlan, editPlan, isPlan, linkPlan, newPlan, reopenPlan, unlinkPlan, withStop } from "./lib/plans.js";
import { store, saveBig, saveSyncBase, storageMode, SYNC_BASE_KEY, viewingMember } from "./lib/storage.js";
import { lastMember, leaveMembers, memberName, openMember } from "./lib/members.js";
import { MemberBar } from "./components/Members.jsx";
import { MoreMenu } from "./components/MoreMenu.jsx";
import { isUsd, multOf, netOf, yourRiskNowOf, closedDate, isClosed, isOpen, activeFlagsOf, platformOf, cleanStreakOf, closedAt, readableTrades, resultRunOf, setAccountFees, setAccountShares, setOwnUsdAccounts, setRUnit, tradeDatesOk } from "./lib/trades.js";
import { Calculator } from "./pages/Calculator.jsx";
import { PropCalc } from "./pages/PropCalc.jsx";
import { Dashboard } from "./pages/Dashboard.jsx";
import { Import } from "./pages/Import.jsx";
import { Journal } from "./pages/Trades.jsx";
import { useIsMobile, usePersisted } from "./ui/hooks.js";
import { Logo, Icon, Btn, IconBtn, Segmented, Alert } from "./ui/kit.jsx";
import { C, cx, tone, syncColor } from "./ui/theme.js";
import { labelOf } from "./lib/instruments.js";
import { ReviewMode } from "./components/ReviewMode.jsx";
import { KeysModal } from "./components/Keys.jsx";
import { ReviewPage } from "./pages/Review.jsx";

const PAGES = {
  dashboard: { label: "Dashboard", icon: "grid" },
  trades: { label: "Trades", icon: "list" },
  calculator: { label: "Calculator", icon: "calc" },
  import: { label: "Import", icon: "upload" },
  review: { label: "Review", icon: "review" }, // today's review, the weekly and the monthly in one place (PH2)
};
const MAIN_NAV = ["dashboard", "trades", "calculator", "import"];

// big = { nsf_trades, nsf_fills, nsf_ignored } read from IndexedDB before the first render (see main.jsx)
const loadInitial = (big = {}) => {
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
  // Gentle review nudges: 1st of the month → monthly; Sunday → weekly (each once)
  let modal = null;
  const lastMonth = shiftMonth(today().slice(0, 7), -1);
  if (istDayOfMonth() === 1 && !reviews[lastMonth] && settings.reviewShownDate !== today() && store.get("nsf_monthly_snooze", "") !== today()) modal = "monthly";
  else if (istWeekday() === 0 && !reviews["week_" + weekStart()] && store.get("nsf_weekly_snooze", "") !== today()) modal = "weekly";
  const h = store.get("nsf_hide", "numbers");
  const hideMode = h === true ? "hidden" : h === "pct" ? "R" : DISPLAY_MODES.some(([m]) => m === h) ? h : "numbers"; // % and R are one now (1R = 1%)
  return { settings, fills, ignored, trades, reviews, modal, hideMode };
};

// A tab left open keeps running the version it loaded. When you come back to it (and every half hour while it's open),
// look for a newer deploy: the page's script is named by its content, so another name means a new version, offered
// with a Reload. The query skips the offline copy the service worker keeps of the page.
const NEW_VERSION_EVERY_MS = 30 * 60e3;
function useNewVersion() {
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

// One account's damaged data (a date written some other way) leaves its cockpit empty; it never stops the app
const safeAccountState = (a, trades, ledger, settings) => {
  try { return accountState(a, trades, ledger, settings); } catch (e) { console.warn("nsf: couldn't work out", a?.id, e); return null; }
};

export default function App({ big }) {
  const [init] = useState(() => loadInitial(big));
  const isMobile = useIsMobile();
  const [page, setPage] = usePersisted("nsf_page", "dashboard");
  const [settings, setSettings] = useState(init.settings);
  setAccountFees(accountFees(settings)); setAccountShares(accountShares(settings)); // before anything below prices a trade (no-ops unless they changed)
  setOwnUsdAccounts(ownUsdIds(settings)); // Exness: your own $ (Personal), not a prop firm's
  setBiasSettings(settings); // the daily bias a prop trade's review asks for (#51) lives with the market and the day
  const [fills, setFills] = useState(init.fills);
  const [ignored, setIgnored] = useState(init.ignored);
  const [trades, setTrades] = useState(init.trades);
  const [reviews, setReviews] = useState(init.reviews);
  const [hideMode, setHideMode] = useState(init.hideMode);
  // Your capital stays hidden until you tap it on the strip; the choice is remembered on this device (#77)
  const [capShown, setCapShown] = usePersisted("nsf_cap_shown", false);
  // Two worlds: Personal (your own money, ₹) and Prop (the firms' money, $). Each remembers the account you were
  // looking at; the dashboard, the journal, the calculator and the import screen all follow the world you're in.
  const [cloudInfo, setCloudInfo] = usePersisted("nsf_cloud_info", null); // { usage: { writes30, allowance, slow, stopped }, role, member, members }
  const [worldRaw, setWorld] = usePersisted("nsf_world", "personal");
  // Prop only: a member's own app, or you looking at a member's (read-only)
  const viewing = viewingMember();
  // NSF² Learn (lib/edition.js) is Prop only for everyone on it, its admin too
  const propOnly = STUDENT || !!viewing || (cloudInfo?.role === "member");
  setMemberApp(propOnly); // before anything lists accounts: your built-in prop firms aren't a member's (lib/accounts.js)
  const world = propOnly || worldRaw === "prop" ? "prop" : "personal";
  const [views, setViews] = usePersisted("nsf_views", { personal: PERSONAL, prop: PROP });
  // Exness while it's archived (#84, lib/accounts.js hiddenAccountIds): its trades are kept but nothing on screen sees
  // them, and a view left on it opens the world's overview instead. Keyed on the ids, not settings, so other settings
  // changes don't rebuild every trade list. Prop-only apps (NSF² Learn, members) have no Restore, so nothing is hidden.
  const hiddenKey = propOnly ? "" : hiddenAccountIds(settings).join(",");
  const hidden = useMemo(() => new Set(hiddenKey ? hiddenKey.split(",") : []), [hiddenKey]);
  const savedView = views?.[world];
  const account = savedView && !hidden.has(savedView) ? savedView : (world === "prop" ? PROP : PERSONAL);
  const setAccount = useCallback((id) => setViews(v => ({ ...(v && typeof v === "object" ? v : {}), [world]: id })), [world, setViews]);
  const [modal, setModal] = useState(init.modal); // null | "settings" | "weekly" | "monthly" | "accounts" | "notifications" | "more"
  const [quickAdd, setQuickAdd] = useState(() => window.location.hash === "#add" ? { prefill: null } : null);
  const [toast, setToast] = useState(null);
  const update = useNewVersion();
  const toastTimer = useRef(null);
  const [kiteLive, setKiteLive] = usePersisted("nsf_kite_live", null); // { syncedAt, positions, missing } — last Kite snapshot
  const [kiteBusy, setKiteBusy] = useState(false);
  const [kiteNeedsLogin, setKiteNeedsLogin] = useState(false);
  const kiteNeedsLoginRef = useRef(false);
  useEffect(() => { kiteNeedsLoginRef.current = kiteNeedsLogin; }, [kiteNeedsLogin]);
  const [kiteSnooze, setKiteSnooze] = usePersisted("nsf_kite_snooze", "");
  const lastAutoKite = useRef(0);
  const kiteInFlight = useRef(false);
  const [cloud, setCloud] = usePersisted("nsf_cloud", { enabled: false, passcode: "", version: null, syncedAt: null, etag: null });
  const [sync, setSync] = useState(() => ({ state: store.get("nsf_cloud", {})?.enabled ? "idle" : "off" }));
  const [conflict, setConflict] = useState(null); // { data, version, updatedAt } — only if merging keeps losing a race
  const latest = useRef(null);
  const skipPush = useRef(false);  // remote applies aren't local edits
  const pushing = useRef(false);
  const pushAgain = useRef(false);
  const lastPushedCore = useRef(null); // what the cloud already has, so an unchanged state never costs a write
  const lastPullAt = useRef(0);
  // A restored backup waiting to replace the cloud copy (D7): counts restores, so one made while the upload of an
  // earlier one is out isn't cleared by it. Kept on the device, so closing the app right after a restore doesn't undo it.
  const [force0] = useState(() => +store.get("nsf_cloud_force", 0) || 0);
  const forceNextPush = useRef(force0);
  const setForce = (n) => { forceNextPush.current = n; store.set("nsf_cloud_force", n); };
  const syncFns = useRef({});
  // { version, data }: what this device and the cloud last agreed on. It always moves with cloud.version; if they differ
  // (an older version of the app synced in between), it no longer describes that agreement, so it isn't used.
  // After a rollback past the mirror (storage.js "union"), the first merge keeps everything this device has
  const keepLocalOnce = useRef(big?.foreign === "union");
  const [initialBase] = useState(() => {
    const b = big?.[SYNC_BASE_KEY] || null;
    const v = store.get("nsf_cloud", null)?.version;
    return b && v && b.version !== v ? null : b;
  });
  const syncBase = useRef(initialBase);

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
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // ── Cloud sync ──
  useLayoutEffect(() => { latest.current = { data: { trades, fills, ignored, settings, reviews, kiteLive }, cloud }; });
  // Read-only window into the live data, for debugging and the test suite:
  // window.__nsf.data(), await window.__nsf.flush() (save to this device), await window.__nsf.sync() (upload now)
  useEffect(() => { window.__nsf = { data: () => latest.current?.data, flush: () => saveNow.current(), sync: () => syncFns.current.push() }; }, []);
  const setBase = (version, data) => {
    syncBase.current = data ? { version, data: coreOf(data) } : null;
    saveSyncBase(syncBase.current);
  };
  // Whose journal this device holds ("owner" or "member:<id>", lib/cloud.js whoOf), learned from the cloud's replies.
  // A passcode that opens someone else's journal never merges into or uploads over theirs from here: the device can
  // only swap to their copy (yours downloads first). Uploads carry it too, and the server refuses a mismatch.
  const whoseNow = () => store.get(WHOSE_KEY, null) ?? whoOf(cloudInfo);
  const noteCloud = (res) => {
    if (res.usage || res.role) setCloudInfo(i => ({ ...(i || {}), ...(res.usage ? { usage: res.usage } : {}),
      ...(res.role ? { role: res.role, member: res.member || null, members: Array.isArray(res.members) ? res.members : [] } : {}) }));
    const w = whoOf(res);
    if (w && !viewing) store.set(WHOSE_KEY, w);
  };
  // Bumped whenever this device's sync point moves (an upload, a download, a merge): a cloud check that started before
  // and answers after mustn't set an older one back (D9)
  const syncGen = useRef(0);
  const setCloudVersion = (version, etag, synced = true) => {
    syncGen.current++;
    setCloud(c => ({ ...c, version, etag: etag || null, ...(synced ? { syncedAt: Date.now() } : {}) }));
    if (latest.current) latest.current = { ...latest.current, cloud: { ...latest.current.cloud, version, etag: etag || null } };
  };
  const applyRemote = (data, version, etag) => {
    skipPush.current = true;
    const nextSettings = data?.settings ? { ...DEFAULT_SETTINGS, ...data.settings } : settings;
    const norm = normalizeKiteData(data || {}, nextSettings);
    setTrades(norm.trades);
    setFills(norm.fills);
    setIgnored(norm.ignored);
    if (data?.settings) setSettings(nextSettings);
    setReviews(data?.reviews || {});
    if (data && "kiteLive" in data) setKiteLive(data.kiteLive || null);
    store.set("nsf_cloud_pending", false);
    setForce(0); // the cloud's copy, chosen or loaded: nothing of a restore left to force over it
    setBase(version, data);
    lastPushedCore.current = null;
    setCloudVersion(version, etag);
    setConflict(null);
    setSync({ state: "ok" });
  };
  // This device and the cloud both changed since they last matched: combine the two (merge.js), show the result here,
  // and make the cloud copy the new common ground. The caller uploads the result. `base: null` = no shared history.
  const mergeIn = (remote, base = syncBase.current?.data || null) => {
    if (!remote?.version || !Array.isArray(remote.data?.trades)) return null; // never merge with a cloud copy we didn't get
    const cur = latest.current.data;
    const m = mergeData(base, cur, remote.data || {}, { keepLocal: keepLocalOnce.current });
    const s = { ...DEFAULT_SETTINGS, ...m.settings };
    setAccountFees(accountFees(s)); setAccountShares(accountShares(s)); setOwnUsdAccounts(ownUsdIds(s)); setBiasSettings(s);
    const norm = normalizeKiteData(m, s);
    // Kite positions are rebuilt from the combined fills, carrying over grades and notes from either side
    const mergedTrades = hasKiteFills(norm.fills) ? rebuildKite(norm.trades, norm.fills, norm.ignored, s) : reflagAll(norm.trades, s);
    const merged = { trades: mergedTrades, fills: norm.fills, ignored: norm.ignored, settings: s, reviews: m.reviews, kiteLive: m.kiteLive ?? null };
    skipPush.current = true;
    setTrades(merged.trades); setFills(merged.fills); setIgnored(merged.ignored); setSettings(merged.settings); setReviews(merged.reviews); setKiteLive(merged.kiteLive);
    latest.current = { ...latest.current, data: merged };
    store.set("nsf_cloud_pending", true);
    setBase(remote.version, remote.data);
    setCloudVersion(remote.version, remote.etag, false);
    return merged;
  };
  const push = async (forceIn = false) => {
    const cur = latest.current;
    if (!cur?.cloud.enabled || degraded) return;
    const forceGen = forceNextPush.current, force = forceIn || forceGen > 0;
    if (pushing.current) { pushAgain.current = true; return; }
    if (!force && cur.cloud.version && syncCore(cur.data) === lastPushedCore.current) { store.set("nsf_cloud_pending", false); setSync({ state: "ok" }); return; }
    pushing.current = true;
    setSync({ state: "syncing" });
    let data = cur.data, baseVersion = cur.cloud.version, res;
    for (let attempt = 0; attempt < 3; attempt++) {
      res = await cloudCall("PUT", cur.cloud.passcode, { data, baseVersion, force, device: deviceName(), expect: whoseNow() || undefined });
      if (res.status !== 409) break;
      if (force) continue; // another device's write landed mid-way: a forced upload just goes again
      if (forceNextPush.current) break; // a restore came in meanwhile: it replaces the cloud copy, never combined with it
      const merged = mergeIn(res); // another device uploaded first: combine, then try again
      if (!merged) { res = { status: 0, error: "Couldn't read the cloud's copy" }; break; }
      data = merged; baseVersion = res.version;
    }
    pushing.current = false;
    if (res.status === 409 && !force && forceNextPush.current) { pushAgain.current = false; syncFns.current.push(); return; } // (above) now the restore, forced
    if (res.status !== 412) noteCloud(res); // a 412 names the other journal: it mustn't become this device's
    if (res.status === 200) {
      if (forceGen && forceNextPush.current === forceGen) setForce(0);
      lastPushedCore.current = syncCore(data);
      keepLocalOnce.current = false;
      setBase(res.version, data);
      if (sameCore(latest.current.data, data)) store.set("nsf_cloud_pending", false); // edits made meanwhile stay pending
      setCloudVersion(res.version, res.etag);
      setConflict(null);
      setSync({ state: "ok" });
      if (pushAgain.current) { pushAgain.current = false; syncFns.current.push(); }
    } else if (res.status === 409) { pushAgain.current = false; setConflict(res); setSync({ state: "conflict" }); }
    else if (res.status === 429 && res.usage) setSync({ state: "paused", msg: res.error });
    else setSync({ state: res.status === 401 ? "auth" : "error", msg: res.status === 412 ? otherJournalMsg(whoOf(res)) : cloudError(res) });
    // A restore the cloud refuses for good (unreadable, another person's journal, too big): stop holding back other
    // devices' changes for it, and sync as usual. Anything else (offline, a server hiccup, the passcode, the write
    // limit, a write that raced it): try again later.
    if (forceGen && [400, 412, 413].includes(res.status) && forceNextPush.current === forceGen) setForce(0);
  };
  const pull = async ({ auto = false } = {}) => {
    const cur = latest.current;
    if (!cur?.cloud.enabled || pushing.current || degraded) return;
    if (forceNextPush.current) { lastPullAt.current = Date.now(); syncFns.current.push(); return; } // a restore waiting to replace the cloud copy: no need to read it
    if (auto && !autoAllowance("pull")) return;
    lastPullAt.current = Date.now();
    setSync({ state: "syncing" });
    const gen = syncGen.current;
    // Knowing the cloud's etag, an unchanged cloud copy costs a tiny reply instead of a full download
    const res = await cloudCall("GET", cur.cloud.passcode, null, "/api/data", { etag: cur.cloud.version ? cur.cloud.etag : null });
    // an upload (or another check) moved the sync point while this one was out: its answer is older than what's here
    if (syncGen.current !== gen || pushing.current) return;
    if (res.status !== 200) { setSync({ state: res.status === 401 ? "auth" : "error", msg: cloudError(res) }); return; }
    const mine = whoseNow(), theirs = whoOf(res);
    if (mine && theirs && mine !== theirs) { setSync({ state: "error", msg: otherJournalMsg(theirs) }); return; }
    noteCloud(res);
    if (forceNextPush.current) { syncFns.current.push(); return; } // restored while this check was out: not combined with it
    const pending = store.get("nsf_cloud_pending", false);
    if (res.unchanged || !res.version || res.version === cur.cloud.version) {
      if (!res.unchanged && res.version && !syncBase.current && !pending) setBase(res.version, res.data); // first sync since this update
      if (pending || (!res.unchanged && !res.version)) syncFns.current.push(); // local edits to upload, or an empty cloud
      else { setCloudVersion(cur.cloud.version, res.etag || cur.cloud.etag); setSync({ state: "ok" }); }
      return;
    }
    if (pending) { if (mergeIn(res)) syncFns.current.push(); else setSync({ state: "error", msg: "Couldn't read the cloud's copy" }); } // both changed: combine, then upload
    else applyRemote(res.data, res.version, res.etag);     // only another device changed it
  };
  // Local edit → mark pending and push once editing pauses (longer when the month's cloud writes run high).
  // The Kite live snapshot changes on every sync, so it isn't a reason to upload on its own; it rides along.
  const seenData = useRef(null);
  // When the server says the 30-day write count is high, wait longer between uploads; when it says stop, only upload
  // on "Sync now" (edits stay pending on this device and go up once the count drops).
  // Reads count too: when the server says use is high, automatic checks of the cloud and Kite also space out.
  const pushPolicy = useRef({ delay: PUSH_DEBOUNCE_MS, stopped: false, slow: false });
  useEffect(() => {
    const slow = !!cloudInfo?.usage?.slow;
    pushPolicy.current = { delay: slow ? SYNC_TIMING.pushSlow : PUSH_DEBOUNCE_MS, stopped: !!cloudInfo?.usage?.stopped, slow };
  }, [cloudInfo]);
  useLayoutEffect(() => {
    const now = [trades, fills, ignored, settings, reviews];
    const prev = seenData.current;
    seenData.current = now;
    if (!prev || now.every((x, i) => x === prev[i])) return; // first run / StrictMode re-run
    if (skipPush.current) { skipPush.current = false; return; }
    if (!latest.current?.cloud.enabled) return;
    store.set("nsf_cloud_pending", true);
    if (pushPolicy.current.stopped) return;
    const t = setTimeout(() => syncFns.current.push(), pushPolicy.current.delay);
    return () => clearTimeout(t);
  }, [trades, fills, ignored, settings, reviews]);
  // Pull on open, when the app comes back to the foreground (at most every few minutes) and when the connection returns
  useEffect(() => {
    const t = setTimeout(async () => {
      const h = window.location.hash;
      if (!h.startsWith("#kite")) { await syncFns.current.pull({ auto: true }); autoKite(); return; }
      try { history.replaceState(null, "", window.location.pathname + window.location.search); } catch { /* ignore */ }
      await syncFns.current.pull();
      await new Promise(r => setTimeout(r, 150)); // let the pulled data render before merging Kite fills
      if (h === "#kite=ok") syncFns.current.kiteSync();
      else if (h === "#kite=start") syncFns.current.kiteLogin(); // an old link to /api/kite/login
      else syncFns.current.notify(decodeURIComponent(h.split("error:")[1] || "Zerodha login failed"));
    }, 50);
    // Background Kite sync — only once you've used Kite sync on this account (a snapshot exists)
    const autoKite = async () => {
      await new Promise(r => setTimeout(r, 150));
      if (latest.current?.data?.kiteLive) syncFns.current.kiteSync({ auto: true });
    };
    const onVis = async () => {
      if (document.visibilityState === "hidden") { if (store.get("nsf_cloud_pending", false) && !pushPolicy.current.stopped) syncFns.current.push(); return; } // leaving: upload what's pending now
      if (Date.now() - lastPullAt.current >= (pushPolicy.current.slow ? SYNC_TIMING.pullSlow : PULL_MIN_GAP_MS)) await syncFns.current.pull({ auto: true });
      autoKite();
    };
    // Back online: edits made offline go up now; otherwise a check, with the same gap as coming back to the app, so a
    // flaky connection can't use up the day's checks
    const onOnline = () => {
      if (store.get("nsf_cloud_pending", false) && !pushPolicy.current.stopped) { syncFns.current.push(); return; }
      if (Date.now() - lastPullAt.current >= (pushPolicy.current.slow ? SYNC_TIMING.pullSlow : PULL_MIN_GAP_MS)) syncFns.current.pull({ auto: true });
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onOnline);
    return () => { clearTimeout(t); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("online", onOnline); };
  }, []);
  const localCore = () => ({ trades, fills, ignored, settings, reviews, kiteLive });
  // force: replace whatever the cloud has (only when the person chose "Use this device only")
  const uploadAll = async (passcode, baseVersion, force = true) => {
    const data = localCore();
    const up = await cloudCall("PUT", passcode, { data, baseVersion, force, device: deviceName(), expect: whoseNow() || undefined });
    if (up.status === 412) return { ...up, error: otherJournalMsg(whoOf(up)) };
    if (up.status !== 200) return up;
    noteCloud(up);
    lastPushedCore.current = syncCore(data);
    store.set("nsf_cloud_pending", false);
    setForce(0);
    setBase(up.version, data);
    syncGen.current++; // a check already out is older than this
    setCloud({ enabled: true, passcode, version: up.version, etag: up.etag || null, syncedAt: Date.now() });
    setSync({ state: "ok" });
    return up;
  };
  // Your members (owner only): list, add or give a new passcode, remove (server: api/_lib/sync.js)
  const membersCall = async (method, query, body) => {
    const res = await cloudCall(method, cloud.passcode, body, `/api/data?members${query}`);
    if (res.status !== 200) return { ok: false, error: cloudError(res) };
    setCloudInfo(i => ({ ...(i || {}), members: (res.members || []).map(m => m.id) }));
    return { ok: true };
  };
  // Something here only the owner's journal has: Personal trades, Kite fills, your capital or your own money in/out
  const ownerDataHere = () => fills.length > 0 || trades.some(t => !isPlan(t) && worldOfTrade(t) === "personal")
    || +settings.totalCapital !== DEFAULT_SETTINGS.totalCapital || Object.values(settings.ledger || {}).some(e => e?.type === "deposit" || e?.type === "withdrawal");
  const notHere = { ok: false, error: "You're looking at a member's journal. Go back to yours to change cloud sync." };
  const cloudCtl = {
    cloud, sync, info: cloudInfo, viewing: viewing?.id ?? null, // the member being looked at (read-only): no cloud actions
    members: {
      list: () => membersCall("GET", ""),
      add: (id, passcode) => membersCall("POST", "", { id, passcode }),
      remove: (id) => membersCall("DELETE", `=${encodeURIComponent(id)}`),
      view: (id) => goMember(id),
    },
    // Returns { ok, error?, msg?, choice? } — choice means both sides have data and the person picks how to combine
    connect: async (passcode) => {
      if (viewing) return notHere;
      const res = await cloudCall("GET", passcode);
      if (res.status !== 200) return { ok: false, error: cloudError(res) };
      // Whose journal the passcode opens, and whose is here: known from this device's earlier syncs. On one that never
      // synced, Personal trades, Kite fills or your own capital and money in/out can only be the owner's, so a member's
      // passcode can't take them in either.
      const theirs = whoOf(res);
      const mine = whoseNow() || (theirs?.startsWith("member:") && ownerDataHere() ? "device" : null);
      // Someone else's journal: never combined with or uploaded over from this device's (even with no trades here: its
      // settings, accounts and capital are that person's too)
      if (theirs && mine && theirs !== mine) {
        return { ok: true, choice: { other: true, theirs, mine, passcode, res, data: res.data || null, version: res.version || null, etag: res.etag || null,
          updatedAt: res.updatedAt || null, cloudCount: (res.data?.trades || []).length, localCount: trades.length } };
      }
      // Whose it is (and the member app, for a member's) is recorded only once the data here and there have come together,
      // so a choice left unanswered changes nothing on this device
      if (!res.data || !res.version) {
        // Not forced: if the cloud does hold data after all, the server refuses (409) and the person chooses
        const up = await uploadAll(passcode, null, false);
        if (up.status === 409 && up.data) return { ok: true, choice: { passcode, whose: theirs, res, data: up.data, version: up.version, etag: up.etag, updatedAt: up.updatedAt, cloudCount: (up.data.trades || []).length, localCount: trades.length } };
        if (up.status !== 200) return { ok: false, error: cloudError(up) };
        noteCloud(res);
        const n = trades.filter(t => !isPlan(t)).length;
        return { ok: true, msg: `Connected. Uploaded ${n} trade${n !== 1 ? "s" : ""} to the cloud.` };
      }
      if (trades.length === 0 && fills.length === 0) {
        noteCloud(res);
        setCloud({ enabled: true, passcode, version: null, syncedAt: null, etag: null });
        applyRemote(res.data, res.version, res.etag);
        return { ok: true, msg: `Connected. Loaded ${res.data.trades.length} trades from the cloud.` };
      }
      return { ok: true, choice: { passcode, whose: theirs, res, data: res.data, version: res.version, etag: res.etag, updatedAt: res.updatedAt, cloudCount: res.data.trades.length, localCount: trades.length } };
    },
    choose: async (choice, which) => {
      if (viewing) return notHere;
      if (choice.other) {
        if (which !== "swap") return { ok: false, error: "Not combined: they're different people's journals." };
        // This device switches to their journal: yours downloads first (it's also in your own cloud copy)
        exportData("before-switch");
        noteCloud(choice.res);
        store.set(WHOSE_KEY, choice.theirs);
        setCloud({ enabled: true, passcode: choice.passcode, version: null, syncedAt: null, etag: null });
        applyRemote(choice.data || { trades: [], fills: [], ignored: [], settings: {}, reviews: {}, kiteLive: null }, choice.version, choice.etag);
        return { ok: true, msg: `This device now holds ${whoseLabel(choice.theirs)}${choice.data ? ` (${choice.cloudCount} trade${choice.cloudCount !== 1 ? "s" : ""})` : ", empty so far"}. The journal that was here downloaded first.` };
      }
      if (which === "cloud") {
        if (choice.res) noteCloud(choice.res);
        setCloud({ enabled: true, passcode: choice.passcode, version: null, syncedAt: null, etag: null });
        applyRemote(choice.data, choice.version, choice.etag);
        return { ok: true, msg: `Loaded ${choice.cloudCount} trades from the cloud.` };
      }
      if (which === "merge") {
        // No shared history yet, so nothing counts as deleted: everything from both copies is kept
        if (!choice.version || !Array.isArray(choice.data?.trades)) return { ok: false, error: "Couldn't read the cloud's copy" };
        setCloud({ enabled: true, passcode: choice.passcode, version: choice.version, syncedAt: null, etag: choice.etag || null });
        latest.current = { ...latest.current, cloud: { enabled: true, passcode: choice.passcode, version: choice.version, etag: choice.etag || null } };
        const merged = mergeIn(choice, null);
        if (!merged) return { ok: false, error: "Couldn't read the cloud's copy" };
        if (choice.res) noteCloud(choice.res);
        setTimeout(() => syncFns.current.push(), 0);
        return { ok: true, msg: `Combined: ${merged.trades.length} trades on every device.` };
      }
      const up = await uploadAll(choice.passcode, choice.version);
      if (up.status !== 200) return { ok: false, error: cloudError(up) };
      if (choice.res) noteCloud(choice.res);
      return { ok: true, msg: `Cloud now matches this device (${trades.length} trades).` };
    },
    syncNow: () => pull(),
    // After APP_PASSCODE changes in Vercel: keep this device connected (and its sync history) with the new passcode
    updatePasscode: async (passcode) => {
      if (viewing) return notHere;
      const res = await cloudCall("GET", passcode, null, "/api/data", { etag: cloud.etag });
      if (res.status !== 200) return { ok: false, error: cloudError(res) };
      const theirs = whoOf(res), mine = whoseNow();
      if (theirs && mine && theirs !== mine) return { ok: false, error: `That passcode opens ${whoseLabel(theirs)}, not ${whoseLabel(mine)} on this device. Enter this journal's new passcode, or turn sync off and connect again to switch journals.` };
      setCloud(c => ({ ...c, passcode }));
      if (latest.current) latest.current = { ...latest.current, cloud: { ...latest.current.cloud, passcode } };
      setTimeout(() => syncFns.current.pull(), 0);
      return { ok: true, msg: "Passcode updated on this device." };
    },
    // Off: the member's Prop-only app goes with it (whose journal the device holds stays known, so connecting again
    // with another person's passcode still only offers a switch)
    disconnect: () => { setCloud({ enabled: false, passcode: "", version: null, syncedAt: null, etag: null }); setBase(null, null); lastPushedCore.current = null; setConflict(null); setSync({ state: "off" }); setForce(0);
      setCloudInfo(i => i ? { ...i, role: null, member: null, members: [], usage: null } : i); },
    loadBackups: () => cloudCall("GET", cloud.passcode, null, "/api/data?backups"),
    readBackup: (day) => cloudCall("GET", cloud.passcode, null, `/api/data?backup=${encodeURIComponent(day)}`),
  };
  const resolveConflict = (which) => {
    if (!conflict) return;
    if (which === "cloud") { applyRemote(conflict.data, conflict.version, conflict.etag); notify("Loaded the cloud version"); }
    else { setConflict(null); push(true); notify("Cloud updated from this device"); }
  };

  // #add opens the quick-add form directly (save it to your phone's home screen)
  useEffect(() => {
    const onHash = () => { if (window.location.hash === "#add") setQuickAdd(q => q || { prefill: null }); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  // Keyboard: N = new trade, ? = every shortcut (when not typing, nothing open on top). The journal adds its own (AX1).
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "n" && e.key !== "N" && e.key !== "?") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target.tagName || "").toLowerCase();
      if (["input", "textarea", "select"].includes(tag) || e.target.isContentEditable || document.querySelector("[role=dialog], .qa")) return;
      e.preventDefault();
      if (e.key === "?") setModal("keys"); else setQuickAdd({ prefill: null });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // While a member's journal is on screen nothing is kept, so no message may sound like it was
  const notify = (msg, action) => {
    clearTimeout(toastTimer.current);
    if (viewing) msg = `${String(msg).replace(/[.!]$/, "")}. Not kept: this is ${memberName(viewing.id)}'s journal, read-only.`;
    setToast({ msg, action, key: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), action || viewing ? 6000 : 2800);
  };
  const closeQuickAdd = () => {
    setQuickAdd(null);
    if (window.location.hash === "#add") { try { history.replaceState(null, "", window.location.pathname + window.location.search); } catch { window.location.hash = ""; } }
  };

  // ── Data actions ──
  // Stable functions for the journal (they read the latest data when called), so editing one trade redraws only
  // that trade's row. reflag takes a list, or a function of the current list.
  const settingsRef = useRef(settings);
  useEffect(() => { settingsRef.current = settings; }, [settings]);
  const reflag = useCallback((next) => setTrades(prev => reflagAll(typeof next === "function" ? next(prev) : next, settingsRef.current)), []);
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
      ...(res.holdings || prev.holdings ? { holdings: res.holdings || prev.holdings } : {}), ...(res.margins || prev.margins ? { margins: res.margins || prev.margins } : {}) });
    if (!auto || added) notify(added ? `Kite synced · ${added} new fill${added !== 1 ? "s" : ""}` : "Kite synced · nothing new");
  };
  useEffect(() => { syncFns.current = { push, pull, kiteSync, kiteLogin, notify }; });
  // Record the pledged margin each Kite sync reports (when it changes), by day: risk and R on Kite trades use the margin
  // their day had (capital.js pledgedOn)
  // ...and what's borrowed on MTF (lib/mtf.js), for the interest it costs day by day. Only from a sync that read the
  // holdings: one that couldn't isn't read as everything sold.
  const mtfSet = settings.mtf;
  useEffect(() => {
    const margins = !!kiteLive?.margins, holdings = Array.isArray(kiteLive?.holdings);
    if (!margins && !holdings) return;
    // a persisted record that follows an outside snapshot; unchanged amounts return the same settings (no re-render)
    setSettings(s => { // eslint-disable-line react-hooks/set-state-in-effect
      const p = margins ? withPledgedLog(s, today(), pledgedMarginOf(kiteLive)) : s;
      return holdings ? withMtfLog(p, today(), mtfHoldings(kiteLive, p)) : p;
    });
  }, [kiteLive, mtfSet]);
  // Your MTF buys, for when each MTF holding started paying interest
  const mtfBuys = useMemo(() => fills.filter(f => f.side === "buy" && String(f.product || "").toUpperCase() === "MTF"), [fills]);
  const editTrade = useCallback((t) => setQuickAdd({ prefill: null, editing: t }), []);
  // ── Plans (lib/plans.js): made in the calculator, kept with your trades, every change timestamped ──
  const [planEditing, setPlanEditing] = useState(null); // plan id
  const plans = useMemo(() => ({
    lock: (fields) => {
      const p = newPlan(fields);
      setTrades(prev => [p, ...prev]);
      syncFns.current.notify(`Plan locked · ${labelOf(p)} ${p.direction.toLowerCase()}`);
      return p;
    },
    edit: (id) => setPlanEditing(id),
    cancel: (id, reason) => { setTrades(prev => prev.map(x => x.id === id && isPlan(x) ? cancelPlan(x, reason) : x)); syncFns.current.notify("Plan marked not taken"); },
    reopen: (id) => setTrades(prev => prev.map(x => x.id === id && isPlan(x) ? reopenPlan(x) : x)),
    remove: (id) => setTrades(prev => prev.filter(x => x.id !== id)),
    // Logging the entry of a plan on a manual account: the quick-add form opens with the plan's numbers
    enter: (p) => setQuickAdd({ planId: p.id, prefill: { platform: p.platform, instrument: p.stockName, market: p.market, multiplier: String(p.multiplier || 1), customPick: true,
      direction: p.direction, entry: p.entry, stopLoss: p.stopLoss, target: p.target, qty: p.qty, isOption: !!p.isOption, entryTime: new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(11, 16) } }),
    link: (planId, tradeId) => reflag(prev => linkPlan(prev, planId, tradeId)),
    unlink: (tradeId) => reflag(prev => unlinkPlan(prev, tradeId)),
  }), [reflag]);
  // Kite positions find their plan by themselves (whichever way they arrived: sync, CSV, another device)
  useEffect(() => {
    const linked = autoLinkPlans(trades);
    if (linked !== trades) setTrades(reflagAll(linked, settingsRef.current));
  }, [trades]);
  const deleteTrade = useCallback((t) => {
    const { trades: prevTrades, ignored: prevIgnored } = latest.current.data;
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
    syncFns.current.notify(`${labelOf(t)}${t.parts ? ` (${t.parts.length} orders)` : ""} deleted`, { label: "Undo", fn: () => { setTrades(prevTrades); setIgnored(prevIgnored); } });
  }, []);
  // Kite's restore and clear only touch Kite: deleted prop trades (mt5:, paste:, gone: keys) stay deleted
  // The tradebook as the final word (coverage.js): its fills, and the days it covers per segment, in one step
  const importTradebook = (book, spans) => {
    const d = latest.current?.data || { trades, fills, ignored, settings };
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
    const d = latest.current?.data || { trades, fills, ignored, settings };
    const rm = new Set(remove), next = [...new Set([...d.ignored.filter(k => !rm.has(k)), ...add])];
    setIgnored(next); setTrades(rebuildKite(d.trades, d.fills, next, d.settings));
  };
  // Your answer where Kite's later record fits two stories (kite.js reconcileKite): "old" or "new"
  const answerKite = (key, answer) => {
    const d = latest.current?.data || { trades, fills, ignored, settings };
    const s1 = { ...d.settings, kiteAnswers: { ...(d.settings?.kiteAnswers || {}), [key]: answer } };
    setSettings(s1); setTrades(rebuildKite(d.trades, d.fills, d.ignored, s1));
  };
  // A month's status: ok (fills and month-end positions match Kite), or fills (the fills match; no Kite record of the
  // next open to check positions against)
  // It holds for the journal as it is now (print): a later change to that month's fills makes it unchecked again
  const markMonth = (month, res) => {
    const d = latest.current?.data || { fills, ignored };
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
    const { trades: prevTrades, fills: prevFills, ignored: ign } = latest.current.data;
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
    syncFns.current.notify(text, { label: "Keep both", fn: () => { setFills(prevFills); setTrades(prevTrades.map(t => mine.has(t.id) ? { ...t, notTwin: true } : t)); } });
  }, []);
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
    const prev = (latest.current?.data?.trades || trades).find(x => x.id === id);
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
  const exportData = (suffix = "") => {
    const data = { trades, fills, ignored, settings, reviews, kiteLive, exportedAt: new Date().toISOString(), version: 40 };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `nsf-backup-${today()}${suffix ? "-" + suffix : ""}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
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
            const have = new Set((latest.current?.data.trades || []).map(t => t.id));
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
      if (latest.current?.cloud?.enabled) setForce(forceNextPush.current + 1);
      notify("Backup restored. Your previous data downloaded first.");
    },
    // An add-only file: the trades it has that you don't, nothing else touched
    add: (data) => {
      const have = new Set((latest.current?.data.trades || []).map(t => t.id));
      const fresh = data.trades.filter(t => !have.has(t.id) && tradeDatesOk(t));
      if (fresh.length) reflag(prev => { const ids = new Set(prev.map(t => t.id)); return [...fresh.filter(t => !ids.has(t.id)), ...prev]; });
      notify(fresh.length ? `${fresh.length} trade${fresh.length !== 1 ? "s" : ""} added` : "Those trades are already in");
    },
  };

  // ── Views and capital ──
  // A view is a world's overview (Personal: every ₹ account; All prop) or one account (lib/accounts.js). Amounts in a
  // view are all in its currency; prop P&L is never converted into your rupees.
  const view = useMemo(() => viewOf(settings, account, world), [settings, account, world]);
  // Orders combined into one trade are one trade on every screen (lib/groups.js); edits still go to the orders
  const shownTrades = useMemo(() => hidden.size ? trades.filter(t => !hidden.has(platformOf(t))) : trades, [trades, hidden]);
  const tview = useMemo(() => combineGroups(shownTrades), [shownTrades]);
  const capital = useMemo(() => capitalModel(tview, settings), [tview, settings]);
  // R, your unit: 1% of the capital behind each trade (before anything below shows a trade's R)
  const rUnit = useMemo(() => rUnits(settings, capital), [settings, capital]);
  setRUnit(rUnit);
  // Where every live prop account stands against its rules (prop.js). The firm's day is part of the key, so the
  // numbers roll over at the firm's midnight even when nothing else changes.
  // Every firm clock's day (BrightFunded's rolls an hour after the rest): checked each minute, so an open screen moves
  // to the new day for each account when its own firm's day starts, without waiting for a trade or a setting to change
  const [firmDay, setFirmDay] = useState(() => firmDaysKey());
  useEffect(() => { const t = setInterval(() => { const d = firmDaysKey(); setFirmDay(p => p === d ? p : d); }, 60e3); return () => clearInterval(t); }, []);
  const propStates = useMemo(() => {
    const ledger = ledgerOf(settings);
    return accountsOf(settings).filter(a => a.kind === "prop" && !a.archived).map(a => ({ acct: a, st: safeAccountState(a, tview, ledger, settings) }));
  }, [tview, settings, firmDay]); // eslint-disable-line react-hooks/exhaustive-deps
  const viewTrades = useMemo(() => tview.filter(t => !isPlan(t) && view.has(t)), [tview, view]);
  // ₹ / R display: R is 1% of the view's capital (personal capital now, or the prop accounts' size).
  // Built from plain numbers, so an edit that changes none of them (a note, a grade) keeps the same object and the
  // journal redraws only the row that changed.
  const personalTrades = useMemo(() => tview.filter(t => !isPlan(t) && !isUsd(t)), [tview]);
  // One ₹ account (Kite, Offline) once each has its own capital; else, and for Personal, every ₹ account together.
  // Exness ($, your own) always has its own, apart from your ₹ capital.
  const ownUsdView = world === "personal" && view.id !== PERSONAL && view.accounts.length === 1 && isOwnUsd(view.accounts[0]);
  const viewCapital = useMemo(() => (view.cur === "₹" || ownUsdView) && view.id !== PERSONAL && view.accounts.length === 1 ? capital.of(view.id) : capital, [capital, view, ownUsdView]);
  // R in the Personal and Kite views is 1% of capital plus today's pledged margin, the base Kite's risk is sized on
  const pledgedToday = pledgedOn(settings, today());
  // 1R today is 1% of the capital at the open, as each trade's own R is (lib/capital.js tradeCapital), never "now" (ST3)
  const viewCap = ownUsdView ? viewCapital.on(today()) : view.cur === "₹" ? viewCapital.on(today()) + (view.id === PERSONAL || view.id === "Kite" ? pledgedToday : 0)
    : view.accounts.filter(a => a.kind === "prop" && (!a.archived || view.accounts.length === 1)).reduce((s, a) => s + (a.size || 0), 0);
  // capHidden: your capital is behind the eye, so nothing shows a % of it beside rupees (that gives it back, ST4).
  // A prop account's size isn't your capital: prop views aren't affected.
  const capHidden = !capShown;
  const disp = useMemo(() => ({ mode: hideMode, cur: view.cur, cap: viewCap, capHidden: view.world !== "prop" && capHidden }), [hideMode, view.cur, viewCap, view.world, capHidden]);
  // The header and sidebar always speak about your own money
  const capOpen = capital.on(today());
  const pdisp = useMemo(() => ({ mode: hideMode, cur: "₹", cap: capOpen + pledgedToday, capHidden }), [hideMode, capOpen, pledgedToday, capHidden]);
  // Prop trades in the journal's lists: R of each one's account size (set per account in the journal)
  const udisp = useMemo(() => ({ mode: hideMode, cur: "$", cap: 0 }), [hideMode]);
  // One trade's amounts outside the journal (review mode, the Review page), in R as the journal shows them: a ₹ trade
  // against the view's capital when you're on a ₹ view, else yours; a $ trade against its own account
  // A $ account's 1R: 1% of its own capital (yours on Exness), or of its size (a prop account), never all of them added up
  const usdCapOf = (a) => isOwnUsd(a) ? capital.of(a.id).now() : a?.size || 0;
  const tradeDisp = (t) => {
    if (!isUsd(t)) return view.cur === "₹" ? disp : pdisp;
    return { ...udisp, cap: usdCapOf(accountById(settings, platformOf(t))) };
  };
  const cycleDisplay = () => setHideMode(m => DISPLAY_MODES[(DISPLAY_MODES.findIndex(([k]) => k === m) + 1) % DISPLAY_MODES.length][0]);

  // ── Shell metrics (your own money: every ₹ account) ──
  const shell = useMemo(() => {
    const closed = personalTrades.filter(isClosed);
    const t = today();
    const todayNet = closed.filter(x => x.exitDate === t).reduce((a, x) => a + netOf(x), 0);
    const todayCount = closed.filter(x => x.exitDate === t).length;
    // Room left today: your daily loss limit less today's losses (PH1), a % of the same base as R (capital at the open
    // plus pledged margin), so a 3% limit is 3R before the day's first loss
    const dayLimit = settings.dailyDDLimit || 3, dayBase = capital.on(t) + pledgedToday;
    const roomToday = dayBase > 0 ? dayBase * dayLimit / 100 + Math.min(0, todayNet) : null;
    const allTimePersonal = closed.reduce((a, x) => a + netOf(x), 0);
    const m0 = monthStart();
    const monthNet = closed.filter(x => closedDate(x) >= m0).reduce((a, x) => a + netOf(x), 0);
    const cap = capital.on(m0);
    const monthPct = cap > 0 ? monthNet / cap * 100 : 0;
    const mLimit = settings.monthlyDDLimit || 10;
    // Drawdown mode scales each account's risk: half after 40% of the monthly limit is gone, a quarter after 70%
    const ddScale = monthPct <= -(mLimit * 0.7) ? 0.25 : monthPct <= -(mLimit * 0.4) ? 0.5 : 1;
    const all = viewTrades.filter(isClosed); // discipline, for what you're looking at: its world, firm or account
    const clean = all.filter(x => activeFlagsOf(x).length === 0).length;
    const streak = cleanStreakOf(all); // the same count as the dashboard's Discipline (DB3)
    return {
      todayNet, todayCount, roomToday, dayLimit, allTimePersonal, ddScale, streak, capitalNow: capital.now(),
      adherence: all.length ? clean / all.length * 100 : null,
      resultRun: resultRunOf(all),
      openCount: shownTrades.filter(isOpen).length,
    };
  }, [shownTrades, personalTrades, viewTrades, settings, capital, pledgedToday]);
  // Exness ($, your own) on its own: today in its own money
  // At risk now (the phone's strip): what every open trade in view would lose at its stop, your share, a stop at
  // breakeven or better counted out; open ones without a stop said beside it, not guessed
  const atRisk = useMemo(() => {
    let amount = 0, noStop = 0, n = 0;
    for (const t of viewTrades) {
      if (!isOpen(t) || stopLocked(t)) continue;
      n++;
      const r = yourRiskNowOf(t); // at the stop where it stands now (trailed or not)
      if (r == null) noStop++; else amount += r;
    }
    return { amount, noStop, n };
  }, [viewTrades]);
  const ownToday = useMemo(() => { const td = viewTrades.filter(x => isClosed(x) && x.exitDate === today()); return { net: td.reduce((a, x) => a + netOf(x), 0), count: td.length }; }, [viewTrades]);
  // Personal: what one trade may risk today, per account — its own risk % (Accounts & capital, lib/risk.js) of its
  // capital at the start of the day, the base the journal judges each trade on (Kite: plus the margin your pledged
  // holdings give), halved or quartered in drawdown mode; an add risks its add % on top. On Personal the sidebar shows
  // Kite, with any account whose risk differs listed under it.
  const risk = useMemo(() => {
    const scale = shell.ddScale, pledgedNow = pledgedMarginOf(kiteLive);
    const lines = accountsOf(settings).filter(a => a.kind === "broker" && a.cur === "₹" && !a.archived).map(a => {
      const { per, add } = riskOn(settings, a);
      const pledged = a.id === "Kite" ? pledgedNow : 0, cap = capital.of(a.id).on(today()) + pledged;
      return { id: a.id, name: a.name, base: per, pct: per * scale, add: add * scale, amount: cap * per * scale / 100, addAmount: cap * add * scale / 100, oneR: cap / 100 };
    });
    if (ownUsdView) {
      const a = view.accounts[0], { per, add } = riskOn(settings, a), cap = viewCapital.on(today());
      return { id: a.id, name: a.name, base: per, pct: per, add, amount: cap * per / 100, addAmount: cap * add / 100, oneR: cap / 100, cur: "$", drawdown: false, others: [], account: a.name,
        capital: viewCapital.now(), pledged: 0, allTime: viewCapital.pnl };
    }
    const single = view.id !== PERSONAL ? lines.find(l => l.id === view.id) : null;
    const main = single || lines.find(l => l.id === "Kite") || lines[0];
    const others = single ? [] : lines.filter(l => l !== main && (l.pct !== main.pct || l.add !== main.add || Math.abs(l.amount - main.amount) >= 1));
    return { ...main, drawdown: scale < 1, others, account: single ? view.label : others.length ? main.name : null, capital: viewCapital.now(),
      pledged: view.id === PERSONAL || view.id === "Kite" ? pledgedNow : 0, allTime: viewCapital !== capital ? viewCapital.pnl : null };
  }, [settings, shell.ddScale, viewCapital, capital, view.label, view.id, view.accounts, ownUsdView, kiteLive]);
  // The prop accounts together, on each firm's clock; today for what you're looking at (all prop, a firm, an account)
  const propShell = useMemo(() => {
    const live = propStates.filter(x => x.st);
    const seen = live.filter(x => view.accounts.some(a => a.id === x.acct.id));
    return { n: live.length, balance: live.reduce((s, x) => s + x.st.balance, 0), today: seen.reduce((s, x) => s + x.st.todayPnl, 0), todayCount: seen.reduce((s, x) => s + x.st.todayCount, 0) };
  }, [propStates, view]);
  const propDisp = useMemo(() => ({ mode: hideMode, cur: "$", cap: propShell.balance }), [hideMode, propShell.balance]);

  // ── What needs you (lib/needs.js): the dashboard card, the 🔔 and the daily review all read this ──
  const reviewing = reviewOn(settings), reviewSince = reviewSinceOf(settings);
  // The bias for the week or the month not set on every market (#75): a slim bar on the Dashboard, a dot on Review.
  // Not while looking at a member's journal: theirs to set.
  const biasDue = viewing ? null : biasReminder(settings, today(), istWeekday());
  // Ideas past your limits right now (#54): risk if every stop hits, leverage, trades today on one idea (on prop, the
  // funded accounts together, as the Dashboard's card), and each prop account's daily limit if every stop hits
  const ideasDay = today(); // a new day: capital at the new day's open
  const ideas = useMemo(() => {
    const list = tview.filter(t => !isPlan(t) && worldOfTrade(t) === world);
    if (world !== "prop") return ideasOver({ trades: list, settings, opts: exposureOpts(settings, capital, kiteLive) });
    const funded = fundedTogether(worldAccounts(settings, "prop"));
    return ideasOver({ trades: list, ideaTrades: list.filter(t => funded.ids.has(platformOf(t))), settings, opts: exposureOpts(settings, capital, null, { propTotal: funded.size }), propStates });
  }, [tview, world, settings, capital, kiteLive, propStates, ideasDay]); // eslint-disable-line react-hooks/exhaustive-deps
  // Trades the Kite sync missed (needs.js kiteMissed): asked for as a tradebook upload, on the Dashboard, the bell and Import
  const missedDay = today(); // a new day: yesterday's snapshot no longer speaks for today
  const missed = useMemo(() => propOnly ? null : kiteMissed({ trades, fills, kiteLive }), [trades, fills, kiteLive, propOnly, missedDay]); // eslint-disable-line react-hooks/exhaustive-deps
  // Typed exits Kite's later record disagrees with (one question each), and the month waiting to be closed
  const kiteQuestions = useMemo(() => propOnly ? [] : kiteConflicts(fills, ignored, settings), [fills, ignored, settings, propOnly]);
  const monthDue = useMemo(() => propOnly ? null : monthToClose({ fills, ignored, settings, trades }), [fills, ignored, settings, trades, propOnly, missedDay]); // eslint-disable-line react-hooks/exhaustive-deps
  const needs = useMemo(() => needsYouItems({ trades: tview.filter(t => !isPlan(t) && worldOfTrade(t) === world), kiteLive: world === "prop" ? null : kiteLive, reviews: world === "prop" ? null : reviews,
    propStates: world === "prop" ? propStates : [], ledger: world === "prop" ? ledgerOf(settings) : [], reviewSince: reviewing ? reviewSince : null, ideas, missed: world === "prop" ? null : missed, questions: world === "prop" ? [] : kiteQuestions, monthDue: world === "prop" ? null : monthDue }), [tview, world, kiteLive, reviews, propStates, settings, reviewing, reviewSince, ideas, missed, kiteQuestions, monthDue]);
  // ── Kite's own book (#77): the month's trading capital to set, a capital Kite can't cover, statement lines to sort ──
  const kiteBookOn = world === "personal" && !viewing && !propOnly && accountsOf(settings).some(a => a.id === "Kite" && !a.archived)
    && (!!kiteLive || tview.some(t => platformOf(t) === "Kite"));
  const kiteLedger = kiteBookOn ? ledgerOf(settings) : null;
  const kiteNow = kiteBookOn ? suggestCapital({ settings, ledger: kiteLedger, trades: tview, fills, kiteLive, model: capital.account("Kite"), setDate: today() }) : null;
  const overBy = kiteBookOn ? overKite({ capitalNow: capital.account("Kite").now(), suggestion: kiteNow, pledged: pledgedMarginOf(kiteLive) }) : 0;
  const unsortedN = kiteBookOn ? notSorted(kiteLedger).length : 0;
  const monthLong = (ym) => new Date(`${ym}-15T00:00:00Z`).toLocaleString("en-IN", { month: "long", timeZone: "UTC" });
  const bookItems = !kiteBookOn ? [] : [
    // Monthly once it's a habit: the first set is at a month close (or Recalculate), then the bell asks each 1st
    ...(capitalDue(kiteLedger) && kiteLedger.some(e => e.type === "capital-set") ? [{ kind: "capital-set", text: `Set ${monthLong(today().slice(0, 7))}'s trading capital`, action: "Set", level: "amber" }] : []),
    ...(overBy > 0 ? [{ kind: "capital-over", text: `Your trading capital is ${hideMode === "hidden" ? "more" : `${fmt(overBy)} more`} than Kite holds. Recalculate?`, action: "Recalculate", level: "red" }] : []),
    ...(unsortedN ? [{ kind: "not-sorted", text: `${unsortedN} line${unsortedN !== 1 ? "s" : ""} from Kite's funds statement to sort`, action: "Sort" }] : []),
  ];
  // The sheet: { date it's set from, month whose close it reads (the bell's: last month), title }
  const [capSheet, setCapSheet] = useState(null);
  const openCapital = (mode) => {
    const t = today();
    setCapSheet(mode === "month" ? { date: `${t.slice(0, 7)}-01`, month: shiftMonth(t.slice(0, 7), -1), title: `Trading capital for ${monthLong(t.slice(0, 7))}` }
      : { date: t, month: null, title: "Recalculate trading capital" });
  };
  const otherWorld = world === "prop" ? "personal" : "prop";
  const otherReview = useMemo(() => reviewing ? toReview(tview.filter(t => !isPlan(t) && worldOfTrade(t) === otherWorld), reviewSince).length : 0, [tview, otherWorld, reviewing, reviewSince, settings.bias, settings.dailyBiasFrom, settings.biasMarketsFrom]); // eslint-disable-line react-hooks/exhaustive-deps
  const reviewItem = needs.find(x => x.kind === "review") || null;
  const kiteToday = kiteNeedsLogin && kiteSnooze !== today() && [1, 2, 3, 4, 5].includes(istWeekday());
  // The review bar is the daily review's one place on screen: while it shows, the bell and Needs you leave it out, so
  // the same nudge isn't said four times (DB1)
  const barShown = reviewing && (!!reviewItem || otherReview > 0);
  const offBar = (list) => barShown ? list.filter(x => x.kind !== "review") : list;
  const bellItems = offBar([
    ...(kiteToday && world === "personal" ? [{ kind: "kite", text: "Log in to Zerodha to sync today", action: "Log in", level: "amber" }] : []),
    ...bookItems,
    ...needs,
    ...(otherReview ? [{ kind: "review", world: otherWorld, since: reviewSince, text: `${otherReview} ${otherWorld} trade${otherReview !== 1 ? "s" : ""} to review`, action: "Open" }] : []),
  ]);
  // Skipped trades leave the daily review for good, but stay counted as skipped in the weekly review
  const skipReview = (w) => {
    const ids = new Set(toReview(tview.filter(t => !isPlan(t) && worldOfTrade(t) === w), reviewSince).map(t => t.id));
    if (!ids.size) return;
    setTrades(prev => prev.map(t => ids.has(t.id) ? { ...t, reviewSkipped: true } : t));
    notify(`${ids.size} trade${ids.size !== 1 ? "s" : ""} skipped`, { label: "Undo", fn: () => setTrades(prev => prev.map(t => ids.has(t.id) ? { ...t, reviewSkipped: undefined } : t)) });
  };
  const turnOffReview = () => {
    setSettings(prev => ({ ...prev, reviewReminder: false }));
    notify("Daily review off", { label: "Undo", fn: () => setSettings(prev => ({ ...prev, reviewReminder: true })) });
  };

  const pageInfo = PAGES[page] || PAGES.dashboard;
  // The phone strip's day: the dashboard opens on Today without changing the period it remembers
  const [dashAt, setDashAt] = useState(0);
  const [dashStart, setDashStart] = useState(null);
  const go = (p) => { setPage(p); setDashStart(null); window.scrollTo({ top: 0 }); };
  // Offline (#84) is reached from More, not Personal's chips: the rail on a computer, the header's ⋯ on a phone. It opens
  // Personal on Offline (its dashboard, or the journal if you're there); Personal's All is still Kite + Offline.
  const offlineOn = !propOnly && accountsOf(settings).some(a => a.id === "Offline" && !a.archived);
  const onOffline = world === "personal" && account === "Offline";
  const openOffline = () => {
    setWorld("personal"); setViews(v => ({ ...(v && typeof v === "object" ? v : {}), personal: "Offline" }));
    if (page !== "dashboard" && page !== "trades") go("dashboard");
  };
  const moreItems = [
    offlineOn && { id: "offline", label: "Offline", icon: "book", sub: "Its own trades, capital and risk", current: onOffline, onPick: openOffline },
    { id: "settings", label: "Settings", icon: "sliders", onPick: () => setModal("settings") },
  ].filter(Boolean);
  const openDay = () => { go("dashboard"); setDashStart("today"); setDashAt(Date.now()); };
  // Settings, opened at a section (Import's "Settings → Your data")
  const [settingsAt, setSettingsAt] = useState(null);
  const openSettingsAt = (section) => { setSettingsAt(section); setModal("settings"); };
  const [journalPreset, setJournalPreset] = useState(null);
  // Review mode: the trades still to review in a world, in the order they closed, fixed when it opens
  const [reviewMode, setReviewMode] = useState(null);
  const [journalReviewing, setJournalReviewing] = useState(false); // the journal shows Needs review: it is the review
  // { start, asListed }: from one trade, in the journal's own order (a trade opened full screen, then swiped through)
  const openReview = (w, ids = null, { start = null, asListed = false } = {}) => {
    const pick = ids ? new Set(ids) : null;
    const list = asListed && ids ? ids.filter(id => tview.some(t => t.id === id))
      : (pick ? tview.filter(t => pick.has(t.id)) : toReview(tview.filter(t => !isPlan(t) && worldOfTrade(t) === w), reviewSince))
        .sort((a, b) => cmp(closedDate(a), closedDate(b)) || cmp(closedAt(a), closedAt(b))).map(t => t.id);
    if (!list.length) return false;
    setReviewMode({ ids: list, world: w, start });
    return true;
  };
  const updateTrade = (id, fields) => setTrades(prev => prev.map(t => t.id === id ? { ...t, ...fields } : t));
  const updateTradeAndReflag = (id, fields) => reflag(prev => prev.map(t => t.id === id ? { ...t, ...fields } : t));
  const [accFocus, setAccFocus] = useState(null); // the account the Accounts screen opens on
  const openAccounts = useCallback((id = null) => { setAccFocus(typeof id === "string" ? id : null); setModal("accounts"); }, []);
  const onNeed = (item) => {
    // Review nudges cover the whole world, so the journal opens on its overview
    if (item.kind === "review") {
      // Review opens the first trade straight away, one per screen (JR3, BI1)
      const w = item.world || world;
      if (openReview(w)) return;
      if (w !== world) setWorld(w);
      setViews(v => ({ ...(v && typeof v === "object" ? v : {}), [w]: w === "prop" ? PROP : PERSONAL }));
      setJournalPreset({ reviewOnly: true, since: item.since, at: Date.now() }); go("trades");
    }
    else if (item.kind === "stops") { setAccount(world === "prop" ? PROP : PERSONAL); setJournalPreset({ noStopOnly: true, since: item.since, at: Date.now() }); go("trades"); }
    else if (item.kind === "account") openAccounts(item.account);
    else if (item.kind === "ledger") openAccounts("ledger");
    else if (item.kind === "view") setAccount(item.account);
    else if (item.kind === "close") document.getElementById("open-positions")?.scrollIntoView({ behavior: "smooth", block: "center" });
    else if (item.kind === "kite-missed") go("import");
    else if (item.kind === "month-close") { go("import"); setTimeout(() => document.getElementById("month-close")?.scrollIntoView({ behavior: "smooth", block: "start" }), 120); }
    else if (item.kind === "kite-question") { go("dashboard"); setTimeout(() => document.getElementById("kite-questions")?.scrollIntoView({ behavior: "smooth", block: "center" }), 120); }
    // the Exposure card: the account a daily-limit alert is about, else every account in the world (on prop, the funded
    // ones together)
    else if (item.kind === "exposure") {
      setAccount(item.account || (world === "prop" ? PROP : PERSONAL)); go("dashboard");
      setTimeout(() => document.getElementById("exposure")?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
    }
    else if (item.kind === "weekly") setModal("weekly");
    else if (item.kind === "monthly") setModal("monthly");
    else if (item.kind === "kite") kiteLogin();
    else if (item.kind === "capital-set") openCapital("month");
    else if (item.kind === "capital-over") openCapital("now");
    else if (item.kind === "not-sorted") openAccounts("kite-book");
  };
  // ── Kite's funds statement (#77): its lines into the ledger, matched or waiting to be sorted; a DP charge onto the
  // trade that sold that day ──
  const importStatement = (files) => {
    const cur = latest.current.data;
    const plan = planStatement({ ledger: ledgerOf(cur.settings), trades: cur.trades, files });
    setSettings(prev => applyStatement(prev, plan));
    if (plan.dp.length) {
      const dp = new Map(plan.dp);
      setTrades(prev => prev.map(t => dp.has(t.id) ? { ...t, dpCharge: dp.get(t.id) } : t));
    }
    return plan;
  };
  const sortLedger = (id, choice) => setSettings(prev => sortEntry(prev, id, choice));
  const setTradingCapital = (date, amount, sug = null) => {
    setSettings(prev => setCapital(prev, { date, amount, z: sug?.Z ?? null, w: sug?.W ?? null }));
    notify(`Trading capital set from ${fmtDay(date)}`);
  };
  const capSug = capSheet ? suggestCapital({ settings, ledger: ledgerOf(settings), trades: tview, fills, kiteLive, model: capital.account("Kite"), month: capSheet.month, setDate: capSheet.date }) : null;
  const setCapFromSheet = (v) => setTradingCapital(capSheet.date, v, capSug);
  // ── MT5 reports (lib/mt5.js) ──
  // plan: { report, account (id, or null for a new one), patch (fields for the account), tz }
  const importMt5 = (plan) => {
    const { report, patch } = plan;
    const cur = latest.current.data;
    const id = plan.account || newAccountId();
    const tz = patch.tz || accountById(cur.settings, id)?.tz || "ny";
    const built = buildTrades(report, { account: id, tz });
    const res = mergeMt5(cur.trades, built, { account: id, ignored: cur.ignored });
    const own = isOwnUsd(accountById(cur.settings, id)); // Exness: your own money, Personal; no prop payouts
    // Payouts: matched to money already recorded (#78), a FundedNext cycle's settlement included (worked out with the
    // report's trades in), else added
    const acctNow = { ...(accountById(cur.settings, id) || {}), ...patch, id };
    const settled = own ? [] : (safeAccountState(acctNow, res.trades, ledgerOf(cur.settings), cur.settings)?.settlements || []);
    const pm = own ? { add: {}, patch: {}, matched: 0 } : matchPayouts(report, id, cur.settings, tz, settled);
    const payouts = { ...pm.add, ...pm.patch };
    // what's open at the report's time (nothing open is $0): today's, and newer than what you typed, or it's left alone
    const at = report.floating != null && report.generated ? reportMs(report.generated, tz) : null;
    const was = cur.settings.floating?.[id];
    const floating = !own && at && srvToday(tz, at) === srvToday(tz) && !(was?.at >= at) ? { v: report.floating, at, src: "report" } : null;
    setSettings(prev => ({
      ...prev,
      accounts: { ...(prev.accounts || {}), [id]: { ...(prev.accounts?.[id] || {}), ...patch } },
      ...(Object.keys(payouts).length ? { ledger: { ...(prev.ledger || {}), ...payouts } } : {}),
      ...(floating ? { floating: { ...(prev.floating || {}), [id]: floating } } : {}),
    }));
    if (res.trades !== cur.trades) reflag(res.trades);
    setViews(v => ({ ...(v && typeof v === "object" ? v : {}), [own ? "personal" : "prop"]: id }));
    setWorld(own ? "personal" : "prop");
    return { ...res, payouts: Object.keys(pm.add).length, payoutsMatched: pm.matched, account: id };
  };
  // Trades pasted from the firm's dashboard (lib/paste.js), already built for their account
  const importPaste = ({ account: id, built }) => {
    const cur = latest.current.data;
    const res = mergeMt5(cur.trades, built, { account: id, ignored: cur.ignored });
    if (res.trades !== cur.trades) reflag(res.trades);
    // Trades pasted from before the account's start: it started with its first trade, not the day it was added (its
    // cockpit counts trades from its start). Also for an older page pasted after a newer one (prop.js startToInclude).
    const acct = accountById(cur.settings, id), first = built.map(t => (t.srvOpen || "").slice(0, 10) || t.date).filter(isDay).sort()[0];
    const start = acct?.start ? startToInclude(acct, cur.trades, first) : null;
    if (start) setSettings(prev => ({ ...prev, accounts: { ...(prev.accounts || {}), [id]: { ...(prev.accounts?.[id] || {}), start } } }));
    setViews(v => ({ ...(v && typeof v === "object" ? v : {}), prop: id }));
    return res;
  };
  // A challenge phase passed: archive it and open the next phase's account in the same run
  const passAccount = (a, next) => {
    const order = 10 + accountsOf(settings).filter(x => x.order < 90).length;
    const nid = newAccountId();
    setSettings(prev => ({ ...prev, accounts: { ...(prev.accounts || {}),
      [a.id]: { ...(prev.accounts?.[a.id] || {}), status: "passed", archived: true },
      // the next phase keeps your risk per trade; a funded account starts at 1% (change either in Accounts & capital)
      // it keeps when the challenge was bought and its payout plan, which some firms' rules depend on
      ...(next ? { [nid]: { name: next.name, kind: "prop", cur: "$", firm: a.firm, program: a.program, phase: next.phase, size: a.size, split: a.split, run: a.run, start: today(), status: "active", order,
        bought: a.bought || a.start || today(), ...(a.payoutPlan ? { payoutPlan: a.payoutPlan } : {}),
        risk: next.phase === "funded" ? 1 : riskOn(settings, a).per } } : {}),
    } }));
    if (next) setAccount(nid);
    notify(next ? `${a.name} passed · ${next.name} added` : `${a.name} marked passed`);
  };
  // What's open on a prop account now, typed in its cockpit (MT5's Profit); null clears it
  const setFloating = (id, v) => setSettings(prev => ({ ...prev, floating: { ...(prev.floating || {}), [id]: v == null ? null : { v, at: Date.now(), src: "typed" } } }));
  const failAccount = (a) => {
    setSettings(prev => ({ ...prev, accounts: { ...(prev.accounts || {}), [a.id]: { ...(prev.accounts?.[a.id] || {}), status: "failed", archived: true } } }));
    if (account === a.id) setAccount(PROP);
    notify(`${a.name} marked failed and archived — its trades stay`);
  };
  // "Payout received" (#78): the ₹ that reached your bank. On a FundedNext cycle account it never moves the balance (the
  // cycle's settlement did); elsewhere its $ is what left the account, as any payout's
  // A payout an MT5 report brought in, still waiting for its ₹ (from 3 days after to 10 before, its $ the same where it's
  // what left the account): the rupees go on it, never a second payout.
  const addPayout = (acct, { date, amount, usd, settles }) => {
    const cycle = rulesOf(acct).settle === "cycle";
    const raw = latest.current.data.settings.ledger || {};
    const twin = Object.entries(raw).filter(([, e]) => e && e.type === "payout" && e.account === acct.id && !(+e.amount > 0) && +e.usd > 0 && isDay(e.date)
      && daysBetween(e.date, date) >= -3 && daysBetween(e.date, date) <= 10 && (cycle || !(+usd > 0) || Math.abs(+e.usd - +usd) <= 1))
      .sort((a, b) => Math.abs(daysBetween(a[1].date, date)) - Math.abs(daysBetween(b[1].date, date)))[0];
    if (twin) {
      setSettings(prev => ({ ...prev, ledger: { ...(prev.ledger || {}), [twin[0]]: { ...twin[1], amount: +amount } } }));
      notify(`${fmt(+amount)} added to the $${(+twin[1].usd).toLocaleString("en-US")} payout from the MT5 report`);
      return;
    }
    setSettings(prev => ({ ...prev, ledger: { ...(prev.ledger || {}), [newLedgerId()]: { type: "payout", account: acct.id, date, amount: +amount, ...(+usd > 0 ? { usd: +usd } : {}), ...(cycle ? { received: true } : {}), ...(cycle && settles ? { settles } : {}) } } }));
    notify(`Payout of ${fmt(+amount)} saved`);
  };
  const propActions = { pass: passAccount, fail: failAccount, open: openAccounts, view: setAccount, floating: setFloating, payout: addPayout };
  const dateLabel = fmtToday();
  const editingPlan = planEditing ? trades.find(x => x.id === planEditing && isPlan(x)) || null : null;
  const savePlanEdit = (patch) => {
    if (!editingPlan) return;
    setTrades(prev => prev.map(x => x.id === editingPlan.id && isPlan(x) ? editPlan(x, patch) : x));
    setPlanEditing(null);
    notify("Plan updated");
  };

  // The World switch: Personal · Prop, and Members once you (the owner) have any: each member's journal, read-only,
  // opened in this tab (a reload, about a second) on the one you looked at last. Your pending edits are saved first.
  // Members' own apps are Prop only, with no switch.
  const memberIds = viewing ? (viewing.owner ? viewing.members : []) : cloud.enabled && cloudInfo?.role === "owner" && Array.isArray(cloudInfo.members) ? cloudInfo.members : [];
  const worldTabs = viewing ? (viewing.owner ? [...WORLDS, ["members", "Members"]] : null) : propOnly ? null : memberIds.length ? [...WORLDS, ["members", "Members"]] : WORLDS;
  const leaving = useRef(false);
  const goMember = async (id) => {
    if (leaving.current) return;
    leaving.current = true;
    // Your trades on this device first (settings and reviews are saved as they change; the cloud upload still pending
    // goes up when you're back). If that save fails, stay: leaving now would lose those edits.
    const saved = viewing ? true : await saveNow.current().catch(() => false);
    if (!saved) { leaving.current = false; notify("Couldn't save your latest changes on this device, so you're staying here. Try again in a moment."); return; }
    openMember(id);
  };
  const pickWorld = (w) => {
    if (w === "members") return viewing ? undefined : goMember(lastMember(memberIds));
    if (viewing) return leaveMembers(w);
    setWorld(w);
  };

  return (
    <div className={cx("shell", world === "prop" && "prop", !!viewing && "viewing")} data-world={world}>
      <a href="#main" className="skip">Skip to content</a>

      {!isMobile && (
        <nav className="sidebar" aria-label="Main">
          <div className="brand">
            <Logo size={34} />
            <div><div className="brand-name">NSF<sup>2</sup></div><div className="brand-sub">{STUDENT ? "Learn" : "NotSoFolio Alpha"}</div></div>
          </div>
          {worldTabs && <Segmented label="World" variant="accent" className={cx("world-switch", worldTabs.length > 2 && "three")} options={worldTabs} value={viewing ? "members" : world} onChange={pickWorld} />}
          {viewing && <MemberBar viewing={viewing} onOpen={goMember} />}
          <Btn variant="primary" icon="plus" block onClick={() => setQuickAdd({ prefill: null })} style={{ marginBottom: 14, justifyContent: "flex-start" }}>
            New trade <kbd style={{ marginLeft: "auto" }}>N</kbd>
          </Btn>
          {MAIN_NAV.map(id => [id, PAGES[id]]).map(([id, p]) => (
            <button key={id} type="button" className="nav-item" aria-current={page === id ? "page" : undefined} onClick={() => go(id)}>
              <Icon name={p.icon} />{p.label}
              {id === "trades" && reviewItem && !barShown && <span className="count" aria-label={`${reviewItem.count} to review`}>{reviewItem.count}</span>}
            </button>
          ))}
          <div className="nav-section">Review</div>
          <button type="button" className="nav-item" aria-current={page === "review" ? "page" : undefined} onClick={() => go("review")} data-nav-review><Icon name="check" />Daily review{biasDue && <span className="bias-due-dot" role="img" aria-label="bias not set" title="Bias for the week or month not set" data-bias-dot />}</button>
          <button type="button" className="nav-item" onClick={() => setModal("weekly")}><Icon name="review" />Weekly review</button>
          <button type="button" className="nav-item" onClick={() => setModal("monthly")}><Icon name="calendar" />Monthly review</button>
          {offlineOn && <>
            <div className="nav-section">More</div>
            <button type="button" className="nav-item" aria-current={onOffline ? "true" : undefined} onClick={openOffline} data-nav-offline><Icon name="book" />Offline</button>
          </>}

          <div className="side-foot">
            {/* focusable, since it scrolls on a short screen with many prop accounts */}
            <div className="side-summary" tabIndex={0} role="region" aria-label="Summary">
              {world === "prop" ? <PropSide settings={settings} trades={tview} view={view} propStates={propStates} disp={propDisp} adherence={shell.adherence} streak={shell.streak}
                onView={(id) => { setAccount(id); if (page !== "dashboard" && page !== "trades") go("dashboard"); }} /> : <>
                <RiskSummary risk={risk} shown={capShown} hideMode={hideMode} />
                {/* One line, and only once there's something to count (ST2, ST5) */}
                {shell.adherence != null && (
                  <div className="side-stats" data-side-stats>
                    <span title="Clean trades, all time">Adherence<b style={{ color: shell.adherence >= 80 ? C.green : C.amber }}>{pct(shell.adherence)}</b> all time</span>
                    <span>Clean streak<b style={{ color: shell.streak >= 5 ? C.green : undefined }}>{shell.streak}</b></span>
                  </div>
                )}
              </>}
            </div>
            {!viewing && ( // a member's journal isn't synced from here (their sync time is in the Members box up top)
              <button type="button" className="nav-item" data-sync-row onClick={() => setModal("settings")} title={sync.msg || undefined}>
                <span style={{ position: "relative", display: "flex" }}><Icon name={sync.state === "off" ? "cloudOff" : "cloud"} />{sync.state !== "off" && <span aria-hidden="true" style={{ position: "absolute", right: -2, bottom: -1, width: 8, height: 8, borderRadius: 8, background: syncColor(sync.state), boxShadow: `0 0 0 2px ${C.surface}` }} />}</span>
                <span style={{ fontSize: 13, lineHeight: 1.3 }}>{SYNC_LABELS[sync.state]}{sync.state === "ok" && cloud.syncedAt ? ` · ${fmtClock(cloud.syncedAt)}` : ""}
                  {kiteLive?.syncedAt && <span className="nav-sub">{kiteNeedsLogin ? "Kite · login needed" : `Kite synced ${fmtClock(kiteLive.syncedAt)}`}</span>}
                </span>
              </button>
            )}
            {/* Two short rows side by side, so the sidebar fits a laptop screen; the amounts switch is in the header (ST2) */}
            <div className="nav-pair">
              <button type="button" className="nav-item" onClick={() => openAccounts()} aria-label="Accounts & capital" title="Accounts & capital"><Icon name="layers" />Accounts</button>
              <button type="button" className="nav-item" onClick={() => setModal("settings")}><Icon name="sliders" />Settings</button>
            </div>
          </div>
        </nav>
      )}

      <div className="main">
        <header className={cx("topbar", world === "personal" && "has-strip")}>
          {isMobile ? (
            <div className="row" style={{ gap: 10, minWidth: 0 }}>
              <Logo size={28} />
              <h1 className="sr-only">{pageInfo.label}</h1>
              {worldTabs && <Segmented label="World" variant="accent" className={cx("world-switch", worldTabs.length > 2 && "three")} options={worldTabs} value={viewing ? "members" : world} onChange={pickWorld} />}
            </div>
          ) : (
            <div><h1 className="page-title">{pageInfo.label}</h1><div className={cx("page-date", !!viewing && "viewing")}>{viewing ? `${memberName(viewing.id)}'s journal · ${viewing.error ? "couldn't load" : "read-only"}` : dateLabel}</div></div>
          )}
          {isMobile ? (
            <div className="row" style={{ gap: 2 }}>
              <button type="button" className="nsf-icon-btn" onClick={cycleDisplay} aria-label={`Amounts shown as ${DISPLAY_NAMES[hideMode]}. Tap to change.`} title={`Amounts: ${DISPLAY_NAMES[hideMode]}`}>
                {hideMode === "hidden" ? <Icon name="eyeOff" /> : <span className="tnum" style={{ fontSize: 15, fontWeight: 700, color: hideMode === "numbers" ? C.textM : C.accent }}>{(propOnly || world === "prop") && hideMode === "numbers" ? "$" : DISPLAY_MODES.find(([k]) => k === hideMode)[1]}</span>}
              </button>
              {["error", "auth", "conflict"].includes(sync.state) && (
                <button type="button" className="nsf-icon-btn" onClick={() => setModal("settings")} aria-label={`${SYNC_LABELS[sync.state]}. Open settings.`} style={{ color: syncColor(sync.state) }}><Icon name="cloud" /></button>
              )}
              <Bell count={bellItems.length} onOpen={() => setModal("notifications")} />
              {/* More holds Offline and Settings; NSF² Learn (no Offline) keeps the plain Settings button */}
              {moreItems.length > 1 ? <IconBtn icon="more" label="More" onClick={() => setModal("more")} aria-haspopup="dialog" data-more-btn /> : <IconBtn icon="sliders" label="Settings" onClick={() => setModal("settings")} />}
            </div>
          ) : null}
          {world === "personal" && <RiskStrip risk={risk} capital={risk.capital} shown={capShown} setShown={setCapShown} hideMode={hideMode} atRisk={atRisk}
            today={ownUsdView ? ownToday : { net: shell.todayNet, count: shell.todayCount }} room={ownUsdView ? null : shell.roomToday} rCap={ownUsdView ? null : pdisp.cap} onOpenDay={openDay} />}
          {isMobile ? null : (
            <div className="row" style={{ gap: 28 }}>
              {shell.resultRun && (
                // A fact about your last trades, said plainly and in a neutral colour: a run only once there is one (DB9)
                <div className="header-kpi" data-result-run={`${shell.resultRun.n}${shell.resultRun.win ? "W" : "L"}`}>
                  <div className="k">{shell.resultRun.n > 1 ? "Last results" : "Last trade"}</div>
                  <div className="v tnum">{shell.resultRun.n > 1 ? `${shell.resultRun.n} ${shell.resultRun.win ? "wins" : "losses"} in a row` : shell.resultRun.win ? "A win" : "A loss"}</div>
                </div>
              )}
              {world === "prop" ? (
                <div className="header-kpi">
                  <div className="k">Today · {view.id === PROP ? "prop" : view.label}{propShell.todayCount ? ` · ${propShell.todayCount} closed` : ""}</div>
                  <div className="v tnum" style={{ color: tone(propShell.today) }}>{propShell.todayCount ? amt(propShell.today, propDisp, { signed: true }) : "—"}</div>
                </div>
              ) : null /* Personal: today is on the strip under the header (#77) */}
              {/* Prop amounts are all in $: the switch says so, as a member's always has (DB10). Here, not the sidebar, so the
                  sidebar fits a laptop screen (ST2) */}
              <Segmented label="Show amounts as" className="header-amounts" options={propOnly || world === "prop" ? DISPLAY_MODES.map(([k, l]) => [k, k === "numbers" ? "$" : l]) : DISPLAY_MODES} value={hideMode} onChange={setHideMode} />
              <Bell count={bellItems.length} onOpen={() => setModal("notifications")} />
            </div>
          )}
        </header>

        <main id="main" tabIndex={-1} className={cx("content", page === "import" && "narrow")}>
          <div key={page} className="page-enter">
          {degraded && (
            <Alert color={C.red} role="alert" style={{ marginBottom: 16 }}>
              <b>This device couldn't open its saved trades.</b> Nothing has been changed or synced. Reload to try again; if it keeps happening, restart the browser.
              <div className="row" style={{ gap: 8, marginTop: 10 }}><Btn size="sm" variant="accent" icon="refresh" onClick={() => window.location.reload()}>Reload</Btn></div>
            </Alert>
          )}
          {saveFailed && !degraded && (
            <Alert color={C.red} role="alert" style={{ marginBottom: 16 }}>
              <b>This device couldn't save your latest changes.</b> Its storage is full or blocked{cloud.enabled ? ", but they're still going to your cloud copy" : ""}. Export a backup now to be safe.
              <div className="row" style={{ gap: 8, marginTop: 10 }}><Btn size="sm" variant="accent" icon="download" onClick={() => exportData()}>Export backup</Btn></div>
            </Alert>
          )}
          {conflict && (
            <Alert color={C.red} icon="cloud" role="alert" style={{ marginBottom: 16 }}>
              <b>This device and the cloud both changed.</b> The cloud copy was updated{conflict.updatedAt ? ` at ${fmtClock(Date.parse(conflict.updatedAt))}` : ""} with {conflict.data?.trades?.length ?? 0} trades; this device has {trades.length}. Pick which one to keep — the other is overwritten.
              <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                <Btn size="sm" variant="accent" onClick={() => resolveConflict("cloud")}>Use cloud version</Btn>
                <Btn size="sm" variant="ghost" onClick={() => resolveConflict("device")}>Keep this device's</Btn>
              </div>
            </Alert>
          )}
          {kiteToday && (
            <Alert color={C.accent} icon="refresh" style={{ marginBottom: 16 }}>
              <b>Log in to Zerodha to sync today.</b> One login keeps Kite syncing by itself on all your devices until 6 AM tomorrow.
              <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                <Btn size="sm" variant="primary" onClick={kiteLogin}>Log in to Zerodha</Btn>
                <Btn size="sm" variant="quiet" onClick={() => setKiteSnooze(today())}>Not today</Btn>
              </div>
            </Alert>
          )}
          {reviewing && !(page === "trades" && journalReviewing) && <ReviewBar here={reviewItem} other={otherReview} world={world} onReview={(w) => onNeed({ kind: "review", world: w, since: reviewSince })} onSkip={skipReview} onTurnOff={turnOffReview} />}
          {page === "trades" && <AccountBar account={view.id} setAccount={setAccount} settings={settings} world={world} />}
          {page === "dashboard" && <BiasReminder due={biasDue} onOpen={() => go("review")} />}
          {page === "dashboard" && <Dashboard key={dashAt} startPeriod={dashStart} kiteLive={view.id === "All" || view.id === "Kite" ? kiteLive : null} onKiteSync={cloud.enabled ? kiteSync : null} kiteBusy={kiteBusy} trades={viewTrades} allTrades={tview} settings={settings} setSettings={setSettings} disp={disp} view={view} capital={viewCapital} allCapital={capital} setAccount={setAccount} needs={offBar(needs)} reviewBar={barShown} plans={plans} onCloseManual={closeManualTrade} onEditManual={editTrade} onSettle={settleKitePosition} missed={missed} kiteQuestions={world === "prop" ? [] : kiteQuestions} onAnswerKite={answerKite} onSetStop={setStop} onSetDelta={setDelta} exposureLive={world === "prop" ? null : kiteLive} twins={twins.filter(p => !p.sure)} onFoldLogged={(p) => foldLogged([p])} onDeleteTrade={deleteTrade} mtfBuys={mtfBuys} onNeed={onNeed} go={go} onAdd={() => setQuickAdd({ prefill: null })} openAccounts={openAccounts} propStates={propStates} propActions={propActions} />}
          {page === "trades" && <Journal key={journalPreset?.at || "j"} preset={journalPreset} trades={tview} view={view} capital={capital} setTrades={setTrades} reflag={reflag} settings={settings} setSettings={setSettings} disp={disp} udisp={udisp} plans={plans} onDelete={deleteTrade} onEdit={editTrade} onAdd={() => setQuickAdd({ prefill: null })} onBias={() => go("review")} go={go}
            onReviewMode={(ids, o) => openReview(world, ids, o)} onReviewFilter={setJournalReviewing} />}
          {page === "import" && <Import world={world} settings={settings} onImportMt5={importMt5} onImportPaste={importPaste} currentAccount={views?.prop} disp={propDisp} capOf={usdCapOf} kite={{ live: kiteLive, busy: kiteBusy, sync: kiteSync, cloudOn: cloud.enabled }} openSettings={(section) => openSettingsAt(section)} trades={trades} fills={fills} ignored={ignored} onImportFills={applyKiteFills} onImportBook={importTradebook} onKiteIgnored={setKiteIgnored} onMonthChecked={markMonth} monthDue={monthDue} notify={notify} missed={missed}
            book={world === "personal" ? { onImportStatement: importStatement, onSort: sortLedger, capital: capital.account("Kite"), kiteLive, onSetCapital: setTradingCapital, hidden: hideMode === "hidden",
              onStatementThrough: (d) => setSettings(prev => ({ ...prev, kiteStatementThrough: [prev.kiteStatementThrough, d].filter(Boolean).sort().pop() })),
              onDeclineOpening: () => setSettings(prev => ({ ...prev, kiteOpening: { ...(prev.kiteOpening || {}), declined: prev.kiteOpening?.first || true } })) } : null} />}
          {page === "review" && <ReviewPage world={world} trades={tview.filter(t => !isPlan(t) && worldOfTrade(t) === world)} settings={settings} setSettings={setSettings} reviews={reviews} reviewing={reviewing} reviewSince={reviewSince} dispOf={tradeDisp}
            onStart={(ids) => openReview(world, ids)} onWeekly={() => setModal("weekly")} onMonthly={() => setModal("monthly")} onOpenTrades={() => go("trades")} openSettings={() => setModal("settings")} />}
          {page === "calculator" && world === "prop" && <PropCalc settings={settings} propStates={propStates} trades={tview} disp={propDisp} isMobile={isMobile} onLogTrade={(pf) => setQuickAdd({ prefill: pf })} onLockPlan={plans.lock} openAccounts={openAccounts} go={go} viewIds={view.world === "prop" ? view.accounts.map(a => a.id) : []} />}
          {page === "calculator" && world !== "prop" && <Calculator settings={settings} setSettings={setSettings} trades={tview} disp={pdisp} capital={capital} pledged={pledgedMarginOf(kiteLive)} isMobile={isMobile} ddScale={shell.ddScale} onLogTrade={(pf) => setQuickAdd({ prefill: pf })} onLockPlan={plans.lock} openAccounts={openAccounts} onSetStop={setStop} />}
          </div>
        </main>
      </div>

      {isMobile && (
        <nav className="tabbar" aria-label="Main">
          {["dashboard", "trades"].map(id => (
            <button key={id} type="button" className="tab" aria-current={page === id ? "page" : undefined} onClick={() => go(id)}><Icon name={PAGES[id].icon} size={21} />{PAGES[id].label}</button>
          ))}
          <button type="button" className="tab-add" aria-label="Add a trade" onClick={() => setQuickAdd({ prefill: null })}><Icon name="plus" size={24} strokeWidth={2.2} /></button>
          {["calculator", "review"].map(id => (
            <button key={id} type="button" className="tab" aria-current={page === id ? "page" : undefined} onClick={() => go(id)}><Icon name={PAGES[id].icon} size={21} />{id === "calculator" ? "Calc" : PAGES[id].label}
              {id === "review" && biasDue && <span className="bias-due-dot" role="img" aria-label="bias not set" title="Bias for the week or month not set" data-bias-dot />}</button>
          ))}
        </nav>
      )}

      {quickAdd && <QuickAdd key={quickAdd.editing?.id || "new"} world={world} trades={trades} settings={settings} prefill={quickAdd.prefill} editing={quickAdd.editing} fromPlan={!!quickAdd.planId} isMobile={isMobile} onClose={closeQuickAdd} onImport={viewing ? null : () => { closeQuickAdd(); go("import"); }} onSave={(t) => {
        if (quickAdd.editing) reflag(prev => prev.map(x => x.id === t.id ? { ...x, ...t } : x));
        else if (quickAdd.planId) reflag(prev => linkPlan([t, ...prev], quickAdd.planId, t.id));
        else reflag(prev => [t, ...prev]);
        closeQuickAdd();
        notify(quickAdd.editing ? `${t.stockName} updated` : t.status === "Open" ? `${t.stockName} saved as open` : `${t.stockName} saved`);
      }} />}
      {reviewMode && <ReviewMode ids={reviewMode.ids} start={reviewMode.start} trades={tview} settings={settings} setSettings={setSettings} capital={capital} dispOf={tradeDisp} update={updateTrade} updateAndReflag={updateTradeAndReflag}
        onClose={() => setReviewMode(null)} onWeekly={reviewMode.world === "prop" ? null : () => { setReviewMode(null); setModal("weekly"); }} />}
      {modal === "keys" && <KeysModal onClose={() => setModal(null)} />}
      {capSheet && <CapitalSheet sug={capSug} title={capSheet.title} eyebrow="Kite" onSet={setCapFromSheet} onClose={() => setCapSheet(null)} hidden={hideMode === "hidden"} />}
      {modal === "settings" && <SettingsModal at={settingsAt} member={STUDENT || cloudInfo?.role === "member"} capShown={capShown} setCapShown={setCapShown} cloudCtl={cloudCtl} settings={settings} capitalNow={capital.now()} oneR={world === "personal" && risk.cur !== "$" ? { amount: risk.oneR, name: risk.name } : null} weekCapital={capital.on(weekStart())} onSave={(patch) => {
        if (!Object.keys(patch).length) return;
        setSettings(prev => ({ ...prev, ...patch }));
        // a new daily limit: the overtrading flags follow it now, not at the next load
        if ("maxTradesDay" in patch || "propMaxTradesDay" in patch) setTrades(prev => reflagAll(prev, { ...settingsRef.current, ...patch }));
        notify("Settings saved");
      }} hideMode={hideMode} setHideMode={setHideMode} onClose={() => { setModal(null); setSettingsAt(null); }} onExport={() => exportData()} backup={backup} notify={notify} openAccounts={openAccounts}
        data={{ trades, fills, ignored, onImport: () => { setModal(null); setSettingsAt(null); go("import"); }, onReflag: () => { reflag(trades); notify("Behaviour flags re-analysed"); }, onRestore: restoreDeletedKite, onClearKite: clearKite, onClearAll: clearAll }} />}
      {modal === "accounts" && <AccountsModal focus={accFocus} world={world} settings={settings} trades={tview} capital={capital} kiteLive={kiteLive} mtfBuys={mtfBuys} propActions={propActions}
        kiteBook={kiteBookOn || ledgerOf(settings).some(e => e.type === "capital-set") ? { onSort: sortLedger, onRecalculate: () => openCapital("now"), hidden: hideMode === "hidden" } : null} onChange={(fn) => setSettings(prev => fn(prev))} onClose={() => { setModal(null); setAccFocus(null); }} notify={notify} />}
      {editingPlan && <PlanEditor key={editingPlan.id} plan={editingPlan} account={accountById(settings, editingPlan.platform)} onSave={savePlanEdit} onClose={() => setPlanEditing(null)} />}
      {modal === "monthly" && <MonthlyReviewModal trades={tview} settings={settings} disp={pdisp} capital={capital} reviews={reviews} onSave={(key, form) => { setReviews(r => ({ ...r, [key]: { ...form, completedAt: new Date().toISOString() } })); notify("Monthly review saved"); }} onClose={() => { setSettings(s => ({ ...s, reviewShownDate: today() })); setModal(null); }} />}
      {modal === "more" && <MoreMenu items={moreItems} onClose={() => setModal(null)} />}
      {modal === "notifications" && <NotificationsModal items={bellItems} onAction={onNeed} onClose={() => setModal(null)} onOpen={(m) => setModal(m)} />}
      {modal === "weekly" && <WeeklyReviewModal trades={tview} settings={settings} setSettings={setSettings} disp={pdisp} capital={capital} reviews={reviews} onSave={(key, form) => { setReviews(r => ({ ...r, [key]: { ...form, completedAt: new Date().toISOString() } })); notify("Weekly review saved"); }} onClose={() => { store.set("nsf_weekly_snooze", today()); setModal(null); }} onOpenTrades={() => { setModal(null); go("trades"); }} />}
      {isMobile && viewing && <MemberBar viewing={viewing} mobile onOpen={goMember} />}
      {update.ready && (
        <div className="update-bar" role="status" data-update>
          <span>A new version is ready</span>
          <Btn size="sm" variant="primary" onClick={() => window.location.reload()}>Reload</Btn>
          <IconBtn icon="x" label="Later" className="sm" onClick={update.later} />
        </div>
      )}
      <div className="sr-only" role="status" aria-live="polite">{toast?.msg || ""}</div>
      {toast && (
        <div className="toast" key={toast.key}>
          <Icon name="check" size={17} /><span>{toast.msg}</span>
          {toast.action ? <Btn size="sm" variant="accent" onClick={() => { toast.action.fn(); setToast(null); }}>{toast.action.label}</Btn> : <span style={{ width: 6 }} />}
        </div>
      )}
    </div>
  );
}
