// Trades the Kite sync missed: asked for as a tradebook upload when Kite's own numbers disagree with the journal.
// Made-up fills only. No browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, isTradingDay, today } from "../../src/lib/dates.js";
import { carryFills, rebuildKite } from "../../src/lib/kite.js";
import { kiteMissed, needsYouItems } from "../../src/lib/needs.js";

const D = today(), ago = (n) => addDays(D, -n);
const F = (sym, side, qty, price, date, k, ex = "MCX") => ({ key: `kite:${ex}:${k}`, source: "kite", sym, side, qty, price, date, time: "11:00",
  ts: `${date}T11:00:00`, orderId: k, exchange: ex, segment: ex === "MCX" ? "COM" : "FO" });
const carry = (sym, side, qty, price, date, ex = "MCX") => carryFills([{ sym, side, qty, price, exchange: ex, product: "NRML" }], date)[0];
const live = (positions, at = Date.now()) => ({ syncedAt: at, positions, missing: [] });
const pos = (sym, qty, ex = "MCX", product = "NRML") => ({ sym, exchange: ex, product, qty, avg: 1, last: 1, pnl: 0, overnight: 0 });
const build = (fills) => rebuildKite([], fills, [], {});

const GOLD = "GOLDM27DECFUT", CRUDE = "CRUDEOIL27DECFUT";

test("a sell that opened a short closed a long sold on a missed day: Kite holds a short the journal doesn't", () => {
  // bought 5 lots 30 days ago, synced while held, sold on a day the sync missed; today's new short synced
  const fills = [F(GOLD, "buy", 50, 147315, ago(30), "b1"), carry(GOLD, "buy", 50, 147315, ago(20)), carry(GOLD, "buy", 50, 147315, ago(10)),
    { ...F(GOLD, "sell", 50, 140849, D, "s1"), time: "00:01", ts: `${D}T00:01:00` }];
  const trades = build(fills);
  assert.equal(trades[0].status, "Closed", "today's sell closed the old long: the wrong exit the ask is for");
  const m = kiteMissed({ trades, fills, kiteLive: live([pos(GOLD, -50)]) });
  assert.equal(m.items.length, 1);
  assert.equal(m.items[0].kind, "extra");
  assert.equal(m.items[0].t.direction, "Short");
  assert.equal(m.items[0].kiteQty, 50);
  assert.equal(m.from, ago(10), "from the last day Kite showed it held");
  assert.equal(m.to, D);
  assert.deepEqual(m.segments, ["Commodity"]);
  // the tradebook brings the missed sells: the long closes on its day, the short is open, and nothing is asked
  const after = [...fills, F(GOLD, "sell", 50, 138202, ago(9), "s0")];
  const t2 = build(after);
  assert.equal(t2.find(t => t.direction === "Long").exitDate, ago(9));
  assert.equal(t2.find(t => t.direction === "Short").status, "Open");
  assert.equal(kiteMissed({ trades: t2, fills: after, kiteLive: live([pos(GOLD, -50)]) }), null);
});

test("closed on a missed day: gone, from the last day Kite showed it, a typed exit dated the day after", () => {
  const fills = [F(CRUDE, "buy", 1000, 7983, ago(2), "b1"), carry(CRUDE, "buy", 1000, 7983, ago(1))];
  const trades = build(fills);
  const m = kiteMissed({ trades, fills, kiteLive: live([]) });
  assert.equal(m.items[0].kind, "gone");
  assert.equal(m.from, ago(1));
  assert.equal(m.items[0].exitDate, D, "the day after it was last seen, never past today");
  const older = kiteMissed({ trades, fills: fills.slice(0, 1), kiteLive: live([]) });
  assert.equal(older.items[0].from, ago(2), "no carried-in record: the day it was bought");
  let next = ago(1); while (!isTradingDay(next) && next < D) next = addDays(next, 1); // the next trading day, never past today
  assert.equal(older.items[0].exitDate, next);
});

test("part of it closed on a missed day: Kite holds less", () => {
  const fills = [F(CRUDE, "buy", 1000, 7983, ago(3), "b1")];
  const m = kiteMissed({ trades: build(fills), fills, kiteLive: live([pos(CRUDE, 400)]) });
  assert.equal(m.items.length, 1);
  assert.deepEqual([m.items[0].kind, m.items[0].kiteQty, m.items[0].qty], ["less", 400, 1000]);
});

test("nothing is asked when Kite agrees, before today's sync, or for what Kite can't settle in a tradebook", () => {
  const fills = [F(CRUDE, "buy", 1000, 7983, ago(3), "b1")];
  const trades = build(fills);
  assert.equal(kiteMissed({ trades, fills, kiteLive: live([pos(CRUDE, 1000)]) }), null, "Kite agrees");
  assert.equal(kiteMissed({ trades, fills, kiteLive: live([], Date.now() - 2 * 86400e3) }), null, "no sync today: nothing to compare");
  assert.equal(kiteMissed({ trades, fills, kiteLive: null }), null);
  const exp = [F("CRUDEOIL25JANFUT", "buy", 100, 5000, "2025-01-10", "x1")];
  assert.equal(kiteMissed({ trades: build(exp), fills: exp, kiteLive: live([]) }), null, "past expiry: settled, its price typed");
  // delivery, MTF and equity held overnight are investments, not trades the sync missed
  const inv = [pos("INFY", 10, "NSE", "CNC"), pos("TCS", 5, "NSE", "MTF"), pos("HDFCBANK", 5, "NSE", "NRML"), pos(CRUDE, 1000)];
  assert.equal(kiteMissed({ trades, fills, kiteLive: live(inv) }), null);
  assert.equal(kiteMissed({ trades: [], fills: [], kiteLive: live([pos(CRUDE, 1000)]) }), null, "no Kite history at all: nothing to ask yet");
});

test("opened on a day the sync missed: a carried-in entry, but not one from before the history began", () => {
  const NIFTY = "NIFTY27DEC26000PE";
  const fills = [F(CRUDE, "buy", 100, 7983, ago(5), "c1"), F(CRUDE, "sell", 100, 8000, ago(5), "c2"),
    carry(NIFTY, "buy", 455, 835, ago(1), "NFO")];
  const m = kiteMissed({ trades: build(fills), fills, kiteLive: live([pos(NIFTY, 455, "NFO")]) });
  assert.equal(m.items.length, 1);
  assert.equal(m.items[0].kind, "entry");
  assert.equal(m.from, ago(5), "between the last day the sync heard from Kite…");
  assert.equal(m.items[0].to, ago(1), "…and the day Kite said it was carried in");
  assert.deepEqual(m.segments, ["F&O"]);
  const first = [carry(NIFTY, "buy", 455, 835, ago(1), "NFO")];
  assert.equal(kiteMissed({ trades: build(first), fills: first, kiteLive: live([pos(NIFTY, 455, "NFO")]) }), null, "held before the history began: not a missed day");
});

test("Needs you: one ask to upload, and an expired contract still asks for its settlement price", () => {
  const fills = [F(CRUDE, "buy", 1000, 7983, ago(2), "b1"), F("CRUDEOIL25JANFUT", "buy", 100, 5000, "2025-01-10", "x1")];
  const trades = build(fills), kiteLive = live([]);
  const missed = kiteMissed({ trades, fills, kiteLive });
  const items = needsYouItems({ trades, kiteLive, reviews: null, missed });
  const ask = items.find(i => i.kind === "kite-missed");
  assert.ok(ask && /upload the tradebook/.test(ask.text) && ask.action === "Upload");
  const close = items.find(i => i.kind === "close");
  assert.equal(close.text, "1 position needs an exit", "the expired one only: the missed one is the upload's");
});

test("a fill newer than today's snapshot (a later upload) makes the snapshot the stale side: nothing asked", () => {
  const nowIst = new Date(Date.now() + 19800000).toISOString().slice(0, 19);
  const later = { ...F(CRUDE, "sell", 1000, 8000, D, "late"), time: nowIst.slice(11, 16), ts: nowIst };
  const fills = [F(CRUDE, "buy", 1000, 7983, ago(3), "b1"), later];
  const snap = live([pos(CRUDE, 1000)], Date.now() - 3600e3); // synced an hour ago, still holding it
  assert.equal(kiteMissed({ trades: build(fills), fills, kiteLive: snap }), null);
});

test("a typed exit is dated the next trading day, never a weekend", () => {
  // last seen on a Friday: Saturday and Sunday are skipped. A Friday at least a week back, so the Monday after it has
  // come (with the Friday just gone, on a weekend the date is held to today; this failed every Saturday and Sunday)
  let fri = ago(14); while (new Date(fri + "T00:00:00Z").getUTCDay() !== 5) fri = addDays(fri, 1);
  const fills = [F(CRUDE, "buy", 500, 7983, addDays(fri, -1), "b1"), carry(CRUDE, "buy", 500, 7983, fri)];
  const m = kiteMissed({ trades: build(fills), fills, kiteLive: live([]) });
  assert.equal(new Date(m.items[0].exitDate + "T00:00:00Z").getUTCDay() === 0 || new Date(m.items[0].exitDate + "T00:00:00Z").getUTCDay() === 6, false);
  assert.ok(m.items[0].exitDate > fri);
});

test("an older saved snapshot keeps its time as text: read, not a crash", () => {
  const fills = [F(CRUDE, "buy", 1000, 7983, ago(3), "b1")];
  const m = kiteMissed({ trades: build(fills), fills, kiteLive: { syncedAt: new Date().toISOString(), positions: [] } });
  assert.equal(m.items[0].kind, "gone");
  assert.doesNotThrow(() => kiteMissed({ trades: build(fills), fills, kiteLive: { syncedAt: "not a time", positions: [] } }));
});
