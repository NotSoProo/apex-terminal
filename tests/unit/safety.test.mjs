// Part 1 of the November 2026 audit: whose journal a device holds (lib/cloud.js), deleted prop trades staying deleted
// whichever way they come back (lib/mt5.js gone keys, lib/merge.js), an account's start moving back for older pages
// (prop.js startToInclude), an option settled at 0 (kite.js, charges.js) and files with dates written another way
// (dates.js isDay, trades.js tradeDatesOk, prop.js). Made-up accounts and trades.
import assert from "node:assert/strict";
import { test } from "node:test";
import { otherJournalMsg, whoOf, whoseLabel } from "../../src/lib/cloud.js";
import { fmtDay, isDay } from "../../src/lib/dates.js";
import { goneKeys, isGone, isPropKey, mergeMt5 } from "../../src/lib/mt5.js";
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
  assert.deepEqual(k, ["gone:fn1:t:900111", "gone:fn1:f:mt5:XAUUSD|Long|2026-11-03 10:01|0.50"]);
  assert.deepEqual(goneKeys(pasted({ tickets: undefined })), ["gone:fn1:f:paste:XAUUSD|Long|2026-11-03 10:01|0.50"], "a pasted row without a ticket: its fingerprint");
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
  assert.equal(isGone(report(), new Set(["gone:fn2:t:900111"])), false);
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

// ── An account's start ──
test("an account's start moves back for an older page pasted after a newer one", () => {
  const acct = { id: ACCT, start: "2026-11-02", tz: "ny" };
  const T = (id, day) => ({ id, source: "paste", platform: ACCT, status: "Closed", date: day, exitDate: day, srvOpen: `${day} 10:00:00`, srvClose: `${day} 11:00:00` });
  assert.equal(startToInclude(acct, [], "2026-10-20"), "2026-10-20", "set up today, nothing in yet: back to its first trade");
  assert.equal(startToInclude(acct, [T("a", "2026-11-03")], "2026-10-20"), "2026-10-20", "newer page already in: still moves back (it used to stay)");
  assert.equal(startToInclude(acct, [T("a", "2026-11-03")], "2026-11-05"), null, "trades after the start: nothing to do");
  assert.equal(startToInclude(acct, [T("old", "2026-10-25"), T("a", "2026-11-03")], "2026-10-20"), null,
    "the start already leaves trades out (set after them on purpose): it stays");
  assert.equal(startToInclude(acct, [T("p", "2026-10-25"), { ...T("x", "2026-10-25"), platform: "other" }].slice(1), "2026-10-20"), "2026-10-20", "other accounts' trades don't count");
  assert.equal(startToInclude(acct, [{ ...T("plan", "2026-10-25"), source: "plan" }], "2026-10-20"), "2026-10-20", "nor plans");
  assert.equal(startToInclude({ id: ACCT, start: "" }, [], "2026-10-20"), "2026-10-20", "no start yet");
  assert.equal(startToInclude(acct, [], "20/10/2026"), null, "a day it can't read: left alone");
  assert.equal(startToInclude(null, [], "2026-10-20"), null);
});

// ── An option settled at 0 ──
test("an option settled at 0 at expiry: the whole premium is the result, and no brokerage on the settlement", () => {
  const F = (key, side, qty, price, date, extra = {}) => ({ key, source: "kite", sym: "CRUDEOIL26NOV5800CE", side, qty, price, date, time: "10:00", ts: `${date}T10:00:00`, orderId: key, exchange: "MCX", segment: "", ...extra });
  const buy = F("kite:MCX:1", "buy", 100, 50, "2026-11-10");
  const settle = F("settle:MCX:CRUDEOIL26NOV5800CE:2026-11-17:100", "sell", 100, 0, "2026-11-17", { time: "15:30", ts: "2026-11-17T15:30:00", via: "settlement" });
  let [p] = buildKitePositions([buy, settle]);
  assert.deepEqual([p.status, p.exitPrice, p.pnl, p.exitDate], ["Closed", "0", -5000, "2026-11-17"], "−₹5,000, not ₹0");
  assert.equal(p.exitLegs[0].via, "settlement");
  const c = calcCharges(p);
  assert.equal(c.brokerage, 20, "the buy was an order (₹20); the settlement wasn't");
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
