import { tabOf } from "./routes.js";

// The new layout's tabs (#84 4a). Your app: Today, Invest, Kite, Prop, Review. NSF² Learn (prop only): its Today (the
// prop accounts), Trades and Review, until its own screens land (phase 4g).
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


// A book with its own page: Kite and Offline (#84 4b), Prop (4c; NSF² Learn keeps its dashboard until 4g). Your books
// together (Today) keep the dashboard until 4d.
// Prop with nothing set up and nothing traded keeps the dashboard's first steps (add an account, import a report).
// Today (#84 4d): your books at a glance, on the personal world's "all" view
export const isBookPage = (a) => a.world === "personal" ? a.view.id === "Kite" || a.view.id === "Offline"
  : a.world === "prop" && !a.propOnly && a.view.kind === "prop" && ((a.viewTrades || []).length > 0 || (a.propStates || []).some(x => x.st));
export const isTodayPage = (a) => a.world === "personal" && !a.propOnly && a.view.id === "All" && (a.page === "dashboard" || a.page === "insights");
