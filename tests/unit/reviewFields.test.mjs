// The review's picked-from-a-list fields (#53): several mistakes per trade, the old single mistake carried over,
// "Nothing failed" clearing the rest, the execution questions a win or a loss is asked
import test from "node:test";
import assert from "node:assert/strict";
import { executionOf, mistakesOf, REVIEW_SHEETS, toggleIn, withMistakes } from "../../src/lib/reviewFields.js";
import { REVIEW_KEYS } from "../../src/lib/constants.js";

const field = (k) => REVIEW_SHEETS.find(f => f.key === k);

test("mistakes: a list now; a trade saved with one mistake reads as a list of one", () => {
  assert.deepEqual(mistakesOf({ mistakeTag: "Booked profit too early (fear)" }), ["Booked profit too early (fear)"]);
  assert.deepEqual(mistakesOf({ mistakeTag: null }), []);
  assert.deepEqual(mistakesOf({}), []);
  assert.deepEqual(mistakesOf({ mistakes: ["A", "B"], mistakeTag: "A" }), ["A", "B"], "the list wins");
  assert.deepEqual(mistakesOf({ mistakes: [], mistakeTag: null }), [], "cleared stays cleared");
  // the pair disagrees: an older copy of the app picked a mistake (tag only), orders were combined, or a sync took the
  // list from one device and the tag from another. Nothing picked is lost.
  assert.deepEqual(mistakesOf({ mistakes: ["FOMO", "Late entry"], mistakeTag: "Oversized" }), ["Oversized", "FOMO", "Late entry"]);
  assert.deepEqual(mistakesOf({ mistakes: [], mistakeTag: "A" }), ["A"], "picked on an older copy after a clear");
  assert.deepEqual(mistakesOf({ mistakes: ["FOMO", "Late entry"], mistakeTag: "Late entry" }), ["Late entry", "FOMO"], "no doubles");
  assert.deepEqual(withMistakes(["A", "B"]), { mistakes: ["A", "B"], mistakeTag: "A" }, "older data reads the first");
  assert.deepEqual(withMistakes([]), { mistakes: [], mistakeTag: null });
  assert.ok(REVIEW_KEYS.includes("mistakes"), "kept through re-imports and on combined orders, like the rest of a review");
});

test("ticking: several at once; Nothing failed clears the rest, and anything else clears it", () => {
  const m = field("mistakes"), f = field("failed");
  assert.deepEqual(toggleIn(m, ["A"], "B"), ["A", "B"]);
  assert.deepEqual(toggleIn(m, ["A", "B"], "A"), ["B"], "ticked again: off");
  assert.deepEqual(toggleIn(f, ["LTF", "Daily"], "None"), ["None"]);
  assert.deepEqual(toggleIn(f, ["None"], "Macro"), ["Macro"]);
  assert.equal(f.when({ direction: "" }), false, "a P&L-only entry isn't asked what failed");
});

test("execution: the questions a win or a loss is asked; the draw on liquidity is asked in Finish", () => {
  assert.deepEqual(executionOf(-100).map(q => q.key), ["planVsImpulse", "filterBroken", "filterAvoid", "managed", "takeAgain"]);
  assert.deepEqual(executionOf(100).map(q => q.key), ["planVsImpulse", "filterBroken", "managed", "profitsOk", "takeAgain"]);
  assert.ok(executionOf(100).every(q => q.short), "each has a short name for its chip");
});

test("one list: the fields in order, each with what it needs", () => {
  assert.deepEqual(REVIEW_SHEETS.map(f => f.key), ["mistakes", "failed", "execution", "mood", "exitType"]);
  for (const f of REVIEW_SHEETS) {
    assert.ok(["multi", "one", "questions"].includes(f.kind), f.key);
    if (f.kind !== "questions") assert.ok(f.options.length && typeof f.get === "function" && typeof f.set === "function", f.key);
  }
  assert.equal(field("exitType").reflag, true, "the exit reason can change the flags");
  assert.deepEqual(field("mood").set(null), { mood: null });
});
