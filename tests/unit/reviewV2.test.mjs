// The review from 16 Nov 2026: the checklist, its grade, what's missing, the costliest miss. No browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setBiasSettings, withBias } from "../../src/lib/bias.js";
import { reviewGaps, isPremium } from "../../src/lib/review.js";
import { checklistV2, costliestMisses, gapsV2, gradeOf, isV2, pickGrade, systemGrade } from "../../src/lib/reviewV2.js";
import { setRUnit } from "../../src/lib/trades.js";

const T = (o = {}) => ({ id: "t", platform: "FundingPips", cur: "$", market: "AUDUSD", stockName: "AUDUSD", direction: "Short", status: "Closed",
  entry: "1.1", stopLoss: "1.102", exitPrice: "1.098", qty: "1", multiplier: 100000, pnl: 200, date: "2026-11-17", exitDate: "2026-11-17", ...o });
const ALL = { range: true, smt: true, keytime: true, ob: true, closing: true, news: true };
// AUDUSD sold is DXY up (EURUSD has its own row since #75)
let S = withBias({}, "2026-11-16", "DXY", { macro: "Bullish", weekly: "Bullish" });
S = withBias(S, "2026-11-17", "DXY", { daily: "Bullish" });

test("from 16 Nov: the new review; before it, the old one", () => {
  assert.equal(isV2(T(), S), true);
  assert.equal(isV2(T({ date: "2026-11-13", exitDate: "2026-11-13" }), S), false);
  assert.equal(isV2(T({ date: "2026-11-10", exitDate: "2026-11-13" }), { reviewV2From: "2026-11-01" }), true, "the day can be set");
});

test("the grade: A+ all aligned, A only monthly or weekly off, B one of the six off, C two or more", () => {
  assert.equal(systemGrade(T(), S).grade, null, "blank: no grade yet");
  assert.equal(systemGrade(T(), S).answered, 1, "the day's daily is already there");
  assert.equal(systemGrade(T({ checks: ALL }), S).grade, "A+");
  const weeklyOff = withBias(S, "2026-11-16", "DXY", { weekly: "Bearish" });
  assert.equal(systemGrade(T({ checks: ALL }), weeklyOff).grade, "A", "weekly against: A, never lower on its own");
  assert.equal(systemGrade(T({ checks: { ...ALL, keytime: false } }), S).grade, "B");
  const g = systemGrade(T({ checks: { ...ALL, keytime: false, closing: false } }), S);
  assert.equal(g.grade, "C"); assert.deepEqual(g.missed.map(m => m.key), ["keytime", "closing"]);
  const dailyAgainst = withBias(S, "2026-11-17", "DXY", { daily: "Bearish" });
  assert.equal(systemGrade(T({ checks: ALL }), dailyAgainst).grade, "B", "the daily against the trade is one miss");
  const neutral = withBias(S, "2026-11-17", "DXY", { daily: "Neutral" });
  assert.equal(checklistV2(T(), neutral)[0].value, false, "a neutral daily: no bias behind the trade");
});

test("off the bias markets the trade keeps its own daily; monthly and weekly can't hold it below A+", () => {
  const cross = T({ market: "EURGBP", stockName: "EURGBP", direction: "Long" });
  assert.equal(checklistV2(cross, S)[0].value, null);
  assert.equal(systemGrade({ ...cross, dailyBias: "Bullish", checks: ALL }, S).grade, "A+");
  assert.equal(systemGrade({ ...cross, dailyBias: "Bearish", checks: ALL }, S).grade, "B");
});

test("your grade overrides the checklist's; picking the checklist's own clears it", () => {
  const t = T({ checks: ALL });
  assert.deepEqual(pickGrade(t, "B", S), { grade: "B", gradeMine: true });
  assert.equal(gradeOf({ ...t, grade: "B", gradeMine: true }, S), "B");
  assert.deepEqual(pickGrade({ ...t, grade: "B", gradeMine: true }, "B", S), { grade: null, gradeMine: undefined });
  assert.deepEqual(pickGrade(t, "A+", S), { grade: null, gradeMine: undefined });
  assert.equal(gradeOf(t, S), "A+");
  setBiasSettings(S);
  assert.equal(isPremium(t), true, "A+ for extra size, from the checklist");
  setBiasSettings(null);
});

test("reviewed: setup, the six, the stop, how you entered and the exit; notes optional", () => {
  const t = T();
  assert.deepEqual(gapsV2(t, S), ["setup", "checklist", "entered", "exit"]);
  const done = T({ setupTag: "NSS 4H", checks: ALL, mood: "Calm", exitType: "Target" });
  assert.deepEqual(gapsV2(done, S), []);
  assert.deepEqual(gapsV2({ ...done, stopLoss: "" }, S), ["stop"]);
  assert.deepEqual(gapsV2({ ...done, setupTag: "NSS" }, S), ["setup"], "an old setup name doesn't count");
  const noDaily = withBias(S, "2026-11-17", "DXY", { daily: null });
  assert.deepEqual(gapsV2(done, noDaily), ["daily bias"]);
  setBiasSettings(S);
  assert.deepEqual(reviewGaps(done), [], "the journal's gaps follow");
  assert.deepEqual(reviewGaps(T({ date: "2026-11-12", exitDate: "2026-11-12" })).includes("liquidity"), true, "an older trade: the old review");
  setBiasSettings(null);
});

test("costliest miss: what the trades that missed a row made, in R", () => {
  setRUnit(() => 1000);
  const trades = [
    // prop trades: 1R is the risk planned at entry (#84 3e), 1.1 → 1.102 on 100,000 = $200
    ...Array.from({ length: 10 }, (_, i) => T({ id: `c${i}`, pnl: i % 2 ? 495 : -500, checks: { ...ALL, closing: false } })),   // 10 misses, −0.125R
    ...Array.from({ length: 5 }, (_, i) => T({ id: `k${i}`, pnl: -480, checks: { ...ALL, keytime: false } })),                 // 5 misses, −12R
  ];
  const m = costliestMisses(trades, S);
  assert.deepEqual(m.map(x => [x.key, x.n]), [["keytime", 5], ["closing", 10]]);
  assert.equal(+m[0].r.toFixed(2), -12);
  assert.equal(+m[1].r.toFixed(3), -0.125);
  setRUnit(null);
});

test("off the bias markets, a put's daily reads the other way", () => {
  const put = { id: "bn", platform: "Kite", market: "BANKNIFTY26NOV52000PE", stockName: "BANKNIFTY26NOV52000PE", segment: "FO", direction: "Long", status: "Closed",
    entry: "300", stopLoss: "250", exitPrice: "360", qty: "30", pnl: 1800, date: "2026-11-17", exitDate: "2026-11-17", dailyBias: "Bearish", checks: ALL };
  assert.equal(systemGrade(put, S).grade, "A+", "a bought put with a bearish daily is with it");
  assert.equal(systemGrade({ ...put, direction: "Short" }, S).grade, "B", "a sold put with a bearish daily is against it");
});
