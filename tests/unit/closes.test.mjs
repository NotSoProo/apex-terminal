// #84 phase 6: closing a month across the books and the tripwire. Each book's figures against hand-worked, made-up
// numbers; what a close saves; a late import or a changed figure caught, with whether the month's data changed; Re-close;
// each book's rows (done, not needed); Do now's month. No browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { closeBooksOf, closeMonth, closeOf, closeRowsOf, driftsOf, monthFiguresOf, monthPrintsOf, monthToCloseAll, recloseBook } from "../../src/lib/closes.js";

const M = "2026-10";
// Made-up trades: two Kite (manual, so their P&L is as typed), one Offline, two prop ($), one outside the month
const T = (id, x) => ({ id, status: "Closed", direction: "Long", qty: "1", entry: "100", exitPrice: "110", date: "2026-10-05", exitDate: "2026-10-06", ...x });
const TRADES = [
  T("k1", { platform: "Kite", pnl: 5000, combinedCharges: { totalInr: 200 } }),
  T("k2", { platform: "Kite", pnl: -1500, combinedCharges: { totalInr: 100 }, exitDate: "2026-10-31" }),
  T("k3", { platform: "Kite", pnl: 9999, exitDate: "2026-11-01" }),
  T("o1", { platform: "Offline", pnl: 2000, combinedCharges: { totalInr: 0 } }),
  T("p1", { platform: "FundingPips", cur: "$", pnl: 400, commission: -10 }),
  T("p2", { platform: "FundingPips", cur: "$", pnl: -150, commission: -5, swap: -2.5 }),
];
const SETTINGS = {
  accounts: { FundingPips: { size: 100000, phase: "funded", split: 80 } },
  ledger: {
    c1: { type: "charge", account: "Kite", book: "trading", kind: "amc", date: "2026-10-10", amount: 300, src: "statement" },
    d1: { type: "deposit", account: "Kite", date: "2026-10-02", amount: 200000 },
    w1: { type: "withdrawal", account: "Kite", date: "2026-10-20", amount: 50000 },
    i1: { type: "charge", account: "Kite", book: "investments", kind: "mtf", date: "2026-10-31", amount: 2800, src: "statement" },
    i2: { type: "charge", account: "Kite", book: "investments", kind: "dp", date: "2026-10-15", amount: 18, src: "statement" },
    i3: { type: "charge", account: "Kite", book: "investments", kind: "pledge", date: "2026-10-15", amount: 30, src: "statement" },
    pay: { type: "payout", account: "FundingPips", date: "2026-10-25", amount: 95000, usd: 1250 },
    fee: { type: "fee", account: "FundingPips", date: "2026-10-01", amount: 9000 },
  },
};
const BOOKS = ["kite", "invest", "prop", "offline"];
const figs = (trades = TRADES, settings = SETTINGS, investRows = null) => monthFiguresOf({ month: M, trades, settings, investRows, books: BOOKS });

test("each book's figures for the month, worked by hand", () => {
  const f = figs();
  // Kite: (5,000 − 200) + (−1,500 − 100) = 3,200 from trades, less ₹300 of account charges
  assert.deepEqual(f.kite, { trades: 2, net: 2900, charges: 300, deposits: 200000, withdrawals: 50000 });
  // Invest without the year's ledger: the statement's own lines (sales not known)
  assert.deepEqual(f.invest, { interest: 2800, other: 48, sold: null });
  // Invest with the year's ledger row for the month: its actual, DP + pledge and sales
  assert.deepEqual(figs(TRADES, SETTINGS, [{ ym: M, actual: 2800, dp: 18, pledge: 30, sold: 12345.678 }]).invest, { interest: 2800, other: 48, sold: 12345.68 });
  // Prop: (400 − 10) + (−150 − 5 − 2.5) = 232.5 in $; payouts and fees in ₹
  assert.deepEqual(f.prop, { trades: 2, net: 232.5, payouts: 95000, fees: 9000 });
  assert.deepEqual(f.offline, { trades: 1, net: 2000 });
});

test("which books a close covers: your app all four, NSF² Learn Prop only, Offline only while its account is on", () => {
  assert.deepEqual(closeBooksOf(SETTINGS), ["kite", "invest", "prop", "offline"]);
  assert.deepEqual(closeBooksOf(SETTINGS, true), ["prop"]);
  assert.deepEqual(closeBooksOf({ ...SETTINGS, accounts: { ...SETTINGS.accounts, Offline: { archived: true } } }), ["kite", "invest", "prop"]);
});

test("Close month saves each book's figures and fingerprint; closed as it stands keeps the rows not done", () => {
  const prints = monthPrintsOf({ month: M, trades: TRADES, settings: SETTINGS, books: BOOKS });
  const s = closeMonth(SETTINGS, M, { figures: figs(), prints, at: "2026-11-02T10:00:00.000Z" });
  const c = closeOf(s, M);
  assert.equal(c.by, "close");
  assert.equal(c.books.kite.f.net, 2900);
  assert.equal(c.books.prop.p, prints.prop);
  assert.equal(SETTINGS.closes, undefined, "the settings passed in aren't changed");
  const asIs = closeOf(closeMonth(SETTINGS, M, { figures: figs(), prints, open: ["kite-tradebook"] }), M);
  assert.deepEqual([asIs.by, asIs.open], ["as-is", ["kite-tradebook"]]);
  assert.equal(closeMonth(SETTINGS, "2026-13", { figures: figs(), prints }), SETTINGS, "not a month: nothing saved");
});

const nowOf = (trades, settings, fills = []) => (month, books) => ({ figures: monthFiguresOf({ month, trades, settings, books }), prints: monthPrintsOf({ month, trades, settings, fills, books }) });
const closed = closeMonth(SETTINGS, M, { figures: figs(), prints: monthPrintsOf({ month: M, trades: TRADES, settings: SETTINGS, books: BOOKS }) });

test("the tripwire: nothing moved, nothing said", () => {
  assert.deepEqual(driftsOf(closed, nowOf(TRADES, closed)), []);
  // a review written on a trade later isn't money: still nothing
  const reviewed = TRADES.map(t => t.id === "k1" ? { ...t, grade: "A", notes: "patient", checklist: { a: 1 } } : t);
  assert.deepEqual(driftsOf(closed, nowOf(reviewed, closed)), []);
  // a trade in another month: nothing either
  assert.deepEqual(driftsOf(closed, nowOf([...TRADES, T("k9", { platform: "Kite", pnl: 700, date: "2026-11-03", exitDate: "2026-11-04" })], closed)), []);
});

test("a late import into a closed month: the book, each figure, the difference, caused by the data", () => {
  const late = [...TRADES, T("o2", { platform: "Offline", pnl: -800, combinedCharges: { totalInr: 50 }, exitDate: "2026-10-30" })];
  const d = driftsOf(closed, nowOf(late, closed));
  assert.equal(d.length, 1);
  assert.deepEqual([d[0].month, d[0].book, d[0].cause], [M, "offline", "data"]);
  assert.deepEqual(d[0].moves.map(m => [m.key, m.was, m.now, m.diff]), [["trades", 1, 2, 1], ["net", 2000, 1150, -850]]);
});

test("a figure that moves with the data unchanged: the app's maths did (an update)", () => {
  // the same month's data, but a different net worked out of it, as a change to the charges code would
  const save = closeOf(closed, M);
  const now = (month, books) => { const n = nowOf(TRADES, closed)(month, books); return { ...n, figures: { ...n.figures, kite: { ...n.figures.kite, net: n.figures.kite.net - 37.5 } } }; };
  const d = driftsOf(closed, now);
  assert.deepEqual(d.map(x => [x.book, x.cause, x.moves[0].diff]), [["kite", "app", -37.5]]);
  assert.equal(save.books.kite.p, monthPrintsOf({ month: M, trades: TRADES, settings: closed, books: ["kite"] }).kite, "the fingerprint itself didn't move");
});

test("Invest's sales after interest is saved but never checked (it moves with every later day of interest)", () => {
  const withSold = closeMonth(SETTINGS, M, { figures: figs(TRADES, SETTINGS, [{ ym: M, actual: 2800, dp: 18, pledge: 30, sold: 8214.26 }]), prints: monthPrintsOf({ month: M, trades: TRADES, settings: SETTINGS, books: BOOKS }) });
  const now = (month, books) => ({ figures: monthFiguresOf({ month, trades: TRADES, settings: withSold, investRows: [{ ym: M, actual: 2800, dp: 18, pledge: 30, sold: 8241.4 }], books }), prints: monthPrintsOf({ month, trades: TRADES, settings: withSold, books }) });
  assert.deepEqual(driftsOf(withSold, now), []);
  assert.equal(closeOf(withSold, M).books.invest.f.sold, 8214.26, "…and it's kept");
});

test("a combined trade is one trade, its orders its data; grouping them is a change to the data", () => {
  const parts = [T("g1", { platform: "Offline", pnl: 300, combinedCharges: { totalInr: 0 }, groupId: "G" }), T("g2", { platform: "Offline", pnl: 200, combinedCharges: { totalInr: 0 }, groupId: "G" })];
  const one = { ...parts[0], id: "group:G", groupId: "G", parts, pnl: 500, combinedCharges: { totalInr: 0 } };
  const p = (list) => monthPrintsOf({ month: M, trades: list, settings: SETTINGS, books: ["offline"] }).offline;
  assert.equal(monthFiguresOf({ month: M, trades: [one], settings: SETTINGS, books: ["offline"] }).offline.trades, 1);
  assert.notEqual(p([one]), p(parts.map(x => ({ ...x, groupId: undefined }))));
  assert.equal(p([{ ...one, parts: parts.map(x => ({ ...x, notes: "a lesson", grade: "B" })) }]), p([one]), "an order's review isn't money");
});

test("rounding never trips it: under a rupee, or a cent, is not a move; a count always is", () => {
  const now = (month, books) => { const n = nowOf(TRADES, closed)(month, books); return { ...n, figures: { ...n.figures, kite: { ...n.figures.kite, net: n.figures.kite.net + 0.99 }, prop: { ...n.figures.prop, net: n.figures.prop.net + 0.009 } } }; };
  assert.deepEqual(driftsOf(closed, now), []);
  const now2 = (month, books) => { const n = nowOf(TRADES, closed)(month, books); return { ...n, figures: { ...n.figures, prop: { ...n.figures.prop, net: n.figures.prop.net + 0.02 } } }; };
  assert.deepEqual(driftsOf(closed, now2).map(x => [x.book, x.moves[0].diff]), [["prop", 0.02]]);
});

test("a payout's ₹ added after the close moves Prop's payouts; Re-close saves that book again and quiets it", () => {
  const s2 = { ...closed, ledger: { ...closed.ledger, pay2: { type: "payout", account: "FundingPips", date: "2026-10-28", amount: 40000, usd: 500 } } };
  const now = nowOf(TRADES, s2);
  const d = driftsOf(s2, now);
  assert.deepEqual(d.map(x => [x.book, x.cause, x.moves.map(m => [m.key, m.diff])]), [["prop", "data", [["payouts", 40000]]]]);
  const re = recloseBook(s2, M, "prop", now(M, ["prop"]));
  assert.deepEqual(driftsOf(re, nowOf(TRADES, re)), []);
  assert.equal(closeOf(re, M).books.kite.f.net, 2900, "the other books keep what they saved");
  assert.equal(recloseBook(SETTINGS, M, "prop", now(M, ["prop"])), SETTINGS, "a month never closed: nothing to re-close");
});

test("Kite's fingerprint follows its fills: a deleted real fill or a new one is the data", () => {
  const fill = (k, d) => ({ key: `kite:MCX:${k}`, source: "kite", sym: "CRUDEOIL26OCTFUT", side: "buy", qty: 100, price: 5000, date: d });
  const fills = [fill("a", "2026-10-03"), fill("b", "2026-09-20")];
  const p = (fl, ig = []) => monthPrintsOf({ month: M, trades: TRADES, settings: SETTINGS, fills: fl, ignored: ig, books: ["kite"] }).kite;
  assert.notEqual(p(fills), p(fills, ["kite:MCX:a"]), "a deletion");
  assert.notEqual(p(fills), p([...fills, fill("c", "2026-10-29")]), "a fill in the month");
  assert.notEqual(p(fills), p([...fills, fill("d", "2026-08-01")]), "an earlier fill (it can be this month's exit's other side)");
  assert.equal(p(fills), p([...fills, fill("e", "2026-11-02")]), "a later one isn't this month's");
});

test("each book's rows: done, not needed, and the count Do now shows", () => {
  const books = ["kite", "invest", "prop", "offline"];
  const rows = (s, x = {}) => closeRowsOf({ month: M, settings: s, trades: TRADES, books, ...x });
  const r0 = rows(SETTINGS);
  const by = Object.fromEntries(r0.rows.map(r => [r.id, r]));
  assert.equal(by["kite-tradebook"].na, true, "no Kite fills: no tradebook to check");
  assert.equal(by["kite-statement"].done, false);
  assert.equal(by["invest-interest"].na, false, "the statement charged MTF interest in it");
  assert.equal(by["prop-payouts"].done, true, "the payout has its ₹");
  assert.equal(by.offline.done, false);
  assert.deepEqual([r0.done, r0.total, r0.ready], [1, 4, false]);
  // a later month's statement alone never closes this one: the month's own lines (its closing balance) must be in
  const later = { ...SETTINGS, kiteStatementThrough: "2026-12-12", kiteCash: { "2026-12": { eq: 1 } }, offlineMonths: { [M]: 1 } };
  assert.equal(Object.fromEntries(rows(later).rows.map(r => [r.id, r.done]))["kite-statement"], false);
  const s = { ...SETTINGS, kiteStatementThrough: "2026-10-30", kiteCash: { [M]: { eq: 1 } }, offlineMonths: { [M]: 1 } };
  assert.equal(Object.fromEntries(rows(s).rows.map(r => [r.id, r.done]))["kite-statement"], true, "30 Oct 2026 is the month's last trading day (the 31st is a Saturday)");
  assert.deepEqual([rows(s).done, rows(s).ready], [4, true]);
  // a payout without its ₹, and a settled cycle waiting for it
  const s2 = { ...s, ledger: { ...s.ledger, pay: { ...s.ledger.pay, amount: 0 } } };
  // a payout on an account that isn't a prop firm's isn't Prop's to close
  assert.equal(rows({ ...s, ledger: { ...s.ledger, odd: { type: "payout", account: "Kite", date: "2026-10-12", amount: 0, usd: 50 } } }).bookDone.prop, true);
  assert.equal(rows(s2).bookDone.prop, false);
  assert.equal(rows(s, { propStates: [{ acct: { id: "FundedNext" }, st: { awaiting: { day: "2026-10-30", usd: 800 } } }] }).bookDone.prop, false);
});

test("Do now: last month while it isn't closed and had anything to close", () => {
  const args = { settings: SETTINGS, trades: TRADES, fills: [], ignored: [], propStates: [], books: BOOKS, now: "2026-11-03" };
  assert.deepEqual(monthToCloseAll(args), { month: M, done: 1, total: 4 });
  assert.equal(monthToCloseAll({ ...args, settings: closed }), null, "closed");
  assert.equal(monthToCloseAll({ ...args, now: "2026-12-03", trades: [], settings: { accounts: SETTINGS.accounts } }), null, "nothing in November to close");
});

test("the bell's note: the book, the first figure, the difference, how many more, and the cause; Hide leaves amounts out", async () => {
  const { driftText } = await import("../../src/lib/needs.js");
  const d = { month: "2026-10", book: "kite", cause: "data", moves: [{ key: "trades", label: "trades", unit: "n", was: 2, now: 3, diff: 1 }, { key: "net", label: "net", unit: "₹", was: 18200, now: 15800, diff: -2400 }] };
  assert.equal(driftText(d), "October 2026 closed: Kite trades moved +1 (was 2, now 3), and 1 more figure · after a change to its data");
  const m = { month: "2026-10", book: "prop", cause: "app", moves: [{ key: "net", label: "net", unit: "$", was: 1250, now: 1212.5, diff: -37.5 }] };
  assert.equal(driftText(m), "October 2026 closed: Prop net moved −$37.50 · with its data unchanged: an app update?");
  assert.equal(driftText(m, true), "October 2026 closed: Prop net moved · with its data unchanged: an app update?");
});

test("two devices' closes merge whole: each book from the later save, a month only one closed kept", async () => {
  const { mergeData } = await import("../../src/lib/merge.js");
  const book = (net, at) => ({ f: { trades: 2, net }, p: "x", at });
  const base = { closes: { [M]: { at: "2026-11-02T10:00:00Z", by: "close", books: { kite: book(100, "2026-11-02T10:00:00Z"), offline: book(50, "2026-11-02T10:00:00Z") } } } };
  // this device re-closed Kite on the 5th; the other re-closed Offline on the 6th and closed September as it stands
  const local = { closes: { [M]: { ...base.closes[M], books: { ...base.closes[M].books, kite: { f: { trades: 3, net: 140 }, p: "y", at: "2026-11-05T10:00:00Z" } } } } };
  const remote = { closes: { [M]: { ...base.closes[M], books: { ...base.closes[M].books, offline: { f: { trades: 2, net: 75 }, p: "z", at: "2026-11-06T10:00:00Z" } } }, "2026-09": { at: "2026-11-06T11:00:00Z", by: "as-is", open: ["offline"], books: {} } } };
  const m = mergeData({ settings: base, trades: [], fills: [], ignored: [] }, { settings: local, trades: [], fills: [], ignored: [] }, { settings: remote, trades: [], fills: [], ignored: [] }).settings.closes;
  assert.deepEqual(m[M].books.kite, local.closes[M].books.kite);
  assert.deepEqual(m[M].books.offline, remote.closes[M].books.offline);
  assert.equal(m["2026-09"].by, "as-is");
  // both re-closed Kite from the same base, one changing a count and one a net: the later save, whole
  const l2 = { closes: { [M]: { ...base.closes[M], books: { kite: { f: { trades: 9, net: 100 }, p: "a", at: "2026-11-07T00:00:00Z" } } } } };
  const r2 = { closes: { [M]: { ...base.closes[M], books: { kite: { f: { trades: 2, net: 999 }, p: "b", at: "2026-11-08T00:00:00Z" } } } } };
  const m2 = mergeData({ settings: base, trades: [], fills: [], ignored: [] }, { settings: l2, trades: [], fills: [], ignored: [] }, { settings: r2, trades: [], fills: [], ignored: [] }).settings.closes;
  assert.deepEqual(m2[M].books.kite, r2.closes[M].books.kite);
  // no shared history (Combine both): a month this device closed alone is kept
  const m3 = mergeData(null, { settings: local, trades: [], fills: [], ignored: [] }, { settings: { closes: { "2026-08": { at: "2026-09-02T00:00:00Z", by: "close", books: {} } } }, trades: [], fills: [], ignored: [] }).settings.closes;
  assert.deepEqual(Object.keys(m3).sort(), ["2026-08", M]);
});
