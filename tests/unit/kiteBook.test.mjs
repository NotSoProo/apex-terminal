// #77: Kite's funds statement, hand-entry matching, TWR across money in and out, charges, and the month's capital.
// Made-up lines in Console's ledger format; no real amounts. No browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyStatement, mtfHeldBack, kiteBookOf, notSorted, parseStatement, planStatement, setCapital, sortEntry, sortLine, suggestCapital, twrOf, twrDaily, twrDetailOf, capitalDue, overKite, investmentCharges } from "../../src/lib/kiteBook.js";
import { capitalModel, ledgerOf } from "../../src/lib/capital.js";
import { chargesOf, netOf } from "../../src/lib/trades.js";

const HEAD = "particulars,posting_date,cost_center,voucher_type,debit,credit,net_balance";
const CSV = (rows) => [HEAD, ...rows].join("\n");
const EQ = CSV([
  "Opening Balance,,,,,,100000.00",
  "Funds added using UPI with reference number 111111111,2026-04-03,,Bank Receipts,0.00,50000.00,150000.00",
  "Net obligation for Equity F&O for trade date 2026-04-06 and settlement date 2026-04-07,2026-04-07,NSE-FO,Book Voucher,0.00,1200.00,151200.00",
  "AMC for 01/04/2026 to 30/06/2026,2026-04-10,,Journal Entry,88.50,0.00,151111.50",
  "Kite Connect API Charges,2026-04-15,,Journal Entry,590.00,0.00,150521.50",
  "DP Charges for Sale of HDFCBANK on 2026-04-20,2026-04-21,,Journal Entry,15.93,0.00,150505.57",
  "Interest for MTF funded value for 2026-04-22,2026-04-23,,Journal Entry,40.00,0.00,150465.57",
  "Payout of 20000,2026-04-28,,Bank Payments,20000.00,0.00,130465.57",
  "Something Zerodha renamed,2026-04-29,,Journal Entry,10.00,0.00,130455.57",
  "Funds added using UPI with reference number 222222222,2026-05-04,,Bank Receipts,0.00,30000.00,160455.57",
  "Closing Balance,,,,,,160455.57",
]);
const COM = CSV([
  "Net obligation for MCX for trade date 2026-04-08,2026-04-09,MCX,Book Voucher,500.00,0.00,-500.00",
  "Funds transferred to commodity,2026-04-09,MCX,Journal Entry,0.00,10000.00,9500.00",
]);

test("the statement: columns, dates, ids that don't change between uploads", () => {
  const a = parseStatement(EQ), b = parseStatement(EQ);
  assert.deepEqual(a.missing, []);
  assert.equal(a.lines.length, 9, "opening and closing balance lines aren't lines");
  assert.equal(a.closing.balance, 160455.57);
  assert.deepEqual(a.lines.map(l => l.id), b.lines.map(l => l.id), "the same file, the same ids");
  assert.equal(new Set(a.lines.map(l => l.id)).size, a.lines.length);
  assert.equal(a.ledger, "KITE"); assert.equal(parseStatement(COM).ledger, "KITE", "one ledger for equity and commodity, whatever a file holds");
  const d = parseStatement(CSV(["Funds added,03-04-2026,,Bank Receipts,0,100,100", "Funds added,03-04-2026,,Bank Receipts,0,100,200"]));
  assert.equal(d.lines[0].date, "2026-04-03");
  assert.notEqual(d.lines[0].id, d.lines[1].id, "two identical lines on one day are two lines");
  assert.deepEqual(parseStatement("a,b\n1,2").missing.length > 0, true);
});

test("sorting each line", () => {
  const s = (p, debit = 0, credit = 0) => sortLine({ particulars: p, debit, credit });
  assert.equal(s("Funds added using UPI with reference number 1", 0, 5).as, "deposit");
  assert.equal(s("Payout of 20000", 5).as, "withdrawal");
  assert.equal(s("Quarterly settlement of funds", 5).as, "withdrawal");
  assert.equal(s("Net obligation for Equity F&O for trade date 2026-04-06", 0, 5).as, "settlement");
  assert.deepEqual(s("AMC for 01/04/2026 to 30/06/2026", 5), { as: "charge", book: "trading", kind: "amc" });
  assert.deepEqual(s("Kite Connect API Charges", 5), { as: "charge", book: "trading", kind: "connect" });
  assert.deepEqual(s("Delayed payment charges", 5), { as: "charge", book: "trading", kind: "dpc" });
  assert.deepEqual(s("DP Charges for Sale of HDFCBANK on 2026-04-20", 5), { as: "charge", book: "investments", kind: "dp", sym: "HDFCBANK" });
  assert.deepEqual(s("Interest for MTF funded value for 2026-04-22", 5), { as: "charge", book: "investments", kind: "mtf" });
  assert.deepEqual(s("Pledge charges for TCS", 5), { as: "charge", book: "investments", kind: "pledge" });
  assert.equal(s("Something Zerodha renamed", 5).as, null, "never guessed");
});

const hand = (id, type, date, amount) => [id, { type, date, amount, account: "Kite" }];
const plan = (ledgerObj, trades = []) => {
  const settings = { ledger: ledgerObj };
  return { settings, p: planStatement({ ledger: ledgerOf(settings), trades, files: [parseStatement(EQ)] }) };
};

test("a hand entry that matches a statement line is matched, not doubled; re-uploads add nothing", () => {
  const { settings, p } = plan(Object.fromEntries([hand("h1", "deposit", "2026-04-01", 50000)])); // typed back-dated, two days off
  assert.equal(p.match.length, 1); assert.equal(p.match[0][0], "h1");
  const s2 = applyStatement(settings, p);
  const L = ledgerOf(s2);
  assert.equal(L.filter(e => e.type === "deposit").length, 2, "the hand entry plus May's deposit, not three");
  assert.equal(L.find(e => e.id === "h1").stmt, p.match[0][1]);
  const again = planStatement({ ledger: L, trades: [], files: [parseStatement(EQ)] });
  assert.deepEqual([again.add.length, again.match.length], [0, 0], "uploaded again: nothing new");
  assert.equal(again.skipped, p.add.length + p.match.length);
  assert.equal(p.settlements, 1, "net obligations aren't imported");
  assert.equal(s2.kiteStatementThrough, "2026-05-04");
  assert.equal(s2.kiteCash["2026-04"].KITE, 130455.57); assert.equal(s2.kiteCash["2026-05"].KITE, 160455.57);
});

test("±3 days only; the same amount but too far apart isn't a match; two hand entries that could match are asked", () => {
  const far = plan(Object.fromEntries([hand("h1", "deposit", "2026-03-30", 50000)])).p; // 4 days
  assert.equal(far.match.length, 0);
  const two = plan(Object.fromEntries([hand("h1", "deposit", "2026-04-02", 50000), hand("h2", "deposit", "2026-04-04", 50000)])).p;
  assert.equal(two.match.length, 0);
  const ask = two.add.find(([, e]) => e.type === "unsorted" && e.cands);
  assert.deepEqual(ask[1].cands.sort(), ["h1", "h2"]);
  // picking one: that hand entry is the line
  let s = applyStatement({ ledger: Object.fromEntries([hand("h1", "deposit", "2026-04-02", 50000), hand("h2", "deposit", "2026-04-04", 50000)]) }, two);
  s = sortEntry(s, ask[0], "h2");
  assert.equal(s.ledger[ask[0]], undefined); assert.equal(s.ledger.h2.stmt, ask[1].stmt);
  assert.equal(ledgerOf(s).filter(e => e.type === "deposit" && e.date === "2026-04-04").length, 1);
});

test("statement money is trading unless you mark it investing; investing money never moves trading capital", () => {
  const { settings, p } = plan({});
  let s = applyStatement({ ...settings, totalCapital: 100000 }, p);
  assert.deepEqual(notSorted(ledgerOf(s)).map(e => e.type), ["unsorted"], "only the line NSF² can't name waits");
  const dep = ledgerOf(s).find(e => e.type === "deposit" && e.date === "2026-04-03");
  assert.equal(dep.book, "trading", "trading by default");
  // DP and MTF interest with no investing money in Kite: trading money paid them, so it left trading capital
  const trading = 100000 + 50000 + 30000 - 20000 - 88.5 - 590 - 15.93 - 40;
  assert.ok(Math.abs(capitalModel([], s).now() - trading) < 1e-6);
  assert.equal(capitalModel([], s).on("2026-04-03"), 150000, "from its day");
  // marked investing: out of trading capital, and the investments' costs come out of it instead
  const inv = sortEntry(s, dep.id, "investing");
  assert.ok(Math.abs(capitalModel([], inv).now() - (trading - 50000 + 15.93 + 40)) < 1e-6);
  const odd = notSorted(ledgerOf(s))[0];
  assert.equal(sortEntry(s, odd.id, "charge-trading").ledger[odd.id].book, "trading");
  assert.equal(sortEntry(s, odd.id, "ignore").ledger[odd.id].type, "ignored");
  assert.equal(notSorted(ledgerOf(sortEntry(s, odd.id, "ignore"))).length, 0);
});

test("trading money into investments and back: a flow each way, an investment's loss never trading P&L", async () => {
  const { investmentFlows } = await import("../../src/lib/kiteBook.js");
  const E = (id, o) => [id, { account: "Kite", src: "statement", stmt: id, ...o }];
  // ₹18L in; ₹3L of stocks bought, sold for ₹2.7L; later ₹5L marked investing pays for an MTF buy of ₹6L
  const raw = Object.fromEntries([
    E("d1", { type: "deposit", book: "trading", date: "2026-06-10", amount: 1800000 }),
    E("b1", { type: "investment", dir: "out", date: "2026-06-15", amount: 300000 }),
    E("s1", { type: "investment", dir: "in", date: "2026-07-02", amount: 270000 }),
    E("d2", { type: "deposit", book: "investing", date: "2026-09-08", amount: 500000 }),
    E("m1", { type: "investment", dir: "out", date: "2026-09-14", amount: 600000 }),
    E("i1", { type: "charge", book: "investments", kind: "mtf", date: "2026-09-15", amount: 400 }),
  ]);
  const L = ledgerOf({ ledger: raw });
  const f = investmentFlows(L);
  assert.deepEqual(f.flows.map(x => [x.date, x.v, x.kind]), [["2026-06-15", -300000, "to"], ["2026-07-02", 270000, "from"], ["2026-09-14", -100000, "to"], ["2026-09-15", -400, "to"]]);
  assert.equal(f.funded("2026-07-31"), 30000, "the stock trade's ₹30K loss: trading money that never came back");
  assert.equal(f.pool("2026-09-14"), 0, "the investing ₹5L went first");
  const m = capitalModel([], { totalCapital: 0, ledger: raw });
  assert.equal(m.now(), 1800000 - 30000 - 100000 - 400);
  // the time-weighted return never sees it: no trades, nothing to chain
  assert.equal(twrOf(m, new Map(), "2026-04-01", "2026-12-31"), null);
});

test("charges: account charges are trading costs off the period's net; investment charges only for Investments; DP on the trade that sold", () => {
  const sold = { id: "t1", platform: "Kite", source: "kite_import", market: "Stocks", stockName: "HDFCBANK", direction: "Long", status: "Closed", entry: "1600", exitPrice: "1650", qty: "10", multiplier: 1, date: "2026-04-01", exitDate: "2026-04-21" };
  const { settings, p } = plan({}, [sold]);
  assert.deepEqual(p.dp, [["t1", 15.93]]);
  const s = applyStatement(settings, p);
  const L = ledgerOf(s);
  const b = kiteBookOf(L, "2026-04-01", "2026-04-30");
  assert.equal(b.charges, 88.5 + 590); assert.deepEqual(b.byKind, { amc: 88.5, connect: 590 });
  assert.equal(L.find(e => e.kind === "dp").tradeId, "t1", "the DP charge belongs to the trade");
  const inv = investmentCharges(L, s);
  assert.deepEqual([inv.mtf, inv.dp, inv.pledge], [40, 0, 0], "DP on a trade isn't an investment charge");
  assert.equal(chargesOf({ ...sold, dpCharge: 15.93 }).dp, 15.93, "the trade carries the statement's DP");
});

test("TWR: a deposit or a withdrawal never moves it", () => {
  // ₹1,00,000; +₹10,000 on day 1 (10%); ₹1,00,000 added on day 2; +₹22,000 on day 3 (10% of ₹2,20,000)
  const T = (id, d, pnl) => ({ id, platform: "Kite", source: "manual", market: "Nifty", stockName: "NIFTY26APRFUT", direction: "Long", status: "Closed", entry: "100", exitPrice: String(100 + pnl), qty: "1", multiplier: 1, date: d, exitDate: d, segment: "COM", lotFee: 0 });
  const trades = [T("a", "2026-04-01", 10000), T("b", "2026-04-03", 22000)];
  const net = (t) => +t.exitPrice - +t.entry;
  const daily = new Map(trades.map(t => [t.exitDate, net(t)]));
  // (mock models: no money moves on a day with a result here, so a day's start is its capital)
  const M = (on) => ({ on, startOf: on });
  const model = M((d) => d <= "2026-04-01" ? 100000 : d < "2026-04-02" ? 110000 : 210000);
  // capital on day 3 = 110,000 + 100,000 deposit = 210,000; 22,000 / 210,000 ≈ 10.476%
  const twr = twrOf(model, daily, "2026-04-01", "2026-04-30");
  assert.ok(Math.abs(twr - ((1.1 * (1 + 22000 / 210000)) - 1) * 100) < 1e-9);
  // the deposit itself adds nothing: the same days without it give each day the same return
  const flat = M((d) => d <= "2026-04-01" ? 100000 : 110000);
  const daily2 = new Map([["2026-04-01", 10000], ["2026-04-03", 11000]]);
  assert.ok(Math.abs(twrOf(flat, daily2, "2026-04-01", "2026-04-30") - 21) < 1e-9, "10% then 10%: 21%, whatever came in between");
  assert.ok(Math.abs(twrOf(model, new Map([["2026-04-01", 10000], ["2026-04-03", 21000]]), "2026-04-01", "2026-04-30") - 21) < 1e-9, "across the deposit: still 21%");
  // a withdrawal: 10% on ₹1,00,000, ₹60,000 out, 10% on the ₹50,000 left
  const w = M((d) => d <= "2026-04-01" ? 100000 : 50000);
  assert.ok(Math.abs(twrOf(w, new Map([["2026-04-01", 10000], ["2026-04-03", 5000]]), "2026-04-01", "2026-04-30") - 21) < 1e-9, "across the withdrawal: 21%");
  assert.equal(twrOf(w, new Map(), "2026-04-01", "2026-04-30"), null);
});

test("TWR (#84 3e): a deposit counts from the next day, a refund counts back, a day without capital is not computable", () => {
  const T = (id, d, gross) => ({ id, platform: "Kite", source: "manual", market: "MCX Crude Oil", stockName: "CRUDEOIL26APRFUT", direction: "Long", status: "Closed", entry: "1000", exitPrice: String(1000 + gross), qty: "1", multiplier: 1, date: d, exitDate: d, segment: "COM", lotFee: 0 });
  // ₹1,00,000; on 2 Apr ₹1,00,000 deposited and a trade made ₹10,000 the same day: 10% of the day's start, not 5%
  const s = { totalCapital: 100000, ledger: { d1: { type: "deposit", date: "2026-04-02", amount: 100000, account: "Kite" } } };
  const trades = [T("a", "2026-04-02", 10000)], n = netOf(trades[0]);
  const m = capitalModel(trades, s);
  assert.ok(Math.abs(twrOf(m, twrDaily(trades), "2026-04-01", "2026-04-30") - n / 100000 * 100) < 1e-9, "the deposit counts from 3 Apr");
  // money taken out that day lowers the base at once
  const w = { totalCapital: 100000, ledger: { w1: { type: "withdrawal", date: "2026-04-02", amount: 50000, account: "Kite" } } };
  assert.ok(Math.abs(twrOf(capitalModel(trades, w), twrDaily(trades), "2026-04-01", "2026-04-30") - n / 50000 * 100) < 1e-9, "a withdrawal that day: on ₹50,000");
  // a refunded charge counts back: −₹590 Kite Connect, then +₹590 refunded, adds to nothing
  const charges = [{ date: "2026-04-05", amount: 590 }, { date: "2026-04-06", amount: 590, refund: true }];
  const daily = twrDaily([], charges);
  assert.deepEqual([daily.get("2026-04-05"), daily.get("2026-04-06")], [-590, 590]);
  // a day with a result and no capital: not computable, never quietly left out
  const none = capitalModel(trades, { totalCapital: 0 });
  const d = twrDetailOf(none, twrDaily(trades), "2026-04-01", "2026-04-30");
  assert.deepEqual([d.pct, d.missing], [null, 1]);
});

test("TWR on the real capital model: money added in the middle sits in that day's capital", () => {
  const T = (id, d, gross) => ({ id, platform: "Kite", source: "manual", market: "MCX Crude Oil", stockName: "CRUDEOIL26APRFUT", direction: "Long", status: "Closed", entry: "1000", exitPrice: String(1000 + gross), qty: "1", multiplier: 1, date: d, exitDate: d, segment: "COM" });
  const settings = { totalCapital: 100000, ledger: { d1: { type: "deposit", date: "2026-04-02", amount: 100000, account: "Kite" } } };
  const trades = [T("a", "2026-04-01", 1000), T("b", "2026-04-03", 2000)];
  const m = capitalModel(trades, settings);
  const [n1, n2] = trades.map(netOf);
  assert.equal(m.on("2026-04-03"), 100000 + n1 + 100000);
  const want = ((1 + n1 / 100000) * (1 + n2 / (200000 + n1)) - 1) * 100;
  assert.ok(Math.abs(twrOf(m, new Map(trades.map(t => [t.exitDate, netOf(t)])), "2026-04-01", "2026-04-30") - want) < 1e-9);
});

test("setting the month's capital: the jump is a flow, and capital is the amount from its day", () => {
  let s = { totalCapital: 100000, ledger: { d1: { type: "deposit", date: "2026-04-03", amount: 50000, account: "Kite" } } };
  s = setCapital(s, { date: "2026-05-01", amount: 140000 });
  const m = capitalModel([], s);
  assert.equal(m.on("2026-04-30"), 150000);
  assert.equal(m.on("2026-05-01"), 140000, "from the 1st: what you set");
  assert.deepEqual(m.jumps, [{ date: "2026-05-01", v: -10000 }]);
  // a later deposit adds to it
  s.ledger.d2 = { type: "deposit", date: "2026-05-10", amount: 5000, account: "Kite" };
  assert.equal(capitalModel([], { ...s }).on("2026-05-10"), 145000);
  // TWR: the jump is money out, not a loss
  const m2 = capitalModel([], s);
  assert.equal(twrOf(m2, new Map(), "2026-04-01", "2026-05-31"), null);
  assert.equal(capitalDue(ledgerOf(s), "2026-05-20"), false); assert.equal(capitalDue(ledgerOf(s), "2026-06-01"), true);
});

test("the suggestion: Kite cash − investing money; open positions at what's already left the cash; the difference explained", () => {
  const { settings, p } = plan({});
  let s = applyStatement({ ...settings, totalCapital: 100000 }, p);
  const dep = ledgerOf(s).find(e => e.type === "deposit" && e.date === "2026-04-03");
  s = sortEntry(s, dep.id, "investing");
  const L = ledgerOf(s);
  const closedLast = { id: "x", platform: "Kite", source: "kite_import", market: "MCX", stockName: "CRUDEOIL26MAYFUT", direction: "Long", status: "Closed", entry: "6000", exitPrice: "6010", qty: "1", multiplier: 100, date: "2026-04-30", exitDate: "2026-04-30", segment: "COM", exactCharges: { total: 0 } };
  const openOpt = { id: "o", platform: "Kite", source: "kite_import", market: "Nifty", stockName: "NIFTY26MAY24000CE", direction: "Long", status: "Open", entry: "100", qty: "1", multiplier: 75, date: "2026-04-29" };
  const trades = [closedLast, openOpt];
  // from the statement: the last day's trades are in the cash already (Kite posts each day's obligation the same day)
  const sug = suggestCapital({ settings: s, ledger: L, trades, kiteLive: null, model: capitalModel(trades, s), month: "2026-04", setDate: "2026-05-01", now: "2026-05-01" });
  assert.equal(sug.fromStatement, true);
  assert.deepEqual([sug.cash, sug.unsettled], [130455.57, 0]);
  assert.equal(sug.open, 75 * 100, "the option open at the month's end: its premium put back, so its P&L counts once, when it closes");
  assert.equal(sug.B, 50000 - 40 - 15.93, "investing money still in Kite: less what its MTF interest and DP took");
  assert.equal(sug.Z, Math.round(130455.57 + 7500 - sug.B));
  assert.equal(sug.explained, 0, "investments paid from their own money: nothing to explain");
  // from the sync: the day's own trades aren't in its cash; positions at what's already moved through it
  const { kiteCash, kiteStatementThrough, ...noStmt } = s; void kiteCash; void kiteStatementThrough;
  const kiteLive = { syncedAt: Date.parse("2026-04-30T12:00:00Z"), margins: { cash: 100000, mcx: { cash: 100000 } }, positions: [
    { sym: "NIFTY26MAY24000CE", exchange: "NFO", product: "NRML", qty: 75, avg: 100, last: 140, pnl: 3000, overnight: 75 },
    { sym: "NIFTY26MAY24500PE", exchange: "NFO", product: "NRML", qty: -75, avg: 60, last: 50, pnl: 750, overnight: 0 },
    { sym: "CRUDEOIL26MAYFUT", exchange: "MCX", product: "NRML", qty: 100, avg: 6000, last: 6090, pnl: 9000, m2m: 300, overnight: 100 }] };
  const s2 = suggestCapital({ settings: noStmt, ledger: L, trades, kiteLive, model: capitalModel(trades, noStmt), now: "2026-04-30" });
  assert.deepEqual([s2.fromStatement, s2.cash, s2.unsettled], [false, 100000, 1000], "the sync's cash (one pool: commodity's not added again), its day's trades not in it");
  assert.equal(s2.open, 75 * 100 - 75 * 60 - (9000 - 300), "a bought option's premium back, a sold one's taken out, a future's settled move taken out");
  assert.equal(overKite({ capitalNow: s2.A, suggestion: s2 }), 0);
  assert.ok(overKite({ capitalNow: s2.A + 100000, suggestion: s2 }) > 0, "more than Kite holds: asked");
});

test("set from the 1st: money moved on the 1st comes on top, never swallowed", () => {
  // November closes at ₹1,00,000 in Kite; ₹50,000 typed as a deposit on 1 Dec
  let s = { totalCapital: 100000, kiteCash: { "2026-11": { KITE: 100000 } }, kiteStatementThrough: "2026-11-30", ledger: { d: { type: "deposit", date: "2026-12-01", amount: 50000, account: "Kite" } } };
  const sug = suggestCapital({ settings: s, ledger: ledgerOf(s), trades: [], model: capitalModel([], s), month: "2026-11", setDate: "2026-12-01", now: "2026-12-01" });
  assert.deepEqual([sug.Z, sug.W, sug.D, sug.unexplained], [100000, 100000, 0, 0], "the 1st's start against the 1st's start");
  s = setCapital(s, { date: "2026-12-01", amount: sug.Z });
  assert.equal(capitalModel([], s).on("2026-12-02"), 150000, "after Use: the deposit is still there");
});

// Console's real layout (Nov 2026): one ledger for equity and commodity (cost centres NSE-EQ, NSE-F&O, MCX-F&O), margin
// blocked and given back every day, and the MTF loan in a ledger of its own. Made-up amounts.
const REAL = CSV([
  "Opening Balance,,,,,,1000.000000",
  "Funds auto-settled to the primary bank account  with reference number 7d0858aa,2026-04-17,NSE-EQ - Z,Bank Payments,1000.000000,0.000000,0.000000",
  "Funds added using payment gateway from AAR000 with reference number 123456,2026-05-04,NSE-EQ - Z,Bank Receipts,0.000000,200000.000000,200000.000000",
  "Being payment gateway charges debited for AAR000,2026-05-04,NSE-EQ - Z,Journal Entry,11.800000,0.000000,199988.200000",
  "Span margin blocked for NSE F&O,2026-05-05,NSE-F&O - Z,Delivery Voucher,30000.000000,0.000000,169988.200000",
  "Exposure margin blocked for NSE F&O,2026-05-05,NSE-F&O - Z,Delivery Voucher,10000.000000,0.000000,159988.200000",
  "Net obligation for Equity F&O,2026-05-06,NSE-F&O - Z,Book Voucher,0.000000,5000.000000,164988.200000",
  "Span margin reversed for NSE F&O,2026-05-06,NSE-F&O - Z,Delivery Voucher,0.000000,30000.000000,194988.200000",
  "Exposure margin reversed for NSE F&O,2026-05-06,NSE-F&O - Z,Delivery Voucher,0.000000,10000.000000,204988.200000",
  "Net obligation for MCX Commodity F&O,2026-05-07,MCX-F&O - Z,Book Voucher,2000.000000,0.000000,202988.200000",
  "Initial margin charged for MTF,2026-05-28,NSE-EQ - Z,Book Voucher,40000.000000,0.000000,162988.200000",
  "Interest for MTF funded value on 2026-05-29,2026-05-29,NSE-EQ - Z,Journal Entry,48.000000,0.000000,162940.200000",
  "MTF pledge charges for VGUARD,2026-05-29,NSE-EQ - Z,Journal Entry,15.000000,0.000000,162925.200000",
  "AMC for Demat Account for 01-04-2026 to 30-06-2026,2026-05-29,NSE-EQ - Z,Journal Entry,88.500000,0.000000,162836.700000",
  "Span margin blocked for MCX F&O,2026-05-29,MCX-F&O - Z,Delivery Voucher,25000.000000,0.000000,137836.700000",
  "Payout of 10000/- to HDFC BANK LTD A/C number as per withdrawal request made on 2026-05-29 with reference number 9e1,2026-05-30,NSE-EQ - Z,Bank Payments,10000.000000,0.000000,127836.700000",
  "Closing Balance,,,,,,127836.700000",
]);
const MTF = CSV([
  "Opening Balance,,,,,,0.000000",
  "Initial margin received for MTF,2026-05-28,MTF-EQ - Z,Book Voucher,0.000000,40000.000000,40000.000000",
  "Gross obligation for MTF,2026-05-28,MTF-EQ - Z,Book Voucher,120000.000000,0.000000,-80000.000000",
  "Closing Balance,,,,,,-80000.000000",
]);

test("Console's real layout: one ledger for both, blocks never flows, the MTF loan ledger left out", () => {
  const k = parseStatement(REAL), m = parseStatement(MTF);
  assert.deepEqual([k.ledger, m.ledger], ["KITE", "MTF"]);
  const sorted = k.lines.map(l => sortLine(l).as);
  assert.equal(sorted.filter(x => x === null).length, 0, "every line sorted");
  assert.equal(sorted.filter(x => x === "block").length, 5);
  const p = planStatement({ ledger: [], trades: [], files: [k, m] });
  assert.equal(p.mtfLines, 2, "the MTF ledger: an investment's loan books, not imported");
  const types = p.add.reduce((o, [, e]) => ({ ...o, [e.type]: (o[e.type] || 0) + 1 }), {});
  assert.deepEqual(types, { withdrawal: 2, deposit: 1, charge: 4, investment: 1 });
  assert.equal(p.add.find(([, e]) => /gateway charges/.test(e.note))[1].book, "trading", "payment gateway charges: an account fee");
  assert.equal(p.add.find(([, e]) => /AMC/.test(e.note))[1].kind, "amc");
  // May's cash: the closing balance plus the MCX margin still blocked at the month's end
  assert.equal(p.cash["2026-05"].KITE.balance, 127836.7 + 25000);
  assert.equal(p.cash["2026-04"].KITE.balance, 0);
  // the MTF buy took trading money: the difference says so
  const s = applyStatement({ totalCapital: 1000 }, p);
  assert.equal(notSorted(ledgerOf(s)).length, 0, "all trading by default; nothing to sort");
  const sug = suggestCapital({ settings: s, ledger: ledgerOf(s), trades: [], kiteLive: null, model: capitalModel([], s), month: "2026-05", setDate: "2026-06-01", now: "2026-06-01" });
  assert.equal(sug.cash, 152836.7);
  assert.equal(sug.unsettled, 0);
  assert.equal(sug.B, 0);
  // the MTF margin and its interest and pledge left trading capital as they were paid
  assert.equal(sug.W, Math.round(1000 - 1000 + 200000 - 10000 - 11.8 - 88.5 - 40000 - 48 - 15), "NSF²: start, money in and out, account charges, money into investments");
  // Kite's cash, less nothing set aside for investing, against NSF²: the gap is the MTF buy and its costs, nothing else
  assert.equal(sug.Z, Math.round(152836.7));
  // all that's left: its F&O and MCX settlements (+₹5,000 − ₹2,000) have no trades in this journal; said, never swallowed
  assert.equal(sug.D, -3000);
  assert.equal(sug.unexplained, -3000);
});

test("capital set from the 1st with a sync from later: what happened since comes back out", () => {
  const T = { id: "t", platform: "Kite", source: "manual", market: "MCX", stockName: "CRUDEOIL26JUNFUT", direction: "Long", status: "Closed", entry: "100", exitPrice: "110", qty: "100", multiplier: 1, date: "2026-06-02", exitDate: "2026-06-02", segment: "COM", exactCharges: { total: 0 } };
  const s = { totalCapital: 50000, ledger: { d: { type: "deposit", date: "2026-06-03", amount: 7000, account: "Kite" } } };
  const kiteLive = { syncedAt: Date.parse("2026-06-03T10:00:00Z"), margins: { cash: 58000 }, positions: [] };
  const sug = suggestCapital({ settings: s, ledger: ledgerOf(s), trades: [T], kiteLive, model: capitalModel([T], s), setDate: "2026-06-01", now: "2026-06-03" });
  // cash ₹58,000 has the 2 Jun trade (+₹1,000, settled) and the 3 Jun deposit (₹7,000) in it: from the 1st, ₹50,000
  assert.equal(sug.after, 1000 + 7000);
  assert.equal(sug.Z, 50000);
  assert.equal(sug.W, 50000); assert.equal(sug.D, 0);
});

test("a statement line your own entry claims is that entry, whichever device imported it; typed later, it's matched", async () => {
  const { statementTwin } = await import("../../src/lib/kiteBook.js");
  // device B imported the line before it had the hand entry; device A matched it: after the merge, both are there
  const raw = { ks_L1: { type: "deposit", date: "2026-04-03", amount: 50000, account: "Kite", src: "statement", stmt: "L1", book: "trading" },
    h1: { type: "deposit", date: "2026-04-02", amount: 50000, account: "Kite", stmt: "L1" } };
  assert.equal(ledgerOf({ ledger: raw }).filter(e => e.type === "deposit").length, 1);
  assert.equal(capitalModel([], { totalCapital: 0, ledger: raw }).now(), 50000, "counted once");
  // a hand entry typed after the upload finds its line
  const L = ledgerOf({ ledger: { ks_L2: { type: "deposit", date: "2026-05-04", amount: 30000, account: "Kite", src: "statement", stmt: "L2" } } });
  assert.equal(statementTwin(L, { type: "deposit", date: "2026-05-05", amount: 30000, account: "Kite" }), "L2");
  assert.equal(statementTwin(L, { type: "withdrawal", date: "2026-05-05", amount: 30000, account: "Kite" }), null);
  // money in sorted as a charge is a refund of one; money out is never a deposit
  let s = { ledger: { u: { type: "unsorted", dir: "in", date: "2026-05-06", amount: 100, account: "Kite", src: "statement", stmt: "L3" }, v: { type: "unsorted", dir: "out", date: "2026-05-06", amount: 7, account: "Kite", src: "statement", stmt: "L4" } } };
  s = sortEntry(s, "u", "charge-trading");
  assert.equal(kiteBookOf(ledgerOf(s)).charges, -100, "a charge given back lowers the period's charges");
  assert.equal(sortEntry(s, "v", "deposit"), s, "money out can't be made a deposit");
});

test("blocks in a file that starts mid-way: a reversal of a block from before it isn't a debt", () => {
  const F = (rows) => parseStatement(CSV(rows));
  const full = F(["Span margin blocked for NSE F&O,2026-10-30,NSE-F&O - Z,Delivery Voucher,500,0,9500", "Span margin reversed for NSE F&O,2026-11-02,NSE-F&O - Z,Delivery Voucher,0,500,10000",
    "Span margin blocked for NSE F&O,2026-11-30,NSE-F&O - Z,Delivery Voucher,700,0,9300"]);
  const nov = F(["Span margin reversed for NSE F&O,2026-11-02,NSE-F&O - Z,Delivery Voucher,0,500,10000", "Span margin blocked for NSE F&O,2026-11-30,NSE-F&O - Z,Delivery Voucher,700,0,9300"]);
  const a = planStatement({ files: [full] }).cash["2026-11"].KITE.balance, b = planStatement({ files: [nov] }).cash["2026-11"].KITE.balance;
  assert.equal(a, 10000); assert.equal(b, 10000, "a November-only file gives November the same cash");
  assert.deepEqual(full.lines.slice(1).map(l => l.id), nov.lines.map(l => l.id), "and its lines the same ids");
});

test("what Kite held when the statement starts: offered once as the capital from that month's 1st", async () => {
  const { openingOffer } = await import("../../src/lib/kiteBook.js");
  const file = parseStatement(REAL); // opens at ₹1,000; first line 17 Apr
  const s = applyStatement({ totalCapital: 500000 }, planStatement({ files: [file] }));
  assert.deepEqual(s.kiteOpening, { balance: 1000, first: "2026-04-17" });
  assert.deepEqual(openingOffer(s, ledgerOf(s)), { date: "2026-04-01", amount: 1000, first: "2026-04-17" });
  // Yes: capital from 1 Apr is ₹1,000; earlier history keeps the old capital
  const y = setCapital(s, { date: "2026-04-01", amount: 1000 });
  assert.equal(capitalModel([], y).on("2026-03-31"), 500000, "before it: as it was");
  assert.equal(capitalModel([], y).on("2026-04-01"), 1000, "from 1 Apr: what Kite held");
  assert.equal(openingOffer(y, ledgerOf(y)), null, "asked once");
  assert.equal(openingOffer({ ...s, kiteOpening: { ...s.kiteOpening, declined: true } }, ledgerOf(s)), null, "No: never again");
  // a later statement doesn't replace an earlier opening; an earlier one does
  const later = parseStatement(CSV(["Opening Balance,,,,,,99.000000", "Funds added using UPI,2026-11-03,NSE-EQ - Z,Bank Receipts,0,10,109"]));
  assert.deepEqual(applyStatement(s, planStatement({ files: [later] })).kiteOpening.first, "2026-04-17");
  assert.equal(applyStatement({}, planStatement({ files: [later] })).kiteOpening.first, "2026-11-03");
});

test("the opening offer: from the first line's day if Kite moved before it that month; never ₹0; margin held at the start counts", async () => {
  const { openingOffer } = await import("../../src/lib/kiteBook.js");
  const s = applyStatement({ totalCapital: 500000 }, planStatement({ files: [parseStatement(REAL)] })); // first line 17 Apr
  // an MCX trade closed 7 Apr: the statement may start after it, so its P&L may be in the opening already
  const t = { id: "t1", platform: "Kite", stockName: "SILVERM", exchange: "MCX", status: "Closed", direction: "Long", date: "2026-04-07", exitDate: "2026-04-07", entryPrice: 1, exitPrice: 2, quantity: 1 };
  assert.equal(openingOffer(s, ledgerOf(s), [t]).date, "2026-04-17");
  // your own Kite deposit on 9 Apr, the same
  const h = { ...s, ledger: { ...s.ledger, l_h: { type: "deposit", account: "Kite", date: "2026-04-09", amount: 5000 } } };
  assert.equal(openingOffer(h, ledgerOf(h)).date, "2026-04-17");
  assert.equal(openingOffer(s, ledgerOf(s), []).date, "2026-04-01", "nothing before it: the 1st");
  // ₹0 or less: nothing to offer
  assert.equal(openingOffer({ ...s, kiteOpening: { ...s.kiteOpening, balance: -2500 } }, ledgerOf(s)), null);
  // No to one statement's opening; an earlier statement's arrives later: asked again
  const no = { ...s, kiteOpening: { ...s.kiteOpening, declined: "2026-04-17" } };
  assert.equal(openingOffer(no, ledgerOf(no)), null);
  assert.ok(openingOffer({ ...no, kiteOpening: { ...no.kiteOpening, first: "2026-04-02" } }, ledgerOf(no)));
  // margin blocked before the file starts and given back in it: the opening balance was short of it
  const mid = parseStatement(CSV(["Opening Balance,,,,,,9500", "Span margin reversed for NSE F&O,2026-11-02,NSE-F&O - Z,Delivery Voucher,0,500,10000"]));
  assert.equal(planStatement({ files: [mid] }).opening.balance, 10000);
});

test("same day: what investments took before an investing withdrawal, whatever the sizes; old statement money is trading", async () => {
  const { investmentFlows, isTradingFlow } = await import("../../src/lib/kiteBook.js");
  const E = (id, o) => [id, { account: "Kite", src: "statement", stmt: id, ...o }];
  for (const w of [1200000, 300000]) {
    const L = ledgerOf({ ledger: Object.fromEntries([
      E("d", { type: "deposit", book: "investing", date: "2026-10-01", amount: 800000 }),
      E("m", { type: "investment", dir: "out", date: "2026-10-05", amount: 800000 }),
      E("w", { type: "withdrawal", book: "investing", date: "2026-10-05", amount: w }),
    ]) });
    assert.equal(investmentFlows(L).funded("2026-10-05"), 0, `the buy took the investing money first (withdrawal ${w})`);
  }
  // imported before statement money carried a book: trading, and nothing waits for it
  const old = { type: "deposit", src: "statement", stmt: "x", account: "Kite", date: "2026-06-01", amount: 1 };
  assert.equal(isTradingFlow(old), true);
  assert.equal(notSorted([old]).length, 0);
});

test("the capital step: NSF²'s figure leads at a close once a set came before; Kite's the first time and for Recalculate", () => {
  const live = { margins: { cash: 1100000 }, syncedAt: Date.parse("2026-11-28T10:00:00Z") };
  const base = { totalCapital: 1000000, ledger: {} };
  const sug = (s, o) => suggestCapital({ settings: s, ledger: ledgerOf(s), trades: [], kiteLive: live, model: capitalModel([], s).account("Kite"), now: "2026-12-02", ...o });
  const first = sug(base, { month: "2026-11", setDate: "2026-12-01" });
  assert.equal(first.wLeads, false, "never checked against Kite: Kite's leads");
  const set = setCapital(base, { date: "2026-11-01", amount: 1050000 });
  const close = sug(set, { month: "2026-11", setDate: "2026-12-01" });
  assert.equal(close.wLeads, true); assert.equal(close.W, 1050000); assert.deepEqual(close.lastSet, { date: "2026-11-01", amount: 1050000 });
  assert.equal(sug(set, { month: null, setDate: "2026-12-02" }).wLeads, false, "Recalculate: Kite's leads");
  // a capital set on the day itself: that's what NSF² has from it, not the figure before it
  const today = setCapital(set, { date: "2026-12-02", amount: 1100000 });
  assert.equal(sug(today, { month: null, setDate: "2026-12-02" }).W, 1100000);
  // nothing to keep at ₹0 or less
  const neg = setCapital(base, { date: "2026-11-01", amount: 1 });
  const n = sug({ ...neg, ledger: { ...neg.ledger, w: { type: "withdrawal", account: "Kite", date: "2026-11-10", amount: 5000 } } }, { month: "2026-11", setDate: "2026-12-01" });
  assert.ok(n.W <= 0 && n.wLeads === false);
});

test("Recalculate from the sync: MTF holdings' mark-to-market that Kite holds back goes back in, never as unexplained", () => {
  // Made-up: Kite's cash is short of a ₹10,000 paper loss on an MTF holding; a gain on another isn't added; a delivery
  // holding's loss isn't Kite's to hold back
  const holdings = [
    { sym: "AAA", qty: 100, avg: 1000, close: 900, last: 905, mtf: 100, mtfAvg: 1000, mtfMargin: 30000 },
    { sym: "BBB", qty: 10, avg: 100, close: 150, last: 150, mtf: 10, mtfAvg: 100, mtfMargin: 300 },
    { sym: "CCC", qty: 50, avg: 500, close: 400, last: 400 },
  ];
  const base = { totalCapital: 1000000, ledger: {} };
  const s = setCapital(base, { date: "2026-11-01", amount: 1000000 });
  const live = { margins: { cash: 990000 }, holdings, syncedAt: Date.parse("2026-12-02T06:00:00Z") };
  const sug = suggestCapital({ settings: s, ledger: ledgerOf(s), trades: [], kiteLive: live, model: capitalModel([], s).account("Kite"), month: null, setDate: "2026-12-02", now: "2026-12-02" });
  assert.equal(sug.mtfBlock, 10000);
  assert.equal(sug.Z, 1000000, "Kite's figure with the block put back");
  assert.equal(sug.unexplained, 0);
  // the statement's month-end cash already has its blocked margin put back: nothing added twice
  const st = { ...s, kiteCash: { "2026-11": { EQ: 1000000 } }, kiteStatementThrough: "2026-11-30" };
  const close = suggestCapital({ settings: st, ledger: ledgerOf(st), trades: [], kiteLive: live, model: capitalModel([], st).account("Kite"), month: "2026-11", setDate: "2026-12-01", now: "2026-12-02" });
  assert.equal(close.fromStatement, true); assert.equal(close.mtfBlock, 0);
  assert.equal(close.Z, 1000000, "the statement's cash as it is: its blocked margin is already back in it");
  // a month set but its statement not in yet: the sync's cash, with the block put back
  const part = { ...s, kiteCash: { "2026-11": { EQ: 1000000 } }, kiteStatementThrough: "2026-11-20" };
  const p2 = suggestCapital({ settings: part, ledger: ledgerOf(part), trades: [], kiteLive: live, model: capitalModel([], part).account("Kite"), month: "2026-11", setDate: "2026-12-01", now: "2026-12-02" });
  assert.equal(p2.fromStatement, false); assert.equal(p2.mtfBlock, 10000); assert.equal(p2.unexplained, 0);
});

test("MTF held back: each day's buy apart, today's buy not yet, no close or MTF average left out and said", () => {
  const f = (id, date, side, qty, price) => ({ key: id, source: "kite", product: "MTF", sym: "AAA", side, qty, price, date, time: "10:00" });
  // Made-up: 100 @ ₹1,000 and 100 @ ₹800 on two days; Kite shows 200 @ ₹900; close ₹900. Zerodha holds back 100 × ₹100
  const two = { holdings: [{ sym: "AAA", mtf: 200, mtfAvg: 900, close: 900, last: 900 }] };
  const fills = [f("a", "2026-11-03", "buy", 100, 1000), f("b", "2026-11-25", "buy", 100, 800)];
  assert.deepEqual(mtfHeldBack(two, fills, "2026-12-02"), { amount: 10000, approx: [], skipped: [] });
  // fills that add up but aren't what's held (a day not synced sold them and bought again lower): Kite's average, said
  assert.deepEqual(mtfHeldBack({ holdings: [{ sym: "AAA", mtf: 100, mtfAvg: 800, close: 900 }] }, [f("x", "2026-11-03", "buy", 100, 1000)], "2026-12-02"), { amount: 0, approx: ["AAA"], skipped: [] });
  // a buy that was never synced: Kite's average, and said
  assert.deepEqual(mtfHeldBack(two, [f("a", "2026-11-03", "buy", 100, 1000)], "2026-12-02"), { amount: 0, approx: ["AAA"], skipped: [] });
  // sold today: the cash still holds back last night's whole holding, whether Kite shows it sold yet or not
  const today = [f("a", "2026-11-03", "buy", 100, 1000), f("s", "2026-12-02", "sell", 50, 950)];
  assert.equal(mtfHeldBack({ holdings: [{ sym: "AAA", mtf: 50, mtfAvg: 1000, close: 900 }] }, today, "2026-12-02").amount, 10000);
  assert.equal(mtfHeldBack({ holdings: [{ sym: "AAA", mtf: 100, mtfAvg: 1000, close: 900 }] }, today, "2026-12-02").amount, 10000);
  // without the fills: Kite's one average (short, said)
  assert.deepEqual(mtfHeldBack(two, [], "2026-12-02"), { amount: 0, approx: ["AAA"], skipped: [] });
  // a sell takes the earliest buy first
  const sold = [...fills, f("c", "2026-11-28", "sell", 50, 950)];
  assert.equal(mtfHeldBack({ holdings: [{ sym: "AAA", mtf: 150, mtfAvg: 866.67, close: 900 }] }, sold, "2026-12-02").amount, 5000);
  // bought on the cash's own day: nothing held back for it yet
  assert.deepEqual(mtfHeldBack({ holdings: [{ sym: "AAA", mtf: 100, mtfAvg: 1000, close: 900 }] }, [f("t", "2026-12-02", "buy", 100, 1000)], "2026-12-02"), { amount: 0, approx: ["AAA"], skipped: [] });
  // quantity read without today's buy, average with it: two different Kites, never matched (a day not synced changed it)
  const mixed = [f("a", "2026-11-03", "buy", 100, 1000), f("t", "2026-12-02", "buy", 100, 800)];
  assert.deepEqual(mtfHeldBack({ holdings: [{ sym: "AAA", mtf: 100, mtfAvg: 900, close: 850 }] }, mixed, "2026-12-02"), { amount: 5000, approx: ["AAA"], skipped: [] });
  // no close yet, or no MTF average: left out, never the live price or the delivery average
  assert.deepEqual(mtfHeldBack({ holdings: [{ sym: "AAA", mtf: 100, mtfAvg: 1000, close: 0, last: 950 }] }, [], "2026-12-02"), { amount: 0, approx: [], skipped: [{ sym: "AAA", why: "close" }] });
  assert.deepEqual(mtfHeldBack({ holdings: [{ sym: "AAA", mtf: 100, avg: 600, close: 900 }] }, [], "2026-12-02"), { amount: 0, approx: [], skipped: [{ sym: "AAA", why: "avg" }] });
});
