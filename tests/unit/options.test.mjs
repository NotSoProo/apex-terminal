// The options calculator: Black-76 on the future, implied vol, and the futures-setup analysis (src/lib, no browser).
import assert from "node:assert/strict";
import { test } from "node:test";
import { bsGreeks, bsPrice, impliedVol } from "../../src/lib/options.js";
import { analyse, deltaOf, optionName, presetOf, roundTick, touchChance, yearsTo } from "../../src/lib/optcalc.js";
import { newPlan, planMatches } from "../../src/lib/plans.js";

const near = (a, b, tol = 0.01, msg = "") => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a}`);
const NOW = Date.parse("2026-10-13T10:00:00+05:30");
const crude = presetOf({}, "CRUDEOIL");
const base = { inst: crude, futNow: "8800", entry: "", sl: "8700", target: "9100", strike: "8500", premium: "495", iv: "", delta: "",
  expiry: "2026-11-02", speedDays: 1, ivAfter: "", riskPct: 1, capital: 1_165_000, today: "2026-10-13" };

test("Black-76: textbook values, put-call parity, greeks", () => {
  near(bsPrice(100, 100, 1, 0.2, true), 7.9656, 1e-3, "ATM call, 1 year, 20%");
  const c = bsPrice(8800, 8500, 0.05, 0.4, true), p = bsPrice(8800, 8500, 0.05, 0.4, false);
  near(c - p, 300, 1e-6, "call − put = F − K");
  const g = bsGreeks(8800, 8500, 0.05, 0.4, true);
  near(g.delta - bsGreeks(8800, 8500, 0.05, 0.4, false).delta, 1, 1e-9, "call delta − put delta = 1");
  near((bsPrice(8801, 8500, 0.05, 0.4, true) - bsPrice(8799, 8500, 0.05, 0.4, true)) / 2, g.delta, 1e-4, "delta = slope");
  near(bsPrice(8800, 8500, 0.05, 0.41, true) - c, g.vega, 0.05, "vega per IV point");
  near(bsPrice(8800, 8500, 0.05 - 1 / 365, 0.4, true) - c, g.theta, 0.2, "theta per day");
  assert.equal(bsPrice(8800, 8500, 0, 0.4, true), 300, "at expiry: intrinsic");
});

test("implied vol: recovers the vol, refuses impossible premiums", () => {
  const T = 20 / 365;
  near(impliedVol(bsPrice(8800, 8500, T, 0.37, true), 8800, 8500, T, true), 0.37, 1e-6);
  near(impliedVol(bsPrice(24000, 24200, 3 / 365, 0.13, false), 24000, 24200, 3 / 365, false), 0.13, 1e-6);
  assert.equal(impliedVol(299, 8800, 8500, T, true), null, "below intrinsic");
  assert.equal(impliedVol(9000, 8800, 8500, T, true), null, "above the future");
});

test("time to expiry counts hours, in India time", () => {
  near(yearsTo("2026-10-13", "23:30", NOW) * 365 * 24, 13.5, 1e-6, "10:00 → 23:30 the same day");
  near(yearsTo("2026-10-14", "15:30", NOW) * 365, 1 + 5.5 / 24, 1e-9);
  assert.equal(yearsTo("2026-10-12", "23:30", NOW), 0, "passed");
  assert.equal(roundTick(423.17, 0.1), 423.2); assert.equal(roundTick(423.17, 0.05), 423.15); assert.equal(roundTick(423.3, 0.5), 423.5);
  assert.equal(deltaOf(62), 0.62); assert.equal(deltaOf(-0.38), 0.38);
  near(touchChance(100, 100, 0.2, 0.01), 1, 1e-6, "at the level: certain");
  assert.ok(touchChance(8800, 9100, 0.4, 1 / 365) < touchChance(8800, 9100, 0.4, 5 / 365), "more time, better odds");
});

test("futures setup → option levels, size and the future beside it", () => {
  const r = analyse(base, NOW);
  assert.equal(r.error, undefined);
  assert.equal(r.side, "CE"); assert.ok(r.long);
  const T0 = yearsTo("2026-11-02", "23:30", NOW), t1 = T0 - 1 / 365;
  near(bsPrice(8800, 8500, T0, r.sigma, true), 495, 1e-6, "the vol prices this strike exactly");
  assert.equal(r.entryPrem, 495, "entry now = the premium you typed");
  near(r.slPrem, bsPrice(8700, 8500, t1, r.sigma, true), 1e-9, "stop: future at the SL a day later");
  near(r.tgtPrem, bsPrice(9100, 8500, t1, r.sigma, true), 1e-9, "target: future at the target a day later");
  assert.equal(r.levels.sl, roundTick(r.slPrem, 0.1));
  // lots: the most whose loss at the stop, charges in, fits 1% of capital
  const n = r.option.lots;
  assert.ok(n >= 1 && r.option.loss <= r.budget + 1e-6, "fits the budget");
  assert.ok(r.riskLot * (n + 1) > r.budget - 1e-6 || (n + 1) * r.riskLot + 40 > r.budget, "one more lot wouldn't");
  near(r.option.capital, 495 * 100 * n, 1e-6);
  // the future for the same risk: 100 points × 100 per lot
  assert.equal(r.future.lots, 1);
  assert.ok(r.future.loss > 10_000 && r.future.loss < 10_300, "₹10,000 + charges");
  assert.equal(r.future.capital, null, "no margin given");
  assert.equal(analyse({ ...base, inst: { ...crude, margin: 250_000 } }, NOW).future.capital, 250_000);
  // breakeven sits between entry and target; 1R premium is entry + (entry − stop premium)
  assert.ok(r.breakeven > 8800 && r.breakeven < 9100);
  near(r.levels.oneR, roundTick(2 * 495 - r.slPrem, 0.1), 1e-9);
  assert.ok(r.oneRFut > 8800 && r.oneRFut < 9100);
  // later moves are worth less (decay)
  assert.deepEqual(r.late.map(x => x.days), [1, 2, 3, 5]);
  assert.ok(r.late[0].profit > r.late[3].profit);
  // strikes: three either side; the chosen one priced at your premium
  assert.deepEqual(r.strikes.map(s => s.strike), [8350, 8400, 8450, 8500, 8550, 8600, 8650]);
  assert.equal(r.strikes[3].premium, 495); assert.ok(r.strikes[3].chosen && !r.strikes[3].estimated);
  assert.ok(r.strikes[0].delta > r.strikes[6].delta && r.strikes[0].premium > r.strikes[6].premium);
});

test("shorts buy puts; IV after the move; checks against Kite", () => {
  const s = analyse({ ...base, sl: "8900", target: "8500", strike: "9000", premium: "380" }, NOW);
  assert.equal(s.side, "PE"); assert.ok(!s.long);
  assert.ok(s.tgtPrem > 380 && s.slPrem < 380);
  const crush = analyse({ ...base, ivAfter: "25" }, NOW);
  assert.ok(crush.tgtPrem < analyse(base, NOW).tgtPrem, "IV drop at the target costs premium");
  const iv = analyse({ ...base, iv: "55" }, NOW);
  assert.ok(iv.warnings.some(w => w.kind === "iv"), "Kite IV far from the premium's IV");
  assert.ok(analyse({ ...base, delta: "0.40" }, NOW).warnings.some(w => w.kind === "delta"), "delta that doesn't fit");
  assert.ok(!analyse({ ...base, delta: String(Math.round(Math.abs(analyse(base, NOW).greeks.delta) * 100)) }, NOW).warnings.some(w => w.kind === "delta"), "Kite-style 66 is fine");
  assert.ok(analyse({ ...base, speedDays: 30 }, NOW).warnings.some(w => w.kind === "late"), "target after expiry");
  assert.ok(analyse({ ...base, expiry: "2026-10-13" }, NOW).warnings.some(w => w.kind === "expiry"), "expiry today");
  assert.ok(analyse({ ...base, capital: 100_000 }, NOW).warnings.some(w => w.kind === "size"), "one lot over the budget");
});

test("inputs it can't price yet say what's missing", () => {
  assert.match(analyse({ ...base, futNow: "" }, NOW).error, /future's price/);
  assert.match(analyse({ ...base, target: "8600" }, NOW).error, /target must be above/);
  assert.match(analyse({ ...base, expiry: "2026-10-01" }, NOW).error, /passed/);
  assert.match(analyse({ ...base, premium: "250" }, NOW).error, /doesn't fit/, "below intrinsic");
  assert.match(analyse({ ...base, premium: "", iv: "" }, NOW).error, /premium/);
  assert.equal(analyse({ ...base, premium: "", iv: "40" }, NOW).sigma, 0.4, "IV alone works");
  assert.match(analyse({ ...base, inst: presetOf({}, "STOCK") }, NOW).error, /lot size/);
});

test("saved contract details and plan names that match Kite's symbols", () => {
  const p = presetOf({ optionPresets: { NIFTY: { lot: 75, margin: 120000, time: "15:30" } } }, "NIFTY");
  assert.equal(p.lot, 75); assert.equal(p.step, 50); assert.equal(p.margin, 120000);
  assert.equal(optionName(crude, "8500", "CE"), "CRUDEOIL 8500 CE");
  assert.equal(optionName(presetOf({}, "STOCK"), "1500", "PE", "tata motors"), "TATAMOTORS 1500 PE");
  const plan = newPlan({ platform: "Kite", stockName: "CRUDEOIL 8500 CE", market: "MCX Crude Options", direction: "Long", isOption: true, entry: "495", qty: "1", multiplier: 100,
    under: { dir: "Long", entry: 8800, sl: 8700, target: 9100 } });
  assert.deepEqual(plan.under, { dir: "Long", entry: 8800, sl: 8700, target: 9100 });
  const kite = { id: "k", source: "kite_import", platform: "Kite", direction: "Long", stockName: "CRUDEOIL26NOV8500CE" };
  assert.ok(planMatches(plan, kite));
  assert.ok(!planMatches(plan, { ...kite, stockName: "CRUDEOIL26NOV8500PE" }));
  assert.ok(planMatches({ ...plan, stockName: "NIFTY 24000 PE" }, { ...kite, stockName: "NIFTY2660924000PE" }), "weekly Nifty");
});
