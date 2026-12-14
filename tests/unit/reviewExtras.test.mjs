// The review's additions (#84, Dec 2026): the target asked from 15 Dec and its planned R, the lists you edit, setups
// you didn't take in R, the markets the day's check asks about, the month in numbers (every rule followed vs a rule
// missed, mistakes with their cost and trigger, setups not taken), and these entries syncing one by one. Every figure is
// worked out by hand from made-up data. The clock is fixed at Wednesday 16 Dec 2026, noon in India.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-16T06:30:00Z") });
const X = await import("../../src/lib/reviewExtras.js");
const { gapsV2 } = await import("../../src/lib/reviewV2.js");
const { withBias } = await import("../../src/lib/bias.js");
const { mergeData } = await import("../../src/lib/merge.js");
const { setOwnUsdAccounts } = await import("../../src/lib/trades.js");

const near = (a, b, msg, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${msg}: expected ${b}, got ${a}`);
const ALL = { range: true, smt: true, keytime: true, ob: true, closing: true, news: true };
let n = 0;
// A made-up prop trade on the Dow (its own daily bias): $100 at the stop, so $100 is 1R
const prop = (pnl, k = {}) => ({ id: `p${++n}`, source: "manual", platform: "FundingPips", cur: "$", market: "US30", stockName: "US30", direction: "Long",
  entry: "40000", stopLoss: "39900", target: "40300", exitPrice: "40100", qty: "1", multiplier: 1, pnl, status: "Closed",
  date: "2026-12-15", exitDate: "2026-12-15", entryTime: "18:30", exitTime: "20:00", setupTag: "NSS 4H", dailyBias: "Bullish",
  checks: { ...ALL }, mood: "Calm", exitType: pnl > 0 ? "Target" : "Stop", ...k });
const S = { accounts: { FundingPips: { size: 100000, phase: "funded", program: "fp-2step" } } };

test("the target: asked from 15 Dec, its planned R against the first stop", () => {
  setOwnUsdAccounts([]);
  assert.deepEqual(gapsV2(prop(100, { target: "" }), S), ["target"]);
  assert.deepEqual(gapsV2(prop(100, { target: "", date: "2026-12-14", exitDate: "2026-12-14" }), S), [], "closed before: its review stays done");
  assert.deepEqual(gapsV2(prop(100), S), []);
  near(X.plannedROf(prop(100)), 3, "300 to the target over 100 to the stop");
  assert.equal(X.plannedROf(prop(100, { target: "39800" })), null, "a long's target below its entry");
  near(X.plannedROf(prop(100, { direction: "Short", stopLoss: "40100", target: "39850" })), 1.5, "a short");
});

test("the lists: yours where set, the starting ones elsewhere; one per line from Settings", () => {
  assert.deepEqual(X.listsOf({}), X.DEFAULT_LISTS);
  const own = X.listsOf({ reviewLists: { mistakes: ["Moved my stop", " ", "Moved my stop", "Late entry"], mindsets: [] } });
  assert.deepEqual(own.mistakes, ["Moved my stop", "Late entry"], "blank and repeated lines dropped");
  assert.deepEqual(own.mindsets, X.DEFAULT_LISTS.mindsets, "an emptied list falls back");
  assert.deepEqual(X.listFromText("Calm\n\n  Anxious \nCalm"), ["Calm", "Anxious"]);
});

test("a setup you didn't take, in R; what its form needs", () => {
  const s = { day: "2026-12-14", book: "prop", market: "EURUSD", direction: "Short", entry: "1.0532", stop: "1.0547", target: "1.0487", outcome: "target", kind: "skipped" };
  near(X.setupROf(s), 3, "45 pips to the target over 15 to the stop");
  assert.equal(X.setupROf({ ...s, outcome: "stop" }), -1);
  assert.equal(X.setupROf({ ...s, outcome: "neither" }), null);
  assert.equal(X.setupROf({ ...s, target: "1.0600" }), null, "a short's target above its entry");
  assert.deepEqual(X.setupGaps(s), []);
  assert.deepEqual(X.setupGaps({ ...s, stop: "1.0500" }), ["a stop on the right side"]);
  assert.deepEqual(X.setupGaps({ day: "x" }), ["book", "market", "day", "direction", "entry and stop", "what price did"]);
});

test("the day's check asks about the markets with a daily bias set that day", () => {
  let s = withBias({}, "2026-12-14", "XAUUSD", { daily: "Bullish" });
  s = withBias(s, "2026-12-14", "DXY", { daily: "Bearish" });
  s = withBias(s, "2026-12-14", "NIFTY", { weekly: "Bullish" }); // a weekly only: not asked
  assert.deepEqual(X.dayMarkets(s, "2026-12-14").map(m => [m.market, m.daily]), [["DXY", "Bearish"], ["XAUUSD", "Bullish"]]);
  assert.deepEqual(X.dayMarkets(s, "2026-12-15"), []);
});

test("the month in numbers: every rule followed vs a rule missed, against hand-worked figures", () => {
  // December: three trades with every line aligned (+2R, +1R, a breakeven at −0.05R that counts as a win), two with a
  // line missed (−1R each), one with the checklist half done (+1R, in the totals only); November's trade is left out
  const trades = [prop(200), prop(100), prop(-5, { exitType: "Stopped at BE" }),
    prop(-100, { checks: { ...ALL, smt: false } }), prop(-100, { checks: { ...ALL, ob: false, news: false } }),
    prop(100, { checks: { range: true } }), prop(300, { date: "2026-11-30", exitDate: "2026-11-30" })];
  const m = X.monthNumbers(trades, {}, S, "2026-12");
  assert.equal(m.all.n, 6); assert.equal(m.all.wins, 4);
  near(m.all.netR, 1.95, "2 + 1 − 0.05 − 1 − 1 + 1");
  // lines: 5 full trades × 7 = 35 answered, 3 missed → 32; the half-done one adds its daily and range (2 aligned)
  assert.equal(m.rules.answered, 37); assert.equal(m.rules.aligned, 34);
  assert.equal(m.followed.n, 3); assert.equal(m.followed.wins, 3); near(m.followed.winRate, 1, "followed"); near(m.followed.avgR, 2.95 / 3, "followed avg");
  assert.equal(m.missed.n, 2); assert.equal(m.missed.wins, 0); near(m.missed.avgR, -1, "missed avg");
});

test("mistakes: counted, costed by their trades' R, with their usual trigger; setups not taken by kind", () => {
  const a = prop(-100, { id: "ta" }), b = prop(-50, { id: "tb" }), c = prop(100, { id: "tc" });
  const reviews = {
    mistake_1: { day: "2026-12-15", tradeId: "ta", mistake: "Moved my stop", mindset: "Anxious", trigger: "Previous loss" },
    mistake_2: { day: "2026-12-15", tradeId: "tb", mistake: "Moved my stop", mindset: "Anxious", trigger: "Previous loss" },
    mistake_3: { day: "2026-12-15", tradeId: "ta", mistake: "Moved my stop", mindset: "Frustrated", trigger: "Watching P&L" }, // the same trade twice: its R once
    mistake_4: { day: "2026-12-15", mistake: "Overtraded", mindset: "Bored", trigger: "No setup, bored" },                   // the day's: no R
    mistake_5: { day: "2026-12-15", tradeId: "tc", mistake: "Chased the entry", trigger: "Missed a move" },
    mistake_6: { day: "2026-11-30", tradeId: "ta", mistake: "Moved my stop" },                                              // November
    setup_1: { day: "2026-12-10", kind: "missed", direction: "Long", entry: "100", stop: "99", target: "103", outcome: "target" },
    setup_2: { day: "2026-12-11", kind: "missed", direction: "Long", entry: "100", stop: "99", target: "103", outcome: "stop" },
    setup_3: { day: "2026-12-12", kind: "skipped", direction: "Short", entry: "100", stop: "101", target: "98", outcome: "stop" },
    setup_4: { day: "2026-12-12", kind: "skipped", direction: "Short", entry: "100", stop: "101", target: "98", outcome: "neither" },
    "week_2026-12-07": { best: "x" },
  };
  const m = X.monthNumbers([a, b, c], reviews, S, "2026-12");
  assert.deepEqual(m.mistakes.map(x => [x.mistake, x.n, x.trades, x.costR, x.trigger, x.mindset]), [
    ["Moved my stop", 3, 2, -1.5, "Previous loss", "Anxious"],
    ["Overtraded", 1, 0, null, "No setup, bored", "Bored"],
    ["Chased the entry", 1, 1, 1, "Missed a move", null],
  ]);
  assert.deepEqual(m.topTrigger, { trigger: "Previous loss", n: 2, of: 5 });
  assert.deepEqual(m.setups.missed, { n: 2, target: 1, stop: 1, neither: 0, r: 2 });
  assert.deepEqual(m.setups.skipped, { n: 2, target: 0, stop: 1, neither: 1, r: -1 });
  assert.equal(X.mistakesOfTrade(reviews, "ta").length, 3);
  assert.deepEqual(X.mistakesOnDay(reviews, "2026-12-15").map(x => x.key), ["mistake_4"]);
});

test("entries sync one by one: added on both devices both stay, deleted on one stays deleted", () => {
  const base = { trades: [], reviews: { mistake_a: { day: "2026-12-15", mistake: "Moved my stop" }, setup_b: { day: "2026-12-15", market: "X" } } };
  const phone = { trades: [], reviews: { ...base.reviews, mistake_c: { day: "2026-12-15", mistake: "Overtraded" } } };
  const laptop = { trades: [], reviews: { mistake_a: base.reviews.mistake_a, "day_2026-12-15": { lesson: "x" } } }; // deleted setup_b, added the day
  const m = mergeData(base, phone, laptop);
  assert.deepEqual(Object.keys(m.reviews).sort(), ["day_2026-12-15", "mistake_a", "mistake_c"]);
});

test("review fixes: breakeven by its net, a target on the wrong side, no future setups, day mistakes and gone trades", () => {
  // a trailed exit at net 0 is breakeven: a win
  const m = X.monthNumbers([prop(0, { exitType: "Trailed" })], {}, S, "2026-12");
  assert.equal(m.all.wins, 1);
  // a target on the wrong side of the entry isn't one: still asked
  assert.deepEqual(gapsV2(prop(100, { target: "39950" }), S), ["target"]);
  assert.deepEqual(gapsV2(prop(100, { direction: "Short", stopLoss: "40100", target: "40050" }), S), ["target"]);
  // a setup on a day still to come
  assert.deepEqual(X.setupGaps({ day: "2026-12-17", book: "kite", market: "X", direction: "Long", entry: "100", stop: "99", target: "103", outcome: "target" }), ["a day not in the future"]);
  // mistakes on the day, or on a trade that's gone: listed for the day; month says which were the day's
  const reviews = { mistake_a: { day: "2026-12-15", mistake: "Overtraded" }, mistake_b: { day: "2026-12-15", tradeId: "gone", mistake: "Overtraded" },
    mistake_c: { day: "2026-12-15", tradeId: "here", mistake: "Moved my stop" }, mistake_d: { day: "2026-12-15", tradeId: "here", mistake: "Moved my stop" } };
  assert.deepEqual(X.mistakesOnDay(reviews, "2026-12-15", new Set(["here"])).map(x => x.key), ["mistake_a", "mistake_b"]);
  const mm = X.monthNumbers([prop(-100, { id: "here" })], reviews, S, "2026-12");
  const over = mm.mistakes.find(x => x.mistake === "Overtraded");
  assert.equal(over.onDay, 1, "one of the two on the day; the other on a trade that's gone");
  assert.equal(mm.mostOften.n, 2);
});

test("the month's hint names the mistake logged most, not the costliest", () => {
  const reviews = { mistake_1: { day: "2026-12-15", tradeId: "big", mistake: "Revenge trade" },
    ...Object.fromEntries([1, 2, 3].map(i => [`mistake_s${i}`, { day: "2026-12-15", mistake: "Moved my stop" }])) };
  const m = X.monthNumbers([prop(-300, { id: "big" })], reviews, S, "2026-12");
  assert.equal(m.mistakes[0].mistake, "Revenge trade", "costliest first in the list");
  assert.equal(m.mostOften.mistake, "Moved my stop", "the hint: logged three times");
});

test("sync: the same entry changed on both devices keeps the later save; week and month reviews untouched", () => {
  const base = { trades: [], reviews: { "day_2026-12-15": { lesson: "a", completedAt: "2026-12-15T10:00:00Z" }, "2026-11": { strengths: "x" }, "week_2026-12-07": { best: "y" } } };
  const phone = { trades: [], reviews: { ...base.reviews, "day_2026-12-15": { lesson: "phone", completedAt: "2026-12-15T12:00:00Z" } } };
  const laptop = { trades: [], reviews: { ...base.reviews, "day_2026-12-15": { lesson: "laptop", completedAt: "2026-12-15T11:00:00Z" } } };
  const m = mergeData(base, phone, laptop);
  assert.equal(m.reviews["day_2026-12-15"].lesson, "phone");
  assert.deepEqual(m.reviews["2026-11"], { strengths: "x" }); assert.deepEqual(m.reviews["week_2026-12-07"], { best: "y" });
  // deleted on one, edited on the other: the edit stays
  const del = { trades: [], reviews: { "2026-11": base.reviews["2026-11"], "week_2026-12-07": base.reviews["week_2026-12-07"] } };
  assert.equal(mergeData(base, del, phone).reviews["day_2026-12-15"].lesson, "phone");
});

test("a journal's setups: its book's (one saved before books is Prop's), within its dates and setup filter", () => {
  const reviews = { setup_a: { day: "2026-12-10", book: "kite", setup: "NSS 4H" }, setup_b: { day: "2026-12-10", setup: "NSS 1H" },
    setup_c: { day: "2026-12-12", book: "prop", setup: "NSS 4H" }, setup_d: { day: "2026-11-30", book: "prop", setup: "NSS 4H" } };
  assert.deepEqual([...X.journalSetups(reviews, "kite").entries()].map(([d, l]) => [d, l.map(s => s.key)]), [["2026-12-10", ["setup_a"]]]);
  const prop = X.journalSetups(reviews, "prop", "2026-12-01", "2026-12-31");
  assert.deepEqual([...prop.keys()].sort(), ["2026-12-10", "2026-12-12"]);
  assert.deepEqual([...X.journalSetups(reviews, "prop", "", "", "NSS 4H").keys()].sort(), ["2026-11-30", "2026-12-12"]);
});
