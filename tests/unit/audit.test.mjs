// The money audit of Nov 2026: one multiplier rule for P&L, risk and charges; a prop day judged at its lowest point;
// a hand-logged $ trade closed from the dashboard worked out the way the trade form does it. No browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { accountState, usdMove } from "../../src/lib/prop.js";
import { calcMetrics, chargesInr, lotsOf, multOf, riskOf } from "../../src/lib/trades.js";

const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test("a trade saved without its multiplier: charges on the same size as its P&L and risk", () => {
  const t = { market: "MCX Crude Oil", stockName: "CRUDEOIL", direction: "Long", status: "Closed", entry: "6000", exitPrice: "6050", stopLoss: "5980",
    qty: "1", date: "2026-11-10", exitDate: "2026-11-10", platform: "Kite", segment: "COM" };
  assert.equal(multOf(t), 100);
  assert.equal(calcMetrics(t).pnl, 5000); assert.equal(riskOf(t), 2000);
  near(chargesInr(t), chargesInr({ ...t, multiplier: 100 }));
  assert.equal(lotsOf(t), 1, "one lot, not a hundredth of one");
  // by hand, 1 lot of crude 6000 → 6050 (₹6,00,000 buy, ₹6,05,000 sell): brokerage ₹20 + ₹20 (0.03% is more than ₹20),
  // CTT 0.01% of the sell ₹60.50, MCX 0.0021% of ₹12,05,000 = ₹25.305, SEBI ₹1.205, GST 18% of (40 + 25.305 + 1.205) = ₹11.97,
  // stamp 0.002% of the buy ₹12 → ₹150.98
  near(chargesInr(t), 40 + 60.5 + 25.305 + 1.205 + 0.18 * (40 + 25.305 + 1.205) + 12);
});

test("a prop day is judged at its lowest point, not where it closed", () => {
  const acct = { id: "FP", kind: "prop", firm: "FundingPips", program: "fp-2step", phase: "p1", size: 100000, start: "2026-11-01", tz: "ny" };
  const T = (id, net, time) => ({ id, platform: "FP", cur: "$", status: "Closed", date: "2026-11-03", exitDate: "2026-11-03",
    srvOpen: `2026-11-03 ${time}`, srvClose: `2026-11-03 ${time}`, pnl: net, commission: 0, swap: 0 });
  const s = accountState(acct, [T("a", -5600, "10:00:00"), T("b", 2000, "12:00:00")], [], {}, Date.UTC(2026, 10, 10));
  assert.ok(s.dailyBreach, "−$5,600 broke the $5,000 limit, whatever came after");
  assert.equal(s.dailyBreach.low, -5600);
  assert.equal(s.worstDay.pnl, -5600); near(s.worstDay.used, 1.12);
  const ok = accountState(acct, [T("a", -4000, "10:00:00"), T("b", 2000, "12:00:00")], [], {}, Date.UTC(2026, 10, 10));
  assert.equal(ok.dailyBreach, null); near(ok.worstDay.used, 0.8);
});

test("a dollar-based pair earns its quote currency, converted at the exit", () => {
  // USDJPY 150.00 → 151.50 long, 1 lot: ¥150,000, $990.10 at 151.50
  near(usdMove("USDJPY", "Long", 150, 151.5, 1, 666.67), 150000 / 151.5);
  near(usdMove("EURUSD", "Short", 1.1, 1.095, 2, 100000), 1000);
  near(usdMove("XAUUSD", "Long", 2400, 2410, 0.5, 100), 500);
  assert.equal(usdMove("EURJPY", "Long", 160, 161, 1, 1), null, "a cross needs a rate we don't have");
});

test("a metal, oil or index trade closes on its own $ per point (firms' contract sizes differ)", () => {
  near(usdMove("USOIL", "Long", 70, 71, 1, 100), 100);
  near(usdMove("US30", "Long", 40000, 40100, 1, 10), 1000);
  near(usdMove("XAUUSD", "Long", 2400, 2405, 1, 10), 50);
});

test("an open cross without its $ per point has unknown risk, not a fraction of a dollar", () => {
  const t = { platform: "FundingPips", cur: "$", market: "EURGBP", stockName: "EURGBP", direction: "Long", status: "Open", entry: "0.87", stopLoss: "0.868", qty: "1" };
  assert.equal(riskOf(t), null);
  near(riskOf({ ...t, multiplier: 128000 }), 256);
  assert.ok(riskOf({ ...t, market: "EURUSD", stockName: "EURUSD", multiplier: 100000 }) > 0);
});
