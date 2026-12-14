import { tabOf } from "./routes.js";
import { PROP, viewOf } from "../lib/accounts.js";

// The new layout's tabs (#84 4a). Your app: Today, Invest, Kite, Prop, Review. NSF² Learn (prop only, 4g): Today (its
// prop accounts), Trades (their dashboard and journal) and Review; the rest under More in the header.
export const tabsOf = (propOnly) => propOnly
  ? [["prop", "Today", "today"], ["prop-trades", "Trades", "list"], ["review", "Review", "checklist"]]
  : [["today", "Today", "today"], ["invest", "Invest", "bars"], ["kite", "Kite", "kite"], ["prop", "Prop", "bank"], ["review", "Review", "checklist"]];

/** The tab a screen sits under, as the tabs above name it */
export const currentTab = (a) => {
  const t = tabOf({ world: a.world, page: a.page, account: a.account });
  return a.propOnly && t === "prop" && a.page === "trades" ? "prop-trades" : t;
};
export const pickTab = (a, id) => id === "prop-trades" ? a.openScreen({ world: "prop", page: "trades" }) : a.openTab(id);
/** Trades still to review, in both worlds: the Review tab's badge. Not while the review bar shows them (DB1: one place
 *  on screen for a count) */
export const reviewCountOf = (a) => a.reviewing && !a.barShown ? (a.reviewItem?.count || 0) + (a.otherReview || 0) : 0;


// Something set up or traded on the prop side: else the dashboard's first steps (add an account, import a report)
const propInUse = (a) => (a.viewTrades || []).length > 0 || (a.propStates || []).some(x => x.st);
/** All of the prop side: the account picked is Prop itself (with one live account the view is that account either way,
 *  so the pick tells Today from the account's page) */
// (a pick for an account that's gone is all of Prop, as the address bar has it)
export const allProp = (a) => a.account !== undefined ? a.account === PROP || viewOf(a.settings, a.account, "prop").id !== a.account
  : a.view.id === PROP || a.view.id === viewOf(a.settings, PROP, "prop").id;
/** NSF² Learn's Today (#84 4g): every prop account at a glance, the review queue and a rule from the Playbook */
export const isLearnToday = (a) => !!a.propOnly && a.page === "dashboard" && a.world === "prop" && a.view.kind === "prop" && allProp(a) && propInUse(a);

// A book with its own page: Kite and Offline (#84 4b), Prop (4c). In NSF² Learn (4g) one account's page (or one firm's),
// and the insights. Your books together: Today (4d).
// Prop with nothing set up and nothing traded keeps the dashboard's first steps (add an account, import a report).
// Today (#84 4d): your books at a glance, on the personal world's "all" view
export const isBookPage = (a) => a.world === "personal" ? a.view.id === "Kite" || a.view.id === "Offline"
  : a.world === "prop" && a.view.kind === "prop" && propInUse(a) && !(a.propOnly && a.page === "dashboard" && allProp(a));
export const isTodayPage = (a) => a.world === "personal" && !a.propOnly && a.view.id === "All" && (a.page === "dashboard" || a.page === "insights");
