import { tradesToFills, openPositions, carriedPositions, holdingsOf, marginsOf, sessionValid, lastResetMs, unitFactor, checksum } from "../../api/_lib/kite.js";
import assert from "node:assert/strict";
// MCX in lots with multiplier: SILVERM 1 lot = 5 kg
const posLots = { day: [{ exchange: "MCX", tradingsymbol: "SILVERM26JUNFUT", buy_quantity: 1, buy_price: 88150, buy_value: 440750, multiplier: 5 }], net: [] };
const posUnits = { day: [{ exchange: "MCX", tradingsymbol: "SILVERM26JUNFUT", buy_quantity: 5, buy_price: 88150, buy_value: 440750, multiplier: 1 }], net: [] };
const t = [{ trade_id: "900000101", order_id: "700000000000101", exchange: "MCX", tradingsymbol: "SILVERM26JUNFUT", transaction_type: "BUY", quantity: 1, average_price: 88150, fill_timestamp: "2026-05-19 10:27:15" }];
let f = tradesToFills(t, posLots)[0];
assert.equal(f.key, "kite:MCX:900000101"); assert.equal(f.qty, 5); assert.equal(f.ts, "2026-05-19T10:27:15"); assert.equal(f.time, "10:27"); assert.equal(f.segment, "COM");
f = tradesToFills([{ ...t[0], quantity: 5 }], posUnits)[0]; assert.equal(f.qty, 5);
assert.equal(unitFactor({ multiplier: 10 }), 10); assert.equal(unitFactor(null), 1);
// NSE equity: factor 1
assert.equal(tradesToFills([{ ...t[0], exchange: "NSE", tradingsymbol: "INFY", quantity: 10 }], { day: [{ exchange: "NSE", tradingsymbol: "INFY", buy_quantity: 10, buy_price: 1500, buy_value: 15000 }] })[0].qty, 10);
const op = openPositions({ net: [{ tradingsymbol: "CRUDEOIL26NOVFUT", exchange: "MCX", quantity: -2, multiplier: 100, sell_quantity: 2, sell_price: 6400, sell_value: 1280000, average_price: 6400, last_price: 6350, unrealised: 10000, overnight_quantity: 0 }, { tradingsymbol: "X", quantity: 0 }] });
assert.equal(op.length, 1); assert.equal(op[0].qty, -200); assert.equal(op[0].pnl, 10000);
// Carried into today: a GOLDM long (5 lots × 10) bought on an earlier day and sold today; a short crude still open;
// a position with nothing to go on but its average; positions not carried are left out
const cr = carriedPositions({ net: [
  { tradingsymbol: "GOLDM26NOVFUT", exchange: "MCX", product: "NRML", quantity: 0, overnight_quantity: 5, multiplier: 10, buy_quantity: 5, buy_price: 146000, buy_value: 7300000,
    day_buy_quantity: 0, day_buy_value: 0, sell_quantity: 5, sell_price: 146447, sell_value: 7322350, day_sell_quantity: 5, day_sell_value: 7322350, average_price: 0, close_price: 146200 },
  { tradingsymbol: "CRUDEOIL26NOVFUT", exchange: "MCX", quantity: -3, overnight_quantity: -2, multiplier: 100, sell_quantity: 3, sell_price: 6420, sell_value: 1926000,
    day_sell_quantity: 1, day_sell_value: 646000, buy_quantity: 0, buy_value: 0, average_price: 6420, close_price: 6400 },
  { tradingsymbol: "INFY", exchange: "NSE", quantity: 10, overnight_quantity: 10, average_price: 1500, close_price: 1490 },
  { tradingsymbol: "NIFTY26OCTFUT", exchange: "NFO", quantity: 75, overnight_quantity: 0, buy_quantity: 75, buy_price: 25000, buy_value: 1875000 },
] });
assert.equal(cr.length, 3);
assert.deepEqual(cr[0], { sym: "GOLDM26NOVFUT", exchange: "MCX", segment: "COM", product: "NRML", side: "buy", qty: 50, price: 146000, from: "traded" }, "the long's traded price, not today's sale");
assert.equal(cr[1].side, "sell"); assert.equal(cr[1].qty, 200); assert.equal(cr[1].price, 6400, "the carried short: (1,926,000 − 646,000) / (2 × 100)");
assert.equal(cr[2].price, 1500); assert.equal(cr[2].from, "average");
// Holdings: Kite's quantity leaves out pledged, T+1 and MTF shares; all count. Empty rows are left out.
const hs = holdingsOf([
  { tradingsymbol: "INFY", exchange: "NSE", isin: "INE009A01021", quantity: 40, t1_quantity: 10, average_price: 1500, last_price: 1600, close_price: 1590, pnl: 5000, day_change: 10, day_change_percentage: 0.63, collateral_quantity: 30, collateral_type: "collateral" },
  { tradingsymbol: "TCS", exchange: "NSE", quantity: 0, t1_quantity: 0 },
  { tradingsymbol: "VGUARD", exchange: "NSE", quantity: 0, t1_quantity: 0, collateral_quantity: 1750, collateral_type: "collateral", average_price: 290, last_price: 282 }, // all of it pledged
  { tradingsymbol: "BLS", exchange: "NSE", quantity: 0, t1_quantity: 0, mtf: { quantity: 2000, used_quantity: 0 }, average_price: 229, last_price: 221 }, // bought on MTF
]);
assert.deepEqual(hs.map(h => h.sym), ["INFY", "VGUARD", "BLS"], "a fully pledged stock and an MTF one are still holdings");
assert.equal(hs[0].qty, 80); assert.equal(hs[0].pledged, 30); assert.equal(hs[0].t1, 10); assert.equal(hs[0].dayChange, 10);
assert.equal(hs[1].qty, 1750); assert.equal(hs[1].pledged, 1750);
assert.equal(hs[2].qty, 2000); assert.equal(hs[2].mtf, 2000);
const mg = marginsOf({ equity: { net: 250000, available: { cash: 100000, collateral: 150000, opening_balance: 100000, live_balance: 90000 }, utilised: { debits: 60000, span: 40000, exposure: 20000, stock_collateral: 30000 } } });
assert.deepEqual([mg.cash, mg.collateral, mg.span + mg.exposure, mg.stockCollateral], [100000, 150000, 60000, 30000], "the margin pledged stocks give, and F&O margin in use");
assert.equal(mg.mcx, undefined, "no commodity segment: none kept");
const mg2 = marginsOf({ equity: { available: { cash: 50000, collateral: 100000 }, utilised: { span: 10000, exposure: 5000, liquid_collateral: 20000 } },
  commodity: { enabled: true, net: 9000, available: { cash: 9000 }, utilised: { span: 70000, exposure: 7000, option_premium: 0 } } });
assert.deepEqual(mg2.mcx, { cash: 9000, net: 9000, span: 70000, exposure: 7000, premium: 0 }, "MCX margin is kept: pledged margin funds it too");
assert.equal(mg2.liquidCollateral, 20000);
assert.equal(marginsOf({ equity: { available: {}, utilised: {} }, commodity: { enabled: false, utilised: { span: 1 } } }).mcx, undefined, "a segment that's off: left out");
assert.equal(marginsOf({}), null);
// Fills keep the product (CNC delivery, MIS intraday, NRML)
assert.equal(tradesToFills([{ ...t[0], product: "cnc" }], posLots)[0].product, "CNC");
// Session expiry at 00:30 UTC
const at = (s) => Date.parse(s);
assert.equal(lastResetMs(at("2026-10-12T05:00:00Z")), at("2026-10-12T00:30:00Z"));
assert.equal(lastResetMs(at("2026-10-12T00:10:00Z")), at("2026-10-11T00:30:00Z"));
assert.ok(sessionValid({ accessToken: "a", loginAt: at("2026-10-12T03:00:00Z") }, at("2026-10-12T20:00:00Z")));
assert.ok(!sessionValid({ accessToken: "a", loginAt: at("2026-10-11T20:00:00Z") }, at("2026-10-12T01:00:00Z")));
assert.equal(checksum("k", "r", "s").length, 64);
console.log("kite helpers: all assertions passed");
