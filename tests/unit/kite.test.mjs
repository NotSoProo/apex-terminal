import { tradesToFills, openPositions, sessionValid, lastResetMs, unitFactor, checksum } from "../../api/_lib/kite.js";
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
// Session expiry at 00:30 UTC
const at = (s) => Date.parse(s);
assert.equal(lastResetMs(at("2026-10-12T05:00:00Z")), at("2026-10-12T00:30:00Z"));
assert.equal(lastResetMs(at("2026-10-12T00:10:00Z")), at("2026-10-11T00:30:00Z"));
assert.ok(sessionValid({ accessToken: "a", loginAt: at("2026-10-12T03:00:00Z") }, at("2026-10-12T20:00:00Z")));
assert.ok(!sessionValid({ accessToken: "a", loginAt: at("2026-10-11T20:00:00Z") }, at("2026-10-12T01:00:00Z")));
assert.equal(checksum("k", "r", "s").length, 64);
console.log("kite helpers: all assertions passed");
