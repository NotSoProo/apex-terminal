import { test } from "node:test";
import assert from "node:assert/strict";
import { accountFees, accountShares, accountsOf } from "../../src/lib/accounts.js";
import { accountNetOf, chargesInr, grossOf, netOf, riskOf, riskPctOf, riskedROf, setAccountFees, setAccountShares, setRUnit, shareOf, yourRiskOf } from "../../src/lib/trades.js";
import { combineGroups } from "../../src/lib/groups.js";
import { capitalModel } from "../../src/lib/capital.js";

const T = (id, more = {}) => ({ id, source: "manual", platform: "Offline", market: "MCX Crude Oil", stockName: "Crude Oil", direction: "Long", entry: "6000", exitPrice: "6200",
  stopLoss: "5980", qty: "1", multiplier: 100, status: "Closed", pnl: 20000, date: "2026-11-02", exitDate: "2026-11-02", entryTime: "10:00", ...more });

test("Offline is half yours: its share, editable, and only for accounts you share", () => {
  assert.deepEqual(accountShares({}), { Offline: 0.5 }, "Offline: 50% yours");
  assert.deepEqual(accountShares({ accounts: { Offline: { share: 100 } } }), {}, "all yours again");
  assert.deepEqual(accountShares({ accounts: { Offline: { share: 70 } } }), { Offline: 0.7 });
  assert.equal(accountsOf({ accounts: { Offline: { share: "x" } } }).find(a => a.id === "Offline").share, 100, "a damaged share: all yours");
  assert.equal(accountsOf({}).find(a => a.id === "Kite").share, 100, "Kite is yours");
});

test("an Offline trade counts at your 50%: P&L, charges, net and R; sizing stays on the whole position", () => {
  setAccountFees(accountFees({})); setAccountShares(accountShares({}));
  setRUnit(() => 10000);
  const t = T("o1"), k = T("k1", { platform: "Kite", market: "MCX Crude Oil" });
  assert.equal(shareOf(t), 0.5); assert.equal(shareOf(k), 1);
  assert.equal(grossOf(t), 10000, "half the ₹20K the account made");
  assert.equal(chargesInr(t), 2500, "half the ₹5,000 lot fee");
  assert.equal(netOf(t), 7500); assert.equal(accountNetOf(t), 15000, "the account's own net, for reference");
  assert.equal(riskOf(t), 2000, "the position risked ₹2,000 at its stop");
  assert.equal(yourRiskOf(t), 1000, "₹1,000 of it yours");
  assert.equal(riskedROf(t), 0.1, "your R risked: your share");
  assert.equal(riskPctOf(t, () => 1000000), 0.2, "risk % judges the whole position (how you size it)");
  assert.equal(grossOf(k), 20000, "Kite: all yours");
  setAccountShares({});
  assert.equal(grossOf(T("o2")), 20000, "share off: the full amount again (nothing remembered from before)");
});

test("orders combined into one trade count your share once, not twice", () => {
  setAccountFees(accountFees({})); setAccountShares(accountShares({}));
  const a = T("a", { groupId: "g", groupPrimary: true }), b = T("b", { groupId: "g", pnl: 10000, exitPrice: "6100", entryTime: "10:05" });
  const [one] = combineGroups([a, b]);
  assert.ok(one.parts?.length === 2);
  assert.equal(grossOf(one), (20000 + 10000) / 2);
  assert.equal(chargesInr(one), 5000, "two lots' fees, half each");
  assert.equal(netOf(one), 15000 - 5000);
  setAccountShares({});
});

test("your capital takes your share of Offline's results", () => {
  setAccountFees(accountFees({})); setAccountShares(accountShares({}));
  const s = { totalCapital: 1000000 };
  const m = capitalModel([T("o1"), T("o2", { pnl: -40000, exitPrice: "5600" })], s);
  assert.equal(Math.round(m.now()), 1000000 + (20000 - 5000) / 2 + (-40000 - 5000) / 2, "₹10L plus half of each trade's net");
  setAccountShares({});
});
