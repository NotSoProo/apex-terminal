// Your own book on Kite (#77): deposits, withdrawals, account charges and your trading capital, from Console's funds
// statement (the ledger) and what you type. Personal / Kite only: prop and Exness don't change.
//
// The statement is uploaded with the month close (MonthClose.jsx). Each of its lines is kept once, by an id made from
// what the line is, so an upload repeated or overlapping never doubles anything. A line becomes (settings.ledger):
//   deposit / withdrawal   money in or out of Kite: trading money, typed by hand or from the statement (you can mark one
//                          Investing). From the statement it's matched to a hand entry (same type and amount, within
//                          ±3 days) rather than doubled; two that could match are asked.
//   investment             cash into investments (a delivery or MTF buy settling, MTF margin) or back from them (a
//                          sale). Trading money moves with it (investmentFlows): what investments take leaves trading
//                          capital that day, what a sale brings back returns to it, never as P&L.
//   charge                 book "trading" (AMC, Kite Connect, account fees, delayed-payment interest: a trading cost,
//                          off the period's net and capital) or "investments" (DP, pledge, MTF interest: only on the
//                          Investments card, never trading capital). A DP charge on a stock a journal trade sold that day
//                          goes on that trade's charges (tradeId).
//   unsorted               a line not recognised (Zerodha renames things): one tap makes it one of the above, or ignored.
// Net settlements (the trades' own P&L, already counted) and the opening / closing balance lines aren't imported; the
// balance each month closed at is kept (settings.kiteCash) for setting the month's capital.
//
// Trading capital is a figure you set, checked against Kite once a month (type "capital-set": from its day, capital is
// that amount + later trading flows + P&L − trading charges). The jump it makes is a flow, never a return.
import { addDays, cmp, daysBetween, isTradingDay, shiftMonth, today } from "./dates.js";
import { closedDate, isClosed, netOf, platformOf } from "./trades.js";

const isDay = (d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
const num = (v) => { const n = parseFloat(String(v ?? "").replace(/[₹,\s]/g, "")); return Number.isFinite(n) ? n : 0; };
const r2 = (n) => Math.round(n * 100) / 100;

const lastTradingDay = (d) => { let x = d; for (let i = 0; i < 15 && !isTradingDay(x); i++) x = addDays(x, -1); return x; };
const prevTradingDay = (d) => lastTradingDay(addDays(d, -1));

// ── Reading the statement ──
// Console → Funds → Statement → Download (CSV): particulars, posting_date, cost_center, voucher_type, debit, credit,
// net_balance. Dates as 2026-04-01, 01-04-2026 or 01/04/2026.
const splitCsv = (line) => {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out.map(s => s.trim());
};
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export const dayOf = (s) => {
  const v = String(s || "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(v);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = /^(\d{1,2})[- ]([A-Za-z]{3})[A-Za-z]*[- ,]+(\d{4})/.exec(v);
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
};
const COLS = { particulars: /^particulars?$|^description$|^narration$/, date: /^(posting_?date|date|voucher_?date|transaction_?date)$/, cost: /^cost_?cent(er|re)$|^segment$/,
  voucher: /^voucher_?type$|^type$/, debit: /^debit$/, credit: /^credit$/, balance: /^(net_?balance|balance|closing_?balance)$/ };

/** One ledger file → { lines: [{ id, date, particulars, voucher, cost, debit, credit, balance, ledger }], missing, opening, closing } */
export const parseStatement = (text, { ledger = null } = {}) => {
  const rows = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).filter(l => l.trim());
  let head = -1, idx = {};
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const cells = splitCsv(rows[i]).map(c => c.toLowerCase().replace(/[^a-z_ ]/g, "").trim().replace(/ +/g, "_"));
    const found = {};
    for (const [k, re] of Object.entries(COLS)) { const j = cells.findIndex(c => re.test(c)); if (j >= 0) found[k] = j; }
    if (found.particulars != null && found.debit != null && found.credit != null) { head = i; idx = found; break; }
  }
  const missing = ["particulars", "debit", "credit"].filter(k => idx[k] == null);
  if (head < 0) return { lines: [], missing: missing.length ? missing : ["particulars"], opening: null, closing: null };
  const raw = [];
  for (const r of rows.slice(head + 1)) {
    const c = splitCsv(r);
    const particulars = String(c[idx.particulars] || "").replace(/\s+/g, " ").trim();
    if (!particulars) continue;
    raw.push({ particulars, date: dayOf(c[idx.date]), voucher: String(c[idx.voucher] ?? ""), cost: String(c[idx.cost] ?? ""),
      debit: r2(Math.abs(num(c[idx.debit]))), credit: r2(Math.abs(num(c[idx.credit]))), balance: idx.balance != null && String(c[idx.balance] ?? "").trim() !== "" ? r2(num(c[idx.balance])) : null });
  }
  // Which ledger: Console's statement is one ledger for equity and commodity together (cost centres NSE-EQ, NSE-F&O,
  // MCX-F&O…): "KITE", whatever months or segments a file happens to hold. The MTF ledger (cost centre MTF-EQ) is
  // Zerodha's loan account for MTF holdings: an investment's books, never trading cash ("MTF").
  const costs = raw.map(l => l.cost).filter(Boolean);
  const seg = ledger || (costs.length && costs.every(c => /^MTF/i.test(c)) ? "MTF" : "KITE");
  let opening = null, closing = null;
  const seen = new Map(), lines = [];
  for (const l of raw) {
    if (/^opening balance/i.test(l.particulars)) { opening = { date: l.date, balance: l.balance ?? l.credit - l.debit }; continue; }
    if (/^closing balance/i.test(l.particulars)) { closing = { date: l.date, balance: l.balance ?? l.credit - l.debit }; continue; }
    if (!l.date || (!l.debit && !l.credit)) continue;
    // what the line is, never which file it came in: a month's file and the year's give its lines the same ids
    const sig = `${seg === "MTF" ? "MTF|" : ""}${l.cost.toUpperCase()}|${l.date}|${l.particulars.toLowerCase()}|${l.debit}|${l.credit}`;
    const n = (seen.get(sig) || 0) + 1; seen.set(sig, n);
    lines.push({ ...l, ledger: seg, id: lineId(sig, n), seq: lines.length });
  }
  return { lines, missing: [], opening, closing, ledger: seg };
};
// A short, stable id for a line: the same line (and the nth of identical ones) gets the same id in every upload
const lineId = (sig, n) => {
  let h1 = 0x811c9dc5, h2 = 0;
  for (let i = 0; i < sig.length; i++) { const c = sig.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = (h2 * 31 + c) | 0; }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + (n > 1 ? `_${n}` : "");
};

// ── Sorting a line ──
// { as: "deposit" | "withdrawal" | "charge" | "settlement" | null (not sorted), book?, kind?, sym? }
const CHARGE_KINDS = { amc: "AMC", connect: "Kite Connect", fees: "Account fees", dpc: "Delayed-payment interest", dp: "DP charges", pledge: "Pledge / unpledge", mtf: "MTF interest", other: "Other" };
export const CHARGE_KIND_LABEL = CHARGE_KINDS;
export const INVESTMENT_KINDS = new Set(["dp", "pledge", "mtf"]);
export const sortLine = (l) => {
  const p = l.particulars, out = l.debit > 0 && !l.credit, inn = l.credit > 0 && !l.debit;
  // Margin set aside for open positions overnight, and given back the next day: still your money, never a flow
  if (/margin (blocked|reversed)|(mtm|m2m) obligation (blocked|reversed)|margin (block|release)/i.test(p)) return { as: "block" };
  // Cash into or out of investments: delivery buys and sells settling, the margin you put up for an MTF buy
  if (/net settlement for equity|initial margin (charged|paid) for mtf|mtf (initial )?margin charged/i.test(p)) return { as: "investment" };
  // Trades' own money: settlements and obligations (their P&L already counts), and the ledger moving money between
  // its own segments
  if (/quarterly settlement|running account settlement|monthly settlement|settlement of funds/i.test(p)) return out ? { as: "withdrawal" } : { as: null };
  if (/net (obligation|settlement)|obligation for|settlement for|being (net )?(obligation|settlement)|\bm2m\b|mark to market|segment transfer|inter[- ]?segment|transferr?(ed)? (from|to|between) (the )?(equity|commodity|segment)/i.test(p)) return { as: "settlement" };
  if (/interest.*(mtf|margin trad|funded value)|(mtf|funded value).*interest/i.test(p)) return out ? { as: "charge", book: "investments", kind: "mtf" } : { as: null };
  if (/\bdp charges?\b|depository|\bcdsl\b|\bnsdl\b/i.test(p)) {
    const m = /(?:sale|sell|sold|debit)\s+of\s+([A-Z0-9&-]+)/i.exec(p) || /for\s+([A-Z][A-Z0-9&-]{1,20})\b/.exec(p);
    return out ? { as: "charge", book: "investments", kind: "dp", ...(m ? { sym: m[1].toUpperCase() } : {}) } : { as: null };
  }
  if (/un-?pledge|pledge|margin pledge|repledge|invocation/i.test(p)) return out ? { as: "charge", book: "investments", kind: "pledge" } : { as: null };
  if (/delayed payment|\bdpc\b|interest on (debit|delayed|negative)|late payment/i.test(p)) return out ? { as: "charge", book: "trading", kind: "dpc" } : { as: null };
  if (/\bamc\b|account maintenance|annual maintenance/i.test(p)) return out ? { as: "charge", book: "trading", kind: "amc" } : { as: null };
  if (/kite ?connect|\bapi\b.*(charge|subscription|fee)|connect (charge|subscription|credits?)/i.test(p)) return out ? { as: "charge", book: "trading", kind: "connect" } : { as: null };
  if (/account (opening|closure|modification)|call ?(and|&) ?trade|physical contract note|courier|re-?kyc|account fee|payment gateway charges?/i.test(p)) return out ? { as: "charge", book: "trading", kind: "fees" } : { as: null };
  if (/funds? added|pay-?in|funds? (received|deposited)|added using|via (upi|netbanking|net banking|neft|imps|rtgs)|bank receipt/i.test(p) && inn) return { as: "deposit" };
  if (/pay-?out|funds? withdrawn|withdrawal|funds? transferred to (your )?bank|auto-?settled|settled to (the )?(primary )?bank|bank payment/i.test(p) && out) return { as: "withdrawal" };
  return { as: null };
};

// ── The ledger's new kinds ──
export const isStatementEntry = (e) => e?.src === "statement";
/** A deposit or withdrawal that moves trading capital: typed by hand, or sorted as trading */
// Trading money unless you marked it investing: your own entries, and the statement's too (one imported before it
// carried a book has none: trading as well)
export const isTradingFlow = (e) => (e.type === "deposit" || e.type === "withdrawal") && e.book !== "investing";
/** Waiting for you: statement lines nobody sorted */
export const notSorted = (ledger) => ledger.filter(e => e.type === "unsorted");

/**
 * What a statement upload would do (nothing changes until applyStatement):
 * { add: [[id, entry]], match: [[ledgerId, lineId]], dp: [[tradeId, amount]], skipped, settlements, cash: { [ym]: { [ledger]: balance } }, first, last }
 * ledger: ledgerOf(settings) as it is now; trades: the journal's.
 */
export const planStatement = ({ ledger = [], trades = [], files = [] }) => {
  const known = new Set();
  for (const e of ledger) if (e.stmt) known.add(e.stmt);
  const hand = ledger.filter(e => (e.type === "deposit" || e.type === "withdrawal") && !isStatementEntry(e) && (!e.account || e.account === "Kite"));
  const taken = new Set(ledger.filter(e => e.stmt && !isStatementEntry(e)).map(e => e.id));
  const add = [], match = [], dp = [], cash = {};
  let skipped = 0, settlements = 0, blocks = 0, first = null, last = null;
  // Margin blocked and not yet given back, per kind (span, exposure, MTF MTM…), as the lines run: the balance is short
  // of it, the cash isn't. Each kind never below nothing, so a file starting on a "reversed" line doesn't carry a debt.
  const held = new Map();
  const blockKind = (l) => `${l.ledger}|${l.cost.toUpperCase()}|${l.particulars.toLowerCase().replace(/\b(blocked|reversed|block|release[d]?)\b/g, "").replace(/\s+/g, " ").trim()}`;
  const heldOf = (led) => [...held.entries()].filter(([k]) => k.startsWith(led + "|")).reduce((x, [, v]) => x + v, 0);
  const eqDay = new Map(); // the journal's Kite equity trades' net by the day they closed
  for (const t of trades) if (isClosed(t) && platformOf(t) === "Kite" && !/(FUT|CE|PE)$/i.test(t.stockName || "") && /^(NSE|BSE)?$/i.test(String(t.exchange || "")) && !/MCX|CDS|NFO|BFO/i.test(String(t.exchange || t.segment || ""))) eqDay.set(closedDate(t), (eqDay.get(closedDate(t)) || 0) + netOf(t));
  const sells = new Map(); // a journal Kite equity trade sold on a day: "SYM|day" → trade
  for (const t of trades) if (isClosed(t) && platformOf(t) === "Kite" && t.direction === "Long" && !/(FUT|CE|PE)$/i.test(t.stockName || "")) sells.set(`${String(t.stockName || "").toUpperCase()}|${closedDate(t)}`, t);
  // In date order, and within a day in the file's own order (its running balance is the last line's)
  const mtfLines = files.filter(f => f.ledger === "MTF").reduce((n, f) => n + f.lines.length, 0);
  // What Kite held when the earliest file starts (its opening balance), for the capital to start from
  const startFile = files.filter(f => f.ledger !== "MTF" && f.opening && f.lines.length).sort((a, b) => cmp(a.lines[0].date, b.lines[0].date))[0];
  const mainFiles = files.filter(f => f.ledger !== "MTF"), startFi = mainFiles.indexOf(startFile);
  let heldAtStart = 0; // margin given back in the first file with no block before it: held when it starts
  const lines = mainFiles.flatMap((f, fi) => f.lines.map(l => ({ ...l, fi }))).sort((a, b) => cmp(a.date, b.date) || a.fi - b.fi || (a.seq ?? 0) - (b.seq ?? 0));
  const uniq = new Map();
  for (const l of lines) if (!uniq.has(l.id)) uniq.set(l.id, l);
  for (const l of uniq.values()) {
    if (!first || l.date < first) first = l.date;
    if (!last || l.date > last) last = l.date;
    const s = sortLine(l);
    if (s.as === "block") {
      const next = (held.get(blockKind(l)) || 0) + l.debit - l.credit;
      if (next < 0 && l.fi === startFi) heldAtStart -= next;
      held.set(blockKind(l), Math.max(0, next));
    }
    if (l.balance != null) { const ym = l.date.slice(0, 7); cash[ym] = { ...(cash[ym] || {}), [l.ledger]: { balance: r2(l.balance + heldOf(l.ledger)), date: l.date } }; }
    if (s.as === "block") { blocks++; continue; }
    if (known.has(l.id)) { skipped++; continue; }
    const amount = r2(l.debit || l.credit), base = { date: l.date, amount, account: "Kite", src: "statement", stmt: l.id, note: l.particulars };
    if (s.as === "settlement") { settlements++; continue; }
    if (s.as === "investment") {
      // An equity settlement carries the journal's intraday equity trades of its trade day too (they settle T+1): only
      // the rest is investment money
      let v = l.credit - l.debit;
      if (/settlement for equity/i.test(l.particulars)) v -= eqDay.get(prevTradingDay(l.date)) || 0;
      if (Math.abs(v) >= 0.01) add.push([`ks_${l.id}`, { ...base, amount: r2(Math.abs(v)), type: "investment", dir: v > 0 ? "in" : "out" }]);
      continue;
    }
    if (s.as === "deposit" || s.as === "withdrawal") {
      const cands = hand.filter(e => e.type === s.as && !taken.has(e.id) && Math.abs(e.amount - amount) < 0.5 && Math.abs(daysBetween(e.date, l.date)) <= 3);
      if (cands.length === 1) { taken.add(cands[0].id); match.push([cands[0].id, l.id]); continue; }
      // Trading unless you say otherwise (Accounts & capital: Investing); two of your own entries that could be it: asked
      add.push([`ks_${l.id}`, cands.length > 1 ? { ...base, type: "unsorted", dir: s.as === "deposit" ? "in" : "out", cands: cands.map(e => e.id) } : { ...base, type: s.as, book: "trading" }]);
      continue;
    }
    if (s.as === "charge") {
      const t = s.kind === "dp" && s.sym ? sells.get(`${s.sym}|${l.date}`) : null;
      if (t) dp.push([t.id, amount]);
      add.push([`ks_${l.id}`, { ...base, type: "charge", book: t ? "trading" : s.book, kind: s.kind, ...(s.sym ? { sym: s.sym } : {}), ...(t ? { tradeId: t.id } : {}) }]);
      continue;
    }
    add.push([`ks_${l.id}`, { ...base, type: "unsorted", dir: l.credit > 0 ? "in" : "out" }]);
  }
  // Closing balances: the last line of each month a ledger had, carried into months it was quiet in, through the last
  for (const led of new Set(lines.map(l => l.ledger))) {
    const months = Object.keys(cash).filter(ym => cash[ym][led]).sort();
    if (!months.length) continue;
    for (let ym = months[0], prev = null; ym <= last.slice(0, 7); ym = shiftMonth(ym, 1)) {
      if (cash[ym]?.[led]) prev = cash[ym][led]; else if (prev) cash[ym] = { ...(cash[ym] || {}), [led]: prev };
    }
  }
  const opening = startFile ? { balance: r2((+startFile.opening.balance || 0) + heldAtStart), first: [...startFile.lines].map(l => l.date).sort()[0] } : null;
  return { add, match, dp, skipped, settlements, blocks, mtfLines, cash, first, last, opening, lines: uniq.size };
};

/** settings with a planned statement applied (and the trades a DP charge belongs to, via setTradeDp) */
export const applyStatement = (settings, plan) => {
  const ledger = { ...(settings.ledger || {}) };
  for (const [id, e] of plan.add) if (!ledger[id]) ledger[id] = e;
  for (const [hid, lid] of plan.match) if (ledger[hid]) ledger[hid] = { ...ledger[hid], stmt: lid };
  const kiteCash = { ...(settings.kiteCash || {}) };
  for (const [ym, byLedger] of Object.entries(plan.cash)) kiteCash[ym] = { ...(kiteCash[ym] || {}), ...Object.fromEntries(Object.entries(byLedger).map(([k, v]) => [k, v.balance])) };
  const thru = [settings.kiteStatementThrough, plan.last].filter(isDay).sort().pop();
  // The earliest opening balance seen: an earlier statement replaces a later one (and asks again)
  const was = settings.kiteOpening;
  const kiteOpening = plan.opening && isDay(plan.opening.first) && (!was?.first || plan.opening.first < was.first) ? { balance: plan.opening.balance, first: plan.opening.first } : was;
  return { ...settings, ledger, kiteCash, ...(thru ? { kiteStatementThrough: thru } : {}), ...(kiteOpening ? { kiteOpening } : {}) };
};

/** settings with a "Not sorted" line decided. choice: "trading" | "investing" (money in / out), "charge-trading",
 *  "charge-investments", "deposit", "withdrawal", "ignore", or a hand entry's id it's the same as */
export const sortEntry = (settings, id, choice) => {
  const e = settings.ledger?.[id];
  if (!e) return settings;
  const ledger = { ...settings.ledger };
  if (choice === "trading" || choice === "investing") {
    const type = e.type === "unsorted" ? (e.dir === "in" ? "deposit" : "withdrawal") : e.type;
    ledger[id] = { ...strip(e), type, book: choice };
  } else if (choice === "deposit" || choice === "withdrawal") {
    if (e.dir && (choice === "deposit") !== (e.dir === "in")) return settings; // money out is never a deposit, nor in a withdrawal
    ledger[id] = { ...strip(e), type: choice, dir: e.dir };
  }
  else if (choice === "charge-trading" || choice === "charge-investments") ledger[id] = { ...strip(e), type: "charge", book: choice.slice(7), kind: e.kind || "other", ...(e.dir === "in" ? { refund: true } : {}) };
  else if (choice === "ignore") ledger[id] = { ...strip(e), type: "ignored" };
  else if (ledger[choice]) { ledger[choice] = { ...ledger[choice], stmt: e.stmt }; delete ledger[id]; } // it was this hand entry
  return { ...settings, ledger };
};
const strip = (e) => { const { cands, dir, ...rest } = e; return rest; }; // eslint-disable-line no-unused-vars
/** A charge as a cost: a refund of one (a credit you sorted as a charge) counts against it */
export const chargeAmt = (e) => e.refund ? -e.amount : e.amount;

/** A hand entry being added: the statement line it's the same money as (same type and amount, within ±3 days, not
 *  claimed yet), when there's exactly one, so the new entry claims it */
export const statementTwin = (ledger, entry) => {
  if (!(entry.type === "deposit" || entry.type === "withdrawal") || (entry.account && entry.account !== "Kite")) return null;
  const c = ledger.filter(e => isStatementEntry(e) && (e.type === entry.type || (e.type === "unsorted" && e.dir === (entry.type === "deposit" ? "in" : "out")))
    && Math.abs(e.amount - +entry.amount) < 0.5 && Math.abs(daysBetween(e.date, entry.date)) <= 3);
  return c.length === 1 ? c[0].stmt : null;
};

// ── Trading money into and out of investments (#77) ──
/**
 * Kite's cash pays for investments, and a sale pays back into it. Day by day (what came in first, then what went out):
 *  - Money for investments (a buy, MTF margin, and their DP, pledge and interest) comes from investing money in Kite
 *    first (deposits you marked Investing), then from trading money: that part leaves trading capital that day.
 *  - Money back from them (a sale) returns to trading, up to what trading money put in and hasn't had back; the rest
 *    is investing money in Kite. An investment's loss is what trading never gets back: never trading P&L.
 * → { flows: [{ date, v, kind: "to" | "from" }] (trading capital's side), pool(d): investing money in Kite's cash at the
 *   end of day d, funded(d): trading money still in investments }
 */
export const investmentFlows = (ledger) => {
  const kite = ledger.filter(e => (e.account || "Kite") === "Kite");
  const ev = [];
  for (const e of kite) {
    if ((e.type === "deposit" || e.type === "withdrawal") && e.book === "investing") ev.push({ date: e.date, v: e.type === "deposit" ? e.amount : -e.amount, pool: true });
    else if (e.type === "investment") ev.push({ date: e.date, v: e.dir === "in" ? e.amount : -e.amount });
    else if (e.type === "charge" && e.book === "investments") ev.push({ date: e.date, v: -chargeAmt(e) });
  }
  const rank = (x) => x.v > 0 ? 0 : x.pool ? 2 : 1; // a day's money in, then what investments took, then investing withdrawals
  ev.sort((a, b) => cmp(a.date, b.date) || rank(a) - rank(b));
  let pool = 0, funded = 0;
  const flows = [], marks = [];
  for (const x of ev) {
    if (x.pool && x.v > 0) pool += x.v;
    else if (x.v < 0) {
      // out: investing money first, the rest from trading (an investing withdrawal beyond it, the same)
      const fromPool = Math.min(pool, -x.v), rest = -x.v - fromPool;
      pool -= fromPool;
      if (rest > 0.005) { if (!x.pool) funded += rest; flows.push({ date: x.date, v: -rest, kind: x.pool ? "out" : "to" }); }
    } else {
      // back from investments: to trading up to what it put in, the rest stays investing money
      const back = Math.min(funded, x.v);
      funded -= back; pool += x.v - back;
      if (back > 0.005) flows.push({ date: x.date, v: back, kind: "from" });
    }
    marks.push({ date: x.date, pool, funded });
  }
  const at = (d, k) => { let v = 0; for (const m of marks) { if (m.date > d) break; v = m[k]; } return v; };
  return { flows, pool: (d) => at(d, "pool"), funded: (d) => at(d, "funded") };
};

// ── Charges and flows for a period ──
/** Account charges (trading book, not on a trade) and money in and out, for Kite, inside [from, to] */
export const kiteBookOf = (ledger, from = "0000", to = "9999") => {
  const kite = ledger.filter(e => (e.account || "Kite") === "Kite" && e.date >= from && e.date <= to);
  const charges = kite.filter(e => e.type === "charge" && e.book === "trading" && !e.tradeId);
  const byKind = {};
  for (const c of charges) byKind[c.kind || "other"] = (byKind[c.kind || "other"] || 0) + chargeAmt(c);
  const flows = kite.filter(isTradingFlow);
  return {
    charges: charges.reduce((s, c) => s + chargeAmt(c), 0), chargeList: charges, byKind,
    deposits: flows.filter(e => e.type === "deposit").reduce((s, e) => s + e.amount, 0),
    withdrawals: flows.filter(e => e.type === "withdrawal").reduce((s, e) => s + e.amount, 0),
    flows, investing: kite.filter(e => (e.type === "deposit" || e.type === "withdrawal") && e.book === "investing"),
    // trading money into investments and back, by day (investmentFlows)
    transfers: investmentFlows(ledger).flows.filter(f => f.date >= from && f.date <= to),
  };
};
/** Investment charges (DP, pledge, MTF interest) from the statement: { total, mtf, dp, pledge, through, byMonth } */
export const investmentCharges = (ledger, settings) => {
  const list = ledger.filter(e => e.type === "charge" && e.book === "investments");
  const sum = (k) => list.filter(e => e.kind === k).reduce((s, e) => s + chargeAmt(e), 0);
  return { list, total: list.reduce((s, e) => s + chargeAmt(e), 0), mtf: sum("mtf"), dp: sum("dp"), pledge: sum("pledge"), through: settings?.kiteStatementThrough || null };
};

// ── Time-weighted return ──
/** TWR over the days in [from, to] (#84 3e): each day's net (trades closed + account charges, a refund counting back)
 *  on that day's base, the capital at its start less any money taken out that day (a deposit counts from the next
 *  day, as the daily limit's base does), the days chained by multiplying. { pct, days, missing }: pct null with no
 *  days, or when a day with a result had no capital to measure it on (missing: how many), since leaving such a day
 *  out would quietly show a return that isn't yours. daily: Map day → net. */
export const twrDetailOf = (model, daily, from, to) => {
  let g = 1, days = 0, missing = 0;
  for (const [d, v] of [...daily.entries()].sort((a, b) => cmp(a[0], b[0]))) {
    if (d < from || d > to || !v) continue;
    const start = model.startOf(d), c = start + Math.min(0, model.on(d) - start);
    if (!(c > 0)) { missing++; continue; }
    g *= 1 + v / c; days++;
  }
  return { pct: days && !missing ? (g - 1) * 100 : null, days, missing };
};
/** TWR in %, or null (no days, or not computable: twrDetailOf) */
export const twrOf = (model, daily, from, to) => twrDetailOf(model, daily, from, to).pct;
/** One book's (or every ₹ book's) daily net for TWR: closed trades by the day they closed, and Kite's account charges
 *  (chargeAmt: a refund of one counts back, never as a cost) */
export const twrDaily = (trades, charges = [], net = netOf) => {
  const daily = new Map();
  for (const t of trades) if (isClosed(t)) daily.set(closedDate(t), (daily.get(closedDate(t)) || 0) + net(t));
  for (const c of charges) daily.set(c.date, (daily.get(c.date) || 0) - chargeAmt(c));
  return daily;
};

// ── Setting the month's trading capital ──
const optionSym = (s) => /(CE|PE)$/i.test(String(s || ""));
const tradedSeg = (p) => !/^(NSE|BSE)$/i.test(String(p.exchange || "")) || /(FUT|CE|PE)$/i.test(String(p.sym || ""));
const isFo = (t) => /(FUT|CE|PE)$/i.test(String(t.stockName || "")) || /MCX|NFO|BFO|CDS/i.test(String(t.exchange || "")) || /^(COM|OPT|EQ_FUT|COM_OPT|CDS|CDS_OPT)$/.test(String(t.segment || ""));

/**
 * What Kite holds for trading, to set capital from: Kite total ₹A − investments ₹B = ₹Z, as of the start of `setDate`.
 *  A = Kite cash: the statement's closing balance for `month` (once it reaches the month's last trading day; Kite posts
 *      each day's F&O and MCX obligation the same day, so it has every closed trade) or the sync's (the day's opening
 *      balance: that day's closed trades aren't in it yet, so they're added)
 *      + what open F&O / MCX positions already moved through the cash, put back, so a position's P&L counts once, when
 *      the journal closes it: an option's premium paid (or less its premium received, for one sold); a future's daily
 *      settlement since its entry
 *  B = investing money still in Kite's cash (deposits you marked Investing, less what investments took, plus sales
 *      beyond what trading money put in: investmentFlows). Trading money's own moves into investments are flows in W.
 * Everything between the cash figure's day and `setDate` (trades closed, trading money in or out, account charges) is
 * rolled to `setDate`'s start; the set day's own money in or out comes on top of what's set, as any day's does.
 * W: the trading capital NSF² has at that start; D = W − Z, with what explains it and what doesn't.
 */
/** What Kite holds back from the cash for MTF holdings' losses, as of the cash's day `asOf`:
 *  { amount, approx: [sym] (Kite's one average used: maybe bought over several days), skipped: [{ sym, why: "close" | "avg" }] }
 *  The cash on day D is D's opening balance: the block taken on D−1's evening, at D−1's close (Kite's `close`), for what
 *  was held then. So the buys are rebuilt from your synced MTF fills before D (first in, first out), and used only when
 *  they're what Kite holds: the same quantity, or with what was sold on D itself added back (Kite may already show it
 *  sold), and the same average (by the buys still held, or by every buy since it last held none). Else Kite's average. */
export const mtfHeldBack = (kiteLive, fills = [], asOf) => {
  let amount = 0;
  const approx = [], skipped = [];
  const mtfFills = (Array.isArray(fills) ? fills : []).filter(f => f && f.source === "kite" && String(f.product || "").toUpperCase() === "MTF" && isDay(f.date))
    .sort((x, y) => cmp(x.date, y.date) || cmp(x.time || "", y.time || ""));
  const near = (x, y) => y > 0 && Math.abs(x - y) <= Math.max(0.5, y * 0.002);
  for (const h of Array.isArray(kiteLive?.holdings) ? kiteLive.holdings : []) {
    const q = +h?.mtf || 0;
    if (!(q > 0)) continue;
    const close = +h.close || 0, avg = +h.mtfAvg || 0;
    if (!(close > 0)) { skipped.push({ sym: h.sym, why: "close" }); continue; }
    if (!(avg > 0)) { skipped.push({ sym: h.sym, why: "avg" }); continue; }
    const mine = mtfFills.filter(f => String(f.sym || "").toUpperCase() === String(h.sym).toUpperCase());
    // Held at D−1's close: every fill before the cash's day
    const lots = [];
    let runQty = 0, runBuyQty = 0, runBuyVal = 0;
    for (const f of mine) {
      if (asOf && f.date >= asOf) continue;
      let n = +f.qty || 0;
      if (f.side === "buy") {
        if (runQty <= 0) { runBuyQty = 0; runBuyVal = 0; }
        lots.push({ qty: n, price: +f.price || 0 }); runQty += n; runBuyQty += n; runBuyVal += n * (+f.price || 0);
      } else {
        runQty -= n;
        while (n > 0 && lots.length) { const take = Math.min(n, lots[0].qty); lots[0].qty -= take; n -= take; if (lots[0].qty <= 0) lots.shift(); }
      }
    }
    const held = lots.filter(l => l.qty > 0), heldQty = held.reduce((x, l) => x + l.qty, 0);
    const heldAvg = heldQty > 0 ? held.reduce((x, l) => x + l.qty * l.price, 0) / heldQty : 0;
    // The cash's own day: Kite may already show its buys and sells; nothing is held back for its buys yet
    const todays = asOf ? mine.filter(f => f.date === asOf) : [];
    const soldToday = todays.filter(f => f.side === "sell").reduce((x, f) => x + (+f.qty || 0), 0);
    const boughtToday = todays.filter(f => f.side === "buy"), bQty = boughtToday.reduce((x, f) => x + (+f.qty || 0), 0);
    const bVal = boughtToday.reduce((x, f) => x + (+f.qty || 0) * (+f.price || 0), 0);
    const same = (x, y) => Math.abs(x - y) < 1e-9;
    const withToday = heldQty + bQty > 0 ? (heldAvg * heldQty + bVal) / (heldQty + bQty) : 0;
    // Quantity and average read Kite the same way: without today's buys listed, or with them
    const without = heldQty > 0 && (same(heldQty, q) || (soldToday > 0 && same(heldQty, q + soldToday)))
      && (near(heldAvg, avg) || (runBuyQty > 0 && near(runBuyVal / runBuyQty, avg)));
    const withBuys = bQty > 0 && (same(heldQty, q - bQty) || (soldToday > 0 && same(heldQty, q - bQty + soldToday))) && near(withToday, avg);
    // Not seen by any check: a whole sale and buy back on a day that wasn't synced, at the same quantity and about the
    // same average (it would need the days missed, e.g. mtfLog's gaps)
    if ((without || withBuys) && held.every(l => l.price > 0)) {
      for (const l of held) amount += Math.max(0, l.qty * (l.price - close));
      // matched on today's buys alone: an older buy at the same price may not have been synced, so said (the hint
      // shows only beside a gap)
      if (!heldQty) approx.push(h.sym);
    } else {
      // Kite's one average: short when bought over several days (each buy's loss counts apart), so said
      amount += Math.max(0, q * (avg - close));
      approx.push(h.sym);
    }
  }
  return { amount: Math.round(amount), approx, skipped };
};

export const suggestCapital = ({ settings, ledger = [], trades = [], fills = [], kiteLive = null, model, month = null, setDate = null, now = today() }) => {
  const ym = month || shiftMonth(now.slice(0, 7), -1);
  const monthEnd = addDays(`${shiftMonth(ym, 1)}-01`, -1);
  const stmt = settings?.kiteCash?.[ym];
  const fromStatement = !!stmt && month != null && (settings?.kiteStatementThrough || "") >= lastTradingDay(monthEnd);
  const m = kiteLive?.margins;
  const syncDay = kiteLive?.syncedAt ? new Date(kiteLive.syncedAt + 5.5 * 3600e3).toISOString().slice(0, 10) : null;
  // The sync's cash: equity's alone. Zerodha's ledger is one pool; the commodity segment Kite reports repeats it.
  const syncCash = m ? +m.cash || 0 : null;
  const cash = fromStatement ? Object.values(stmt).reduce((x, v) => x + (+v || 0), 0) : syncCash;
  if (cash == null) return null;
  const asOf = fromStatement ? monthEnd : syncDay || now;
  const kiteT = trades.filter(t => platformOf(t) === "Kite");
  // Closed, not in the cash yet: the sync day's own trades (its opening balance); the statement has them all
  const unsettledList = fromStatement ? [] : kiteT.filter(t => isClosed(t) && closedDate(t) === asOf);
  const unsettled = unsettledList.reduce((x, t) => x + netOf(t), 0);
  // Open F&O / MCX positions: what of them already moved through the cash, put back
  let open = 0, openFut = 0;
  if (fromStatement) {
    // Open at the month's end, from the journal: an option at what its premium cost or brought; a future's daily
    // settlements aren't knowable without the month's closing prices, so they're said, not guessed
    for (const t of kiteT) {
      if (!isFo(t) || t.date > monthEnd || (isClosed(t) && closedDate(t) <= monthEnd)) continue;
      const q = (+t.qty || 0) * (+t.multiplier || 1) * (t.direction === "Short" ? -1 : 1);
      if (optionSym(t.stockName)) open += q * (+t.entry || 0); else openFut++;
    }
  } else {
    for (const p of kiteLive?.positions || []) {
      if (p.product === "CNC" || !tradedSeg(p)) continue;
      if (optionSym(p.sym)) open += (+p.qty || 0) * (+p.avg || 0);
      // a future: Kite's unrealised P&L since its average, less today's move (not settled yet) = what's settled
      else open -= (+p.pnl || 0) - (p.m2m != null ? +p.m2m || 0 : +p.overnight ? 0 : +p.pnl || 0);
    }
  }
  // MTF holdings' mark-to-market loss: Zerodha holds it back from the cash every evening ("MTM obligation blocked for
  // MTF" in the statement), each day's buy apart, at the last close against what that buy cost; a gain isn't set off
  // against a loss. It's your holdings' paper loss, not trading money, so it goes back in, as the statement's month-end
  // cash does with blocked margin. Each buy from your synced MTF fills when they add up to what Kite holds (a buy on the
  // cash's own day has nothing held back yet); else Kite's one average, which can only come out short when you bought
  // over several days (said). No close (before Kite has one) or no MTF average: left out and said, never the live price.
  const mtf = fromStatement ? null : mtfHeldBack(kiteLive, fills, asOf);
  const mtfBlock = mtf ? mtf.amount : 0;
  const kite = ledger.filter(e => (e.account || "Kite") === "Kite");
  // Investing money still in Kite's cash; trading money's own moves into and out of investments are already in W
  const inv = investmentFlows(ledger);
  const A = cash + unsettled + open + mtfBlock, B = inv.pool(asOf);
  // From the cash figure's day to the start of `at`: back out what came after `at` began, roll in what came before it
  const at = setDate || addDays(asOf, 1);
  const tradesIn = (lo, hi) => kiteT.filter(t => isClosed(t) && closedDate(t) >= lo && closedDate(t) <= hi).reduce((x, t) => x + netOf(t), 0);
  const flowsIn = (lo, hi) => kite.filter(e => isTradingFlow(e) && e.date >= lo && e.date <= hi).reduce((x, e) => x + (e.type === "deposit" ? e.amount : -e.amount), 0)
    + inv.flows.filter(f => f.date >= lo && f.date <= hi).reduce((x, f) => x + f.v, 0);
  const chargesIn = (lo, hi) => kite.filter(e => e.type === "charge" && e.book === "trading" && !e.tradeId && e.date >= lo && e.date <= hi).reduce((x, e) => x + chargeAmt(e), 0);
  let after = 0, gap = 0;
  if (at <= asOf) after = tradesIn(at, asOf) + flowsIn(at, asOf) - chargesIn(at, asOf);
  else if (addDays(asOf, 1) < at) { const lo = addDays(asOf, 1), hi = addDays(at, -1); gap = tradesIn(lo, hi) + flowsIn(lo, hi) - chargesIn(lo, hi); }
  const Z = Math.round(A - B - after + gap);
  // A capital you set on `at` itself is what NSF² has from it (startOf leaves that day's own set out)
  const sets = kite.filter(e => e.type === "capital-set").sort((a, b) => cmp(a.date, b.date));
  const setOnAt = sets.filter(e => e.date === at).pop(), prior = sets.filter(e => e.date < at).pop();
  const W = !model ? null : setOnAt ? Math.round(setOnAt.amount) : Math.round(model.startOf ? model.startOf(at) : model.on(at));
  // NSF²'s figure leads at a month close once a capital you set came before it (checked against Kite once already);
  // the first time, or Recalculate (you asked because it's off from Kite), Kite's does
  const lastSet = setOnAt || prior;
  const recalc = month == null, wLeads = !recalc && !!lastSet && W > 0;
  // Investments' own money moves with trading capital (investmentFlows), so nothing of theirs is left to explain
  const explained = 0;
  const D = W == null ? null : W - Z;
  const tol = Math.max(1000, Math.abs(Z) * 0.002);
  const unexplained = D == null ? 0 : D - explained;
  return { month: ym, recalc, wLeads, lastSet: lastSet ? { date: lastSet.date, amount: lastSet.amount } : null, asOf, at, after: after - gap, fromStatement, syncDay, cash, unsettled, unsettledN: unsettledList.length, open, openFut, mtfBlock, mtfApprox: mtf?.approx || [], mtfSkipped: mtf?.skipped || [], A, B, Z, W, D, explained,
    explainedBy: [],
    unexplained: Math.abs(unexplained) > tol ? unexplained : 0 };
};

/**
 * Kite's trading capital from what it held when your statement starts (its opening balance, with margin then blocked), to
 * offer once: from the 1st of the month its first line is in (1 Apr for a statement from the year's start) when nothing
 * of Kite's happened between the two (no trade closed, no money of yours), else from the first line's day, as the
 * statement may start after the 1st and that would count it twice. Trades before it keep theirs.
 * null once a capital you set covers that day already, you said no to this statement's, or it held nothing.
 */
export const openingOffer = (settings, ledger, trades = []) => {
  const o = settings?.kiteOpening;
  if (!o || !isDay(o.first) || o.declined === true || o.declined === o.first) return null;
  const amount = Math.round(+o.balance || 0);
  if (amount <= 0) return null;
  if (ledger.some(e => e.type === "capital-set" && (e.account || "Kite") === "Kite" && e.date <= o.first)) return null;
  const first1 = `${o.first.slice(0, 7)}-01`, between = (d) => d >= first1 && d < o.first;
  const busy = ledger.some(e => e.type !== "capital-set" && (e.account || "Kite") === "Kite" && between(e.date))
    || trades.some(t => isClosed(t) && platformOf(t) === "Kite" && between(closedDate(t)));
  return { date: busy ? o.first : first1, amount, first: o.first };
};

/** settings with trading capital set: amount from `date` (the 1st of the month it's for, or today for Recalculate) */
export const setCapital = (settings, { date, amount, z = null, w = null }) => {
  const id = `l_cap_${date}`;
  return { ...settings, ledger: { ...(settings.ledger || {}), [id]: { type: "capital-set", account: "Kite", date, amount: Math.round(+amount), ...(z != null ? { z: Math.round(z) } : {}), ...(w != null ? { w: Math.round(w) } : {}) } } };
};
/** The month's capital is still to set: no set on or after its 1st (Kite only, once there's something on Kite) */
export const capitalDue = (ledger, now = today()) => !ledger.some(e => e.type === "capital-set" && e.date >= `${now.slice(0, 7)}-01`);
/** Safety net: trading capital more than Kite holds (cash, closed-not-settled, open positions, pledged margin) */
export const overKite = ({ capitalNow, suggestion, pledged = 0 }) => {
  if (!suggestion || !(capitalNow > 0)) return 0;
  const holds = suggestion.A + pledged;
  const gap = capitalNow - holds;
  return gap > Math.max(2000, holds * 0.01) ? gap : 0;
};
