import { test } from "node:test";
import assert from "node:assert/strict";
import { memberName, suggestPasscode } from "../../src/lib/members.js";

test("members show by name, first letter capital", () => {
  assert.equal(memberName("bhai"), "Bhai");
  assert.equal(memberName("gf"), "Gf");
  assert.equal(memberName("a_b-2"), "A_b-2");
  assert.equal(memberName(""), "");
  assert.equal(memberName(null), "");
});

test("a suggested passcode is 12 letters and digits in three groups, no look-alikes", () => {
  for (let i = 0; i < 50; i++) {
    const p = suggestPasscode();
    assert.match(p, /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    assert.doesNotMatch(p, /[ilo01]/);
  }
});
