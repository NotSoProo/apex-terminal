// Exness: your own money in $, in the Personal world, with its own capital and R, kept out of your ₹ totals.
// Made-up numbers only.
import assert from "node:assert/strict";
import { test } from "node:test";
import { accountsOf, ownUsdIds, viewOf, worldOfTrade } from "../../src/lib/accounts.js";
import { accountCapital, capitalModel, riskLimits, rUnits, tradeCapital } from "../../src/lib/capital.js";
import { detectBehaviourFlags } from "../../src/lib/flags.js";
import { srvOffset } from "../../src/lib/prop.js";
import { isOwnUsdTrade, setOwnUsdAccounts } from "../../src/lib/trades.js";

const near = (a, b, tol = 0.01, msg = "") => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a}`);
const X = (id, o) => ({ id, source: "manual", platform: "ExnessUSD", cur: "$", direction: "Long", status: "Closed", market: "EUR/USD", stockName: "EURUSD",
  entry: "1.08", exitPrice: "1.081", qty: "1", multiplier: 100000, commission: 0, swap: 0, ...o });
const K = (id, o) => ({ id, source: "manual", platform: "Kite", direction: "Long", status: "Closed", market: "MCX Gold Mini", stockName: "GOLDM", segment: "COM",
  entry: "72000", exitPrice: "72100", qty: "1", multiplier: 10, ...o });
// $1,000 to start, +$4,000 on 10 Nov; ₹10L on Kite
const S = { totalCapital: 1000000, accounts: { ExnessUSD: { startCapital: 1000 } },
  ledger: { l1: { type: "deposit", account: "ExnessUSD", date: "2026-11-10", amount: 4000 }, l2: { type: "deposit", account: "Kite", date: "2026-11-10", amount: 100000 } } };

test("Exness is your own $ in Personal, apart from your ₹", () => {
  setOwnUsdAccounts(ownUsdIds(S));
  try {
    const t = X("x1", { date: "2026-11-02", exitDate: "2026-11-02" });
    assert.ok(isOwnUsdTrade(t)); assert.equal(worldOfTrade(t), "personal");
    assert.equal(worldOfTrade({ platform: "FundingPips", cur: "$" }), "prop");
    assert.equal(worldOfTrade({ platform: "Exness" }), "prop", "the old Exness history stays in Prop");
    assert.ok(!viewOf(S, "All", "personal").has(t), "not in the ₹ overview");
    assert.ok(viewOf(S, "ExnessUSD", "personal").has(t));
  } finally { setOwnUsdAccounts([]); }
  assert.equal(worldOfTrade(X("y")), "prop", "without the account list handed in, a $ trade reads as prop (as before)");
});

test("its own capital: start + its deposits + its P&L; your ₹ capital never sees it", () => {
  setOwnUsdAccounts(ownUsdIds(S));
  try {
    // +$100 on 2 Nov (1 lot × 100,000 × 0.001), −$50 on 12 Nov
    const trades = [X("x1", { date: "2026-11-02", exitDate: "2026-11-02" }), X("x2", { date: "2026-11-12", exitDate: "2026-11-12", exitPrice: "1.0795" }),
      K("k1", { date: "2026-11-03", exitDate: "2026-11-03" })];
    const m = capitalModel(trades, S), ex = m.of("ExnessUSD");
    assert.equal(ex.cur, "$");
    near(ex.on("2026-11-02"), 1000, 1e-9, "the day of the first trade");
    near(ex.on("2026-11-12"), 1000 + 100 + 4000, 1e-9, "after the deposit and the first trade");
    near(ex.now(), 5050, 1e-9);
    // ₹: ₹10L + ₹1L deposit + the gold trade, nothing from Exness
    near(m.now() - m.pnl, 1100000, 1e-6, "₹ capital has only ₹ money in it");
    // R: 1% of its capital that day — $10 before the deposit, ~$51 after
    const u = rUnits(S, m);
    near(u(trades[0]), 10, 1e-9); near(u(trades[1]), 51, 1e-9);
    near(tradeCapital(S, m)(trades[0]), 1000, 1e-9);
    const ac = accountCapital(S, m, "ExnessUSD");
    assert.equal(ac.cur, "$"); near(ac.cap, 5050, 1e-9);
    // its risk: 1% by default, adds allowed like your other accounts
    const lim = riskLimits(S)(X("x3", { date: "2026-11-13", entryLegs: [{ qty: 1, price: 1.08 }, { qty: 0.5, price: 1.082 }] }));
    assert.equal(lim.def, 2, "1% a trade + 1% for the add");
  } finally { setOwnUsdAccounts([]); }
});

test("its trades are judged on their own day, not with your Kite or prop trades", () => {
  setOwnUsdAccounts(ownUsdIds(S));
  try {
    const day = { date: "2026-11-04", exitDate: "2026-11-04" };
    const kite = [1, 2, 3].map(i => K(`k${i}`, { ...day, entryTime: `1${i}:00`, exitTime: `1${i}:30` }));
    const ex = [X("e1", { ...day, entryTime: "14:00", exitTime: "14:10", exitPrice: "1.079" }), X("e2", { ...day, entryTime: "14:15", exitTime: "14:40" })];
    const f = Object.fromEntries(detectBehaviourFlags([...kite, ...ex], [], { maxTradesDay: 3, thesisMaxTrades: 9 }).map(t => [t.id, t.behaviourFlags]));
    assert.ok(kite.every(t => !f[t.id].length), "three Kite trades: not overtrading, even with two on Exness");
    assert.ok(f.e2.includes("Revenge trade"), "an Exness entry 5 minutes after an Exness loss is still a revenge trade");
  } finally { setOwnUsdAccounts([]); }
});

test("Exness's MT5 server runs on GMT", () => {
  assert.equal(srvOffset("0", Date.UTC(2026, 6, 1)), 0);
  assert.equal(accountsOf({}).find(a => a.id === "ExnessUSD").tz, "0");
});
