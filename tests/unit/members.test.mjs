import { test } from "node:test";
import assert from "node:assert/strict";
import { LAST_MEMBER_KEY, lastMember, memberName, suggestPasscode, syncedWord } from "../../src/lib/members.js";

// A tiny localStorage for the Members tab's "last one you looked at"
const fakeStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};

test("members show by name, first letter capital", () => {
  assert.equal(memberName("bhai"), "Bhai");
  assert.equal(memberName("gf"), "Gf");
  assert.equal(memberName("a_b-2"), "A_b-2");
  assert.equal(memberName(""), "");
  assert.equal(memberName(null), "");
});

test("the Members tab opens the one you looked at last, while they're still a member", () => {
  globalThis.localStorage = fakeStorage();
  const ids = ["bhai", "gf"];
  assert.equal(lastMember(ids), "bhai", "the first time: the first one");
  localStorage.setItem(LAST_MEMBER_KEY, JSON.stringify("gf"));
  assert.equal(lastMember(ids), "gf", "then the last one you opened");
  assert.equal(lastMember(["bhai"]), "bhai", "removed since: back to the first");
  localStorage.setItem(LAST_MEMBER_KEY, "{not json");
  assert.equal(lastMember(ids), "bhai", "a damaged value is ignored");
  globalThis.localStorage = { getItem: () => { throw new Error("blocked"); } };
  assert.equal(lastMember(ids), "bhai", "storage blocked: still opens one");
  delete globalThis.localStorage;
});

test("when a member last synced, in words (Indian dates)", () => {
  const now = Date.parse("2026-11-05T12:00:00+05:30");
  const at = (s) => new Date(Date.parse(s)).toISOString();
  assert.match(syncedWord(at("2026-11-05T09:40:00+05:30"), now), /^today, /);
  assert.match(syncedWord(at("2026-11-05T00:10:00+05:30"), now), /^today, /, "just after midnight in India is today, though it's still yesterday in UTC");
  assert.equal(syncedWord(at("2026-11-04T23:50:00+05:30"), now), "yesterday");
  assert.equal(syncedWord(at("2026-11-02T10:00:00+05:30"), now), "3 days ago");
  assert.equal(syncedWord(at("2026-10-02T10:00:00+05:30"), now), "2 Oct");
  assert.equal(syncedWord(null, now), "", "never synced");
  assert.equal(syncedWord("garbage", now), "");
});

test("a suggested passcode is 12 letters and digits in three groups, no look-alikes", () => {
  for (let i = 0; i < 50; i++) {
    const p = suggestPasscode();
    assert.match(p, /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    assert.doesNotMatch(p, /[ilo01]/);
  }
});
