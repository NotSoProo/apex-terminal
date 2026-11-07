// Part 3 of the November audit: sync edge cases and the journal's speed
import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeData, mergeFields } from "../../src/lib/merge.js";
import { needsReview, reviewGaps } from "../../src/lib/review.js";
import { startViewing, store } from "../../src/lib/storage.js";

const fakeStorage = (init = {}) => {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const core = (settings, trades = []) => ({ trades, fills: [], ignored: [], settings, reviews: {} });

test("D6: combining with no shared history keeps what only this device has", () => {
  const local = core({
    totalCapital: 500000, defaultRiskPct: 0.5, stopPresets: [0.5, 1],
    accounts: { Kite: { name: "Kite" }, fn2: { name: "FundedNext 2", kind: "prop", size: 25000 } },
    ledger: { l1: { date: "2026-10-01", type: "deposit", account: "Kite", amount: 100000 } },
    mtfLog: { "2026-10-02": { INFY: 50000 } },
  });
  const remote = core({
    totalCapital: 700000, defaultRiskPct: 1, stopPresets: [0.25, 0.5, 1],
    accounts: { Kite: { name: "Zerodha" }, fp1: { name: "FundingPips 1", kind: "prop", size: 10000 } },
    ledger: { r1: { date: "2026-09-15", type: "payout", account: "fp1", amount: 40000 } },
    mtfLog: { "2026-09-30": { TCS: 80000 } },
  });
  const s = mergeData(null, local, remote).settings;
  assert.deepEqual(Object.keys(s.accounts).sort(), ["Kite", "fn2", "fp1"], "an account made on this device isn't lost, and the cloud's is there too");
  assert.equal(s.accounts.Kite.name, "Zerodha", "where both have the same account and disagree, the cloud wins (as before)");
  assert.equal(s.accounts.fn2.size, 25000);
  assert.deepEqual(Object.keys(s.ledger).sort(), ["l1", "r1"], "both sides' ledger entries are kept");
  assert.deepEqual(Object.keys(s.mtfLog).sort(), ["2026-09-30", "2026-10-02"], "both sides' days of the MTF log are kept");
  assert.equal(s.totalCapital, 700000, "plain values: the cloud's");
  assert.equal(s.defaultRiskPct, 1);
  assert.deepEqual(s.stopPresets, [0.25, 0.5, 1], "a plain list isn't mixed: the cloud's");
});

test("D6: a record both sides have stays the cloud's, whole", () => {
  const local = core({
    accounts: { FundingPips: { name: "FundingPips", status: "failed", archived: true }, Kite: { risk: 2, riskLog: [{ from: "2026-10-20", risk: 2 }] } },
    mtfLog: { "2026-10-02": { INFY: 50000, TCS: 80000 } },
    bias: { "2026-10-26": { GOLD: { macro: "Bull" }, SILVER: { macro: "Bull" } }, "2026-11-02": { GOLD: { macro: "Bear" } } },
  });
  const remote = core({
    accounts: { FundingPips: { name: "FundingPips", status: "active" }, Kite: { risk: 0.5 } },
    mtfLog: { "2026-10-02": { INFY: 50000 } },
    bias: { "2026-10-26": { GOLD: { macro: "Bear", weekly: "Bear" } } },
  });
  const s = mergeData(null, local, remote).settings;
  assert.deepEqual(s.accounts.FundingPips, { name: "FundingPips", status: "active" }, "not an active account that's also archived");
  assert.deepEqual(s.accounts.Kite, { risk: 0.5 }, "the cloud's risk without this device's risk log (they go together)");
  assert.deepEqual(s.mtfLog["2026-10-02"], { INFY: 50000 }, "a day of the MTF log is a snapshot: TCS (sold, in the cloud's) doesn't come back");
  assert.deepEqual(s.bias["2026-10-26"], { GOLD: { macro: "Bear", weekly: "Bear" }, SILVER: { macro: "Bull" } },
    "a week both have: each instrument's bias is a record (GOLD the cloud's, whole; SILVER only here, kept)");
  assert.deepEqual(s.bias["2026-11-02"], { GOLD: { macro: "Bear" } }, "a week only this device has: kept");
});

test("D6: trades and fills still merge as before (an object both sides added isn't mixed)", () => {
  const t = (flagAnswers) => ({ id: "k1", status: "Closed", date: "2026-11-02", flagAnswers });
  const base = core({}, []);
  const m = mergeData(base, core({}, [t({ a: "yes" })]), core({}, [t({ a: "no", why: "news" })]));
  assert.deepEqual(m.trades.find(x => x.id === "k1").flagAnswers, { a: "yes" }, "added on both since the shared copy: this device's, whole");
  assert.deepEqual(mergeFields(null, { x: { a: 1 } }, { x: { a: 2, b: 3 } }).x, { a: 1 }, "no base: the first side's object, whole");
  assert.deepEqual(mergeFields(null, { x: "" }, { x: "kept" }).x, "kept", "a gap is still filled from the other side");
});

test("D6: with a shared history, deletions still go through", () => {
  const base = core({ accounts: { Kite: { name: "Kite" }, old: { name: "Old" } }, ledger: { a: { amount: 1 }, b: { amount: 2 } } });
  const local = core({ accounts: { Kite: { name: "Kite" } }, ledger: { a: { amount: 1 }, b: { amount: 2 } } });
  const remote = core({ accounts: { Kite: { name: "Kite" }, old: { name: "Old" } }, ledger: { a: { amount: 1 } } });
  const s = mergeData(base, local, remote).settings;
  assert.deepEqual(Object.keys(s.accounts), ["Kite"], "the account removed here stays removed");
  assert.deepEqual(Object.keys(s.ledger), ["a"], "the entry deleted on the other device stays deleted");
});

test("P1: a trade's review gaps are worked out once per trade object", () => {
  const t = { id: "r1", status: "Closed", direction: "Long", date: "2026-11-02", exitDate: "2026-11-02", entry: "100", exitPrice: "101", qty: "1", pnl: 1 };
  const gaps = reviewGaps(t);
  assert.deepEqual(gaps, ["grade", "setup", "liquidity"]);
  assert.equal(reviewGaps(t), gaps, "asked again: the same answer, not worked out again");
  const graded = { ...t, grade: "A", setupTag: "NSS", liquidity: "Yes" };
  assert.deepEqual(reviewGaps(graded), [], "an edit makes a new trade, with its own answer");
  assert.equal(needsReview(t), true);
  assert.equal(needsReview(graded), false);
  assert.deepEqual(reviewGaps(t), ["grade", "setup", "liquidity"], "the old object's answer is unchanged");
});

// Last in this file: the view stays on for the rest of the process
test("D12: while a member's journal is on screen, store.own still reads this device's own values", () => {
  globalThis.localStorage = fakeStorage({ nsf_settings: { totalCapital: 1200000 }, nsf_reviews: { "2026-W44": { done: true } }, nsf_cloud_info: { role: "owner", members: ["bhai"] } });
  assert.deepEqual(store.get("nsf_settings", {}), { totalCapital: 1200000 });
  startViewing("bhai", { data: { trades: [{ id: "b1" }], settings: { propSizes: { FundingPips: 5000 } }, reviews: {} } });
  assert.deepEqual(store.get("nsf_settings", {}), { propSizes: { FundingPips: 5000 } }, "the app reads theirs while viewing");
  assert.deepEqual(store.own("nsf_settings", {}), { totalCapital: 1200000 }, "the crash screen's backup reads yours");
  assert.deepEqual(store.own("nsf_reviews", {}), { "2026-W44": { done: true } });
  assert.equal(store.own("nsf_missing", "fallback"), "fallback");
  assert.equal(store.set("nsf_settings", { totalCapital: 1 }), true, "a write while viewing is accepted…");
  assert.deepEqual(store.own("nsf_settings", {}), { totalCapital: 1200000 }, "…and changes nothing of yours");
  globalThis.localStorage = { getItem: () => { throw new Error("blocked"); } };
  assert.equal(store.own("nsf_settings", "fb"), "fb", "storage blocked: the fallback");
  delete globalThis.localStorage;
});
