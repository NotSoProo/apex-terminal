// Fast checks of the money and data logic in src/lib (no browser). Expected values are worked out by hand
// from Zerodha's rate card (zerodha.com/charges).
import assert from "node:assert/strict";
import { test } from "node:test";
import { calcCharges, segOf } from "../../src/lib/charges.js";
import { parseKiteCsv, parseDateTime, buildKitePositions, underlyingOf, kiteExchange } from "../../src/lib/kite.js";
import { detectBehaviourFlags } from "../../src/lib/flags.js";
import { istYmd } from "../../src/lib/dates.js";
import { fmtAbs, px } from "../../src/lib/money.js";
import { periodRange } from "../../src/lib/periods.js";

const near = (a, b, tol = 0.01, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ""} expected ${b}, got ${a}`);
const T = (o) => ({ qty: "1", multiplier: 1, direction: "Long", status: "Closed", platform: "Kite", ...o });

test("equity from Kite: intraday when closed the same day", () => {
  const t = T({ segment: "EQ", market: "INFY", stockName: "INFY", qty: "100", entry: "1500", exitPrice: "1510", date: "2026-09-01", exitDate: "2026-09-01" });
  assert.equal(segOf(t), "EQ_INTRADAY");
  const c = calcCharges(t);
  near(c.brokerage, 40); near(c.stt, 37.75); near(c.exchange, 9.2407); near(c.stamp, 4.5);
  near(c.totalInr, 100.71, 0.02, "intraday total");
});
test("equity from Kite: delivery when held overnight, with DP charge on the sell", () => {
  const t = T({ segment: "EQ", market: "INFY", qty: "100", entry: "1500", exitPrice: "1510", date: "2026-09-01", exitDate: "2026-09-03" });
  assert.equal(segOf(t), "EQ_DELIVERY");
  const c = calcCharges(t);
  near(c.brokerage, 0); near(c.stt, 301); near(c.stamp, 22.5); near(c.dp, 15.34);
  near(c.totalInr, 350.10, 0.02, "delivery total");
});
test("HINDCOPPER futures are F&O, not MCX copper", () => {
  const t = T({ segment: "FO", market: "HINDCOPPER26SEPFUT", qty: "2650", entry: "300", exitPrice: "305", date: "2026-09-02", exitDate: "2026-09-02" });
  assert.equal(segOf(t), "EQ_FUT");
  const c = calcCharges(t);
  near(c.stt, 404.125); near(c.totalInr, 503.74, 0.05, "futures total");
  assert.equal(segOf({ market: "HINDCOPPER26SEPFUT" }), "EQ_FUT", "no segment: still futures");
  assert.equal(segOf({ market: "MCX Gold Mini" }), "COM", "old manual MCX trade");
  assert.equal(segOf({ market: "CRUDEOIL26NOVFUT" }), "COM");
});
test("futures STT follows the date: 0.02% before 1 Apr 2026, 0.05% after", () => {
  const base = { segment: "FO", market: "X26MARFUT", qty: "1000", entry: "100", exitPrice: "100" };
  near(calcCharges(T({ ...base, date: "2026-03-10", exitDate: "2026-03-12" })).stt, 20);
  near(calcCharges(T({ ...base, date: "2026-03-30", exitDate: "2026-04-01" })).stt, 50, 0.01, "sold after the change");
  near(calcCharges(T({ ...base, direction: "Short", date: "2026-03-30", exitDate: "2026-04-01" })).stt, 20, 0.01, "short sold before the change");
});
test("index options: flat ₹20 an order, 0.15% STT on the sell premium", () => {
  const c = calcCharges(T({ isOption: true, segment: "FO", market: "NIFTY26JUN24000CE", qty: "65", entry: "100", exitPrice: "120", date: "2026-06-10", exitDate: "2026-06-10" }));
  near(c.brokerage, 40); near(c.stt, 11.7); near(c.totalInr, 65.11, 0.02);
});

test("CSV: Excel-style dates, quoted numbers, BOM, and rows it can't trust", () => {
  const csv = "﻿symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time,expiry_date\n" +
    'ABCD26SEPFUT,,27-08-2026,NSE,FO,,buy,false,500,"1,000.50",7001,8001,27-08-2026 10:00:05,30-09-2026\n' +
    "ABCD26SEPFUT,,09/03/2026,NSE,FO,,SELL,false,500,1010,7002,8002,09/03/2026 14:00,09/30/2026\n" +
    "ABCD26SEPFUT,,04-09-2026,NSE,FO,,,false,500,1010,7003,8003,04-09-2026 14:00:00,30-09-2026\n" +
    "ABCD26SEPFUT,,31-31-2026,NSE,FO,,buy,false,500,1010,7004,8004,,\n";
  const { fills, skipped, missing } = parseKiteCsv(csv);
  assert.deepEqual(missing, []);
  assert.equal(fills.length, 2);
  assert.deepEqual([fills[0].date, fills[0].time, fills[0].price, fills[0].expiry, fills[0].key], ["2026-08-27", "10:00", 1000.5, "2026-09-30", "kite:NFO:7001"]);
  assert.equal(fills[1].side, "sell");
  assert.deepEqual(skipped.map(s => s.reason.split(" ")[0] + s.row), ["no4", "unreadable5"]);
  assert.deepEqual(parseKiteCsv("a,b\n1,2").missing.length > 0, true);
  assert.deepEqual(parseDateTime("2026-05-27T09:40:07"), { date: "2026-05-27", time: "09:40:07" });
  assert.equal(parseDateTime("31/02/2026"), null);
});
test("CSV vs Kite API exchange names agree", () => {
  assert.equal(kiteExchange("NSE", "FO", "X"), "NFO");
  assert.equal(kiteExchange("NSE", "EQ", "INFY"), "NSE");
  assert.equal(kiteExchange("BSE", "FO", "SENSEX26OCT80000CE"), "BFO");
  assert.equal(kiteExchange("MCX", "COM", "GOLDM26DECFUT"), "MCX");
});
test("positions: an order that flips long to short books both sides", () => {
  const f = (id, side, qty, price, ts) => ({ key: "kite:NFO:" + id, source: "kite", sym: "X26OCTFUT", side, qty, price, date: ts.slice(0, 10), time: ts.slice(11, 16), ts, orderId: "o" + id, exchange: "NFO", segment: "FO" });
  const pos = buildKitePositions([f(1, "buy", 2, 100, "2026-10-01T10:00"), f(2, "sell", 3, 110, "2026-10-01T11:00"), f(3, "buy", 1, 105, "2026-10-01T12:00")]);
  assert.deepEqual(pos.map(p => [p.direction, p.status, p.pnl]), [["Long", "Closed", 20], ["Short", "Closed", 5]]);
});
test("underlying of a contract", () => {
  for (const [s, u] of [["DIXON26OCTFUT", "DIXON"], ["NIFTY26OCT25000CE", "NIFTY"], ["NIFTY2660923900CE", "NIFTY"], ["SILVERM26JUNFUT", "SILVERM"],
    ["3MINDIA26OCTFUT", "3MINDIA"], ["M&M26OCTFUT", "M&M"], ["BAJAJ-AUTO26OCT9000PE", "BAJAJ-AUTO"], ["INFY", "INFY"], ["Gold Mini", "Gold Mini"]]) assert.equal(underlyingOf(s), u, s);
});
test("revenge flag needs a loss BOOKED shortly before the entry", () => {
  const mk = (id, entryTime, exitTime, pnl, sym = "A") => ({ id, stockName: sym, market: sym, status: "Closed", platform: "Kite", segment: "FO", date: "2026-10-01", exitDate: "2026-10-01", entryTime, pnl, qty: "1", entry: "100", exitPrice: "99", direction: "Long", exitLegs: [{ qty: 1, price: 99, date: "2026-10-01", time: exitTime }] });
  const loser = mk("L", "09:30", "11:00", -5000);
  const during = mk("D", "10:00", "10:30", 100, "B");   // entered while the loser was still open
  const after = mk("R", "11:20", "12:00", 100, "C");    // 20 minutes after the loss was booked
  const flags = Object.fromEntries(detectBehaviourFlags([loser, during, after], []).map(t => [t.id, t.behaviourFlags]));
  assert.ok(!flags.D.includes("Revenge trade"), "not revenge: the loss wasn't booked yet");
  assert.ok(flags.R.includes("Revenge trade"));
});
test("today is the date in India whatever the device timezone", () => {
  assert.equal(istYmd(Date.UTC(2026, 9, 12, 20, 0)), "2026-10-13"); // 01:30 IST
  assert.equal(istYmd(Date.UTC(2026, 9, 12, 18, 0)), "2026-10-12"); // 23:30 IST
});
test("money and ranges", () => {
  assert.equal(fmtAbs(1199819, "₹"), "₹11.99L");
  assert.equal(fmtAbs(99999.99, "₹"), "₹99.9K");
  assert.equal(px(13094.88), "13,095"); assert.equal(px(6.7834), "6.78"); assert.equal(px(1.08345, true), "1.08345");
  assert.deepEqual(periodRange("custom", { from: "2026-09-30", to: "2026-09-01" }), ["2026-09-01", "2026-09-30"]);
});

import { thinSeries, maxDrawdown } from "../../src/lib/series.js";
test("max drawdown: deepest fall from a high, counting the start as a high of 0", () => {
  const eq = [["d1", 100], ["d2", 300], ["d3", 50], ["d4", 200], ["d5", 400], ["d6", 350]].map(([date, pnl]) => ({ date, pnl }));
  const dd = maxDrawdown(eq);
  assert.deepEqual([dd.amount, dd.peak, dd.peakDate, dd.troughDate, dd.current, dd.recovered], [250, 300, "d2", "d3", 50, true]);
  const fromStart = maxDrawdown([{ date: "a", pnl: -80 }, { date: "b", pnl: -20 }]);
  assert.deepEqual([fromStart.amount, fromStart.peakDate, fromStart.troughDate, fromStart.recovered], [80, null, "a", false]);
  assert.equal(maxDrawdown([]).amount, 0);
  const sameDay = maxDrawdown([{ date: "d1", pnl: 100 }, { date: "d1", pnl: -50 }, { date: "d2", pnl: -40 }]);
  assert.deepEqual([sameDay.amount, sameDay.recovered, sameDay.current], [150, false, 140], "a high and a low on the same day isn't a recovery");
});
test("thinning a long series keeps its ends, highs and lows", () => {
  const pts = Array.from({ length: 5000 }, (_, i) => ({ i, v: Math.sin(i / 50) * 100 + (i === 2345 ? 1000 : 0) + (i === 4000 ? -1000 : 0) }));
  const t = thinSeries(pts, "v", 400);
  assert.ok(t.length <= 400 && t.length > 300, `${t.length} points`);
  assert.equal(t[0], pts[0]); assert.equal(t[t.length - 1], pts[4999]);
  assert.ok(t.includes(pts[2345]) && t.includes(pts[4000]), "spikes survive");
  assert.ok(t.every((p, k) => k === 0 || t[k - 1].i < p.i), "still in time order");
  const short = pts.slice(0, 10);
  assert.equal(thinSeries(short, "v"), short, "short series untouched");
});
