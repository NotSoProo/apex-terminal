import { useCallback, useState, useEffect, useLayoutEffect, useRef } from "react";
import { autoAllowance, cloudCall, cloudError, coreOf, deviceName, otherJournalMsg, PUSH_DEBOUNCE_MS, PULL_MIN_GAP_MS, sameCore, syncCore, SYNC_TIMING, whoOf, whoseLabel, WHOSE_KEY } from "../lib/cloud.js";
import { STUDENT } from "../lib/edition.js";
import { accountFees, accountShares, ownUsdIds, worldOfTrade } from "../lib/accounts.js";
import { DEFAULT_SETTINGS } from "../lib/constants.js";
import { reflagAll } from "../lib/flags.js";
import { hasKiteFills, rebuildKite, normalizeKiteData } from "../lib/kite.js";
import { setBiasSettings } from "../lib/bias.js";
import { mergeData } from "../lib/merge.js";
import { isPlan } from "../lib/plans.js";
import { store, saveSyncBase, SYNC_BASE_KEY } from "../lib/storage.js";
import { strategyRowsOf } from "../lib/strategy.js";
import { setAccountFees, setAccountShares, setOwnUsdAccounts } from "../lib/trades.js";
import { usePersisted } from "../ui/hooks.js";

// Cloud sync: upload, download, the three-way merge, connecting, conflicts (from App.jsx, #84 3a; moved as it was)
export function useCloudSync({ big, trades, setTrades, fills, setFills, ignored, setIgnored, settings, setSettings, reviews, setReviews, kiteLive, setKiteLive, cloudInfo, setCloudInfo, degraded, saveNow, exportData, notify, movedMember }) {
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
  // useKite hands over the functions the cloud's timers and links call (push, pull, kiteSync, kiteLogin, notify)
  const setSyncFns = useCallback((fns) => { syncFns.current = fns; }, []);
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
  // ── Cloud sync ──
  useLayoutEffect(() => { latest.current = { data: { trades, fills, ignored, settings, reviews, kiteLive }, cloud }; });
  // Read-only window into the live data, for debugging and the test suite:
  // window.__nsf.data(), await window.__nsf.flush() (save to this device), await window.__nsf.sync() (upload now)
  useEffect(() => { window.__nsf = { data: () => latest.current?.data, flush: () => saveNow.current(), sync: () => syncFns.current.push() }; }, [saveNow]);
  const setBase = (version, data) => {
    syncBase.current = data ? { version, data: coreOf(data) } : null;
    saveSyncBase(syncBase.current);
  };
  // Whose journal this device holds ("owner" or "member:<id>", lib/cloud.js whoOf), learned from the cloud's replies.
  // A passcode that opens someone else's journal never merges into or uploads over theirs from here: the device can
  // only swap to their copy (yours downloads first). Uploads carry it too, and the server refuses a mismatch.
  const whoseNow = () => store.get(WHOSE_KEY, null) ?? whoOf(cloudInfo);
  // An upload: the data, and the strategy pool's rows worked out from it (#84 phase 7; no money, no words). If they
  // can't be worked out, none are sent and the cloud keeps the last ones: the sync itself never waits on the pool.
  const upBody = (data, baseVersion, force) => {
    let strategy;
    try { strategy = strategyRowsOf(data.trades, { ...DEFAULT_SETTINGS, ...data.settings }); } catch { strategy = undefined; }
    return { data, baseVersion, force, device: deviceName(), expect: whoseNow() || undefined, strategy };
  };
  const noteCloud = (res) => {
    if (res.usage || res.role) setCloudInfo(i => ({ ...(i || {}), ...(res.usage ? { usage: res.usage } : {}),
      ...(res.role ? { role: res.role, member: res.member || null, members: Array.isArray(res.members) ? res.members : [] } : {}) }));
    const w = whoOf(res);
    if (w) store.set(WHOSE_KEY, w);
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
      res = await cloudCall("PUT", cur.cloud.passcode, upBody(data, baseVersion, force));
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
    const up = await cloudCall("PUT", passcode, upBody(data, baseVersion, force));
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
  // NSF² Learn's students (its admin only): list, add or give a new passcode, remove (server: api/_lib/sync.js)
  const membersCall = async (method, query, body) => {
    const res = await cloudCall(method, cloud.passcode, body, `/api/data?members${query}`);
    if (res.status !== 200) return { ok: false, error: cloudError(res) };
    setCloudInfo(i => ({ ...(i || {}), members: (res.members || []).map(m => m.id) }));
    return { ok: true };
  };
  // Something here only the owner's journal has: Personal trades, Kite fills, your capital or your own money in/out
  const ownerDataHere = () => fills.length > 0 || trades.some(t => !isPlan(t) && worldOfTrade(t) === "personal")
    || +settings.totalCapital !== DEFAULT_SETTINGS.totalCapital || Object.values(settings.ledger || {}).some(e => e?.type === "deposit" || e?.type === "withdrawal");
  const cloudCtl = {
    cloud, sync, info: cloudInfo,
    members: STUDENT ? {
      list: () => membersCall("GET", ""),
      add: (id, passcode) => membersCall("POST", "", { id, passcode }),
      remove: (id) => membersCall("DELETE", `=${encodeURIComponent(id)}`),
    } : null,
    // Returns { ok, error?, msg?, choice? } — choice means both sides have data and the person picks how to combine
    connect: async (passcode) => {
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
  // A former member's device (#84): its passcode no longer opens anything here, so it stops asking (every wrong passcode
  // counts against its address, and a member may share yours). Whose it was stays known, so the moved note stays.
  useEffect(() => { if (movedMember && cloud.enabled) { setCloud(c => ({ ...c, enabled: false })); Promise.resolve().then(() => setSync({ state: "off" })); } }, [movedMember, cloud.enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  const resolveConflict = (which) => {
    if (!conflict) return;
    if (which === "cloud") { applyRemote(conflict.data, conflict.version, conflict.etag); notify("Loaded the cloud version"); }
    else { setConflict(null); push(true); notify("Cloud updated from this device"); }
  };
  return { cloud, setCloud, sync, setSync, conflict, latest, syncFns, setSyncFns, pushPolicy, forceNextPush, setForce, cloudCtl, resolveConflict, push, pull };
}
