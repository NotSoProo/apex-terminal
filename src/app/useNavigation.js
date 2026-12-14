import { useState, useCallback } from "react";
import { accountIdsOf, bookById } from "../books/index.js";
import { accountsOf, PERSONAL, PROP, worldOfTrade } from "../lib/accounts.js";
import { addDays, cmp, shiftMonth, today, weekIdOf, weekStart } from "../lib/dates.js";
import { toReview } from "../lib/review.js";
import { isPlan } from "../lib/plans.js";
import { closedDate, closedAt, platformOf } from "../lib/trades.js";
import { PAGES } from "./boot.js";

// Moving around: pages, Offline under More, review mode, and what a nudge opens (from App.jsx, #84 3a)
export function useNavigation({ page, setPage, setModal, setReviewAt = () => {}, setCalcTab = () => {}, setInvestAt = () => {}, world, setWorld, account, setAccount, setViews, propOnly, settings, tview, reviewSince, kiteLogin, openCapital, recloseNow = () => {} }) {
  const pageInfo = PAGES[page] || PAGES.dashboard;
  // The phone strip's day: the dashboard opens on Today without changing the period it remembers
  const [dashAt, setDashAt] = useState(0);
  const [dashStart, setDashStart] = useState(null);
  // Invest opens on its own page, never on a page a step down left from last time (#84 5)
  const go = (p) => { if (p === "invest") setInvestAt("home"); setPage(p); setDashStart(null); window.scrollTo({ top: 0 }); };
  // Offline (#84) is reached from More, not Personal's chips: the rail on a computer, the header's ⋯ on a phone. It opens
  // Personal on Offline (its dashboard, or the journal if you're there); Personal's All is still Kite + Offline.
  // What the book is (its account, world, label) comes from its file (src/books/offline, #84 3c)
  const offline = bookById("offline"), offlineAcct = accountIdsOf(offline)[0];
  const offlineOn = !propOnly && accountsOf(settings).some(a => a.id === offlineAcct && !a.archived);
  const onOffline = world === offline.world && account === offlineAcct;
  const openOffline = () => {
    setWorld(offline.world); setViews(v => ({ ...(v && typeof v === "object" ? v : {}), [offline.world]: offlineAcct }));
    if (!["dashboard", "trades", "insights"].includes(page)) go("dashboard"); else window.scrollTo({ top: 0 });
  };
  // The tabs and the rail's rows (#84 4a): each opens its screen; a book's page keeps whether you were on its dashboard
  // or its journal only when you're already on that book
  const openScreen = ({ world: w, page: p, account: acc }) => {
    if (w) setWorld(w);
    if (w && acc) setViews(v => ({ ...(v && typeof v === "object" ? v : {}), [w]: acc }));
    go(p);
  };
  const [calcAt, setCalcAt] = useState(0); // the calculator opened on a tab (Options from More), remounted to read it
  const openTab = (tab) => {
    if (tab === "today") openScreen({ world: "personal", page: "dashboard", account: PERSONAL });
    else if (tab === "kite") openScreen({ world: "personal", page: "dashboard", account: "Kite" });
    else if (tab === "offline") openOffline();
    // NSF² Learn's Today (4g) is all of its accounts, whichever one you were last on
    else if (tab === "prop") openScreen({ world: "prop", page: "dashboard", ...(propOnly ? { account: PROP } : {}) });
    else if (tab === "invest") { setInvestAt("home"); openScreen({ world: "personal", page: "invest" }); }
    else if (tab === "review") go("review");
    else if (tab === "tools") go("tools");
    else if (tab === "data") go("import");
  };
  // Invest, or a page a step down from it (#84 5): activity, ledger, insights
  const openInvest = (at = "home") => { setWorld("personal"); setPage("invest"); setInvestAt(at); setDashStart(null); window.scrollTo({ top: 0 }); };
  // Review at a tab (#84 4f): the weekly and monthly reviews are its Week and Month, the day's queue its Day
  const openReviewTab = (tab, at = null) => { setReviewAt({ tab, at }); go("review"); };
  const openTool = (id) => {
    if (id === "prop") return openScreen({ world: "prop", page: "calculator" });
    setCalcTab(id === "options" ? "options" : "size"); setCalcAt(Date.now());
    openScreen({ world: "personal", page: "calculator" });
  };
  // The strip's Today: that view's dashboard on today. From Kite's or Offline's journal or insights, your ₹ books' (the book's
  // page has no day of its own, #84 4b); Exness keeps its own
  const openDay = () => {
    if (world === "personal" && (account === "Kite" || account === offlineAcct)) setViews(v => ({ ...(v && typeof v === "object" ? v : {}), personal: PERSONAL }));
    go("dashboard"); setDashStart("today"); setDashAt(Date.now());
  };
  // Settings, opened at a section (Import's "Settings → Your data")
  const [settingsAt, setSettingsAt] = useState(null);
  const openSettingsAt = (section) => { setSettingsAt(section); setModal("settings"); };
  const [journalPreset, setJournalPreset] = useState(null);
  // One trade in the book's journal, open (a book page's Trades on a phone, #84 4b)
  const openTrade = (id) => { setJournalPreset({ focus: id, at: Date.now() }); go("trades"); };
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
  // A card on a book's page: there already, scroll to it; else open the book's page first
  const toCard = (id, book, block) => {
    const scroll = () => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block });
    const target = book === "prop" ? { world: "prop", acc: null } : { world: "personal", acc: book === "offline" ? offlineAcct : "Kite" };
    const there = page === "dashboard" && world === target.world && (target.acc == null || account === target.acc);
    if (there && document.getElementById(id)) { scroll(); return; }
    openScreen({ world: target.world, page: "dashboard", account: target.acc }); setTimeout(scroll, 150);
  };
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
    // the open positions, the Kite questions and the exposure card are on a book's page (#84 4b): from Today or another
    // page, that book's first
    else if (item.kind === "close") toCard("open-positions", world === "prop" ? "prop" : item.account === offlineAcct ? "offline" : "kite", "center");
    else if (item.kind === "kite-missed") go("import");
    // the month's close is Review → Month (#84 6); a closed month that moved opens on its close, Re-close saves it again
    else if (item.kind === "month-close") openReviewTab("month", item.month || shiftMonth(today().slice(0, 7), -1));
    else if (item.kind === "month-drift") { openReviewTab("month", item.month); setTimeout(() => document.getElementById("month-closed")?.scrollIntoView({ behavior: "smooth", block: "start" }), 150); }
    else if (item.kind === "month-reclose") recloseNow(item.month, item.book);
    else if (item.kind === "kite-question") toCard("kite-questions", "kite", "center");
    // the Exposure card: the account a daily-limit alert is about, else every account in the world (on prop, the funded
    // ones together)
    else if (item.kind === "exposure") {
      // your ₹ pot's card: on Kite's page while Kite has something open, else on Offline's
      if (world !== "prop" && !item.account) {
        const openOn = (id) => tview.some(t => !isPlan(t) && t.status === "Open" && platformOf(t) === id);
        toCard("exposure", openOn("Kite") || !openOn(offlineAcct) ? "kite" : "offline", "start"); return;
      }
      setAccount(item.account || PROP); go("dashboard");
      setTimeout(() => document.getElementById("exposure")?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
    }
    else if (item.kind === "weekly") openReviewTab("week", weekIdOf(addDays(weekStart(), -7))); // last week's review
    else if (item.kind === "monthly") openReviewTab("month", shiftMonth(today().slice(0, 7), -1));
    else if (item.kind === "kite") kiteLogin();
    else if (item.kind === "capital-set") openCapital("month");
    else if (item.kind === "capital-over") openCapital("now");
    else if (item.kind === "not-sorted") openAccounts("kite-book");
  };
  return { openTrade, openTab, openTool, openInvest, openReviewTab, openScreen, calcAt, pageInfo, dashAt, dashStart, go, offlineOn, onOffline, openOffline, openDay, settingsAt, setSettingsAt, openSettingsAt, journalPreset, reviewMode, setReviewMode, journalReviewing, setJournalReviewing, openReview, accFocus, setAccFocus, openAccounts, onNeed };
}
