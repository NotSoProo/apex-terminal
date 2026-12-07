// The review loop (lib/review.js), orders combined into one trade (lib/groups.js), "Cut before stop" and the
// daily review's to-do item (lib/needs.js). Made-up trades only.
import assert from "node:assert/strict";
import { test } from "node:test";
import { detectBehaviourFlags, reflagAll } from "../../src/lib/flags.js";
import { canCombine, combineGroups, groupSuggestions, groupTrades, ungroup } from "../../src/lib/groups.js";
import { needsYouItems } from "../../src/lib/needs.js";
import { A_PLUS_FROM, earlyExitStats, flagAnswer, isPremium, isReviewed, needsReview, pendingFlags, reviewGaps, reviewOn, reviewSinceOf, toReview } from "../../src/lib/review.js";
import { activeFlagsOf, chargesInr, chargesOf, flagText, grossOf, netOf, setRUnit } from "../../src/lib/trades.js";

const near = (a, b, tol = 0.01, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ""} expected ${b}, got ${a}`);
let n = 0;
const T = (o) => ({ id: `x${++n}`, qty: "1", multiplier: 1, direction: "Long", status: "Closed", platform: "Kite", source: "manual", market: "Nifty 50",
  stockName: "NIFTY", date: "2026-10-20", exitDate: "2026-10-20", entryTime: "10:00", exitTime: "10:30", ...o });
const flagsOf = (list, settings) => Object.fromEntries(detectBehaviourFlags(list, [], settings).map(t => [t.id, t.behaviourFlags]));

test("Cut before stop: a loser closed before its stop, not one stopped out", () => {
  const cut = T({ entry: "100", stopLoss: "90", exitPrice: "95", pnl: -5 });                    // out at 0.5R of a 1R stop
  const nearStop = T({ entry: "100", stopLoss: "90", exitPrice: "91.5", pnl: -8.5 });          // 0.85R: that's the stop, near enough
  const stopped = T({ entry: "100", stopLoss: "90", exitPrice: "95", pnl: -5, exitType: "Stopped at BE" });
  const viaSl = T({ entry: "100", stopLoss: "90", exitPrice: "95", pnl: -5, exitVia: "sl" });  // MT5 says the stop closed it
  const short = T({ direction: "Short", entry: "100", stopLoss: "110", exitPrice: "103", pnl: -3 });
  const noStop = T({ entry: "100", exitPrice: "95", pnl: -5 });
  const winner = T({ entry: "100", stopLoss: "90", exitPrice: "105", pnl: 5 });
  const f = flagsOf([cut, nearStop, stopped, viaSl, short, noStop, winner], { maxTradesDay: 99 });
  assert.deepEqual(f[cut.id], ["Cut before stop"]);
  assert.deepEqual(f[short.id], ["Cut before stop"], "shorts too");
  for (const t of [nearStop, stopped, viaSl, noStop, winner]) assert.ok(!f[t.id].some(x => x.startsWith("Cut before stop")), `${t.id} isn't a cut`);
});

test("entries logged as a P&L only are never judged and don't count towards a day's trades", () => {
  const real = [0, 1, 2].map(i => T({ entry: "100", exitPrice: "101", pnl: 1, entryTime: `1${i}:00`, exitTime: `1${i}:30` }));
  const pnlOnly = T({ direction: "", entry: "", exitPrice: "", pnl: -5000 });
  const f = flagsOf([...real, pnlOnly], { maxTradesDay: 3 });
  assert.ok(Object.values(f).every(x => x.length === 0), "three real trades and a P&L-only entry: not overtrading");
  assert.equal(needsReview(pnlOnly), false, "nothing to review on a P&L-only entry");
});

test("a flag is a question: yes counts, no (or an old dismissal) doesn't, unanswered still counts", () => {
  const t = T({ entry: "100", stopLoss: "90", exitPrice: "95", pnl: -5, behaviourFlags: ["Cut before stop (0.5R of 1R)", "Revenge trade"] });
  assert.deepEqual(reviewGaps(t), ["grade", "setup", "liquidity", "flags"]);
  assert.equal(activeFlagsOf(t).length, 2, "unanswered flags still count against adherence");
  const answered = { ...t, flagAnswers: { "Revenge trade": { a: "no", why: "planned add" }, "Cut before stop": { a: "yes" } } };
  assert.deepEqual(activeFlagsOf(answered), ["Cut before stop (0.5R of 1R)"], "'No, I had a reason' stops it counting");
  assert.deepEqual(pendingFlags(answered), []);
  assert.deepEqual(reviewGaps(answered), ["grade", "setup", "liquidity", "after exit"], "an early exit you owned asks what price did next");
  const done = { ...answered, grade: "B", setupTag: "NSS", liquidity: "No", afterExit: "stop" };
  assert.deepEqual(reviewGaps(done), []); assert.ok(isReviewed(done));
  // answers from before flags were questions
  const legacy = { ...t, dismissedFlags: ["Revenge trade"], behaviourFlags: ["Revenge trade", "Tilt re-entry (3th today)"], reentryVerdict: "genuine" };
  assert.equal(flagAnswer(legacy, "Revenge trade"), "no", "'Not a mistake' reads as no");
  assert.equal(flagAnswer(legacy, "Tilt re-entry (3th today)"), "no", "a genuine re-entry reads as no");
  assert.equal(flagAnswer({ ...legacy, reentryVerdict: "tilt" }, "Tilt re-entry (3th today)"), "yes");
  assert.deepEqual(pendingFlags(legacy), []);
  // answered by label, so an answer survives the count in the flag changing ("Overtrading (4 trades)" → "(5 trades)")
  assert.equal(flagAnswer({ behaviourFlags: ["Overtrading (5 trades)"], flagAnswers: { Overtrading: { a: "yes" } } }, "Overtrading (5 trades)"), "yes");
});

test("the stop is asked for, never required to finish a review", () => {
  const noStop = T({ entry: "100", exitPrice: "101", pnl: 1, grade: "B", setupTag: "NSS", liquidity: "Yes" });
  assert.deepEqual(reviewGaps(noStop), []); assert.ok(isReviewed(noStop));
});

test("the daily review: from where it counts, skipped trades out of it, A+ for extra size", () => {
  const a = T({ exitDate: "2026-10-19", grade: "A" }), b = T({ exitDate: "2026-10-21" }), c = T({ exitDate: "2026-10-21", reviewSkipped: true }),
    old = T({ exitDate: "2026-10-01" }), open = T({ status: "Open", exitDate: "" });
  assert.deepEqual(toReview([a, b, c, old, open], "2026-10-19").map(t => t.id), [a.id, b.id]);
  assert.equal(reviewSinceOf({}), "2026-10-19", "counts from the day it arrived");
  assert.equal(reviewSinceOf({ reviewSince: "2026-11-02" }), "2026-11-02", "…or from when it was turned back on");
  assert.equal(reviewOn({}), true); assert.equal(reviewOn({ reviewReminder: false }), false);
  assert.ok(isPremium(T({ grade: "A+", exitDate: "2027-01-05" })));
  assert.ok(isPremium(T({ grade: "A", exitDate: "2026-10-16" })), "before A+ existed, A was the top grade");
  assert.ok(!isPremium(T({ grade: "A", exitDate: A_PLUS_FROM })), "from then on, only A+ justifies extra size");
  const items = needsYouItems({ trades: [a, b, c, old], reviewSince: "2026-10-19" });
  const review = items.find(i => i.kind === "review");
  assert.equal(review.count, 2); assert.deepEqual(review.days, [["2026-10-21", 1], ["2026-10-19", 1]]);
  assert.equal(needsYouItems({ trades: [a, b], reviewSince: null }).some(i => i.kind === "review"), false, "turned off: not asked");
});

test("early exits against what price did next", () => {
  // risk 10 a point × 1: R = 10
  const cutToTarget = T({ entry: "100", stopLoss: "90", target: "130", exitPrice: "95", afterExit: "target", behaviourFlags: ["Cut before stop (0.5R of 1R)"] });
  const cutToStop = T({ entry: "100", stopLoss: "90", exitPrice: "96", afterExit: "stop", behaviourFlags: ["Cut before stop (0.4R of 1R)"] });
  const winnerNoTarget = T({ entry: "100", stopLoss: "90", exitPrice: "105", afterExit: "target", behaviourFlags: ["Closed early (0.5R of 3.0R)"] });
  const neither = T({ entry: "100", stopLoss: "90", exitPrice: "97", afterExit: "neither", behaviourFlags: ["Cut before stop (0.3R of 1R)"] });
  const unasked = T({ entry: "100", stopLoss: "90", exitPrice: "97", behaviourFlags: ["Cut before stop (0.3R of 1R)"] });
  const withReason = T({ entry: "100", stopLoss: "90", exitPrice: "97", behaviourFlags: ["Cut before stop (0.3R of 1R)"], flagAnswers: { "Cut before stop": { a: "no" } } });
  setRUnit(() => 10); // 1R = 1% of capital: ₹10 here, the same as each trade's risk (₹10 a point × 1)
  const st = earlyExitStats([cutToTarget, cutToStop, winnerNoTarget, neither, unasked, withReason, T({})]);
  setRUnit(null);
  assert.equal(st.n, 6); assert.equal(st.cuts, 5); assert.equal(st.winners, 1);
  assert.equal(st.answered, 4); assert.equal(st.unanswered, 1, "a cut you had a reason for isn't chased for an answer");
  assert.deepEqual([st.toTarget, st.toStop, st.neither, st.assumed], [2, 1, 1, 1]);
  // +3R − (−0.5R) = 3.5 · −1 − (−0.4) = −0.6 · 2 (assumed) − 0.5 = 1.5 · 0
  near(st.diffR, 4.4, 1e-9, "R left behind");
  near(st.diffMoney, 44, 1e-9, "in money, at each trade's own risk");
});

test("orders split by lot limits: one trade with the average entry, summed P&L and costs, one review", () => {
  const legs = [[91000, 1], [90960, 2], [90920, 1]].map(([p, q], i) => T({ platform: "Kite", market: "MCX Silver Mini", stockName: "SILVERM", segment: "COM",
    direction: "Short", entry: String(p), exitPrice: "90500", qty: String(q), multiplier: 5, entryTime: `10:0${i}`, exitTime: "11:00",
    ...(i === 2 ? { grade: "A+", stopLoss: "91300", failed: ["LTF"], planVsImpulse: "Plan", plannedTarget: "90000", dailyBias: "Bearish" } : {}) }));
  assert.ok(canCombine(legs));
  assert.ok(!canCombine([legs[0], T({ stockName: "GOLDM" })]), "different instruments can't be one trade");
  assert.ok(!canCombine([legs[0], { ...legs[1], direction: "Long" }]), "nor different directions");
  assert.ok(!canCombine([legs[0], { ...legs[1], status: "Open" }]), "nor an open one");
  const pnlOnly = { direction: "", entry: "", exitPrice: "", pnlOnly: true, entryTime: "00:00" };
  assert.ok(!canCombine([T({ id: "p1", ...pnlOnly }), T({ id: "p2", ...pnlOnly })]), "nor entries logged as a P&L only");
  assert.equal(groupSuggestions([T({ id: "p3", ...pnlOnly }), T({ id: "p4", ...pnlOnly })]).length, 0, "…and they're never suggested");
  const grouped = groupTrades([...legs, T({ id: "other" })], legs.map(t => t.id));
  const prim = grouped.find(t => t.id === legs[0].id);
  assert.ok(prim.groupPrimary && prim.groupId, "the first order keeps the review");
  assert.equal(prim.grade, "A+", "a grade already given to any order carries over");
  assert.equal(prim.stopLoss, "91300");
  assert.deepEqual([prim.failed, prim.planVsImpulse, prim.plannedTarget, prim.dailyBias], [["LTF"], "Plan", "90000", "Bearish"], "so do the new review answers");
  const others = grouped.filter(t => t.groupId === prim.groupId && t !== prim);
  assert.ok(others.length === 2 && others.every(t => !t.groupPrimary), "the others join the group (keeping their own notes for a split)");
  const view = combineGroups(grouped);
  assert.equal(view.length, 2);
  const c = view.find(t => t.parts);
  assert.equal(c.id, legs[0].id, "it answers to the first order's id, so edits land there");
  assert.equal(c.qty, "4");
  near(+c.entry, (91000 * 1 + 90960 * 2 + 90920) / 4, 1e-6, "size-weighted average entry");
  near(grossOf(c), legs.reduce((s, t) => s + grossOf(t), 0), 1e-6, "P&L is the sum");
  near(chargesInr(c), legs.reduce((s, t) => s + chargesInr(t), 0), 0.01, "charges are each order's, summed");
  assert.equal(chargesOf(c), c.combinedCharges);
  assert.equal(combineGroups(grouped).find(t => t.parts), c, "same orders, same object (rows and numbers stay put)");
  // edits go to the primary order and show on the combined trade
  const edited = grouped.map(t => t.id === c.id ? { ...t, setupTag: "NSS" } : t);
  assert.equal(combineGroups(edited).find(t => t.parts).setupTag, "NSS");
  assert.deepEqual(ungroup(grouped, prim.groupId).filter(t => t.groupId || t.groupPrimary), [], "split back: no group left");
});

test("prop orders combined: commission and swap add up, P&L stays in $", () => {
  const a = T({ platform: "FundingPips", market: "EUR/USD", stockName: "EURUSD", entry: "1.08", exitPrice: "1.081", qty: "1", multiplier: 100000, commission: -3, swap: -1, pnl: 100 });
  const b = T({ platform: "FundingPips", market: "EUR/USD", stockName: "EURUSD", entry: "1.0802", exitPrice: "1.081", qty: "1", multiplier: 100000, commission: -3, swap: 0, pnl: 80 });
  const c = combineGroups(groupTrades([a, b], [a.id, b.id]))[0];
  assert.equal(c.commission, -6); assert.equal(c.swap, -1);
  near(netOf(c), netOf(a) + netOf(b), 1e-6);
});

test("flags judge a combined trade as one: lot-split orders aren't overtrading", () => {
  const legs = [1, 2, 3, 4].map(i => T({ entry: "100", exitPrice: "101", pnl: 1, entryTime: `10:0${i}`, exitTime: "10:30" }));
  let list = reflagAll(legs, { maxTradesDay: 3 });
  assert.deepEqual(list.map(t => (t.behaviourFlags || [])[0] || ""), ["", "", "", "Overtrading (4th of 4 trades)"], "four separate entries: the 4th is past the limit of 3");
  list = reflagAll(groupTrades(list, legs.map(t => t.id)), { maxTradesDay: 3 });
  assert.ok(list.every(t => !(t.behaviourFlags || []).length), "one trade: nothing to flag");
  const cut = legs.map(t => ({ ...t, stopLoss: "90", exitPrice: "95", pnl: -5 }));
  list = reflagAll(groupTrades(cut, cut.map(t => t.id)), { maxTradesDay: 3 });
  const prim = list.find(t => t.groupPrimary);
  assert.deepEqual(prim.behaviourFlags, ["Cut before stop"], "the combined trade's flags live on its first order");
  assert.ok(list.filter(t => !t.groupPrimary).every(t => !(t.behaviourFlags || []).length), "the other orders carry none");
  assert.deepEqual(combineGroups(list)[0].behaviourFlags, prim.behaviourFlags);
});

test("suggestions: same account, instrument and direction, entered minutes apart", () => {
  const at = (tm, o = {}) => T({ stockName: "SILVERM", direction: "Short", entryTime: tm, ...o });
  const run = [at("10:01"), at("10:09"), at("10:20")];             // each within 15 min of the one before
  const later = at("13:00"), apart = at("15:00");
  const other = at("10:02", { stockName: "GOLDM" }), kite = [at("10:03", { source: "kite_import" }), at("10:04", { source: "kite_import" })];
  const sg = groupSuggestions([...run, later, apart, other, ...kite]);
  assert.equal(sg.length, 1);
  assert.deepEqual(sg[0].trades.map(t => t.id), run.map(t => t.id));
  assert.equal(groupSuggestions([...run], { dismissed: { [sg[0].key]: 1 } }).length, 0, "'Not one trade' is remembered");
  const grouped = groupTrades(run, run.map(t => t.id));
  assert.equal(groupSuggestions(combineGroups(grouped)).length, 0, "already one trade");
});

test("early exits show what the trade actually made in your R", () => {
  // a prop trade (no Indian charges): long 1.08 → 1.0795, 1 lot of 100,000 = −$50; its 1R is the risk planned at entry
  // (#84 3e): 1.08 → 1.079 on 100,000 = $100. A Kite trade's stays 1% of capital ($40 here would be 1% of a $4,000 account)
  const t = T({ platform: "FundingPips", market: "EUR/USD", stockName: "EURUSD", entry: "1.08", stopLoss: "1.079", exitPrice: "1.0795", qty: "1", multiplier: 100000, pnl: -50 });
  setRUnit(() => 40);
  try {
    assert.equal(flagText(t, "Cut before stop"), "Cut before stop (−0.5R)");
    assert.equal(flagText(t, "Cut before stop (0.5R of 1R)"), "Cut before stop (−0.5R)", "texts saved before read the same");
    assert.equal(flagText(t, "Cut before stop (out at 50% of the stop)"), "Cut before stop (−0.5R)");
    const win = { ...t, id: "w", exitPrice: "1.082", pnl: 200 };
    assert.equal(flagText(win, "Closed early"), "Closed early (+2R)");
    const noStop = { ...t, id: "n", stopLoss: "" };
    assert.equal(flagText(noStop, "Cut before stop"), "Cut before stop (−1.25R)", "no stop: 1% of the account stands in");
    assert.equal(flagText(t, "Overtrading (4 trades)"), "Overtrading (4 trades)", "other flags keep their text");
  } finally { setRUnit(null); }
  assert.equal(flagText(t, "Cut before stop"), "Cut before stop (−0.5R)", "a prop trade's R needs no capital: its stop gives it");
  assert.equal(flagText({ ...t, stopLoss: "" }, "Cut before stop"), "Cut before stop", "no stop and no account size: just the name");
});

test("overtrading: only the trades past your daily limit, in the order you took them (#50)", () => {
  const at = (id, entryTime, extra = {}) => T({ id, entry: "100", exitPrice: "101", pnl: 1, entryTime, exitTime: "15:00", ...extra });
  // logged out of order: the limit is 2, so the 3rd and 4th by entry time are the overtrades
  const day = [at("d", "11:40"), at("a", "09:20"), at("c", "11:05"), at("b", "10:15")];
  const flags = Object.fromEntries(reflagAll(day, { maxTradesDay: 2 }).map(t => [t.id, (t.behaviourFlags || []).filter(f => f.startsWith("Overtrading"))]));
  assert.deepEqual(flags, { a: [], b: [], c: ["Overtrading (3rd of 4 trades)"], d: ["Overtrading (4th of 4 trades)"] });
  // within the limit: nothing
  assert.ok(reflagAll(day.slice(0, 2), { maxTradesDay: 2 }).every(t => !(t.behaviourFlags || []).length));
  // the same minute: the firm's clock to the second decides; no time: after the timed ones, in the order logged
  const sec = [at("p", "10:00", { srvOpen: "2026-11-10 07:30:40" }), at("q", "10:00", { srvOpen: "2026-11-10 07:30:05" }), at("r", "10:00", { srvOpen: "2026-11-10 07:30:20" })];
  assert.deepEqual(reflagAll(sec, { maxTradesDay: 2 }).filter(t => (t.behaviourFlags || []).length).map(t => t.id), ["p"]);
  const untimed = [at("u1", ""), at("t1", "09:00"), at("u2", "00:00"), at("t2", "09:30")];
  assert.deepEqual(reflagAll(untimed, { maxTradesDay: 2 }).filter(t => (t.behaviourFlags || []).length).map(t => t.id).sort(), ["u1", "u2"]);
  // logged without times, newest first in the list (as Quick add keeps it): the last one you logged is the 4th
  const logged = [at("T4", ""), at("T3", ""), at("T2", ""), at("T1", "")];
  assert.deepEqual(reflagAll(logged, { maxTradesDay: 3 }).filter(t => (t.behaviourFlags || []).length).map(t => t.id), ["T4"]);
  // one minute, some with the firm's seconds and some without: the same order whatever the list's order
  const mixed = [at("A", "10:00", { srvOpen: "2026-11-10 07:30:30" }), at("B", "10:00"), at("C", "10:00", { srvOpen: "2026-11-10 07:30:10" })];
  const flagged = (l) => reflagAll(l, { maxTradesDay: 2 }).filter(t => (t.behaviourFlags || []).length).map(t => t.id);
  assert.deepEqual(flagged(mixed), ["A"]); assert.deepEqual(flagged([...mixed].reverse()), ["A"]);
  // one limit per world: Kite & Offline together, prop together, each with its own; Exness on its own
  const P = (id, tm) => at(id, tm, { platform: "FundedNext", cur: "$", market: "XAUUSD", stockName: "XAUUSD" });
  const worlds = [at("k1", "09:20"), at("k2", "09:40"), at("k3", "10:10"), P("p1", "20:00"), P("p2", "20:30")];
  assert.deepEqual(flagged(worlds), ["k3"], "3 personal trades past a limit of 2; prop's 2 within its own");
  assert.deepEqual(reflagAll(worlds, { maxTradesDay: 2, propMaxTradesDay: 1 }).filter(t => (t.behaviourFlags || []).length).map(t => t.id).sort(), ["k3", "p2"]);
  assert.deepEqual(reflagAll(worlds, { maxTradesDay: 5, propMaxTradesDay: 1 }).filter(t => (t.behaviourFlags || []).length).map(t => t.id), ["p2"], "prop's own limit");
  assert.ok(!reflagAll(worlds, { maxTradesDay: 1 }).find(t => t.id === "p2").behaviourFlags?.length, "prop's own default of 3, whatever yours is");
  // revenge is about you: a Kite loss booked at 10:00 and a prop entry at 10:15 are judged together
  const kLoss = at("kl", "09:30", { exitTime: "10:00", pnl: -500, exitPrice: "99" });
  const pIn = P("pr", "10:15");
  assert.ok(reflagAll([kLoss, pIn], {}).find(t => t.id === "pr").behaviourFlags.includes("Revenge trade"));
  // tilt re-entry still sees a prop day's entries on one symbol (3rd entry within an hour of a loss on it)
  const pl = (id, tm, extra) => at(id, tm, { platform: "FundedNext", cur: "$", market: "XAUUSD", stockName: "XAUUSD", ...extra });
  const tilt = [pl("x1", "09:00", { exitTime: "09:10", pnl: -50, exitPrice: "99" }), pl("x2", "09:15", { exitTime: "09:20", pnl: -50, exitPrice: "99" }), pl("x3", "09:30")];
  assert.ok(reflagAll(tilt, { propMaxTradesDay: 9 }).find(t => t.id === "x3").behaviourFlags?.some(f => f.startsWith("Tilt re-entry")), "a prop tilt re-entry is still caught");
  // a position carried in from before isn't one of the day's trades and is never flagged
  const carried = [at("x", "09:00", { carriedIn: true }), at("y", "09:30"), at("z", "10:00")];
  assert.ok(reflagAll(carried, { maxTradesDay: 2 }).every(t => !(t.behaviourFlags || []).length));
  // an answer you gave carries over: it goes by the name, not the count
  assert.equal(flagAnswer({ behaviourFlags: ["Overtrading (3rd of 4 trades)"], flagAnswers: { Overtrading: { a: "no" } } }, "Overtrading (3rd of 4 trades)"), "no");
});

