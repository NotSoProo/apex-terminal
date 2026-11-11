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
  // the calculator's own names
  assert.deepEqual(leanOf(P("a", "Oil (WTI/USOIL)", "Short")), { thesis: "OIL", sign: -1 });
  assert.deepEqual(leanOf(P("a", "XAU/USD (Gold)", "Long")), { thesis: "GOLD", sign: 1 });
  assert.deepEqual(leanOf(P("a", "USD/JPY", "Long")), { thesis: "DXY", sign: 1 });
  assert.equal(leanOf(P("a", "Natural Gas", "Long")), null);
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

test("today's trades on an idea: plans, paper and carried-in positions don't count", async () => {
  const { enteredOn } = await import("../../src/lib/thesis.js");
  const day = "2026-11-10";
  const list = [
    P("a", "EURUSD", "Long", { date: day }),
    { ...P("p", "EURUSD", "Long", { date: day }), source: "plan", status: "Planned" },   // the plan for "a"
    P("x", "EURUSD", "Long", { date: day, isPaper: true }),
    P("c", "GBPUSD", "Long", { date: day, carriedIn: true }),
    P("s", "USDJPY", "Long", { date: day }),                                             // the other way: dollar up
    P("y", "NZDUSD", "Long", { date: "2026-11-09" }),
    { ...P("k", "EURUSD", "Long", { date: day }), direction: "" },                       // a P&L only
  ];
  assert.equal(enteredOn(list, day, "prop", "DXY", -1), 1);
  assert.equal(enteredOn(list, day, "prop", "DXY", 1), 1);
});

test("a prop account's daily limit if every stop hits: today's result less every stop", async () => {
  const { dailyIfStopsHit } = await import("../../src/lib/thesis.js");
  const open = [P("e", "EURUSD", "Long", { entry: "1.16", stopLoss: "1.155", multiplier: 100000, qty: "2" }), P("j", "USDJPY", "Short", { entry: "150", multiplier: 100000 / 150 })];
  const st = { dailyAmt: 5000, todayPnl: -1000, rules: { daily: 5 }, size: 100000 };
  const d = dailyIfStopsHit(open, st);
  near(d.used, 2000, 1e-6); near(d.share, 0.4, 1e-9);
  assert.deepEqual({ ...d, used: 0, share: 0 }, { used: 0, of: 5000, share: 0, noStop: 1, pct: 5, size: 100000 }, "$1,000 lost today + $1,000 at the stop; USDJPY without a stop counted apart");
  assert.equal(dailyIfStopsHit(open, { ...st, todayPnl: 3000 }).used, 0, "a good day leaves room: never below 0");
  assert.equal(dailyIfStopsHit([], st), null);
  assert.equal(dailyIfStopsHit(open, { ...st, dailyAmt: 0 }), null, "no daily limit");
});

test("the bell: ideas past your limits and accounts every stop would take past the daily limit", async () => {
  const { exposureOpts, ideasOver } = await import("../../src/lib/thesis.js");
  const settings = { thesisMaxRiskPct: 1, thesisMaxLev: { GOLD: 3 }, accounts: { FundedNext: { name: "FN 100K", size: 100000, program: "fn-2step" } } };
  const day = "2026-11-10";
  const trades = [
    P("e", "EURUSD", "Long", { date: day, entry: "1.16", stopLoss: "1.15", multiplier: 100000, qty: "1.5" }),   // $1,500: 1.5%
    P("g", "XAUUSD", "Long", { date: day, entry: "4000", stopLoss: "3999", multiplier: 100, qty: "1" }),         // $100, 4× leverage
    P("u", "AUDUSD", "Long", { date: "2026-11-09", entry: "0.65", stopLoss: "0.649", multiplier: 100000 }),
  ];
  const st = { dailyAmt: 5000, todayPnl: -4000, rules: { daily: 5 }, size: 100000 };
  const out = ideasOver({ trades, settings, opts: exposureOpts(settings, null), day, propStates: [{ acct: { id: "FundedNext", name: "FN 100K" }, st }] });
  assert.deepEqual(out.map(x => [x.key, x.level]), [["prop|DXY", "red"], ["prop|GOLD", "amber"], ["daily|FundedNext", "red"]]);
  assert.match(out[0].text, /^DXY ↓: 1\.6% at risk, over your 1%$/);
  assert.equal(out[1].text, "Gold ↑: 4.0× leverage, over your 3×");
  assert.match(out[2].text, /FN 100K: every open stop would break the daily limit \(\d+% of your 5%\)/);
  // three today on the dollar: the 3rd is past your 2
  const more = [...trades, P("n", "NZDUSD", "Long", { date: day, entry: "0.6", stopLoss: "0.5999", multiplier: 100000 }), P("a", "AUDUSD", "Long", { date: day, entry: "0.65", stopLoss: "0.6499", multiplier: 100000 })];
  const dxy = ideasOver({ trades: more, settings: { ...settings, thesisMaxRiskPct: 9 }, opts: exposureOpts(settings, null), day }).find(x => x.key === "prop|DXY");
  assert.equal(dxy.text, "DXY ↓: 3rd trade today, over your 2"); assert.equal(dxy.level, "amber");
});


test("a stop at breakeven or better: the trade leaves the exposure and the daily line", async () => {
  const { dailyIfStopsHit, stopLocked } = await import("../../src/lib/thesis.js");
  const e = P("e", "EURUSD", "Long", { entry: "1.16", stopLoss: "1.155", multiplier: 100000 });          // $500 at the stop
  const be = P("b", "GBPUSD", "Long", { entry: "1.34", stopLoss: "1.34", multiplier: 100000 });          // at the entry
  const locked = P("l", "USDJPY", "Short", { entry: "150", stopLoss: "149.5", multiplier: 100000 / 150 }); // profit locked
  assert.equal(stopLocked(be), true); assert.equal(stopLocked(locked), true); assert.equal(stopLocked(e), false);
  assert.equal(stopLocked(P("n", "EURUSD", "Long", { entry: "1.16" })), false, "no stop isn't breakeven");
  const g = exposure([e, be, locked], { capOf: () => 100000 })[0];
  assert.deepEqual(g.trades.map(t => t.id), ["e"], "only the trade that can still lose"); assert.equal(g.noStop.length, 0);
  near(g.levNet, 1.16, 1e-9, "its leverage alone");
  const d = dailyIfStopsHit([e, be, locked], { dailyAmt: 5000, todayPnl: 0, rules: { daily: 5 }, size: 100000 });
  near(d.used, 500, 1e-6); assert.equal(d.noStop, 0, "breakeven isn't 'without a stop'");
  assert.equal(dailyIfStopsHit([be], { dailyAmt: 5000, todayPnl: 0 }), null, "nothing left to lose: no line");
});

test("prop, funded accounts together: one pool of their combined size; challenges aside", async () => {
  const { exposureOpts, fundedTogether } = await import("../../src/lib/thesis.js");
  const { accountsOf } = await import("../../src/lib/accounts.js");
  const settings = { accounts: {
    FundedNext: { name: "FN 100K", size: 100000, program: "fn-2step", phase: "funded" },
    FundingPips: { name: "FP 100K", size: 100000, program: "fp-2step", phase: "funded" },
    FN2: { name: "FN 50K", kind: "prop", firm: "FundedNext", size: 50000, program: "fn-2step", phase: "p1" }, // a challenge
    Old: { name: "Old 25K", kind: "prop", firm: "FundedNext", size: 25000, program: "fn-2step", phase: "funded", status: "failed" },
  } };
  const f = fundedTogether(accountsOf(settings));
  assert.equal(accountsOf(settings).filter(a => a.kind === "prop").length, 4, "all four are prop accounts");
  assert.deepEqual([...f.ids].sort(), ["FundedNext", "FundingPips"], "the challenge and the failed account aside"); assert.equal(f.size, 200000);
  const gold = P("x", "XAUUSD", "Long", { entry: "4000", stopLoss: "3990", multiplier: 100 });           // $1,000 on FN
  const g = exposure([gold], exposureOpts(settings, null, null, { propTotal: f.size }))[0];
  assert.equal(g.capital, 200000, "all the funded accounts, not only the one the idea is on"); near(g.riskPct, 0.5, 1e-9);
  // a second trade on the other account only adds
  const two = exposure([gold, { ...gold, id: "y", platform: "FundingPips" }], exposureOpts(settings, null, null, { propTotal: f.size }))[0];
  assert.equal(two.capital, 200000); near(two.riskPct, 1, 1e-9);
  // one account on its own: its size
  near(exposure([gold], exposureOpts(settings, null))[0].riskPct, 1, 1e-9);
});

test("your ₹ money is one pot: all your ₹ capital, split or not; a trade added only raises the %", async () => {
  const { exposureOpts } = await import("../../src/lib/thesis.js");
  const { capitalModel } = await import("../../src/lib/capital.js");
  const { today } = await import("../../src/lib/dates.js");
  const nifty = (id, platform, sl) => ({ id, status: "Open", platform, market: "NIFTY", stockName: "NIFTY26NOVFUT", direction: "Long", qty: "75", multiplier: 1, entry: "25000", stopLoss: sl, date: today() });
  for (const [settings, pot] of [[{ totalCapital: 2000000 }, 2000000], [{ totalCapital: 3000000, accounts: { Kite: { startCapital: 2000000 }, Offline: { startCapital: 1000000 } } }, 3000000]]) {
    const o = exposureOpts(settings, capitalModel([], settings));
    const one = exposure([nifty("k", "Kite", "24800")], o)[0], two = exposure([nifty("k", "Kite", "24800"), nifty("o", "Offline", "24900")], o)[0];
    assert.equal(two.capital, pot, "all your ₹ capital, not only the accounts the idea is on");
    near(one.riskPct, 15000 / pot * 100, 1e-9); near(two.riskPct, 22500 / pot * 100, 1e-9);
  }
});

test("the bell on prop: ideas from the funded accounts together, the daily limit for every account", async () => {
  const { exposureOpts, ideasOver } = await import("../../src/lib/thesis.js");
  const settings = { thesisMaxRiskPct: 0.5, accounts: { FundedNext: { name: "FN 100K", size: 100000, program: "fn-2step", phase: "funded" }, FN2: { name: "FN 50K", kind: "prop", firm: "FundedNext", size: 50000, program: "fn-2step", phase: "p1" } } };
  const ch = P("c", "XAUUSD", "Long", { platform: "FN2", date: "2026-11-10", entry: "4000", stopLoss: "3990", multiplier: 100, qty: "3" }); // $3,000 on the challenge
  const st = { dailyAmt: 2500, todayPnl: 0, rules: { daily: 5 }, size: 50000 };
  const out = ideasOver({ trades: [ch], ideaTrades: [], settings, opts: exposureOpts(settings, null, null, { propTotal: 100000 }), day: "2026-11-10", propStates: [{ acct: { id: "FN2", name: "FN 50K" }, st }] });
  assert.deepEqual(out.map(x => [x.key, x.account]), [["daily|FN2", "FN2"]], "no gold alert from a challenge; its daily limit still warns");
});

test("Exness: its capital at today's open (an older trade doesn't lift it); its bell alert named, opening Exness", async () => {
  const { exposureOpts, ideasOver } = await import("../../src/lib/thesis.js");
  const { capitalModel } = await import("../../src/lib/capital.js");
  const { setOwnUsdAccounts } = await import("../../src/lib/trades.js");
  const { ownUsdIds } = await import("../../src/lib/accounts.js");
  const { today } = await import("../../src/lib/dates.js");
  const T = today(), s = { totalCapital: 1e6, thesisMaxRiskPct: 1.8, accounts: { ExnessUSD: { startCapital: 1500 } } };
  setOwnUsdAccounts(ownUsdIds(s));
  const X = (id, o) => ({ id, platform: "ExnessUSD", cur: "$", market: "XAUUSD", stockName: "XAUUSD", direction: "Long", multiplier: 100, entry: "4000", stopLoss: "3990", status: "Open", ...o });
  const loss = X("c", { status: "Closed", date: "2026-11-06", exitDate: "2026-11-06", qty: "1", exitPrice: "3995", pnl: -500 });
  const A = X("a", { date: T, qty: "0.02" }), B = X("b", { date: "2026-11-05", qty: "0.001" });
  const o = exposureOpts(s, capitalModel([loss, A, B], s));
  const one = exposure([A], o)[0], two = exposure([A, B], o)[0];
  assert.equal(one.capital, 1000); assert.equal(two.capital, 1000, "today's open, whichever day each trade was entered");
  assert.ok(two.riskPct > one.riskPct, "a trade added raises the %");
  const bell = ideasOver({ trades: [A, B], settings: s, opts: o, day: T });
  assert.equal(bell.length, 1); assert.equal(bell[0].account, "ExnessUSD", "its tap opens Exness");
  assert.match(bell[0].text, /^Exness · Gold ↑: 2\.1% at risk, over your 1\.8%$/);
  setOwnUsdAccounts([]);
});

test("past a limit, a figure never rounds back onto it", async () => {
  const { levText, pctText } = await import("../../src/lib/thesis.js");
  assert.equal(levText(1.625, 1.6), "1.63×"); assert.equal(levText(1.625), "1.6×");
  assert.equal(pctText(2.04, 2), "2.04%"); assert.equal(pctText(1.96, 2), "2.0%", "under it: as usual");
  assert.equal(pctText(10.4, 10), "10.40%"); assert.equal(levText(null, 2), "—");
  // a hair over (two 1% stops rounded to the paisa) is at the limit, not past it
  assert.equal(pctText(2.00001, 2), "2.0%"); assert.deepEqual(overLimits({ thesis: "DXY", riskPct: 2.00001, levNet: 1.6001 }, { riskPct: 2, lev: { DXY: 1.6 } }), { risk: false, lev: false });
  assert.equal(pctText(2.006, 2), "2.01%", "past it: rounded up, never onto the limit");
});
