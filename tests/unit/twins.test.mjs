import { test } from "node:test";
import assert from "node:assert/strict";
import { carryFills, rebuildKite, trimStandIns } from "../../src/lib/kite.js";
import { foldTwin, loggedTwins } from "../../src/lib/twins.js";

// A contract far from expiry: once its month is past, an open one counts as expired, not as Kite still holding it
// (Dec 2026 failed "Kite still has it open" from 1 Jan 2027)
const SYM = "CRUDEOIL30DECFUT";
const live = { syncedAt: new Date().toISOString(), positions: [] }; // today's sync: the crude short is gone
const fill = (key, side, qty, price, date, time) => ({ key: `kite:MCX:${key}`, source: "kite", sym: SYM, side, qty, price, date, time, ts: `${date}T${time}:00`, orderId: key, exchange: "MCX", segment: "COM" });
// A short carried in from before the synced history (Kite: 500 @ 6,050, seen 22 Oct), then closed on a day that never synced
const carried = carryFills([{ sym: SYM, exchange: "MCX", segment: "COM", product: "NRML", side: "sell", qty: 500, price: 6050, from: "traded" }], "2026-10-22");
const mine = (more = {}) => ({ id: "m1", source: "manual", platform: "Kite", market: "MCX Crude Oil", stockName: "Crude Oil", direction: "Short", entry: "6050", exitPrice: "5990",
  qty: "5", multiplier: 100, status: "Closed", date: "2026-10-20", exitDate: "2026-10-27", entryTime: "10:15", exitTime: "14:05", stopLoss: "6100", target: "5950",
  grade: "A", setupTag: "NSS", failed: ["None"], pnl: 30000, setupTagOld: "", checklist: {}, mistakeTag: null, ...more });
const fold = (trades, fills, pairs) => {
  let next = trades; const add = [];
  for (const p of pairs) { const r = foldTwin(next, p); next = r.trades; if (r.fill) add.push(r.fill); }
  const all = [...fills, ...add];
  return { trades: rebuildKite(next, all, [], {}), fills: all };
};

test("a Kite position Kite no longer has, and the same trade logged by hand: one trade, Kite's record, your exit and review", () => {
  const start = [...rebuildKite([], carried, [], {}), mine()];
  assert.equal(start.length, 2, "twice in the journal");
  const pairs = loggedTwins(start, live);
  assert.equal(pairs.length, 1); assert.equal(pairs[0].sure, true, "same contract, side, size, and your entry is Kite's: folds by itself");
  const { trades, fills } = fold(start, carried, pairs);
  assert.equal(trades.length, 1, "kept once");
  const t = trades[0];
  assert.deepEqual([t.source, t.status, t.exitPrice, t.exitDate, t.pnl], ["kite_import", "Closed", "5990", "2026-10-27", (6050 - 5990) * 500], "closed at the exit you logged");
  assert.deepEqual([t.grade, t.setupTag, t.stopLoss, t.target, t.failed], ["A", "NSS", "6100", "5950", ["None"]], "your review moved over");
  assert.equal(loggedTwins(trades, live).length, 0, "nothing left to fold");
  // the tradebook upload later brings the real closing fill: it wins, and nothing is closed twice
  const real = [...fills, fill("c1", "buy", 500, 5992, "2026-10-27", "14:04")];
  const after = rebuildKite(trades, real, [], {});
  assert.equal(after.length, 1, "no phantom long from a second exit");
  assert.deepEqual([after[0].exitPrice, after[0].grade, after[0].status], ["5992", "A", "Closed"], "Kite's exact exit, review kept");
});

test("not certain: you choose; different trades are never folded", () => {
  const k = rebuildKite([], carried, [], {});
  const off = loggedTwins([...k, mine({ entry: "6000" })], live);
  assert.equal(off.length, 1); assert.equal(off[0].sure, false, "your entry isn't Kite's: you choose (Merge or keep only yours)");
  assert.equal(loggedTwins([...k, mine({ qty: "3" })], live).length, 0, "a different size");
  assert.equal(loggedTwins([...k, mine({ direction: "Long" })], live).length, 0, "the other side");
  assert.equal(loggedTwins([...k, mine({ market: "MCX Gold Mini", stockName: "Gold Mini" })], live).length, 0, "another instrument");
  assert.equal(loggedTwins([...k, mine({ date: "2026-10-23" })], live).length, 0, "entered after Kite already had it carried in");
  assert.equal(loggedTwins([...k, mine({ exitDate: "2026-10-21" })], live).length, 0, "closed before Kite last had it open");
  assert.equal(loggedTwins([...k, mine({ platform: "Offline" })], live).length, 0, "another account");
  assert.equal(loggedTwins([...k, mine({ notTwin: true })], live).length, 0, "'Keep both' sticks");
  assert.equal(loggedTwins([...k, mine(), mine({ id: "m2" })], live).length, 0, "two of yours could be it: left alone");
  assert.equal(loggedTwins([...k, mine()], { ...live, positions: [{ sym: SYM, qty: -500 }] }).length, 0, "Kite still has it open: not a twin");
  assert.equal(loggedTwins([...k, mine()], null).length, 0, "no sync today: not known to be gone");
  assert.equal(loggedTwins([...k, mine({ stockName: SYM, market: "Stock Futures" })], live).length, 1, "logged with the contract's own name");
});

test("closed in Kite and logged by hand the same day: one trade, Kite's exact numbers, your review", () => {
  const fills = [fill("o1", "sell", 500, 6100, "2026-10-28", "10:00"), fill("o2", "buy", 500, 6040, "2026-10-28", "13:30")];
  const start = [...rebuildKite([], fills, [], {}), mine({ date: "2026-10-28", exitDate: "2026-10-28", entry: "6098", exitPrice: "6045" })];
  const pairs = loggedTwins(start, null);
  assert.equal(pairs.length, 1); assert.equal(pairs[0].sure, true, "both closed, same day, size and side: folds even with your prices a little off");
  const { trades } = fold(start, fills, pairs);
  assert.equal(trades.length, 1);
  assert.deepEqual([trades[0].entry, trades[0].exitPrice, trades[0].pnl, trades[0].grade], ["6100", "6040", 30000, "A"]);
  assert.equal(loggedTwins([...rebuildKite([], fills, [], {}), mine({ date: "2026-10-28", exitDate: "2026-10-29" })], null).length, 0, "a different exit day");
});

test("an exit added by hand steps aside for real fills, and never closes a later position", () => {
  const open = fill("o1", "sell", 500, 6100, "2026-10-20", "10:00");
  const settle = { ...fill("x", "buy", 500, 5990, "2026-10-27", "15:30"), key: `settle:MCX:${SYM}:2026-10-27:500`, via: "settlement" };
  assert.equal(trimStandIns([open, settle]).length, 2, "still needed: kept");
  const close = fill("c1", "buy", 500, 6000, "2026-10-27", "11:00");
  assert.deepEqual(trimStandIns([open, settle, close]).map(f => f.key), [open.key, close.key], "the real close arrived: the stand-in goes");
  const ts = rebuildKite([], [open, settle, close], [], {});
  assert.deepEqual(ts.map(t => [t.status, t.exitPrice]), [["Closed", "6000"]], "closed once, at the real price");
  const later = fill("o2", "sell", 500, 6020, "2026-10-28", "10:00");
  assert.deepEqual(trimStandIns([open, close, settle, later]).map(f => f.key).sort(), [open.key, close.key, later.key].sort(), "a short opened after the stand-in isn't closed by it");
  const half = fill("c2", "buy", 200, 6000, "2026-10-27", "11:00");
  assert.equal(trimStandIns([open, settle, half]).find(f => f.key === settle.key).qty, 300, "partly closed by real fills: the stand-in keeps only what's still open");
});

test("an exit typed for a position real fills already closed doesn't invent an entry for the next one", () => {
  const C = (side, qty, price, date) => carryFills([{ sym: SYM, side, qty, price, exchange: "MCX", product: "NRML" }], date)[0];
  // bought and sold for real; then an exit was typed for it anyway (it read as still open); later a new 500 is held
  const real = [fill("a1", "buy", 1000, 6100, "2026-10-12", "13:00"), fill("a2", "sell", 1000, 6300, "2026-10-14", "20:00"),
    fill("b1", "buy", 500, 5980, "2026-11-10", "20:00"), fill("b2", "sell", 500, 6020, "2026-11-12", "11:00")];
  const typed = { ...fill("x", "sell", 1000, 6100, "2026-10-15", "15:30"), key: `settle:MCX:${SYM}:2026-10-15:1000`, via: "settlement" };
  const ts = rebuildKite([], [...real, typed, C("buy", 500, 5980, "2026-11-11"), C("buy", 500, 5980, "2026-11-12")], [], {});
  assert.deepEqual(ts.map(t => [t.date, t.status, t.qty, !!t.carriedIn]), [["2026-10-12", "Closed", "1000", false], ["2026-11-10", "Closed", "500", false]],
    "500, as Kite holds it: not 1,500 with a carried-in 1,000 nobody bought");
  assert.equal(ts[1].pnl, 20000);
  // an exit typed for one Kite really closed on a missed day still counts, and a new one opened that day comes in carried
  const missed = rebuildKite([], [real[0], { ...typed, key: `settle:MCX:${SYM}:2026-10-13:1000`, date: "2026-10-13", ts: "2026-10-13T15:30:00" },
    C("buy", 500, 5900, "2026-10-14")], [], {});
  assert.deepEqual(missed.map(t => [t.date, t.status, t.qty, !!t.carriedIn]), [["2026-10-12", "Closed", "1000", false], ["2026-10-14", "Open", "500", true]]);
});

test("a full close typed where only half was real gives way to Kite still carrying the rest", () => {
  const C = (side, qty, price, date) => carryFills([{ sym: SYM, side, qty, price, exchange: "MCX", product: "NRML" }], date)[0];
  const typed = { ...fill("x", "sell", 1000, 5900, "2026-11-03", "10:00"), key: `settle:MCX:${SYM}:2026-11-03:1000`, via: "settlement" };
  const ts = rebuildKite([], [fill("b0", "buy", 1000, 5800, "2026-11-02", "10:00"), typed, fill("s1", "sell", 500, 5850, "2026-11-03", "10:00"),
    C("buy", 500, 5800, "2026-11-05")], [], {});
  assert.deepEqual(ts.map(t => [t.status, t.qty, !!t.carriedIn]), [["Closed", "500", false], ["Open", "500", false]], "one real half close, the rest still open: no typed round trip");
  assert.equal(ts[0].pnl, 25000);
});

test("a full close typed, then a new position opened on a missed day near the old price: the typed close stands", () => {
  const C = (side, qty, price, date) => carryFills([{ sym: SYM, side, qty, price, exchange: "MCX", product: "NRML" }], date)[0];
  const typed = { ...fill("x", "sell", 1000, 5900, "2026-11-03", "15:30"), key: `settle:MCX:${SYM}:2026-11-03:1000`, via: "settlement" };
  const ts = rebuildKite([], [fill("b0", "buy", 1000, 5800, "2026-11-02", "10:00"), typed, C("buy", 500, 5805, "2026-11-05")], [], {});
  assert.deepEqual(ts.map(t => [t.status, t.qty, !!t.carriedIn]), [["Closed", "1000", false], ["Open", "500", true]]);
  assert.equal(ts[0].pnl, 100000);
});

test("a scalp in and out on the typed day doesn't count as the real close", () => {
  const C = (side, qty, price, date) => carryFills([{ sym: SYM, side, qty, price, exchange: "MCX", product: "NRML" }], date)[0];
  const typed = { ...fill("x", "sell", 1000, 5900, "2026-11-03", "15:30"), key: `settle:MCX:${SYM}:2026-11-03:1000`, via: "settlement" };
  const ts = rebuildKite([], [fill("b0", "buy", 1000, 5800, "2026-11-02", "10:00"), fill("q1", "buy", 200, 5810, "2026-11-03", "09:15"),
    fill("q2", "sell", 200, 5815, "2026-11-03", "09:25"), typed, C("buy", 500, 5860, "2026-11-05")], [], {});
  const closed = ts.filter(t => t.status === "Closed"), open = ts.filter(t => t.status === "Open");
  assert.equal(closed.reduce((n, t) => n + t.pnl, 0), 101000, "the typed full close (+1,00,000) and the scalp (+1,000)");
  assert.deepEqual(open.map(t => [t.qty, !!t.carriedIn]), [["500", true]], "the new 500 comes in from Kite's record");
});

test("an add inside the window doesn't hide the real partial close", () => {
  const C = (side, qty, price, date) => carryFills([{ sym: SYM, side, qty, price, exchange: "MCX", product: "NRML" }], date)[0];
  const typed = { ...fill("x", "sell", 1000, 5900, "2026-11-03", "15:30"), key: `settle:MCX:${SYM}:2026-11-03:1000`, via: "settlement" };
  const ts = rebuildKite([], [fill("b0", "buy", 1000, 5800, "2026-11-02", "10:00"), fill("s1", "sell", 500, 5850, "2026-11-03", "11:00"),
    fill("b1", "buy", 300, 5870, "2026-11-04", "11:00"), typed, C("buy", 800, 5813, "2026-11-05")], [], {});
  assert.equal(ts.filter(t => t.status === "Closed").reduce((n, t) => n + +t.qty, 0), 500, "the real half close only (at the position's average entry)");
  assert.equal(ts.filter(t => t.status === "Open").reduce((n, t) => n + +t.qty, 0), 800, "800 open, as Kite holds");
  assert.equal(ts.some(t => t.carriedIn), false, "nothing invented");
});
