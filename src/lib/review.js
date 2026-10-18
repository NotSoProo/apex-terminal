// What reviewing a trade means, and what's still missing on each one.
//
// A trade is reviewed when it has a grade, a setup, an answer to "clear draw on liquidity?", its stop, every behaviour
// flag answered ("Yes, it was" or "No, I had a reason"), and for an early exit you owned up to, what price did after you
// got out. Or when you skipped it in the daily review (counted, never silent).
import { activeFlagsOf, allFlagsOf, closedDate, flagLabel, isClosed, riskOf, rMultipleOf } from "./trades.js";

export const GRADES = ["A+", "A", "B", "C"];
// Extra size is for A+ setups. Before A+ existed, A was the top grade and meant exactly that, so trades closed before
// then keep counting A as premium; from then on only A+ does.
export const A_PLUS_FROM = "2026-10-19";
export const isPremium = (t) => t.grade === "A+" || (t.grade === "A" && closedDate(t) < A_PLUS_FROM);

// Each flag, asked as a question: what the app saw
export const FLAG_WHY = {
  "Revenge trade": "You entered within 30 minutes of booking a loss.",
  "Overtrading": "More trades that day than your limit.",
  "Added to loser": "You went back into this instrument after it lost you money today.",
  "SL not followed": "The loss went past your stop.",
  "Closed early": "You closed a winner well short of your target.",
  "Cut before stop": "You closed a loser before it reached your stop.",
  "Tilt re-entry": "A third or later entry on this instrument soon after a loss.",
  "Added in loss": "You added while the trade was against you.",
  "Size not decreasing": "An add was as big as, or bigger than, the one before.",
  "Stop not trailed after add": "You added but didn't trail the stop.",
};
export const flagWhy = (f) => FLAG_WHY[flagLabel(f)] || (flagLabel(f).startsWith("Whole runner closed") ? "You closed everything before your first partial." : "");

// Exits before the plan: what happened after you got out is the evidence for (or against) holding
export const EARLY_FLAGS = new Set(["Cut before stop", "Closed early"]);
export const AFTER_EXIT = [["target", "Hit my target"], ["stop", "Hit my stop"], ["neither", "Neither"]];

/** "yes" | "no" | null for one flag on a trade (the old tilt verdict counts as an answer) */
export const flagAnswer = (t, f) => {
  const l = flagLabel(f), a = t.flagAnswers?.[l]?.a;
  if (a) return a;
  if (l === "Tilt re-entry" && t.reentryVerdict) return t.reentryVerdict === "tilt" ? "yes" : "no";
  if ((t.dismissedFlags || []).includes(f)) return "no";
  return null;
};
export const pendingFlags = (t) => allFlagsOf(t).filter(f => !flagAnswer(t, f));
/** Early exits you said yes to (or haven't answered): the trades the "after you got out" question is for */
export const earlyExitFlag = (t) => activeFlagsOf(t).find(f => EARLY_FLAGS.has(flagLabel(f))) || null;

/** What's still missing on a trade's review: [] when done */
export const reviewGaps = (t) => {
  const gaps = [];
  if (!t.grade) gaps.push("grade");
  if (!t.setupTag) gaps.push("setup");
  if (!t.liquidity) gaps.push("liquidity");
  if (!(+t.stopLoss > 0)) gaps.push("stop"); // without it there's no R, and no way to see an exit before the stop
  const pending = pendingFlags(t);
  if (pending.length) gaps.push("flags");
  const early = earlyExitFlag(t);
  if (early && flagAnswer(t, early) === "yes" && !t.afterExit) gaps.push("after exit");
  return gaps;
};
export const isReviewed = (t) => !!t.reviewSkipped || reviewGaps(t).length === 0;
export const GAP_LABEL = { grade: "grade", setup: "setup", liquidity: "draw on liquidity", stop: "your stop", flags: "flags to answer", "after exit": "after you got out" };

/** A closed trade with a review still open (trades logged as a P&L only have nothing to review) */
export const needsReview = (t) => isClosed(t) && !!t.direction && !isReviewed(t);
/** Closed trades still to review, from a day on (the daily review counts from when it started) */
export const toReview = (trades, since = "") => trades.filter(t => closedDate(t) >= since && needsReview(t));
// The daily review counts trades closed from the day it arrived (so a history reviewed the old way doesn't nag), or
// from the day you last turned it back on
export const REVIEW_FROM = "2026-10-19";
export const reviewSinceOf = (settings) => settings?.reviewSince || REVIEW_FROM;
export const reviewOn = (settings) => settings?.reviewReminder !== false;

/**
 * Early exits (a loser cut before its stop, a winner closed well short of its target) against what price did after
 * you got out. "held" is the R holding to the plan would have given: your target's R when price went on to it (2R when
 * no target was recorded), −1R when it went on to your stop, and what you got when it did neither.
 * diffR / diffMoney > 0: the early exits cost you that much; < 0: they saved it.
 */
export const earlyExitStats = (trades) => {
  const st = { n: 0, cuts: 0, winners: 0, answered: 0, unanswered: 0, toTarget: 0, toStop: 0, neither: 0, assumed: 0, diffR: 0, diffMoney: 0 };
  for (const t of trades) {
    const f = allFlagsOf(t).find(x => EARLY_FLAGS.has(flagLabel(x)));
    if (!f) continue;
    st.n++;
    if (flagLabel(f) === "Cut before stop") st.cuts++; else st.winners++;
    const r = rMultipleOf(t);
    if (!t.afterExit || r == null) { if (flagAnswer(t, f) !== "no") st.unanswered++; continue; }
    st.answered++;
    let held = r;
    if (t.afterExit === "target") {
      st.toTarget++;
      const sd = Math.abs(+t.entry - +t.stopLoss), tgt = +t.target > 0 && sd > 0 ? Math.abs(+t.target - +t.entry) / sd : null;
      if (tgt == null) st.assumed++;
      held = tgt ?? 2;
    } else if (t.afterExit === "stop") { st.toStop++; held = -1; }
    else st.neither++;
    st.diffR += held - r;
    st.diffMoney += (held - r) * (riskOf(t) || 0);
  }
  return st;
};
