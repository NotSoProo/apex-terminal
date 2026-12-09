// The money-maths fixes from the spec review (#84 phase 3d): the day's and week's bases around money in and out, the
// week's room capped at its limit, Room (the smaller of the day's and week's, open trading positions counted), the
// drawdown cut that holds until you recover, pledged margin fixed once a day, a stale Kite sync, the MTF call level,
// and the prop daily line from equity at the firm's reset. The clock is fixed at Wednesday 18 Nov 2026, noon in India;
// every expected figure is worked out by hand from made-up data.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
const NOW = Date.parse("2026-11-18T06:30:00Z");
mock.timers.enable({ apis: ["Date"], now: NOW });
const { accountsOf, viewOf, PERSONAL } = await import("../../src/lib/accounts.js");
const { capitalModel, PLEDGED_FROM, withPledgedLog } = await import("../../src/lib/capital.js");
const { isTradingDay } = await import("../../src/lib/dates.js");
const { dayBaseOf, drawdownOf, kiteFreshnessOf, marketOpenAt, personalShellOf, riskOf, roomOf, weekBaseOf, weeklyCeilingOf, atRiskOf } = await import("../../src/lib/figures.js");
const { investmentsOf } = await import("../../src/lib/investments.js");
const { accountState, srvToday } = await import("../../src/lib/prop.js");

let n = 0;
const tr = (day, pnl, k = {}) => ({ id: `t${++n}`, source: "manual", platform: "Kite", market: "MCX Gold Mini", stockName: "Gold Mini", direction: "Long",
  entry: "72000", exitPrice: "72100", qty: "1", multiplier: 10, pnl, status: "Closed", date: day, exitDate: day, segment: "COM", entryTime: "10:00",
  behaviourFlags: [], combinedCharges: { totalInr: 0 }, ...k });
const open = (k) => tr("2026-11-18", 0, { status: "Open", exitPrice: "", exitDate: "", ...k });
const base = (ledger = {}, extra = {}) => ({ totalCapital: 1000000, dailyDDLimit: 3, monthlyDDLimit: 10, weeklyCeilingPct: 2,
  accounts: { Kite: { startCapital: 1000000, risk: 1, add: 1 }, Offline: { startCapital: 0 } }, ledger, ...extra });
const flow = (type, date, amount) => ({ [`${type}-${date}-${amount}`]: { type, date, amount, account: "Kite" } });

test("the day's base: a deposit today counts from tomorrow, a withdrawal today lowers it at once", () => {
  const trades = [tr("2026-11-17", -10000)];
  const dep = capitalModel(trades, base(flow("deposit", "2026-11-18", 500000)));
  assert.equal(dep.on("2026-11-18"), 1490000, "the model has the deposit");
  assert.equal(dayBaseOf(dep, "2026-11-18"), 990000, "₹10L − 10k at the day's start; the ₹5L deposit waits for tomorrow");
  assert.equal(dayBaseOf(dep, "2026-11-19"), 1490000, "…and counts tomorrow");
  const wd = capitalModel(trades, base(flow("withdrawal", "2026-11-18", 100000)));
  assert.equal(dayBaseOf(wd, "2026-11-18"), 890000, "a ₹1L withdrawal today comes off at once");
  const shell = personalShellOf({ personalTrades: trades, viewTrades: trades, shownTrades: trades, settings: base(flow("deposit", "2026-11-18", 500000)), capital: dep, pledgedToday: 0 });
  assert.equal(shell.roomToday, 29700, "3% of ₹9.9L: losing to the limit and then depositing opens no room today");
});

test("the week's base: a withdrawal this week lowers it, a deposit counts from next Monday; profit never widens the room", () => {
  const trades = [tr("2026-11-17", -10000)];
  const dep = capitalModel(trades, base(flow("deposit", "2026-11-18", 500000)));
  assert.equal(weekBaseOf(dep, "2026-11-16"), 1000000, "Monday's ₹10L; Wednesday's deposit not counted");
  const wd = capitalModel(trades, base(flow("withdrawal", "2026-11-18", 100000)));
  assert.equal(weekBaseOf(wd, "2026-11-16"), 900000, "₹1L out on Wednesday: the week's base is ₹9L");
  const w = weeklyCeilingOf({ trades, settings: base(flow("withdrawal", "2026-11-18", 100000)), capital: wd, kiteLive: null });
  assert.deepEqual([w.cap, w.limit, w.room], [900000, 18000, 8000], "2% of ₹9L = 18k, less the week's 10k");
  const up = [tr("2026-11-16", 30000)];
  const wu = weeklyCeilingOf({ trades: up, settings: base(), capital: capitalModel(up, base()), kiteLive: null });
  assert.deepEqual([wu.limit, wu.pnl, wu.room], [20000, 30000, 20000], "a Monday up 30k keeps the 20k limit, no more");
});

test("Room: the smaller of today's room and the week's, Kite's open trading positions counted, MTF and delivery never", async () => {
  const trades = [tr("2026-11-16", -6000), tr("2026-11-18", -2000)];
  const S = base(), capital = capitalModel(trades, S);
  const shell = personalShellOf({ personalTrades: trades, viewTrades: trades, shownTrades: trades, settings: S, capital, pledgedToday: 0 });
  assert.equal(shell.dayLimitAmt, 29820, "3% of ₹9.94L at the day's start");
  const kiteLive = { syncedAt: NOW, positions: [{ sym: "CRUDEOIL", product: "NRML", qty: 1, overnight: 1, pnl: -4000, m2m: -1500 }, { sym: "LT", product: "CNC", pnl: -8000, m2m: -8000 }, { sym: "INFY", product: "MTF", pnl: -3000 }] };
  const weekly = weeklyCeilingOf({ trades, settings: S, capital, kiteLive });
  assert.equal(weekly.floating, -4000, "only the NRML position: delivery and MTF are investments");
  const room = roomOf({ shell, weekly, kiteLive, atRisk: atRiskOf(trades), riskAmount: 9940 });
  assert.equal(room.day, 26320, "29,820 − 2,000 closed − 1,500 moved today on the open position");
  assert.equal(room.week, 8000, "20,000 − 8,000 closed − 4,000 open since entry");
  assert.deepEqual([room.binds, room.amount, room.noStop], ["week", 8000, 0]);
  assert.equal(room.losses.toFixed(2), "0.80", "8,000 covers 0.8 of a ₹9,940 full-size loss");
  const noStop = roomOf({ shell, weekly, kiteLive, atRisk: atRiskOf([...trades, open({ stopLoss: "" })]), riskAmount: 9940 });
  assert.equal(noStop.noStop, 1, "an open trade with no stop: the figure is flagged, not trusted");
  // re-entered today: Kite's m2m (−4,500) includes the −5,000 already closed today; only the open lot's +500 counts
  const reentered = { syncedAt: NOW, positions: [{ sym: "CRUDEOIL", product: "NRML", qty: 1, overnight: 0, pnl: 500, m2m: -4500 }] };
  const t2 = [tr("2026-11-18", -5000)], c2 = capitalModel(t2, S);
  const sh2 = personalShellOf({ personalTrades: t2, viewTrades: t2, shownTrades: t2, settings: S, capital: c2, pledgedToday: 0 });
  assert.equal(roomOf({ shell: sh2, weekly: null, kiteLive: reentered, atRisk: atRiskOf(t2), riskAmount: 10000 }).day, 25000, "30,000 − 5,000: the open lot's +500 (its own P&L, not Kite's m2m, which repeats the −5,000) adds no room (#84 3e)");
  // #84 3e: open gains never add room, for the week too: limit + min(0, closed) + min(0, open)
  const winning = { syncedAt: NOW, positions: [{ sym: "CRUDEOIL", product: "NRML", qty: 1, overnight: 1, pnl: 9000, m2m: 6000 }] };
  const wk = weeklyCeilingOf({ trades, settings: S, capital, kiteLive: winning });
  const r3 = roomOf({ shell, weekly: wk, kiteLive: winning, atRisk: atRiskOf(trades), riskAmount: 9940 });
  assert.deepEqual([r3.day, r3.week], [27820, 12000], "29,820 − 2,000 and 20,000 − 8,000: the open +6,000 today and +9,000 since entry cover nothing");
  const carriedIn = { syncedAt: NOW, positions: [{ sym: "CRUDEOIL", product: "NRML", qty: 1, overnight: 1, pnl: -4000, m2m: -1500 }] };
  assert.equal(roomOf({ shell: sh2, weekly: null, kiteLive: carriedIn, atRisk: atRiskOf(t2), riskAmount: 10000 }).day, 23500, "carried in untouched: today's move (m2m −1,500) counts");
  // carried 1 lot, closed today at −4,000 and bought back (now +500): only the new lot's move since yesterday's close
  // (1 × (6,050 − 6,000) = +50 a unit here) counts, never Kite's m2m that holds the −4,000 again
  const { dayMoveOf } = await import("../../src/lib/figures.js");
  assert.equal(dayMoveOf({ qty: 1, overnight: 1, tradedToday: true, close: 6000, last: 6050, pnl: 500, m2m: -3500 }), 50, "closed and re-entered: since the close, not m2m");
  assert.equal(dayMoveOf({ qty: 1, overnight: 2, tradedToday: true, close: 6000, last: 5000, pnl: 15000 }), -1000, "carried 2, sold 1: the open lot's −1,000 today, not +15,000 since entry");
  assert.equal(dayMoveOf({ qty: 3, overnight: 1, tradedToday: true, close: 6000, last: 5900, pnl: 200 }), -300, "added to: the worse of −300 since the close and +200");
  assert.equal(dayMoveOf({ qty: 1, overnight: 0, tradedToday: true, close: 6000, last: 6100, pnl: 80 }), 80, "opened today: its own P&L");
  assert.equal(dayMoveOf({ qty: 1, overnight: 1, tradedToday: false, pnl: -4000, m2m: -1500 }), -1500, "untouched: Kite's m2m");
  const stale = roomOf({ shell, weekly: weeklyCeilingOf({ trades, settings: S, capital, kiteLive: { ...kiteLive, syncedAt: NOW - 864e5 } }), kiteLive: { ...kiteLive, syncedAt: NOW - 864e5 }, atRisk: atRiskOf(trades), riskAmount: 9940 });
  assert.deepEqual([stale.day, stale.week], [27820, 12000], "yesterday's sync: no open positions counted");
});

test("the drawdown cut holds until you recover: from half at −25% of the limit, from a quarter at −55%", () => {
  const S = base(), dd = (trades, day = "2026-11-18") => drawdownOf({ closed: trades, capital: capitalModel(trades, S), settings: S, day });
  const a = [tr("2026-11-05", -45000)];
  assert.deepEqual([dd(a).scale, dd(a).held], [0.5, false], "−4.5%: half");
  const b = [...a, tr("2026-11-10", 10000)];
  assert.deepEqual([dd(b).scale, dd(b).held], [0.5, true], "back to −3.5%: still half (the old rule went straight to full)");
  const c = [...a, tr("2026-11-10", 25000)];
  assert.equal(dd(c).scale, 1, "back to −2.0%, past −2.5%: full size");
  const q = [tr("2026-11-05", -75000)];
  assert.equal(dd(q).scale, 0.25, "−7.5%: a quarter");
  const q2 = [...q, tr("2026-11-10", 25000)];
  assert.deepEqual([dd(q2).scale, dd(q2).held], [0.5, false], "back to −5.0%, past −5.5%: half");
  const q3 = [...q2, tr("2026-11-12", 26000)];
  assert.equal(dd(q3).scale, 1, "back to −2.4%: full");
  const same = [tr("2026-11-18", -45000, { exitTime: "10:00" }), tr("2026-11-18", 10000, { exitTime: "14:00" })];
  assert.deepEqual([dd(same).scale, dd(same).held], [0.5, true], "−45k at 10:00, +10k at 14:00 the same day: the cut happened and holds");
  const past = [tr("2026-11-05", -45000, { exitTime: "10:00" }), tr("2026-11-05", 10000, { exitTime: "14:00" })];
  assert.equal(dd(past).scale, 0.5, "the same on a past day: −4.5% touched, so half until back above −2.5%");
  const q4 = [...q, tr("2026-11-10", 15000)];
  assert.deepEqual([dd(q4).scale, dd(q4).held], [0.25, true], "back to −6.0%: still a quarter");
});

test("a month that closed past 70% of the limit starts the next at half, until it's up 25% of the limit", () => {
  const S = base(), dd = (trades) => drawdownOf({ closed: trades, capital: capitalModel(trades, S), settings: S, day: "2026-11-18" });
  const oct = [tr("2026-10-20", -72000)];
  const d0 = dd(oct);
  assert.deepEqual([d0.scale, d0.carried, d0.held], [0.5, true, true], "October −7.2%: November opens at half");
  assert.equal(dd([...oct, tr("2026-11-05", 20000)]).scale, 0.5, "+20k on ₹9.28L = +2.2%: still half");
  assert.equal(dd([...oct, tr("2026-11-05", 20000), tr("2026-11-06", 5000)]).scale, 1, "+25k = +2.7%: full");
  assert.equal(dd([tr("2026-10-20", -60000)]).carried, false, "October −6%: nothing carried");
  const deeper = [...oct, tr("2026-11-05", -75000), tr("2026-11-06", 55000)];
  assert.equal(dd(deeper).scale, 0.5, "carried, cut to a quarter, back to −2.2%: still half, not full (losing more never lifts it sooner)");
});

test("risk per trade uses the pledged margin recorded for the day, not the live figure", () => {
  const S = base(), capital = capitalModel([], S), view = viewOf(S, PERSONAL, "personal");
  const r = riskOf({ settings: S, ddScale: 1, viewCapital: capital, capital, view, ownUsdView: false, kiteLive: { margins: { collateral: 300000 } }, pledgedToday: 200000 });
  assert.deepEqual([r.amount, r.pledged], [12000, 200000], "1% of ₹10L + ₹2L recorded; holdings falling mid-session don't move it");
  let s = withPledgedLog({}, "2026-11-02", 900000);
  assert.deepEqual(s.pledgedLog, { [PLEDGED_FROM]: 900000, "2026-11-02": 900000 });
  assert.equal(withPledgedLog(s, "2026-11-02", 850000), s, "the very first day: a later sync leaves it too");
  s = withPledgedLog(s, "2026-11-03", 900000);
  assert.equal(s.pledgedLog["2026-11-03"], 900000, "the day's first sync, unchanged from yesterday, is still written");
  assert.equal(withPledgedLog(s, "2026-11-03", 850000), s, "so a later sync that day can't move it");
  s = withPledgedLog(s, "2026-11-04", 600000);
  assert.equal(withPledgedLog(s, "2026-11-04", 700000), s, "a second sync the same day leaves the day's figure");
  assert.equal(withPledgedLog(s, "2026-11-05", 700000).pledgedLog["2026-11-05"], 700000, "the next day's first sync records its own");
});

test("a stale Kite sync: 15 minutes without one while a market is open", () => {
  assert.ok(isTradingDay("2026-11-18"));
  const at = (iso) => Date.parse(iso);
  assert.equal(kiteFreshnessOf({ syncedAt: NOW - 20 * 60e3 }, NOW).stale, true, "20 min at noon: stale");
  assert.equal(kiteFreshnessOf({ syncedAt: NOW - 10 * 60e3 }, NOW).stale, false, "10 min: fresh");
  assert.equal(kiteFreshnessOf({ syncedAt: NOW - 20 * 60e3 }, NOW).minutes, 20);
  assert.equal(marketOpenAt(at("2026-11-18T18:10:00Z")), true, "23:40 IST in November: MCX open till 23:55 (US winter)");
  assert.equal(marketOpenAt(at("2026-11-18T18:28:00Z")), false, "23:58 IST in November: closed");
  assert.equal(marketOpenAt(at("2026-07-15T18:10:00Z")), false, "23:40 IST in July: MCX closed at 23:30 (US summer)");
  assert.equal(marketOpenAt(at("2026-11-22T06:30:00Z")), false, "a Sunday");
  assert.equal(marketOpenAt(at("2026-11-24T13:00:00Z")), true, "an NSE holiday's evening: MCX's evening session (#84 4d)");
  assert.equal(marketOpenAt(at("2026-11-24T05:00:00Z")), false, "…its morning: both shut");
  assert.equal(kiteFreshnessOf(null, NOW).stale, false, "never synced: nothing to call stale");
});

test("MTF: where the broker calls, how far toward it, the shortfall once past it, closest first", () => {
  const holdings = [{ sym: "INFY", mtf: 135, mtfAvg: 1575, mtfMargin: 153090, last: 1640 }, { sym: "LT", mtf: 39, mtfAvg: 3640, mtfMargin: 46847, last: 3590 }];
  const withPct = investmentsOf({ holdings }, { settings: { mtf: { LT: { callPct: 25 }, INFY: { callPct: 25 } } } }).mtf;
  assert.deepEqual(withPct.list.map(x => x.sym), ["LT", "INFY"], "closest to its call first");
  const lt = withPct.list[0];
  assert.equal(lt.borrowed, 95113, "₹1,41,960 cost − ₹46,847 margin");
  assert.equal(lt.callAt.toFixed(2), "3251.73", "95,113 ÷ (39 × 0.75)");
  assert.equal(lt.toCall.toFixed(3), "0.129", "₹50 of the ₹388 from the buy to the call");
  assert.deepEqual([lt.pastCall, lt.need], [false, 0]);
  assert.equal(lt.goneAt.toFixed(2), "2438.79", "margin gone: 3,640 − 46,847 ÷ 39");
  const both = [{ sym: "A", mtf: 10, mtfAvg: 1000, mtfMargin: 3000, last: 1100 }, { sym: "B", mtf: 10, mtfAvg: 1000, mtfMargin: 3000, last: 1400 }];
  const tie = investmentsOf({ holdings: both }, { settings: { mtf: { A: { callPct: 25 }, B: { callPct: 25 } } } }).mtf.list;
  assert.deepEqual(tie.map(x => [x.sym, x.toCall]), [["A", 0], ["B", 0]], "both above their buy: the one nearer its call (A, at 1,100) first");
  // #84 3e: no % set, no call (a guess from what you put up can call early or late): Invest asks for it
  const own = investmentsOf({ holdings }, { settings: {} }).mtf;
  const ltOwn = own.list.find(x => x.sym === "LT");
  assert.deepEqual([ltOwn.callAt, ltOwn.toCall, ltOwn.needsPct, own.needPct], [null, null, true, 2]);
  // past its call: what it needs, and whether the account's free margin covers it (the call is the account's)
  const fall = [{ sym: "LT", mtf: 39, mtfAvg: 3640, mtfMargin: 46847, last: 3000 }];
  const set = { mtf: { LT: { callPct: 25 } } };
  const need = 0.25 * 39 * 3000 - (39 * 3000 - 95113);
  const covered = investmentsOf({ holdings: fall, margins: { net: 20000 }, marginsAt: NOW }, { settings: set }).mtf;
  assert.equal(covered.list[0].pastCall, true);
  assert.equal(covered.list[0].need.toFixed(2), need.toFixed(2), "25% of ₹1,17,000 − (₹1,17,000 − ₹95,113)");
  assert.equal(covered.shortfall, 0, "₹20,000 free in the account covers it: no call");
  const short = investmentsOf({ holdings: fall, margins: { net: 2000 }, marginsAt: NOW }, { settings: set }).mtf;
  assert.equal(short.shortfall.toFixed(2), (need - 2000).toFixed(2), "only what free margin doesn't cover is short");
  const old = investmentsOf({ holdings: fall, margins: { net: 20000 }, marginsAt: NOW - 86400e3 }, { settings: set }).mtf;
  assert.equal(old.shortfall.toFixed(2), need.toFixed(2), "margins from yesterday's sync say nothing about what's free now: all short");
  const debit = investmentsOf({ holdings: fall, margins: { net: -1000 }, marginsAt: NOW }, { settings: set }).mtf;
  assert.equal(debit.shortfall.toFixed(2), (need + 1000).toFixed(2), "a debit in the account adds to it");
});

test("prop: the day's loss level typed from the firm's dashboard on a day a position was open over the reset (#84 3e)", () => {
  const S = (extra = {}) => ({ accounts: { FundingPips: { size: 100000, phase: "funded", start: "2026-11-01", program: "fp-2step" }, FundedNext: { size: 100000, phase: "funded", start: "2026-11-01", program: "fn-lite" } }, ...extra });
  const acct = (s, id) => accountsOf(s).find(a => a.id === id);
  const plain = accountState(acct(S(), "FundingPips"), [], [], S(), NOW);
  assert.equal(plain.roomToday, 5000, "nothing open over the reset: 5% of a $100k balance, exact");
  assert.equal(plain.dayLine, 95000);
  const held = [{ id: "o1", platform: "FundingPips", status: "Open", direction: "Long", entry: "2000", qty: "1", date: "2026-11-16", entryTime: "10:00", stockName: "XAUUSD", market: "XAUUSD", cur: "$" }];
  const open = accountState(acct(S(), "FundingPips"), held, [], S(), NOW);
  assert.deepEqual([open.dayLevelNeeded, open.roomToday, open.roomNow, open.lossesToday], [true, null, null, null], "open over the reset, no level given: room unknown (—), not worked out from the balance");
  const day = srvToday("ny", NOW);
  const s2 = S({ dayLevel: { FundingPips: { v: 97850, day } } });
  const lv = accountState(acct(s2, "FundingPips"), held, [], s2, NOW);
  assert.equal(lv.dayLevelNeeded, false);
  assert.equal(lv.roomToday, 2150, "the firm's level $97,850 (+$3k open at the reset): $2,150 below the $100k balance");
  assert.equal(lv.dayLine, 97850);
  assert.equal(Math.round(lv.dailyAmt), 5150, "5% of the $103,000 base the level comes from");
  const stale = S({ dayLevel: { FundingPips: { v: 97850, day: "2026-11-10" } } });
  assert.equal(accountState(acct(stale, "FundingPips"), held, [], stale, NOW).roomToday, null, "an old day's level doesn't count");
  const fn = S({ dayLevel: { FundedNext: { v: 97000, day } } });
  assert.equal(accountState(acct(fn, "FundedNext"), held.map(t => ({ ...t, platform: "FundedNext" })), [], fn, NOW).roomToday, 4000, "FundedNext's line is from the balance: 4% of size, never asked");
});
