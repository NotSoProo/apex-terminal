import { useState, useCallback } from "react";
import { accountIdsOf, bookById } from "../books/index.js";
import { accountsOf, PERSONAL, PROP, worldOfTrade, WORLDS } from "../lib/accounts.js";
import { cmp } from "../lib/dates.js";
import { toReview } from "../lib/review.js";
import { isPlan } from "../lib/plans.js";
import { closedDate, closedAt } from "../lib/trades.js";
import { PAGES } from "./boot.js";

// Moving around: pages, Offline under More, review mode, and what a nudge opens (from App.jsx, #84 3a)
export function useNavigation({ page, setPage, setModal, world, setWorld, account, setAccount, setViews, propOnly, settings, tview, reviewSince, kiteLogin, openCapital }) {
  const pageInfo = PAGES[page] || PAGES.dashboard;
  // The phone strip's day: the dashboard opens on Today without changing the period it remembers
  const [dashAt, setDashAt] = useState(0);
  const [dashStart, setDashStart] = useState(null);
  const go = (p) => { setPage(p); setDashStart(null); window.scrollTo({ top: 0 }); };
  // Offline (#84) is reached from More, not Personal's chips: the rail on a computer, the header's ⋯ on a phone. It opens
  // Personal on Offline (its dashboard, or the journal if you're there); Personal's All is still Kite + Offline.
  // What the book is (its account, world, label) comes from its file (src/books/offline, #84 3c)
  const offline = bookById("offline"), offlineAcct = accountIdsOf(offline)[0];
  const offlineOn = !propOnly && accountsOf(settings).some(a => a.id === offlineAcct && !a.archived);
  const onOffline = world === offline.world && account === offlineAcct;
  const openOffline = () => {
    setWorld(offline.world); setViews(v => ({ ...(v && typeof v === "object" ? v : {}), [offline.world]: offlineAcct }));
    if (page !== "dashboard" && page !== "trades") go("dashboard");
  };
  const moreItems = [
    offlineOn && { id: offline.id, label: offline.label, icon: "book", sub: offline.blurb, current: onOffline, onPick: openOffline },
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
  const [accFocus, setAccFocus] = useState(null); // the account the Accounts screen opens on
  const openAccounts = useCallback((id = null) => { setAccFocus(typeof id === "string" ? id : null); setModal("accounts"); }, [setModal]);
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
  // The World switch: Personal · Prop. Prop-only apps (NSF² Learn, a former member's device) have no switch.
  const worldTabs = propOnly ? null : WORLDS;
  const pickWorld = (w) => setWorld(w);
  return { pageInfo, dashAt, dashStart, go, offlineOn, onOffline, openOffline, moreItems, openDay, settingsAt, setSettingsAt, openSettingsAt, journalPreset, reviewMode, setReviewMode, journalReviewing, setJournalReviewing, openReview, accFocus, setAccFocus, openAccounts, onNeed, worldTabs, pickWorld };
}
