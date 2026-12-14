// Drafts over a synced entry (the day's check, the month's words), field by field: what you typed survives leaving the
// screen and another device's saves, and nothing old is written back over a newer save. Made-up answers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { adoptSaved, afterChange, formOf, loadDraft } from "../../src/lib/syncedForm.js";

const BLANK = { strengths: "", weaknesses: "", priorities: "" };

test("typing keeps only the fields you touched, each with the saved value it was typed over", () => {
  const saved = { strengths: "a", completedAt: "2026-12-15T10:00:00Z" };
  const prev = formOf(saved, BLANK), next = { ...prev, weaknesses: "w" };
  const { touched, draft } = afterChange(prev, next, {}, saved, BLANK, null, 1);
  assert.deepEqual(touched, { weaknesses: "" });
  assert.deepEqual(draft, { fields: { weaknesses: { v: "w", base: "" } }, _at: 1 });
  // typed back to what's saved: no longer yours, no draft
  assert.equal(afterChange(next, prev, touched, saved, BLANK).draft, null);
});

test("another device's save while open fills every field you haven't touched", () => {
  const form = { strengths: "a", weaknesses: "w", priorities: "" };
  const phone = { strengths: "a", priorities: "p", completedAt: "2026-12-15T15:00:00Z" };
  assert.deepEqual(adoptSaved(form, { weaknesses: "" }, phone, BLANK), { strengths: "a", weaknesses: "w", priorities: "p" });
});

test("reopening: a field stays yours only while the saved value is still the one you typed over", () => {
  // you typed weaknesses over ""; the phone then saved priorities (a field you never touched): both kept
  const draft = { fields: { weaknesses: { v: "w", base: "" } }, _at: 1 };
  const phone = { priorities: "p", completedAt: "2026-12-15T15:00:00Z" };
  assert.deepEqual(loadDraft(draft, phone, BLANK).form, { strengths: "", weaknesses: "w", priorities: "p" });
  // the phone saved weaknesses too: its value wins, your draft of that field goes
  const phone2 = { weaknesses: "phone's", completedAt: "2026-12-15T16:00:00Z" };
  const l = loadDraft(draft, phone2, BLANK);
  assert.equal(l.form.weaknesses, "phone's"); assert.deepEqual(l.touched, {});
  // a draft equal to what's saved: nothing of yours
  assert.deepEqual(loadDraft({ fields: { weaknesses: { v: "w", base: "" } } }, { weaknesses: "w" }, BLANK).touched, {});
});

test("an older flat draft: yours only if written after the last save; another form's keys kept as `old`", () => {
  const flat = { weaknesses: "w", commonMistake: "Moved my stop", _at: Date.parse("2026-12-15T12:00:00Z") };
  const before = loadDraft(flat, { completedAt: "2026-12-15T10:00:00Z" }, BLANK);
  assert.equal(before.form.weaknesses, "w"); assert.deepEqual(before.old, { commonMistake: "Moved my stop" });
  const after = loadDraft(flat, { weaknesses: "saved", completedAt: "2026-12-15T13:00:00Z" }, BLANK);
  assert.equal(after.form.weaknesses, "saved"); assert.deepEqual(after.old, { commonMistake: "Moved my stop" }, "the old text kept whatever");
  // typing keeps `old` in the draft until it's saved
  const { draft } = afterChange(after.form, { ...after.form, priorities: "p" }, {}, { weaknesses: "saved" }, BLANK, after.old, 2);
  assert.deepEqual(draft.old, { commonMistake: "Moved my stop" });
  assert.deepEqual(afterChange(after.form, after.form, {}, {}, BLANK, after.old).draft?.old, { commonMistake: "Moved my stop" });
});

test("a whole-object field per key: the day's bias is kept market by market (flattened keys)", () => {
  const blank = { "bias:XAUUSD": "", "bias:DXY": "", lesson: "" };
  const form = { "bias:XAUUSD": "right", "bias:DXY": "", lesson: "" };
  const phone = { "bias:DXY": "partly", completedAt: "2026-12-15T15:00:00Z" };
  assert.deepEqual(adoptSaved(form, { "bias:XAUUSD": "" }, phone, blank), { "bias:XAUUSD": "right", "bias:DXY": "partly", lesson: "" });
});
