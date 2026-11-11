// The review's picked-from-a-list fields (#53): one list, so fields can be added, taken out or renamed in one place as
// the review changes. Each shows on a trade as the chips you picked; tapping it opens its sheet (a bottom sheet on a
// phone, a panel on a laptop).
//   kind  "multi"     tick any number (exclusive: the one option that clears the others, "Nothing failed")
//         "one"       pick one; tap it again to clear
//         "questions" a few yes/no-style questions, each with its own answer
//   when  (t, net) → whether the trade is asked it (What failed? needs a side; some questions only a win or a loss)
//   reflag  answering it can change the trade's behaviour flags (the exit reason does)
import { CHECKS, EXIT_TYPES, FAILED_PARTS, MISTAKE_TAGS, MOODS, NOTHING_FAILED } from "./constants.js";

/** A trade's mistakes: the list, or a trade saved before there could be several, its one mistake. The two are saved
 *  as a pair (the first mistake is the one mistake); when they disagree, the one mistake was written by something that
 *  doesn't know the list (an older copy of the app, orders combined, a sync of both edits), so it comes first and
 *  nothing picked is lost. */
export const mistakesOf = (t) => {
  const tag = t?.mistakeTag || null;
  if (!Array.isArray(t?.mistakes)) return tag ? [tag] : [];
  return tag && t.mistakes[0] !== tag ? [tag, ...t.mistakes.filter(x => x !== tag)] : t.mistakes;
};
/** Saving mistakes: the list, and the first as the one mistake older data reads */
export const withMistakes = (list) => ({ mistakes: list, mistakeTag: list[0] || null });

/** The execution questions a trade is asked (the draw on liquidity is asked in Finish) */
export const executionOf = (net) => CHECKS.filter(q => q.key !== "liquidity" && (!q.loss || net < 0) && (!q.win || net > 0));

export const REVIEW_SHEETS = [
  { key: "mistakes", label: "Mistakes", hint: "tick all that happened", kind: "multi",
    options: MISTAKE_TAGS.map(m => [m, "red"]), get: mistakesOf, set: withMistakes },
  { key: "failed", label: "What failed?", hint: "tick all that did", kind: "multi", when: (t) => !!t.direction,
    options: [...FAILED_PARTS.map(f => [f, "red"]), [NOTHING_FAILED, "green", "Nothing failed"]], exclusive: NOTHING_FAILED,
    get: (t) => t.failed || [], set: (list) => ({ failed: list }) },
  { key: "execution", label: "Execution", kind: "questions", questions: (net) => executionOf(net) },
  { key: "mood", label: "How I felt", kind: "one", options: MOODS, get: (t) => t.mood || null, set: (v) => ({ mood: v }) },
  { key: "exitType", label: "Exit reason", kind: "one", options: EXIT_TYPES, reflag: true, get: (t) => t.exitType || null, set: (v) => ({ exitType: v }) },
];

/** Ticking an option in a multi field: the new list (the exclusive one clears the rest, and is cleared by any other) */
export const toggleIn = (field, list, v) => {
  if (list.includes(v)) return list.filter(x => x !== v);
  if (field.exclusive && v === field.exclusive) return [v];
  return [...list.filter(x => x !== field.exclusive), v];
};
