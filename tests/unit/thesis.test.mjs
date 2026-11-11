// Thesis exposure (#54): which idea a trade leans on, the risk if every stop hits, leverage, limits, the same-thesis flag
import test from "node:test";
import assert from "node:assert/strict";
import { exposure, leanOf, notionalOf, optionOf, overLimits, thesisLabel, thesisLimits, worldKey } from "../../src/lib/thesis.js";
import { reflagAll } from "../../src/lib/flags.js";

const P = (id, sym, dir, extra = {}) => ({ id, status: "Open", platform: "FundedNext", cur: "$", market: sym, stockName: sym, direction: dir, qty: "1", date: "2026-11-10", entryTime: "10:00", ...extra });
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);

test("which idea a trade leans on: the dollar, gold, oil, the Nifty", () => {
  assert.deepEqual(leanOf(P("a", "EURUSD", "Long")), { thesis: "DXY", sign: -1 }, "a pair quoted in dollars bought: dollar down");
  assert.deepEqual(leanOf(P("a", "GBPUSD", "Short")), { thesis: "DXY", sign: 1 });
  assert.deepEqual(leanOf(P("a", "USDJPY", "Short")), { thesis: "DXY", sign: -1 }, "a pair priced from the dollar sold: dollar down");
  assert.deepEqual(leanOf(P("a", "USDCAD.r", "Long")), { thesis: "DXY", sign: 1 }, "a broker's suffix doesn't matter");
  assert.equal(leanOf(P("a", "EURJPY", "Long")), null, "a cross leans on neither side");
  assert.deepEqual(leanOf(P("a", "XAUUSD", "Long")), { thesis: "GOLD", sign: 1 }, "gold isn't a currency");
  assert.deepEqual(leanOf(P("a", "XAGUSD", "Short")), { thesis: "GOLD", sign: -1 }, "silver goes with gold");
  assert.deepEqual(leanOf(P("a", "USOIL", "Long")), { thesis: "OIL", sign: 1 });
  assert.equal(leanOf(P("a", "US30", "Long")), null);
  // ₹: MCX metals and crude, and the Nifty's own F&O (no stocks)
  const K = (sym, dir, extra = {}) => ({ id: "k", status: "Open", platform: "Kite", market: sym, stockName: sym, direction: dir, qty: "75", ...extra });
  assert.deepEqual(leanOf(K("GOLDM26DECFUT", "Long")), { thesis: "GOLD", sign: 1 });
  assert.deepEqual(leanOf(K("SILVERM26NOVFUT", "Short")), { thesis: "GOLD", sign: -1 });
  assert.deepEqual(leanOf(K("CRUDEOIL26NOVFUT", "Long")), { thesis: "OIL", sign: 1 });
  assert.deepEqual(leanOf(K("NIFTY26NOVFUT", "Short")), { thesis: "NIFTY", sign: -1 });
  assert.equal(leanOf(K("RELIANCE26NOVFUT", "Long")), null, "stock futures: no beta to the Nifty");
  assert.equal(leanOf(K("BANKNIFTY26NOVFUT", "Long")), null, "Bank Nifty isn't one of the four");
  // options lean with their type and side
  assert.deepEqual(leanOf(K("NIFTY26N1825000CE", "Long")), { thesis: "NIFTY", sign: 1 }, "a call bought: up");
  assert.deepEqual(leanOf(K("NIFTY26N1825000PE", "Long")), { thesis: "NIFTY", sign: -1 }, "a put bought: down");
  assert.deepEqual(leanOf(K("NIFTY26N1825000CE", "Short")), { thesis: "NIFTY", sign: -1 }, "a call sold: down");
  assert.deepEqual(leanOf(K("NIFTY 24800 PE", "Short")), { thesis: "NIFTY", sign: 1 }, "a put sold: up (the options calculator's names)");
  assert.deepEqual(optionOf(K("NIFTY26NOV25000CE")), { strike: 25000, call: true });
  assert.equal(optionOf(K("NIFTY26NOVFUT")), null);
  assert.equal(worldKey(K("x")), "₹"); assert.equal(worldKey(P("p", "EURUSD", "Long")), "prop");
});

test("size: units × price (live where known), options strike × delta", () => {
  near(notionalOf(P("a", "EURUSD", "Long", { entry: "1.16", multiplier: 100000, qty: "2" })), 232000);
  near(notionalOf(P("a", "USDJPY", "Short", { entry: "157.97", multiplier: 100000 / 157.97, qty: "13" })), 1300000, 1e-3, "USDJPY: 13 lots = $1.3M");
  near(notionalOf(P("a", "XAUUSD", "Long", { entry: "4050", multiplier: 100, qty: "0.4" })), 162000);
  near(notionalOf({ market: "NIFTY", stockName: "NIFTY26NOVFUT", qty: "75", multiplier: 1, entry: "25000" }, 25200), 75 * 25200, 1e-6, "the live price when there is one");
  near(notionalOf({ market: "NIFTY", stockName: "NIFTY26N1825000PE", qty: "75", multiplier: 1, entry: "120", delta: 0.4 }), 75 * 25000 * 0.4);
  near(notionalOf({ market: "NIFTY", stockName: "NIFTY26N1825000PE", qty: "75", multiplier: 1, entry: "120", delta: 40 }), 75 * 25000 * 0.4, 1e-6, "a delta typed as 40 is 0.4");
  assert.equal(notionalOf({ market: "NIFTY", stockName: "NIFTY26N1825000PE", qty: "75", multiplier: 1, entry: "120" }), null, "no delta yet: unknown");
});

test("exposure per idea: risk if every stop hits, leverage, hedges, missing stops and deltas", () => {
  const caps = { FundedNext: 100000, FundingPips: 100000 };
  const capOf = (t) => caps[t.platform];
  const trades = [
    P("e", "EURUSD", "Long", { entry: "1.1600", stopLoss: "1.1550", multiplier: 100000, qty: "2" }),       // risks 1,000, $232K
    P("g", "GBPUSD", "Long", { entry: "1.3400", stopLoss: "1.3350", multiplier: 100000, qty: "1", platform: "FundingPips" }), // 500, $134K
    P("j", "USDJPY", "Short", { entry: "150", multiplier: 100000 / 150, qty: "1" }),                        // no stop, $100K
    P("x", "XAUUSD", "Long", { entry: "4000", stopLoss: "3990", multiplier: 100, qty: "1" }),               // gold: 1,000, $400K
    P("c", "EURJPY", "Long", { entry: "170", stopLoss: "169", multiplier: 600, qty: "1" }),                 // no idea
    { ...P("closed", "EURUSD", "Long", { entry: "1.16", stopLoss: "1.15", multiplier: 100000 }), status: "Closed" },
  ];
  const groups = exposure(trades, { capOf });
  assert.deepEqual(groups.map(g => g.key), ["prop|GOLD", "prop|DXY"], "biggest risk first: gold 1% of its account, the dollar 0.75%");
  const dxy = groups[1];
  assert.equal(dxy.trades.length, 3); assert.equal(dxy.capital, 200000, "the two accounts it's on, once each");
  near(dxy.risk, 1500, 1e-6); near(dxy.riskPct, 0.75, 1e-9);
  assert.deepEqual(dxy.noStop.map(t => t.id), ["j"], "no stop: listed apart, not counted as 0");
  near(dxy.net, -(232000 + 134000 + 100000), 1e-3); near(dxy.levNet, 2.33, 1e-6);
  assert.equal(dxy.sign, -1); assert.equal(dxy.hedged, false);
  assert.equal(thesisLabel(dxy.thesis, dxy.sign), "DXY ↓");
  // a hedge: net for leverage, gross for risk
  const hedge = exposure([trades[0], P("u", "USDCAD", "Long", { entry: "1.40", stopLoss: "1.39", multiplier: 100000 / 1.40, qty: "1" })], { capOf });
  assert.equal(hedge[0].hedged, true); near(hedge[0].levGross, (232000 + 100000) / 100000, 1e-6); near(hedge[0].levNet, (232000 - 100000) / 100000, 1e-6);
  near(hedge[0].risk, 1000 + 0.01 * 100000 / 1.40, 1e-6, "both stops counted");
  // Kite and Offline on one capital (not split): counted once
  const shared = {};
  const nifty = (id, platform) => ({ id, status: "Open", platform, market: "NIFTY", stockName: "NIFTY26NOVFUT", direction: "Long", qty: "75", multiplier: 1, entry: "25000", stopLoss: "24900" });
  const one = exposure([nifty("k", "Kite"), nifty("o", "Offline")], { capOf: () => 2000000, poolOf: () => shared });
  assert.equal(one[0].capital, 2000000); near(one[0].riskPct, 0.75, 1e-9); assert.deepEqual(one[0].accounts, ["Kite", "Offline"]);
  // Kite's capital includes the day's pledged margin and Offline's doesn't: the pool takes the larger, whatever comes first
  const pledged = (t) => t.platform === "Kite" ? 2500000 : 2000000;
  for (const order of [["k", "o"], ["o", "k"]]) {
    const g = exposure(order.map(id => nifty(id, id === "k" ? "Kite" : "Offline")), { capOf: pledged, poolOf: () => shared });
    assert.equal(g[0].capital, 2500000, `order ${order}`);
  }
  // options without a delta: listed apart from the leverage
  const opt = exposure([{ id: "o", status: "Open", platform: "Kite", market: "NIFTY", stockName: "NIFTY26N1825000PE", direction: "Long", qty: "75", multiplier: 1, entry: "120", stopLoss: "60" }], { capOf: () => 1000000 });
  assert.equal(opt[0].noDelta.length, 1); assert.equal(opt[0].levNet, 0); near(opt[0].risk, 75 * 60, 1e-9); assert.equal(opt[0].cur, "₹");
});

test("limits: editable, with defaults; over is past them", () => {
  assert.deepEqual(thesisLimits({}), { trades: 2, riskPct: 2, lev: { DXY: null, GOLD: null, OIL: null, NIFTY: null } });
  const L = thesisLimits({ thesisMaxTrades: 3, thesisMaxRiskPct: 1.5, thesisMaxLev: { DXY: 10 } });
  assert.equal(L.trades, 3); assert.equal(L.riskPct, 1.5); assert.equal(L.lev.DXY, 10); assert.equal(L.lev.GOLD, null);
  assert.deepEqual(overLimits({ thesis: "DXY", riskPct: 1.6, levNet: 9 }, L), { risk: true, lev: false });
  assert.deepEqual(overLimits({ thesis: "DXY", riskPct: 1.5, levNet: 10.5 }, L), { risk: false, lev: true });
  assert.deepEqual(overLimits({ thesis: "GOLD", riskPct: null, levNet: 50 }, L), { risk: false, lev: false }, "no leverage limit set: only shown");
});

test("the same idea past your trades a day: the 3rd is flagged; opposite leans and other worlds don't add up", () => {
  const C = (id, sym, dir, tm, extra = {}) => P(id, sym, dir, { status: "Closed", entry: "1", exitPrice: "1.01", multiplier: 1, pnl: 1, exitDate: "2026-11-10", entryTime: tm, exitTime: "23:00", ...extra });
  const day = [C("a", "EURUSD", "Long", "10:00"), C("b", "GBPUSD", "Long", "11:00"), C("u", "USDCAD", "Long", "11:30"), C("c", "USDJPY", "Short", "12:00"), C("d", "NZDUSD", "Long", "13:00")];
  const f = Object.fromEntries(reflagAll(day, { propMaxTradesDay: 9 }).map(t => [t.id, (t.behaviourFlags || []).filter(x => x.startsWith("Same thesis"))]));
  assert.deepEqual(f, { a: [], b: [], u: [], c: ["Same thesis (3rd on DXY ↓ today)"], d: ["Same thesis (4th on DXY ↓ today)"] });
  assert.ok(reflagAll(day, { propMaxTradesDay: 9, thesisMaxTrades: 4 }).every(t => !(t.behaviourFlags || []).some(x => x.startsWith("Same thesis"))), "your own limit");
  // Kite's gold and prop's gold are different worlds
  const K = (id, tm) => ({ id, status: "Closed", platform: "Kite", market: "GOLDM", stockName: "GOLDM26DECFUT", direction: "Long", entry: "1", exitPrice: "1.01", qty: "1", pnl: 1, date: "2026-11-10", exitDate: "2026-11-10", entryTime: tm, exitTime: "23:00" });
  const mixed = [K("k1", "09:00"), K("k2", "09:30"), C("x1", "XAUUSD", "Long", "10:00")];
  assert.ok(reflagAll(mixed, { propMaxTradesDay: 9, maxTradesDay: 9 }).every(t => !(t.behaviourFlags || []).some(x => x.startsWith("Same thesis"))));
});
