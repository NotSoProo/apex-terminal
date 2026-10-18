// Your R (1% of the capital behind a trade) and your risk per trade, set per account and dated (lib/risk.js). Made-up numbers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { accountById, accountsOf } from "../../src/lib/accounts.js";
import { capitalModel, riskLimits, rUnits } from "../../src/lib/capital.js";
import { riskChange, riskHistory, riskOn } from "../../src/lib/risk.js";
import { fmtR, netOf, riskedROf, rOf, setRUnit } from "../../src/lib/trades.js";

const near = (a, b, tol = 1e-9, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ""} expected ${b}, got ${a}`);
const T = (id, o) => ({ id, source: "manual", platform: "Kite", direction: "Long", status: "Closed", qty: "1", multiplier: 1, segment: "COM",
  market: "MCX Gold Mini", stockName: "Gold Mini", date: "2026-10-20", exitDate: "2026-10-20", ...o });
// settings with accounts written the way the app saves them, read back through accountsOf
const withAccounts = (s, accounts) => ({ ...s, accounts });
const save = (settings, id, patch) => withAccounts(settings, { ...(settings.accounts || {}), [id]: { ...(settings.accounts?.[id] || {}), ...patch } });

test("R is 1% of the capital behind the trade: what it made, and what it risked", () => {
  const win = T("w", { entry: "100", exitPrice: "125", qty: "1000", stopLoss: "70", pnl: 25000 }); // +₹25K, ₹30K at the stop
  const s = { totalCapital: 1_000_000 };
  const m = capitalModel([win], s);
  setRUnit(rUnits(s, m));
  near(rOf(win), netOf(win) / 10_000, 1e-9, "what it made after charges, over ₹10K (1% of ₹10L)");
  near(rOf(win), 2.49, 0.01, "+₹25K less charges on ₹10L: about +2.5R");
  near(riskedROf(win), 3, 1e-9, "₹30K at the stop on ₹10L: risked 3R");
  assert.equal(riskedROf({ ...win, stopLoss: "" }), null, "no stop: what it risked is unknown");
  assert.ok(rOf({ ...win, stopLoss: "" }) != null, "…but what it made is still in R");
  const prop = T("p", { platform: "FundingPips", cur: "$", entry: "1.08", exitPrice: "1.085", qty: "1", multiplier: 100000, pnl: 500 });
  const sp = { accounts: { FundingPips: { size: 100000 } } };
  setRUnit(rUnits(sp, capitalModel([prop], sp)));
  near(rOf(prop), 0.5, 1e-9, "prop: 1R is 1% of the account size ($1K), so $500 is 0.5R");
  setRUnit(null);
  assert.equal(rOf(win), null, "no capital known: no R");
  assert.equal(fmtR(6), "+6R"); assert.equal(fmtR(-1.25), "−1.25R"); assert.equal(fmtR(5.934), "+5.93R"); assert.equal(fmtR(-2.5), "−2.5R"); assert.equal(fmtR(0.25), "+0.25R"); assert.equal(fmtR(2.5, false), "2.5R"); assert.equal(fmtR(12.34), "+12.3R");
});

test("risk per trade: each account its own, else your defaults", () => {
  const s = withAccounts({ defaultRiskPct: 2.5 }, { Offline: { risk: 1 }, FundingPips: { size: 100000, risk: 0.5 } });
  assert.deepEqual(riskOn(s, accountById(s, "Kite")), { per: 2.5, add: 2.5 }, "Kite: your default, and an add risks the same");
  assert.deepEqual(riskOn(s, accountById(s, "Offline")), { per: 1, add: 1 }, "Offline: its own 1%, adds the same");
  assert.deepEqual(riskOn(s, accountById(s, "FundingPips")), { per: 0.5, add: 0 }, "prop: its own, no adds");
  assert.deepEqual(riskOn({}, accountById({}, "FundedNext")), { per: 1, add: 0 }, "prop default: 1%");
  assert.deepEqual(riskOn({ defaultRiskPct: 2, addRiskPct: 1 }, accountById({}, "Kite")), { per: 2, add: 1 }, "your default add");
  const own = withAccounts({ defaultRiskPct: 2, addRiskPct: 1 }, { Kite: { risk: 3, add: 0 } });
  assert.deepEqual(riskOn(own, accountById(own, "Kite")), { per: 3, add: 0 }, "an account's own add, 0 = no adds");
});

test("changing an account's risk is dated: older trades keep the risk of their day", () => {
  let s = { defaultRiskPct: 2.5 };
  const kite = () => accountById(s, "Kite");
  // nothing set yet: 2.5% from your default. Set 2% on 18 Oct.
  let patch = riskChange(s, kite(), { risk: "2", add: "" }, "2026-10-18");
  assert.deepEqual(patch.riskLog, [{ from: "0000", risk: 2.5, add: 2.5 }, { from: "2026-10-18", risk: 2, add: 2 }]);
  s = save(s, "Kite", patch);
  assert.equal(riskOn(s, kite(), "2026-10-17").per, 2.5, "the day before: what applied then");
  assert.equal(riskOn(s, kite(), "2026-10-18").per, 2, "from the change on: 2%");
  assert.equal(riskOn(s, kite()).per, 2, "today");
  // a second change the same day replaces the first
  s = save(s, "Kite", riskChange(s, kite(), { risk: "1.5", add: "" }, "2026-10-18"));
  assert.deepEqual(kite().riskLog.map(x => [x.from, x.risk]), [["0000", 2.5], ["2026-10-18", 1.5]]);
  // later, 3% with no adds
  s = save(s, "Kite", riskChange(s, kite(), { risk: "3", add: "0" }, "2026-11-02"));
  assert.deepEqual(riskOn(s, kite(), "2026-10-25"), { per: 1.5, add: 1.5 });
  assert.deepEqual(riskOn(s, kite(), "2026-11-02"), { per: 3, add: 0 });
  assert.deepEqual(riskHistory(kite()).map(h => [h.from, h.to, h.per]), [["0000", "2026-10-18", 2.5], ["2026-10-18", "2026-11-02", 1.5], ["2026-11-02", "", 3]]);
  // saving the same numbers again changes nothing
  assert.equal(riskChange(s, kite(), { risk: "3", add: "0" }, "2026-11-05").riskLog, undefined, "no change, no new entry");
  // going back to the earlier numbers the same day drops that day's entry
  const back = riskChange(s, kite(), { risk: "1.5", add: "1.5" }, "2026-11-02");
  assert.deepEqual(back.riskLog.map(x => x.from), ["0000", "2026-10-18"]);
  // the journal judges each trade by its day's risk (+ the add % for each add)
  const lim = riskLimits(s);
  assert.equal(lim(T("a", { date: "2026-10-10" })).def, 2.5);
  assert.equal(lim(T("b", { date: "2026-10-20" })).def, 1.5);
  assert.equal(lim(T("c", { date: "2026-10-20", entryLegs: [{ qty: 1, price: 1 }, { qty: 1, price: 2 }] })).def, 3, "1.5% + 1.5% for one add");
  assert.equal(lim(T("d", { date: "2026-11-03", entryLegs: [{ qty: 1, price: 1 }, { qty: 1, price: 2 }] })).def, 3, "3%, adds 0%");
});

test("each prop phase keeps its own risk; the accounts keep what you set", () => {
  let s = withAccounts({}, { a_p1: { name: "FP 100K P1", kind: "prop", cur: "$", phase: "p1", size: 100000, risk: 2 }, a_f: { name: "FP 100K Funded", kind: "prop", cur: "$", phase: "funded", size: 100000, risk: 1 } });
  const lim = riskLimits(s);
  assert.equal(lim(T("e", { platform: "a_p1", cur: "$" })).def, 2, "the eval phase: 2%");
  assert.equal(lim(T("f", { platform: "a_f", cur: "$" })).def, 1, "funded: 1%");
  s = save(s, "a_f", riskChange(s, accountById(s, "a_f"), { risk: "0.75" }, "2026-11-01"));
  const f = accountsOf(s).find(a => a.id === "a_f");
  assert.deepEqual(f.riskLog, [{ from: "0000", risk: 1, add: 0 }, { from: "2026-11-01", risk: 0.75, add: 0 }], "a prop change is dated too");
  assert.equal(riskLimits(s)(T("g", { platform: "a_f", cur: "$", date: "2026-10-30" })).def, 1);
  assert.equal(riskLimits(s)(T("h", { platform: "a_f", cur: "$", date: "2026-11-01" })).def, 0.75);
  const k = accountsOf(save({}, "Kite", { risk: 2.5, add: "", riskLog: [{ from: "bad" }, { from: "2026-10-18", risk: "2.5", add: "x" }] })).find(a => a.id === "Kite");
  assert.equal(k.risk, 2.5); assert.equal(k.add, "");
  assert.deepEqual(k.riskLog, [{ from: "2026-10-18", risk: 2.5, add: 0 }], "saved logs are cleaned");
});
