import { test } from "node:test";
import assert from "node:assert/strict";
import { interestFrom, MTF_RATE, mtfHoldings, mtfInterest, withMtfLog } from "../../src/lib/mtf.js";
import { investmentsOf } from "../../src/lib/investments.js";
import { holdingsOf } from "../../api/_lib/kite.js";

// Made-up: 1,000 shares at ₹500 on MTF (₹5L), ₹1.25L your margin (4×), ₹3.75L borrowed → ₹150 a day
const H = { sym: "ACME", exchange: "NSE", qty: 1000, avg: 500, last: 520, close: 515, dayChange: 5, pledged: 0, mtf: 1000, mtfAvg: 500, mtfMargin: 125000 };
const live = (h = H) => ({ syncedAt: Date.now(), holdings: [h] });

test("Kite's holdings keep what MTF needs: the quantity, its average, the margin you put up", () => {
  const [h] = holdingsOf([{ tradingsymbol: "ACME", exchange: "NSE", quantity: 0, average_price: 500, last_price: 520, mtf: { quantity: 1000, used_quantity: 0, average_price: 500, value: 500000, initial_margin: 125000 } }]);
  assert.deepEqual([h.qty, h.mtf, h.mtfAvg, h.mtfMargin], [1000, 1000, 500, 125000]);
});

test("what's borrowed on MTF, and what it costs a day", () => {
  const [p] = mtfHoldings(live(), {});
  assert.deepEqual([p.cost, p.margin, p.borrowed, p.perDay, p.lev, p.fromKite], [500000, 125000, 375000, 150, 4, true]);
  assert.equal(p.value, 520000);
  const noMargin = { ...H, mtfMargin: 0 };
  assert.equal(mtfHoldings(live(noMargin), {})[0].borrowed, null, "Kite didn't say the margin: not guessed");
  assert.equal(mtfHoldings(live(noMargin), { mtf: { ACME: { lev: 5 } } })[0].borrowed, 400000, "until then, from the leverage you set (5×: 20% yours)");
  assert.equal(mtfHoldings(live({ ...H, mtf: 0 }), {}).length, 0, "nothing on MTF");
  const inv = investmentsOf(live(), { settings: {} });
  assert.deepEqual([inv.mtf.borrowed, inv.mtf.perDay, inv.own], [375000, 150, 520000 - 375000], "your own money in it: its value less what's borrowed");
  assert.equal(MTF_RATE * 100000, 40, "₹40 a lakh a day");
});

test("borrowed amounts are recorded by day, only when they change", () => {
  let s = {};
  assert.equal(withMtfLog(s, "2026-10-30", []), s, "nothing on MTF, nothing recorded");
  s = withMtfLog(s, "2026-10-30", mtfHoldings(live(), {}));
  assert.deepEqual(s.mtfLog, { "2026-10-30": { ACME: 375000 } });
  assert.equal(withMtfLog(s, "2026-10-31", mtfHoldings(live(), {})), s, "unchanged: the same settings");
  assert.equal(withMtfLog(s, "2026-10-31", mtfHoldings(live({ ...H, mtfMargin: 0 }), {})), s, "amount not known this time: kept, not read as sold");
  s = withMtfLog(s, "2026-11-03", []);
  assert.deepEqual(s.mtfLog["2026-11-03"], {}, "sold: recorded as nothing borrowed");
});

test("interest adds up day by day: from the day after you bought, at each day's amount, until sold", () => {
  assert.equal(interestFrom("2026-10-30"), "2026-11-02", "bought on a Friday: interest from Monday (T+1)");
  assert.equal(interestFrom("2026-10-27"), "2026-10-28");
  const log = { "2026-10-30": { ACME: 375000 }, "2026-11-05": { ACME: 375000, BETA: 100000 }, "2026-11-10": { BETA: 100000 } };
  // first seen 30 Oct, no buy date known: counts from then
  let r = mtfInterest({ mtfLog: log }, [], "2026-10-31");
  assert.equal(r.start, "2026-10-30"); assert.equal(r.days, 2); assert.equal(r.total, 2 * 150);
  // bought 20 Oct (a Tuesday): from the 21st, at the first amount recorded
  r = mtfInterest({ mtfLog: log, mtf: { ACME: { since: "2026-10-20" } } }, [], "2026-10-31");
  assert.equal(r.start, "2026-10-21"); assert.equal(r.total, 11 * 150, "21 to 31 Oct, every day"); assert.equal(r.month, 11 * 150);
  assert.deepEqual(r.bySym.ACME, { bought: "2026-10-20", start: "2026-10-21", paid: 11 * 150, month: 11 * 150, today: 150, all: 11 * 150 });
  // the buy in your Kite fills does the same when you haven't set a date
  const fills = [{ source: "kite", sym: "ACME", side: "buy", product: "MTF", date: "2026-10-20" }, { source: "kite", sym: "ACME", side: "buy", product: "CNC", date: "2026-10-01" }];
  assert.equal(mtfInterest({ mtfLog: log }, fills, "2026-10-31").start, "2026-10-21", "the MTF buy, not a delivery one");
  // into November: a second holding from the 5th (seen after the log began: no back-filling before its record),
  // ACME sold by the 10th
  r = mtfInterest({ mtfLog: log, mtf: { ACME: { since: "2026-10-20" } } }, [], "2026-11-12");
  const oct = 11 * 150, nov = 9 * 150 + 8 * 40; // ACME 1–9 Nov; BETA 5–12 Nov at ₹40
  assert.equal(Math.round(r.total), oct + nov); assert.equal(Math.round(r.month), nov, "this month only");
  assert.equal(r.today, 40, "today's: what's still borrowed");
  assert.deepEqual(mtfInterest({}, [], "2026-11-12"), { start: null, total: 0, month: 0, today: 0, days: 0, bySym: {} });
  assert.equal(mtfInterest({ mtfLog: { bad: { A: 1 }, "2026-10-30": null } }).total, 0, "a damaged record is skipped");
});

test("each holding's own interest: nothing on the day you buy, and a stock sold and bought again starts afresh", () => {
  // bought 30 Oct (Friday) and recorded the same day: the interest starts Monday 2 Nov
  const fills = [{ source: "kite", sym: "ACME", side: "buy", product: "MTF", date: "2026-10-30" }];
  let r = mtfInterest({ mtfLog: { "2026-10-30": { ACME: 375000 } } }, fills, "2026-10-30");
  assert.equal(r.total, 0, "the buy day costs nothing (T+1)");
  r = mtfInterest({ mtfLog: { "2026-10-30": { ACME: 375000 } } }, fills, "2026-11-03");
  assert.equal(r.total, 2 * 150, "Monday and Tuesday");
  // held 21–24 Oct, sold, bought again 2 Nov (recorded 3 Nov) at a smaller size
  const log = { "2026-10-20": { ACME: 375000 }, "2026-10-25": {}, "2026-11-03": { ACME: 100000 } };
  const f2 = [{ source: "kite", sym: "ACME", side: "buy", product: "MTF", date: "2026-10-20" }, { source: "kite", sym: "ACME", side: "buy", product: "MTF", date: "2026-11-02" }];
  r = mtfInterest({ mtfLog: log, mtf: { ACME: { since: "2026-10-20" } } }, f2, "2026-11-05");
  const first = 4 * 150, now = 3 * 40; // 21–24 Oct; 3–5 Nov
  assert.equal(Math.round(r.total), first + now, "both times it was held");
  assert.equal(Math.round(r.bySym.ACME.paid), now, "this holding: since it was bought again");
  assert.equal(r.bySym.ACME.bought, "2026-11-02", "its buy date, not the old one you set");
  assert.equal(Math.round(r.bySym.ACME.all), first + now);
});

test("yours: the holdings less the MTF loan and its interest so far; P&L on your own money", () => {
  // Made-up: ACME on MTF as above (₹5L bought, ₹1.25L yours, ₹3.75L borrowed, now ₹5.2L) and ₹1L of BETA on delivery, now ₹1.1L
  const beta = { sym: "BETA", exchange: "NSE", qty: 100, avg: 1000, last: 1100, close: 1090, dayChange: 10, pledged: 0, mtf: 0 };
  const two = { syncedAt: Date.now(), holdings: [H, beta] };
  let inv = investmentsOf(two, { settings: {} });
  assert.equal(inv.value, 630000); assert.equal(inv.invested, 600000);
  assert.equal(inv.ownIn, 600000 - 375000, "your own money put in: what you paid less what's borrowed");
  assert.equal(inv.yours, 630000 - 375000, "no interest yet: the value less the loan");
  assert.equal(inv.yoursPnl, 30000); assert.equal(inv.yoursPct, 30000 / 225000 * 100, "P&L on your ₹2.25L, not on ₹6L");
  assert.equal(inv.exposure, 630000 / 255000, "holdings per rupee of yours");
  // with interest since a buy date: it comes off yours and off the P&L, and nothing else moves
  const since = new Date(Date.now() - 12 * 864e5 + 5.5 * 3600e3).toISOString().slice(0, 10);
  inv = investmentsOf(two, { settings: { mtfLog: { [since]: { ACME: 375000 } }, mtf: { ACME: { since } } } });
  const paid = inv.mtf.paidNow;
  assert.ok(paid >= 150 * 7, `some days of interest (${paid})`);
  assert.equal(inv.yours, 630000 - 375000 - paid); assert.equal(inv.yoursPnl, 30000 - paid);
  assert.equal(inv.yours, inv.ownIn + inv.yoursPnl, "yours = your money put in + the P&L after interest");
  assert.equal(inv.exposure, 630000 / 255000, "exposure is about the loan, not the interest");
  // nothing on MTF: yours is everything, no exposure figure
  inv = investmentsOf({ holdings: [beta] }, { settings: {} });
  assert.deepEqual([inv.yours, inv.ownIn, inv.yoursPnl, inv.exposure], [110000, 100000, 10000, null]);
  // a loss past your margin: yours goes below zero rather than being hidden
  inv = investmentsOf({ holdings: [{ ...H, last: 360 }] }, { settings: {} });
  assert.equal(inv.yours, 360000 - 375000); assert.equal(inv.exposure, null);
});
