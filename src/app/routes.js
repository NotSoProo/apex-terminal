import { useEffect, useRef, useState } from "react";
import { PERSONAL, PROP, viewOf } from "../lib/accounts.js";
import { store } from "../lib/storage.js";
import { mondayOfWeekId } from "../lib/dates.js";

// Invest's pages a step down from it (#84 5): its year's buys and sales, its ledger, its insights
export const INVEST_SUBS = ["activity", "ledger", "insights"];
// Review's tabs with an address of their own (#84 4f); Insights is a book's page
export const REVIEW_TABS = ["day", "week", "month", "playbook"];
const reviewPath = (r) => {
  const tab = REVIEW_TABS.includes(r?.tab) ? r.tab : "day";
  if (tab === "day") return "/review";
  const ok = tab === "week" ? /^\d{4}-W\d{2}$/.test(r.at || "") : tab === "month" && /^\d{4}-(0[1-9]|1[0-2])$/.test(r.at || "");
  return `/review/${tab}${ok ? `/${r.at}` : ""}`;
};

// Real addresses for each screen (#84 phase 3b; the new layout's, phase 4a). The app still runs on { world, page,
// account } (Personal or Prop, the page, the account in view); the address names the screen the way the tabs do:
//   /today            your ₹ books together (until the new Today lands, phase 4d)   /today/trades  their journal
//   /kite, /offline   a book's page                                                  /kite/trades   its journal
//                     /kite/insights  every analysis card for the book (#84 4b)
//   /prop             the prop accounts together; /prop/<account> one of them       /prop/trades[/<account>]
//                     /prop/insights[/<account>]  every analysis card (#84 4c)
//   /invest           holdings and MTF; /invest/activity, /invest/ledger, /invest/insights (#84 5)
//   /review           Review (#84 4f): the day; /review/week[/2026-W49], /review/month[/2026-11], /review/playbook.
//                     Its Insights tab is a book's All insights (/kite/insights…)
//   /tools            the tools; /tools/calculator, /tools/options, /tools/prop
//   /data             what's imported, statements and backups
// - Opening one (a link, a refresh, the installed app's back button) opens that screen.
// - Moving to another screen adds a step to the back button; picking a prop account only updates the address, so Back
//   goes to the last screen, not through every account tapped.
// - "/" opens where you left off, as it always has.
// - The addresses before the new layout (/personal/dashboard/Kite, /prop/calculator…) still open their screen.
// Vercel serves the app for these (vercel.json); offline, the service worker does (sw.js).
export const ROUTE_ROOTS = ["today", "kite", "offline", "prop", "invest", "review", "tools", "data", "personal"];
export const PAGES_ALL = ["dashboard", "trades", "insights", "calculator", "import", "review", "invest", "tools"];
// The pages whose address names the account in view; the others leave the account each world remembers as it is
export const ACCOUNT_PAGES = ["dashboard", "trades", "insights"];
// Your ₹ books with a page of their own; any other personal account shows as your books together (/today)
const BOOK_PATHS = { Kite: "kite", Offline: "offline" };
const BOOK_OF_PATH = { kite: "Kite", offline: "Offline" };
const overview = (world) => world === "prop" ? PROP : PERSONAL;
const enc = (s) => encodeURIComponent(s);

/** The address of a screen */
export const pathOf = ({ world, page, account, review = null, calcTab = "size", investAt = "home" }) => {
  if (page === "invest") return `/invest${INVEST_SUBS.includes(investAt) ? `/${investAt}` : ""}`;
  if (page === "review") return reviewPath(review);
  if (page === "import") return "/data";
  if (page === "tools") return "/tools";
  if (page === "calculator") return world === "prop" ? "/tools/prop" : calcTab === "options" ? "/tools/options" : "/tools/calculator";
  const trades = page === "trades" ? "/trades" : "";
  if (world === "prop") return `/prop${page === "insights" ? "/insights" : trades}${account && account !== PROP ? `/${enc(account)}` : ""}`;
  const book = BOOK_PATHS[account];
  // All insights is a book's (Kite, Offline); elsewhere the page in view is the dashboard
  return book ? `/${book}${page === "insights" ? "/insights" : trades}` : `/today${trades}`;
};

// The addresses before phase 4a: /<world>/<page>[/<account>]
const OLD_PAGES = ["dashboard", "trades", "calculator", "import", "review"];
function parseOld(parts) {
  const [world, page, acct] = parts;
  if (!["personal", "prop"].includes(world) || !OLD_PAGES.includes(page) || parts.length > 3 || (acct && !ACCOUNT_PAGES.includes(page))) return null;
  try { return { world, page, account: acct ? decodeURIComponent(acct) : null }; } catch { return null; }
}

/** { world, page, account } from an address, or null when it names no screen. account null: the world's overview, or
 *  (pages without an account) the one each world remembers */
export function parsePath(pathname) {
  const parts = String(pathname || "").split("/").filter(Boolean);
  if (!parts.length || parts.length > 3) return null;
  const [root, a, b] = parts;
  const dec = (s) => { try { return decodeURIComponent(s); } catch { return undefined; } }; // a broken %-escape
  const only = (n) => parts.length === n;
  switch (root) {
    case "today": return only(1) ? { world: "personal", page: "dashboard", account: null }
      : only(2) && a === "trades" ? { world: "personal", page: "trades", account: null } : null;
    case "kite": case "offline": {
      const account = BOOK_OF_PATH[root];
      return only(1) ? { world: "personal", page: "dashboard", account } : only(2) && (a === "trades" || a === "insights") ? { world: "personal", page: a, account } : null;
    }
    case "prop": {
      if (only(1)) return { world: "prop", page: "dashboard", account: null };
      // All insights on Prop, or on one account (#84 4c)
      if (a === "insights") { const acct = b ? dec(b) : null; return acct === undefined ? null : { world: "prop", page: "insights", account: acct }; }
      if (OLD_PAGES.includes(a)) {
        // /prop/trades[/<account>] is the same on both; /prop/dashboard, /prop/calculator… are the old ones
        if (a === "trades") { const acct = b ? dec(b) : null; return acct === undefined ? null : { world: "prop", page: "trades", account: acct }; }
        return parseOld(parts);
      }
      if (!only(2)) return null;
      const acct = dec(a);
      return acct === undefined ? null : { world: "prop", page: "dashboard", account: acct };
    }
    case "invest": return only(1) ? { world: "personal", page: "invest", account: null, investAt: "home" }
      : only(2) && INVEST_SUBS.includes(a) ? { world: "personal", page: "invest", account: null, investAt: a } : null;
    case "review": {
      if (only(1) || (only(2) && a === "day")) return { world: null, page: "review", account: null, review: { tab: "day", at: null } };
      if (a === "playbook") return only(2) ? { world: null, page: "review", account: null, review: { tab: "playbook", at: null } } : null;
      if (a === "week" || a === "month") {
        // a week's id or a month that exists; none: the one Review would pick
        if (b && !(a === "week" ? mondayOfWeekId(b) : /^\d{4}-(0[1-9]|1[0-2])$/.test(b))) return null;
        return { world: null, page: "review", account: null, review: { tab: a, at: b || null } };
      }
      return null;
    }
    case "data": return only(1) ? { world: null, page: "import", account: null } : null;
    case "tools":
      if (only(1)) return { world: null, page: "tools", account: null };
      if (only(2) && a === "calculator") return { world: "personal", page: "calculator", account: null, calcTab: "size" };
      if (only(2) && a === "options") return { world: "personal", page: "calculator", account: null, calcTab: "options" };
      if (only(2) && a === "prop") return { world: "prop", page: "calculator", account: null };
      return null;
    case "personal": return parseOld(parts);
    default: return null;
  }
}

/** Before the first render (main.jsx): an address that names a screen becomes the screen the app opens on */
export function applyRouteToStore(pathname = window.location.pathname) {
  const r = parsePath(pathname);
  if (!r) return null;
  store.set("nsf_page", r.page);
  if (r.world) store.set("nsf_world", r.world);
  // Review opens on the period in its address; any other address: Review's tab as you left it, on the current period
  if (r.review) store.set("nsf_review_at", r.review);
  else { const ra = store.get("nsf_review_at", null); if (ra?.at) store.set("nsf_review_at", { ...ra, at: null }); }
  if (r.calcTab) store.set("nsf_calc_tab", r.calcTab);
  if (r.investAt) store.set("nsf_invest_at", r.investAt);
  if (!ACCOUNT_PAGES.includes(r.page) || !r.world) return r;
  const views = store.get("nsf_views", null);
  store.set("nsf_views", { ...(views && typeof views === "object" ? views : { personal: PERSONAL, prop: PROP }), [r.world]: r.account || overview(r.world) });
  return r;
}

/** Which of the tabs (and the rail's other rows) a screen sits under: today, invest, kite, prop, review, offline,
 *  tools, data */
export const tabOf = ({ world, page, account }) => {
  if (page === "invest") return "invest";
  if (page === "review" || page === "insights") return "review"; // a book's All insights is Review's Insights (#84 4f)
  if (page === "import") return "data";
  if (page === "tools" || page === "calculator") return "tools";
  if (world === "prop") return "prop";
  return account === "Kite" ? "kite" : account === "Offline" ? "offline" : "today";
};

/** Keeps the address bar and the screen in step, both ways */
export function useRoute({ page, setPage, world, setWorld, account, setViews, settings, reviewAt = null, setReviewAt = () => {}, calcTab = "size", setCalcTab = () => {}, investAt = "home", setInvestAt = () => {} }) {
  // The account the screen really shows (a firm's accounts, or the world's overview when it names none here: archived,
  // removed, another world's), so the address never names one the screen doesn't
  const shown = viewOf(settings, account, world).id === account ? account : overview(world);
  const here = pathOf({ world, page, account: shown, review: reviewAt, calcTab, investAt });
  const last = useRef(null);         // the screen last written to the address bar
  const [backs, setBacks] = useState(0); // Back or Forward: counted, so the address is put right even when the screen didn't move
  const seen = useRef(0);
  useEffect(() => {
    const prev = last.current;
    last.current = { world, page, path: here };
    const popped = backs !== seen.current;
    seen.current = backs;
    if (window.location.pathname === here) return;
    try {
      // The first screen, Back or Forward (the step is already there), a prop account picked on the journal's chips, or
      // a screen the app moved to by itself. On Prop's page an account is a screen of its own (#84 4c): a step
      // Review's week or month stepped back and forth: the same tab, no step each (#84 4f)
      const tabOfPath = (p) => p.split("/").slice(0, 3).join("/");
      const sameScreen = prev && prev.page === page && ((prev.world === world && ((world === "prop" && ACCOUNT_PAGES.includes(page) && page !== "dashboard") || prev.path === here))
        || (page === "review" && tabOfPath(prev.path) === tabOfPath(here)));
      if (!prev || popped || sameScreen) history.replaceState(history.state, "", here + window.location.hash);
      else history.pushState(null, "", here);
    } catch { /* a sandboxed frame: the screen still works, the address just doesn't follow */ }
  }, [here, world, page, backs]);
  useEffect(() => {
    const onPop = () => {
      const r = parsePath(window.location.pathname);
      // nothing to change: another screen's address only (a hash, e.g. #main, steps history too)
      if (!r || pathOf({ world: r.world || last.current?.world, page: r.page, account: r.account || overview(r.world || last.current?.world), review: r.review, calcTab: r.calcTab, investAt: r.investAt }) === last.current?.path) return;
      setBacks(n => n + 1);
      if (r.world) setWorld(r.world);
      setPage(r.page);
      if (r.review) setReviewAt(r.review);
      if (r.calcTab) setCalcTab(r.calcTab);
      if (r.investAt) setInvestAt(r.investAt);
      if (ACCOUNT_PAGES.includes(r.page) && r.world) setViews(v => ({ ...(v && typeof v === "object" ? v : {}), [r.world]: r.account || overview(r.world) }));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [setWorld, setPage, setViews, setReviewAt, setCalcTab, setInvestAt]);
}
