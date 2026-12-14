// What reviewing a trade means, and what's still missing on each one.
//
// A trade is reviewed when it has a grade, a setup, an answer to "clear draw on liquidity?", every behaviour flag
// answered ("Yes, it was" or "No, I had a reason"), and for an early exit you owned up to, what price did after you got
// out; on a prop trade on one of the bias markets, the day's bias (#51). Or when you skipped it in the daily review
// (counted, never silent). The review always asks for the stop (it
// shows what you risked, and lets the app see an exit before it) but a trade without one can still be finished.
import { activeFlagsOf, allFlagsOf, closedAt, closedDate, flagLabel, isClosed, remember, rMultipleOf, tradeRUnitOf, yourRiskOf } from "./trades.js";
import { cmp } from "./dates.js";
import { needsDailyBias } from "./bias.js";
import { gapsV2, gradeOf, isV2 } from "./reviewV2.js";

export const GRADES = ["A+", "A", "B", "C"];
// Extra size is for A+ setups. Before A+ existed, A was the top grade and meant exactly that, so trades closed before
// then keep counting A as premium; from then on only A+ does.
export const A_PLUS_FROM = "2026-10-19";
export const isPremium = (t) => { const g = gradeOf(t); return g === "A+" || (g === "A" && closedDate(t) < A_PLUS_FROM); };

// Each flag, asked as a question: what the app saw
export const FLAG_WHY = {
  "Revenge trade": "You entered within 30 minutes of booking a loss.",
  "Overtrading": "A trade past your limit for the day.",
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
  if ((t.dismissedFlags || []).some(x => flagLabel(x) === l)) return "no";
  return null;
};
export const pendingFlags = (t) => allFlagsOf(t).filter(f => !flagAnswer(t, f));
/** Early exits you said yes to (or haven't answered): the trades the "after you got out" question is for */
export const earlyExitFlag = (t) => activeFlagsOf(t).find(f => EARLY_FLAGS.has(flagLabel(f))) || null;

/** What's still missing on a trade's review: [] when done. Worked out once per trade object (an edit makes a new one);
 * the journal asks for every trade's each time it opens. Read the list, don't change it. */
const tradeGaps = (t) => remember(t, "rg", () => {
  const gaps = [];
  if (!t.grade) gaps.push("grade");
  if (!t.setupTag) gaps.push("setup");
  if (!t.liquidity) gaps.push("liquidity");
  const pending = pendingFlags(t);
  if (pending.length) gaps.push("flags");
  const early = earlyExitFlag(t);
  if (early && flagAnswer(t, early) === "yes" && !t.afterExit) gaps.push("after exit");
  return gaps;
});
// The daily bias lives with the market and the day (settings), not the trade, so it's asked after the trade's own
// answers (#51: prop trades on a market; Kite, Offline and Exness may leave it)
// From 16 Nov 2026 a trade is reviewed the new way (reviewV2.js): its own list of what's missing
export const reviewGaps = (t) => { if (isV2(t)) return gapsV2(t); const g = tradeGaps(t); return needsDailyBias(t) ? [...g, "daily bias"] : g; };
export const isReviewed = (t) => !!t.reviewSkipped || reviewGaps(t).length === 0;
export const GAP_LABEL = { grade: "grade", setup: "setup", liquidity: "draw on liquidity", "daily bias": "daily bias", stop: "your stop", flags: "flags to answer", "after exit": "after you got out", checklist: "checklist", entered: "how you entered", exit: "exit reason", target: "your target" };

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
 * you got out. Holding to the plan would have given: the move to your target (twice the risk when no target was
 * recorded), the full loss at your stop, or what you got when price did neither. diffMoney is the difference in the
 * trade's currency, diffR the same in your R (1% of the capital behind each trade). > 0: the early exits cost you that.
 */
export const earlyExitStats = (trades) => {
  const st = { n: 0, cuts: 0, winners: 0, answered: 0, unanswered: 0, toTarget: 0, toStop: 0, neither: 0, assumed: 0, diffR: 0, diffMoney: 0 };
  for (const t of trades) {
    const f = allFlagsOf(t).find(x => EARLY_FLAGS.has(flagLabel(x)));
    if (!f) continue;
    st.n++;
    if (flagLabel(f) === "Cut before stop") st.cuts++; else st.winners++;
    const moved = rMultipleOf(t), risk = yourRiskOf(t); // the exit against the trade's own stop, and your money at that stop
    if (!t.afterExit || moved == null || !risk) { if (flagAnswer(t, f) !== "no") st.unanswered++; continue; }
    st.answered++;
    let held = moved;
    if (t.afterExit === "target") {
      st.toTarget++;
      const sd = Math.abs(+t.entry - +t.stopLoss), tgt = +t.target > 0 && sd > 0 ? Math.abs(+t.target - +t.entry) / sd : null;
      if (tgt == null) st.assumed++;
      held = tgt ?? 2;
    } else if (t.afterExit === "stop") { st.toStop++; held = -1; }
    else st.neither++;
    const money = (held - moved) * risk, unit = tradeRUnitOf(t);
    st.diffMoney += money;
    if (unit) st.diffR += money / unit;
  }
  return st;
};

/** One queue across your books (#84 4d, 4f): every closed trade left to review since the review started, newest first */
export const reviewQueueOf = (trades, reviewing, reviewSince) => reviewing
  ? toReview(trades, reviewSince).sort((x, y) => cmp(closedDate(y), closedDate(x)) || cmp(closedAt(y), closedAt(x))) : [];
