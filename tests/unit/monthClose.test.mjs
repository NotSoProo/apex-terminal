// The tradebook as the final word: the days it covers, typed exits giving way there, one question where nothing can
// tell two stories apart, and closing a month against Kite. Made-up fills only. No browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addCoverage, coversSpan, isCovered, segOf, spanOfFills } from "../../src/lib/coverage.js";
import { carryFills, kiteConflicts, rebuildKite } from "../../src/lib/kite.js";
import { checkMonth, kiteMonths, monthBounds, monthToClose } from "../../src/lib/monthClose.js";

const SYM = "CRUDEOIL27DECFUT", OPT = "NIFTY27DEC26000PE";
const F = (k, side, qty, price, date, x = {}) => ({ key: `kite:${x.exchange || "MCX"}:${k}`, source: "kite", sym: x.sym || SYM, side, qty, price, date, time: "10:00",
  ts: `${date}T${x.time || "10:00"}:00`, orderId: k, exchange: "MCX", segment: "COM", ...x });
const typed = (side, qty, price, date, x = {}) => ({ ...F("t", side, qty, price, date, { time: "15:30", ...x }), key: `settle:MCX:${x.sym || SYM}:${date}:${qty}`, via: "settlement" });
const C = (side, qty, price, date, sym = SYM, exchange = "MCX") => carryFills([{ sym, side, qty, price, exchange, product: "NRML" }], date)[0];
const build = (fills, settings = {}, ignored = []) => rebuildKite([], fills, ignored, settings);

test("coverage: per segment, merged, and a span is covered only when whole", () => {
  let cov = addCoverage(null, "Commodity", "2026-10-01", "2026-10-15");
  cov = addCoverage(cov, "Commodity", "2026-10-16", "2026-10-31");
  cov = addCoverage(cov, "F&O", "2026-10-10", "2026-10-20");
  assert.deepEqual(cov.Commodity, [["2026-10-01", "2026-10-31"]], "touching ranges merge");
  assert.equal(isCovered(cov, "Commodity", "2026-10-31"), true);
  assert.equal(isCovered(cov, "F&O", "2026-10-21"), false);
  assert.equal(coversSpan(cov, "Commodity", "2026-10-01", "2026-10-31"), true);
  assert.equal(coversSpan(cov, "F&O", "2026-10-01", "2026-10-31"), false);
  assert.equal(segOf({ exchange: "NFO" }), "F&O");
  assert.equal(segOf({ exchange: "MCX" }), "Commodity");
  assert.deepEqual(spanOfFills([F("a", "buy", 1, 1, "2026-10-03"), F("b", "sell", 1, 1, "2026-10-29")]), { Commodity: ["2026-10-03", "2026-10-29"] });
});

test("a typed exit on a day a tradebook covers gives way to the real fills; a settlement at expiry stays", () => {
  const fills = [F("b0", "buy", 1000, 5800, "2026-10-02"), typed("sell", 1000, 5900, "2026-10-05")];
  assert.equal(build(fills)[0].status, "Closed", "uncovered: the typed exit closes it");
  const cov = { kiteCoverage: { Commodity: [["2026-10-01", "2026-10-31"]] } };
  assert.equal(build(fills, cov)[0].status, "Open", "covered and no real close: still open (and the app asks)");
  const withReal = [...fills, F("s0", "sell", 1000, 5850, "2026-10-06")];
  const t = build(withReal, cov)[0];
  assert.deepEqual([t.status, t.exitDate, t.exitPrice], ["Closed", "2026-10-06", "5850"], "the real exit, on its day");
  const exp = [F("o1", "buy", 50, 100, "2026-10-02", { sym: "CRUDEOIL26OCT5000CE" }), { ...typed("sell", 50, 0, "2026-10-16", { sym: "CRUDEOIL26OCT5000CE" }), atExpiry: true }];
  assert.equal(build(exp, cov)[0].status, "Closed", "an expiry settlement isn't in any tradebook: it stays");
});

test("one question where the data fits two stories, and the answer settles it", () => {
  // a full close typed; Kite later carries 500 at another price; no real fills between: rest of the old one, or new?
  const fills = [F("b0", "buy", 1000, 5800, "2026-11-02"), typed("sell", 1000, 5900, "2026-11-03"), C("buy", 500, 5805, "2026-11-05")];
  const asks = kiteConflicts(fills, [], {});
  assert.equal(asks.length, 1);
  assert.deepEqual([asks[0].typedQty, asks[0].kiteQty, asks[0].carryDate], [1000, 500, "2026-11-05"]);
  const key = asks[0].key;
  const asNew = build(fills, { kiteAnswers: { [key]: "new" } });
  assert.deepEqual(asNew.map(t => [t.status, t.qty, !!t.carriedIn]), [["Closed", "1000", false], ["Open", "500", true]], "new: a position opened on a missed day");
  assert.equal(kiteConflicts(fills, [], { kiteAnswers: { [key]: "new" } }).length, 0, "answered: not asked again");
  const asOld = build(fills, { kiteAnswers: { [key]: "old" } });
  assert.deepEqual(asOld.map(t => [t.status, t.qty, t.pnl, !!t.carriedIn]), [["Closed", "500", 50000, false], ["Open", "500", 0, false]],
    "old: the typed exit closed only 500; the other 500 is still the one bought at 5,800");
  assert.equal(kiteConflicts(fills, [], { kiteAnswers: { [key]: "old" } }).length, 0);
  // a tradebook covering those days settles it without asking
  assert.equal(kiteConflicts(fills, [], { kiteCoverage: { Commodity: [["2026-11-01", "2026-11-04"]] } }).length, 0);
});

test("closing a month: matches Kite, or says exactly what doesn't", () => {
  const M = "2026-10", [from, to] = monthBounds(M);
  assert.deepEqual([from, to], ["2026-10-01", "2026-10-31"]);
  const book = [F("a", "buy", 1000, 5800, "2026-10-05"), F("b", "sell", 1000, 5900, "2026-10-07"),
    F("c", "buy", 455, 835, "2026-10-29", { sym: OPT, exchange: "NFO", segment: "FO", key: "kite:NFO:c" })];
  const record = [C("buy", 455, 835, "2026-11-02", OPT, "NFO")]; // 31 Oct is a Saturday: the next open is 2 Nov
  const cov = { kiteCoverage: { Commodity: [[from, to]], "F&O": [[from, to]] } };
  const ok = checkMonth({ month: M, book, fills: [...book, ...record], settings: cov });
  assert.equal(ok.ok, true, JSON.stringify({ ...ok, extra: ok.extra.length }));
  assert.equal(ok.next, "2026-11-02");
  // not yet covered: the F&O tradebook is still needed
  const half = checkMonth({ month: M, book: book.slice(0, 2), fills: [...book, ...record], settings: { kiteCoverage: { Commodity: [[from, to]] } } });
  assert.deepEqual(half.missingSegs, ["F&O"]);
  // a phantom fill here that Kite's tradebook doesn't have
  const ghost = F("z", "buy", 1000, 5800, "2026-10-06");
  const ex = checkMonth({ month: M, book, fills: [...book, ghost, ...record], settings: cov });
  assert.deepEqual(ex.extra.map(f => f.key), [ghost.key]);
  assert.equal(ex.ok, false);
  // the same fill under another id (synced, then the tradebook): matched by what it was, not flagged
  const twin = { ...book[0], key: "kite:MCX:other-id" };
  const tw = checkMonth({ month: M, book, fills: [twin, ...book.slice(1), ...record], settings: cov });
  assert.equal(tw.extra.length, 0);
  // a real fill you deleted: offered back
  const del = checkMonth({ month: M, book, fills: [...book, ...record], ignored: [book[1].key], settings: cov });
  assert.deepEqual(del.deleted.map(f => f.key), [book[1].key]);
  // held at the month's end, against Kite's next open
  const off = checkMonth({ month: M, book, fills: [...book, C("buy", 200, 835, "2026-11-02", OPT, "NFO")], settings: cov });
  assert.deepEqual(off.positions.map(p => [p.sym, p.here, p.kite]), [[OPT, 455, 200]]);
  const none = checkMonth({ month: M, book, fills: book, settings: cov });
  assert.equal(none.unchecked, "2026-11-02", "no Kite record that day: positions unchecked, not failed");
  assert.deepEqual([none.ok, none.fillsOk], [false, true], "the fills match; the month isn't verified beyond what Kite recorded");
});

test("the month waiting to be closed, and the months' statuses", () => {
  const fills = [F("a", "buy", 1, 1, "2026-10-05"), F("b", "sell", 1, 1, "2026-10-07"), F("c", "buy", 1, 1, "2026-09-03")];
  const due = monthToClose({ fills, settings: {}, now: "2026-11-12" });
  assert.deepEqual([due.month, due.from, due.to, due.segments], ["2026-10", "2026-10-01", "2026-10-31", ["Commodity"]]);
  assert.equal(monthToClose({ fills, settings: { kiteMonths: { "2026-10": { ok: true } } }, now: "2026-11-12" }), null);
  assert.equal(monthToClose({ fills: fills.slice(2), settings: {}, now: "2026-11-12" }), null, "no Kite trades last month: nothing to close");
  assert.deepEqual(kiteMonths({ fills, settings: { kiteMonths: { "2026-09": { ok: true, at: 1 } } }, now: "2026-11-12" }).map(m => [m.month, m.ok]), [["2026-10", false], ["2026-09", true]]);
});

test("equity bought for delivery or on MTF is an investment: no Equity tradebook asked for it", () => {
  const inv = { ...F("e1", "buy", 10, 500, "2026-10-08", { sym: "INFY", exchange: "NSE", segment: "EQ", key: "kite:NSE:e1" }), product: "CNC" };
  const fills = [F("a", "buy", 1, 1, "2026-10-05"), F("b", "sell", 1, 1, "2026-10-07"), inv];
  const trades = rebuildKite([], fills, [], {});
  assert.deepEqual(monthToClose({ fills, trades, settings: {}, now: "2026-11-12" }).segments, ["Commodity"]);
  assert.deepEqual(monthToClose({ fills, settings: {}, now: "2026-11-12" }).segments, ["Commodity", "Equity"], "without the trades, every fill counts");
});

test("a tradebook covers only the days it reaches: real fills beyond it aren't offered for removal", () => {
  const M = "2026-10";
  const book = [F("a", "buy", 1000, 5800, "2026-10-05"), F("b", "sell", 1000, 5900, "2026-10-07")];
  const later = [F("c", "buy", 500, 5800, "2026-10-20"), F("d", "sell", 500, 5850, "2026-10-21")];
  const cov = { kiteCoverage: { Commodity: [["2026-10-05", "2026-10-07"]] } }; // a file for part of the month
  const r = checkMonth({ month: M, book, fills: [...book, ...later], settings: cov });
  assert.deepEqual(r.missingSegs, ["Commodity"], "the month isn't covered");
  assert.equal(r.extra.length, 0, "20–21 Oct: not reached, so not extra");
  assert.equal(r.fillsOk, false);
});

test("the days covered, kept from both devices", async () => {
  const { mergeData } = await import("../../src/lib/merge.js");
  const base = { trades: [], fills: [], ignored: [], settings: {}, reviews: {} };
  const local = { ...base, settings: { kiteCoverage: { "F&O": [["2026-11-01", "2026-11-07"]] } } };
  const remote = { ...base, settings: { kiteCoverage: { "F&O": [["2026-11-10", "2026-11-12"]] } } };
  const out = mergeData(base, local, remote);
  assert.deepEqual(out.settings.kiteCoverage["F&O"], [["2026-11-01", "2026-11-07"], ["2026-11-10", "2026-11-12"]]);
});

test("an exit typed again at another price is asked about again", () => {
  const fills = [F("b0", "buy", 1000, 5800, "2026-11-02"), typed("sell", 1000, 5900, "2026-11-03"), C("buy", 500, 5805, "2026-11-05")];
  const key = kiteConflicts(fills, [], {})[0].key;
  const retyped = [fills[0], { ...fills[1], price: 5950 }, fills[2]];
  assert.equal(kiteConflicts(retyped, [], { kiteAnswers: { [key]: "new" } }).length, 1);
});

test("review: each close is judged by its own files; earlier coverage isn't proof", async () => {
  const { checkMonth: cm } = await import("../../src/lib/monthClose.js");
  const mcx = [F("m1", "buy", 100, 7000, "2026-10-05"), F("m2", "sell", 100, 7100, "2026-10-06")];
  const fno = [F("f1", "buy", 50, 100, "2026-10-08", { sym: OPT, exchange: "NFO", segment: "FO", key: "kite:NFO:f1" }), F("f2", "sell", 50, 120, "2026-10-09", { sym: OPT, exchange: "NFO", segment: "FO", key: "kite:NFO:f2" })];
  // Commodity was covered by an earlier upload; this close dropped only the F&O file
  const settings = { kiteCoverage: { Commodity: [["2026-10-01", "2026-10-31"]], "F&O": [["2026-10-08", "2026-10-09"]] } };
  const r = cm({ month: "2026-10", book: fno, fills: [...mcx, ...fno], settings, bookRanges: [["F&O", "2026-10-08", "2026-10-09"]] });
  assert.equal(r.extra.length, 0, "the MCX fills aren't 'missing from Kite's tradebook': no MCX file was dropped here");
  assert.deepEqual(r.missingSegs.sort(), ["Commodity", "F&O"], "both still needed for this close");
});

test("review: a contract that expired in the month is settled, and Kite's own segments are asked for", () => {
  const S = "CRUDEOIL26OCTFUT";
  const fills = [F("e1", "buy", 100, 7000, "2026-10-05", { sym: S }), { ...typed("sell", 100, 7050, "2026-10-19", { sym: S }), expiry: "2026-10-19", atExpiry: true },
    C("buy", 455, 835, "2026-11-02", OPT, "NFO")];
  const cov = { kiteCoverage: { Commodity: [["2026-10-01", "2026-10-31"]], "F&O": [["2026-10-01", "2026-10-31"]] } };
  const r = checkMonth({ month: "2026-10", book: [fills[0]], fills, settings: cov });
  assert.equal(r.positions.some(p => p.sym === S), false, "settled at expiry: not held at the month's end");
  // the sync missed every F&O day, but Kite's record shows an F&O position: the month-end check catches it
  const r2 = checkMonth({ month: "2026-10", book: [fills[0]], fills, settings: { kiteCoverage: { Commodity: [["2026-10-01", "2026-10-31"]] } } });
  assert.equal(r2.ok, false);
  assert.deepEqual(r2.positions.map(p => [p.sym, p.here, p.kite]), [[OPT, 0, 455]]);
});

test("review: a verified month stops being verified when its fills change, and 'through' is an unbroken run", async () => {
  const { monthPrint, monthStatus, verifiedThrough } = await import("../../src/lib/monthClose.js");
  const fills = [F("a", "buy", 1, 1, "2026-09-05"), F("b", "sell", 1, 1, "2026-09-07"), F("c", "buy", 1, 1, "2026-10-05"), F("d", "sell", 1, 1, "2026-10-07")];
  const settings = { kiteMonths: { "2026-09": { ok: true, print: monthPrint(fills, [], "2026-09") }, "2026-10": { ok: true, print: monthPrint(fills, [], "2026-10") } } };
  assert.equal(monthStatus(settings, "2026-10", fills, []), "ok");
  assert.deepEqual(verifiedThrough({ fills, settings, now: "2026-11-12" }), { month: "2026-10", status: "ok" });
  assert.equal(monthStatus(settings, "2026-10", fills, [fills[3].key]), null, "a fill deleted after: not verified any more");
  assert.deepEqual(verifiedThrough({ fills, ignored: [fills[3].key], settings, now: "2026-11-12" }), { month: "2026-09", status: "ok" });
  const gap = { kiteMonths: { "2026-10": settings.kiteMonths["2026-10"] } };
  const more = [F("x", "buy", 1, 1, "2026-08-05"), ...fills];
  assert.deepEqual(verifiedThrough({ fills: more, settings: { kiteMonths: { "2026-08": { ok: true, print: monthPrint(more, [], "2026-08") }, ...gap.kiteMonths } }, now: "2026-11-12" }), { month: "2026-08", status: "ok" }, "September unchecked: the run stops there");
});

test("review: a position only held through a month doesn't block it; an unfinished re-check doesn't take a month back; Clear Kite stays cleared", async () => {
  const { monthNeeds: mn } = await import("../../src/lib/monthClose.js");
  const { mergeData } = await import("../../src/lib/merge.js");
  // silver bought in September, held through October with no October trades in it; F&O traded in October
  const fills = [F("s1", "buy", 5, 180000, "2026-09-22", { sym: "SILVERM27FEBFUT" }), C("buy", 5, 180000, "2026-10-15", "SILVERM27FEBFUT"),
    F("o1", "buy", 50, 100, "2026-10-08", { sym: OPT, exchange: "NFO", segment: "FO", key: "kite:NFO:o1" }), F("o2", "sell", 50, 110, "2026-10-09", { sym: OPT, exchange: "NFO", segment: "FO", key: "kite:NFO:o2" }),
    C("buy", 5, 180000, "2026-11-02", "SILVERM27FEBFUT")];
  assert.deepEqual(mn({ month: "2026-10", fills }).segments, ["F&O"], "no Commodity tradebook asked: silver had no October trades");
  const r = checkMonth({ month: "2026-10", book: fills.slice(2, 4), fills, settings: {}, bookRanges: [["F&O", "2026-10-01", "2026-10-31"]] });
  assert.equal(r.ok, true, JSON.stringify(r.positions));
  // Clear Kite on one device: the other device's coverage doesn't come back through the merge
  const base = { trades: [], fills: [], ignored: [], reviews: {}, settings: { kiteCoverage: { "F&O": [["2026-10-01", "2026-10-31"]] } } };
  const out = mergeData(base, { ...base, settings: {} }, base);
  assert.equal(out.settings.kiteCoverage, undefined);
});
