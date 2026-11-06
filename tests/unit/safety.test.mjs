// Part 1 of the November 2026 audit: whose journal a device holds (lib/cloud.js), deleted prop trades staying deleted
// whichever way they come back (lib/mt5.js gone keys, lib/merge.js), an account's start moving back for older pages
// (prop.js startToInclude), an option settled at 0 (kite.js, charges.js) and files with dates written another way
// (dates.js isDay, trades.js tradeDatesOk, prop.js). Made-up accounts and trades.
import assert from "node:assert/strict";
import { test } from "node:test";
import { otherJournalMsg, whoOf, whoseLabel } from "../../src/lib/cloud.js";
import { fmtDay, isDay } from "../../src/lib/dates.js";
import { goneKeys, isPropKey, mergeMt5, ticketsGone } from "../../src/lib/mt5.js";
import { mergeData } from "../../src/lib/merge.js";
import { accountState, firmCloseDay, firmOpenDay, startToInclude } from "../../src/lib/prop.js";
import { buildKitePositions } from "../../src/lib/kite.js";
import { calcCharges } from "../../src/lib/charges.js";
import { readableTrades, tradeDatesOk } from "../../src/lib/trades.js";

test("whose journal a cloud reply is about", () => {
  assert.equal(whoOf({ role: "owner", members: ["bhai"] }), "owner");
  assert.equal(whoOf({ role: "member", member: "bhai" }), "member:bhai");
  assert.equal(whoOf({ role: "member" }), null, "a member reply that doesn't say who: unknown, never guessed");
  assert.equal(whoOf({ unchanged: true }), null);
  assert.equal(whoOf(null), null);
  assert.equal(whoseLabel("owner"), "the owner's journal");
  assert.equal(whoseLabel("member:bhai"), "Bhai's journal");
  assert.equal(whoseLabel(null), "another journal");
  assert.match(otherJournalMsg("member:gf"), /Gf's journal.*nothing was synced/);
});

// ── Deleted prop trades ──
const ACCT = "fn1";
const report = (over = {}) => ({ id: "mt5_a", source: "mt5_import", platform: ACCT, login: "5550001", positions: ["900111"], stockName: "XAUUSD", market: "XAUUSD",
  direction: "Long", entry: "2400", exitPrice: "2410", qty: "0.5", status: "Closed", pnl: 500, date: "2026-11-03", entryTime: "13:31", exitDate: "2026-11-03", exitTime: "14:00",
  srvOpen: "2026-11-03 10:01:12", srvClose: "2026-11-03 10:30:00", cur: "$", ...over });
const pasted = (over = {}) => ({ id: "paste_x", source: "paste", platform: ACCT, login: "", positions: ["row-1"], tickets: ["900111"], stockName: "XAUUSD", market: "XAUUSD",
  direction: "Long", entry: "2400", exitPrice: "2410", qty: "0.5", status: "Closed", pnl: 500, date: "2026-11-03", entryTime: "13:31", exitDate: "2026-11-03", exitTime: "14:00",
  srvOpen: "2026-11-03 10:01:40", srvClose: "2026-11-03 10:30:00", cur: "$", ...over });

test("deleting a prop trade records its tickets and a fingerprint", () => {
  const k = goneKeys(report());
  assert.deepEqual(k, ["gone:fn1:t:900111", "gone:fn1:f:mt5:XAUUSD|Long|2026-11-03 10:01|0.50#1"]);
  assert.deepEqual(goneKeys(pasted({ tickets: undefined })), ["gone:fn1:f:paste:XAUUSD|Long|2026-11-03 10:01|0.50#1"], "a pasted row without a ticket: its fingerprint");
  assert.deepEqual(goneKeys(pasted({ tickets: undefined }), ["gone:fn1:f:paste:XAUUSD|Long|2026-11-03 10:01|0.50#1"]), ["gone:fn1:f:paste:XAUUSD|Long|2026-11-03 10:01|0.50#2"],
    "a second trade like it deleted: counted");
  assert.deepEqual(goneKeys(pasted({ tickets: undefined, srvOpen: "", entryTime: "" })), [], "only its day known: nothing beyond its own key");
  assert.deepEqual(goneKeys({ source: "manual", platform: ACCT, positions: ["1"] }), [], "only imported trades");
  assert.ok(isPropKey("mt5:5550001:900111") && isPropKey("paste:fn1:row-1") && isPropKey("gone:fn1:t:1"));
  assert.ok(!isPropKey("kite:NFO:123") && !isPropKey("logged:NSE:X:2026-11-03:5") && !isPropKey("settle:NFO:X:2026-11-03:5"));
});

test("a deleted report trade isn't brought back by a paste, nor a deleted paste by the report", () => {
  // deleted the report's trade → the dashboard paste with the same ticket stays out
  let ignored = ["mt5:5550001:900111", ...goneKeys(report())];
  let r = mergeMt5([], [pasted({ id: "paste_new" })], { account: ACCT, ignored });
  assert.deepEqual([r.added, r.skipped, r.trades.length], [0, 1, 0]);
  // …and without a ticket on the pasted row, by its fingerprint (same instrument, side, open minute and size)
  r = mergeMt5([], [pasted({ id: "paste_new", tickets: undefined })], { account: ACCT, ignored });
  assert.equal(r.trades.length, 0);
  r = mergeMt5([], [pasted({ id: "paste_new", tickets: undefined, qty: "0.25" })], { account: ACCT, ignored });
  assert.equal(r.added, 1, "a different size is a different trade");
  // deleted the pasted trade → the MT5 report's trade with that ticket stays out
  ignored = ["paste:fn1:row-1", ...goneKeys(pasted())];
  r = mergeMt5([], [report({ id: "mt5_new" })], { account: ACCT, ignored });
  assert.deepEqual([r.added, r.skipped], [0, 1]);
  // a fingerprint only blocks the other way in: a second identical pasted row is its own trade
  ignored = ["paste:fn1:row-1", ...goneKeys(pasted({ tickets: undefined }))];
  r = mergeMt5([], [pasted({ id: "paste_twin", positions: ["row-2"], tickets: undefined })], { account: ACCT, ignored });
  assert.equal(r.added, 1);
  // another account's deletions don't count here
  assert.equal(ticketsGone(report(), new Set(["gone:fn2:t:900111"])), false);
});

test("deleting one trade never keeps out a different one", () => {
  // two quick trades opened in the same minute with the same size, pasted from a table without tickets; you delete one
  const A = pasted({ id: "pa", positions: ["row-a"], tickets: undefined }), B = pasted({ id: "pb", positions: ["row-b"], tickets: undefined });
  const ignored = ["paste:fn1:row-a", ...goneKeys(A)];
  // the report brings both (separate positions): only one stays out; the other matches the pasted one you kept
  let r = mergeMt5([B], [report({ id: "m1", positions: ["900111"] }), report({ id: "m2", positions: ["900112"] })], { account: ACCT, ignored });
  assert.deepEqual([r.added, r.matched, r.skipped], [0, 1, 1], "one kept out, one matched to the trade you kept");
  // delete both and both stay out
  const both = ["paste:fn1:row-a", ...goneKeys(A), "paste:fn1:row-b"]; both.push(...goneKeys(B, both));
  r = mergeMt5([], [report({ id: "m1", positions: ["900111"] }), report({ id: "m2", positions: ["900112"] })], { account: ACCT, ignored: both });
  assert.deepEqual([r.added, r.skipped], [0, 2]);
  // re-importing the same report later still keeps it out (the count isn't used up)
  const one = mergeMt5([], [report({ id: "m1", positions: ["900111"] })], { account: ACCT, ignored });
  assert.deepEqual([one.added, one.skipped], [0, 1]);
  // a trade already in the journal is updated as usual and doesn't use up the count
  r = mergeMt5([report({ id: "m2", positions: ["900112"] })], [report({ id: "m2b", positions: ["900112"] }), report({ id: "m1", positions: ["900111"] })], { account: ACCT, ignored });
  assert.deepEqual([r.added, r.skipped, r.trades.map(t => t.id)], [0, 1, ["m2"]]);
  // the report joins the deleted ticket with one you kept: it comes in, as itself
  const del = ["paste:fn1:row-1", ...goneKeys(pasted())];
  assert.deepEqual(del, ["paste:fn1:row-1", "gone:fn1:t:900111"], "a pasted row with its ticket goes by the ticket alone");
  r = mergeMt5([], [report({ id: "joined", positions: ["900111", "900112"] })], { account: ACCT, ignored: del });
  assert.equal(r.added, 1);
  assert.ok(!ticketsGone(report({ positions: ["900111", "900112"] }), new Set(del)) && ticketsGone(report(), new Set(del)));
});

test("deleted on the phone while the computer imported it again: the delete wins on sync", () => {
  const P = pasted();
  const base = { trades: [P], fills: [], ignored: [], settings: {}, reviews: {} };
  // phone: deleted the pasted trade
  const phone = { ...base, trades: [], ignored: ["paste:fn1:row-1", ...goneKeys(P)] };
  // computer: imported the report, which matched the pasted trade and became the report's record (same id)
  const matched = { ...P, ...report(), id: P.id, imp: { sl: 0 } };
  const computer = { ...base, trades: [matched] };
  let m = mergeData(base, phone, computer);
  assert.deepEqual(m.trades.map(t => t.id), [], "the report's numbers alone don't keep it");
  m = mergeData(base, computer, phone);
  assert.deepEqual(m.trades.map(t => t.id), [], "either way round");
  // the computer imported it as a new record instead
  m = mergeData(base, phone, { ...base, trades: [P, report({ id: "mt5_new" })] });
  assert.deepEqual(m.trades.map(t => t.id), [], "a new copy of a deleted trade goes too");
  // a review written on the computer meanwhile keeps it (an edit is never silently lost)
  m = mergeData(base, phone, { ...base, trades: [{ ...matched, notes: "held to plan", grade: "A" }] });
  assert.deepEqual(m.trades.map(t => t.id), [P.id]);
  // unrelated trades, and Kite, are untouched
  const other = report({ id: "mt5_other", positions: ["900222"], srvOpen: "2026-11-04 11:00:00" });
  m = mergeData(base, phone, { ...base, trades: [P, other, { id: "kite_1", source: "kite_import", platform: "Kite" }] });
  assert.deepEqual(m.trades.map(t => t.id).sort(), ["kite_1", "mt5_other"]);
});

test("a trade kept for its review stays kept on every later sync", () => {
  const P = pasted();
  const base = { trades: [P], fills: [], ignored: [], settings: {}, reviews: {} };
  const phone = { ...base, trades: [], ignored: ["paste:fn1:row-1", ...goneKeys(P)] };
  const graded = { ...P, grade: "A", whatLearned: "waited for the retest" };
  const computer = { ...base, trades: [graded] };
  // first sync: the review keeps it, and the keys that kept it out are forgotten
  const m1 = mergeData(base, phone, computer);
  assert.deepEqual(m1.trades.map(t => t.id), [P.id]);
  assert.ok(!m1.ignored.some(k => k.includes("900111") || k.startsWith("paste:fn1:row-1") || k.includes("|0.50#")), `nothing keeps it out any more (${m1.ignored})`);
  // the next sync, with unrelated changes on both sides, keeps it (it used to be dropped here, review and all)
  const base2 = { ...m1 };
  const phone2 = { ...m1, trades: [...m1.trades, report({ id: "x2", positions: ["900333"], srvOpen: "2026-11-05 09:00:00" })] };
  const computer2 = { ...m1, settings: { weeklyCeilingPct: 3 } };
  const m2 = mergeData(base2, phone2, computer2);
  assert.deepEqual(m2.trades.map(t => t.id).sort(), [P.id, "x2"]);
  assert.equal(m2.trades.find(t => t.id === P.id).grade, "A");
  // and the report bringing it again matches it, as any import would
  const r = mergeMt5(m2.trades, [report({ id: "again" })], { account: ACCT, ignored: m2.ignored });
  assert.equal(r.added, 0);
});

test("a look-alike of a deleted trade that both devices still have is never dropped", () => {
  // two real trades opened in the same minute, same size; you delete the pasted one, the report's other one stays
  const A = pasted({ id: "pa", positions: ["row-a"], tickets: undefined });
  const M2 = report({ id: "mt5_2", positions: ["900112"] });
  const ignored = ["paste:fn1:row-a", ...goneKeys(A)];
  const base = { trades: [M2], fills: [], ignored, settings: {}, reviews: {} };
  // you correct its stop on one device while the other changes something else
  let m = mergeData(base, { ...base, trades: [{ ...M2, stopLoss: "2395" }] }, { ...base, settings: { weeklyCeilingPct: 3 } });
  assert.deepEqual(m.trades.map(t => t.id), ["mt5_2"], "kept (it used to vanish here)");
  // the other device re-imports and refreshes its commission
  m = mergeData(base, base, { ...base, trades: [{ ...M2, commission: -3.5 }] });
  assert.deepEqual(m.trades.map(t => t.id), ["mt5_2"]);
});

test("Combine both (no shared history) keeps everything, gone keys or not", () => {
  const P = pasted();
  const local = { trades: [], fills: [], ignored: ["paste:fn1:row-1", ...goneKeys(P)], settings: {}, reviews: {} };
  const cloud = { trades: [{ ...P, grade: "B" }], fills: [], ignored: [], settings: {}, reviews: {} };
  assert.deepEqual(mergeData(null, local, cloud).trades.map(t => t.id), [P.id]);
  assert.deepEqual(mergeData({ trades: [P], ignored: [] }, local, cloud, { keepLocal: true }).trades.map(t => t.id), [P.id], "nor after a rollback (keepLocal)");
});

// ── An account's start ──
test("an account's start moves back for an older page pasted after a newer one", () => {
  const acct = { id: ACCT, start: "2026-11-02", tz: "ny" };
  const T = (id, day) => ({ id, source: "paste", platform: ACCT, status: "Closed", date: day, exitDate: day, srvOpen: `${day} 10:00:00`, srvClose: `${day} 11:00:00` });
  assert.equal(startToInclude(acct, [], "2026-10-20"), "2026-10-20", "set up today, nothing in yet: back to its first trade");
  const fromPaste = { ...acct, start: "2026-11-03" }; // where the newer page put it: the day its first trade opened
  assert.equal(startToInclude(fromPaste, [T("a", "2026-11-03"), T("b", "2026-11-04")], "2026-10-20"), "2026-10-20", "newer page already in: still moves back (it used to stay)");
  assert.equal(startToInclude(acct, [T("a", "2026-11-03")], "2026-10-20"), null, "a start you set before its first trade stays where you put it");
  assert.equal(startToInclude(fromPaste, [T("a", "2026-11-03")], "2026-11-05"), null, "trades after the start: nothing to do");
  assert.equal(startToInclude(acct, [T("old", "2026-10-25"), T("a", "2026-11-03")], "2026-10-20"), null,
    "the start already leaves trades out (set after them on purpose): it stays");
  assert.equal(startToInclude(acct, [{ ...T("x", "2026-10-25"), platform: "other" }], "2026-10-20"), "2026-10-20", "other accounts' trades don't count");
  assert.equal(startToInclude(acct, [{ ...T("plan", "2026-10-25"), source: "plan" }], "2026-10-20"), "2026-10-20", "nor plans");
  assert.equal(startToInclude({ id: ACCT, start: "" }, [], "2026-10-20"), "2026-10-20", "no start yet");
  assert.equal(startToInclude(acct, [], "20/10/2026"), null, "a day it can't read: left alone");
  assert.equal(startToInclude(null, [], "2026-10-20"), null);
});

// ── An option settled at 0 ──
test("an option settled at 0 at expiry: the whole premium is the result, and no brokerage on the settlement", () => {
  const F = (key, side, qty, price, date, extra = {}) => ({ key, source: "kite", sym: "CRUDEOIL26NOV5800CE", side, qty, price, date, time: "10:00", ts: `${date}T10:00:00`, orderId: key, exchange: "MCX", segment: "", ...extra });
  const buy = F("kite:MCX:1", "buy", 100, 50, "2026-11-10");
  const settle = F("settle:MCX:CRUDEOIL26NOV5800CE:2026-11-17:100", "sell", 100, 0, "2026-11-17", { time: "15:30", ts: "2026-11-17T15:30:00", via: "settlement", atExpiry: true });
  let [p] = buildKitePositions([buy, settle]);
  assert.deepEqual([p.status, p.exitPrice, p.pnl, p.exitDate], ["Closed", "0", -5000, "2026-11-17"], "−₹5,000, not ₹0");
  assert.equal(p.exitLegs[0].atExpiry, true);
  const c = calcCharges(p);
  assert.equal(c.brokerage, 20, "the buy was an order (₹20); the settlement wasn't");
  // an exit added by hand for a position closed outside the synced days was a real order: it keeps its brokerage
  [p] = buildKitePositions([buy, { ...settle, atExpiry: undefined, price: 40 }]);
  assert.deepEqual([p.pnl, calcCharges(p).brokerage], [-1000, 40]);
  // a writer: sold at 50, settled at 0
  [p] = buildKitePositions([F("kite:MCX:2", "sell", 100, 50, "2026-11-10"), { ...settle, side: "buy" }]);
  assert.deepEqual([p.direction, p.exitPrice, p.pnl], ["Short", "0", 5000]);
  // still open: no exit yet
  [p] = buildKitePositions([buy]);
  assert.deepEqual([p.status, p.exitPrice, p.pnl], ["Open", "", 0]);
  // a normal exit keeps its brokerage
  [p] = buildKitePositions([buy, F("kite:MCX:3", "sell", 100, 60, "2026-11-12")]);
  assert.deepEqual([p.pnl, calcCharges(p).brokerage], [1000, 40]);
});

// ── Dates written another way ──
test("dates the app can place on a day, and what happens to the rest", () => {
  assert.ok(isDay("2026-11-03") && isDay("2028-02-29"));
  for (const bad of ["03/11/2026", "2026-02-30", "2026-13-01", "2026-1-3", "", null, 20261103, "2026-11-03 10:00"]) assert.ok(!isDay(bad), String(bad));
  const ok = { id: "a", date: "2026-11-03", exitDate: "2026-11-03", srvOpen: "2026-11-03 10:00:00" };
  assert.ok(tradeDatesOk(ok) && tradeDatesOk({ id: "o", date: "2026-11-03", exitDate: "" }), "an open trade has no exit date");
  assert.ok(!tradeDatesOk({ ...ok, exitDate: "03/11/2026" }) && !tradeDatesOk({ ...ok, date: "3 Nov" }) && !tradeDatesOk({ ...ok, srvClose: "05.11.2026 10:00" }));
  assert.deepEqual(readableTrades([ok, { ...ok, id: "b", date: "03/11/2026" }]), { ok: [ok], bad: 1 });
  assert.equal(fmtDay("03/11/2026"), "03/11/2026", "shown as written, not a crash (it used to take the whole dashboard down)");
  assert.equal(fmtDay("2026-11-03"), "3 Nov");
});

test("a badly written date never crashes the cockpit maths", () => {
  const t = { id: "x", source: "manual", platform: ACCT, status: "Closed", pnl: -100, cur: "$", date: "03/11/2026", entryTime: "10:00", exitDate: "03/11/2026", exitTime: "11:00", qty: "1", entry: "1", exitPrice: "1" };
  assert.equal(firmCloseDay(t), "03/11/2026", "falls back to the date as written");
  assert.equal(firmOpenDay(t), "03/11/2026");
  const acct = { id: ACCT, kind: "prop", size: 10000, start: "", tz: "ny", firm: "FundedNext", program: "custom", rules: {} };
  assert.doesNotThrow(() => accountState(acct, [t], [], {}, Date.parse("2026-11-05T12:00:00Z")));
  for (const phase of ["p1", "p2", "funded"]) for (const program of ["custom", "fn-2step", "fn-1step", "bf-2step", "fp-2step", "fp-zero"])
    assert.doesNotThrow(() => accountState({ ...acct, phase, program }, [t], [], {}, Date.parse("2026-11-05T12:00:00Z")), `${program} ${phase}`);
});
