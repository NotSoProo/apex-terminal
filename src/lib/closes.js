// ── Closing a month across the books (#84 6) ──
// Review → Month closes each book (Kite from its tradebook and funds statement, Invest from the actual MTF interest,
// Prop from the payouts' ₹, Offline by confirming), then Close month saves each book's figures for that month in
// settings.closes[YYYY-MM]. Nothing is locked: a late import still lands. Instead the tripwire works the closed months'
// figures out again with the same selectors and, when one moves, says which book, which figure and by how much, and
// whether the month's own data changed (an import, an edit) or not (the app's maths did: an update).
//
// settings.closes[YYYY-MM] = { at, by: "close" | "as-is", open: [row ids not done when closed as it stands],
//   books: { kite | invest | prop | offline: { f: { figure: value }, p: "the data's fingerprint", at } } }
import { accountFees, accountShares, accountsOf, worldOfTrade } from "./accounts.js";
import { ledgerOf } from "./capital.js";
import { addDays, isTradingDay, shiftMonth, today } from "./dates.js";
import { chargeAmt, investmentCharges, kiteBookOf } from "./kiteBook.js";
import { KITE_COMPUTED } from "./kite.js";
import { monthBounds, monthNeeds, monthStatus } from "./monthClose.js";
import { closedDate, isClosed, isUsd, netOf, platformOf } from "./trades.js";

const r2 = (v) => Math.round((+v || 0) * 100) / 100;
const obj = (v) => v && typeof v === "object" && !Array.isArray(v) ? v : {};
const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || "");

/** Each book's trades (Review's rows read the same): Kite, Offline (your other ₹ book), Prop (every prop account, in $) */
export const BOOK_TRADES = {
  kite: (t) => !isUsd(t) && platformOf(t) === "Kite",
  offline: (t) => !isUsd(t) && platformOf(t) !== "Kite",
  prop: (t) => isUsd(t) && worldOfTrade(t) === "prop",
};

/** The figures each book's close saves, in order: [key, label, unit] ("n" a count, "₹", "$"). Invest's sales after
 *  interest is saved and shown but never checked by the tripwire: the interest it carries is the year's actual spread over
 *  the estimate's shape, so it moves a little with every later day and statement while the month's data stays the same. */
export const UNCHECKED = { invest: new Set(["sold"]) };
export const FIGURES = {
  kite: [["trades", "trades", "n"], ["net", "net", "₹"], ["charges", "account charges", "₹"], ["deposits", "deposits", "₹"], ["withdrawals", "withdrawals", "₹"]],
  invest: [["interest", "MTF interest", "₹"], ["other", "DP and pledge", "₹"], ["sold", "sales after interest", "₹"]],
  prop: [["trades", "trades", "n"], ["net", "net", "$"], ["payouts", "payouts", "₹"], ["fees", "fees", "₹"]],
  offline: [["trades", "trades", "n"], ["net", "net", "₹"]],
};
export const BOOK_NAME = { kite: "Kite", invest: "Invest", prop: "Prop", offline: "Offline" };
const ORDER = ["kite", "invest", "prop", "offline"];
// What counts as a move: a count changes at all, rupees by a rupee, dollars by a cent (each figure is saved to the paisa
// or cent, so rounding alone never trips it)
const TOL = { n: 0.5, "₹": 1 - 1e-9, $: 0.01 - 1e-9 };

/** The books this app closes: Kite and Invest in your app (never in NSF² Learn), Prop with a prop account, Offline with
 *  its account */
export const closeBooksOf = (settings, propOnly = false) => {
  const accts = accountsOf(settings);
  return ORDER.filter(b => b === "prop" ? accts.some(a => a.kind === "prop") : b === "offline" ? !propOnly && accts.some(a => a.id === "Offline" && !a.archived) : !propOnly);
};

/**
 * A month's figures for each book, worked out now. investRows: Invest's ledger by month (investLedgerOf's rows) for the
 * financial year in view; a month outside it reads its interest and charges straight from the funds statement's lines,
 * and its sales as not known (null, never compared).
 */
export const monthFiguresOf = ({ month, trades = [], settings, investRows = null, books }) => {
  const [from, to] = monthBounds(month), out = {};
  const closed = trades.filter(t => isClosed(t) && closedDate(t) >= from && closedDate(t) <= to);
  const of = (b) => closed.filter(BOOK_TRADES[b]);
  const net = (list) => r2(list.reduce((s, t) => s + netOf(t), 0));
  const led = ledgerOf(settings);
  for (const b of books) {
    if (b === "kite") {
      const k = kiteBookOf(led, from, to), list = of("kite");
      out.kite = { trades: list.length, net: r2(net(list) - k.charges), charges: r2(k.charges), deposits: r2(k.deposits), withdrawals: r2(k.withdrawals) };
    } else if (b === "invest") {
      const row = (investRows || []).find(x => x.ym === month);
      const stmt = investmentCharges(led, settings).list.filter(e => e.date >= from && e.date <= to);
      const sum = (kinds) => r2(stmt.filter(e => kinds.includes(e.kind)).reduce((s, e) => s + chargeAmt(e), 0));
      out.invest = row ? { interest: r2(row.actual), other: r2(row.dp + row.pledge), sold: r2(row.sold) } : { interest: sum(["mtf"]), other: sum(["dp", "pledge"]), sold: null };
    } else if (b === "prop") {
      const ids = new Set(accountsOf(settings).filter(a => a.kind === "prop").map(a => a.id));
      const inside = led.filter(e => ids.has(e.account) && e.date >= from && e.date <= to);
      const list = of("prop");
      out.prop = { trades: list.length, net: net(list), payouts: r2(inside.filter(e => e.type === "payout").reduce((s, e) => s + (+e.amount || 0), 0)), fees: r2(inside.filter(e => e.type === "fee").reduce((s, e) => s + (+e.amount || 0), 0)) };
    } else if (b === "offline") {
      const list = of("offline");
      out.offline = { trades: list.length, net: net(list) };
    }
  }
  return out;
};

// ── The data's fingerprint ──
// What a book's figures are worked out from, as one short string: a figure that moves while this stays the same moved
// because the app's maths did. Only what the money comes from: a trade's review, grade or notes never count, and Kite's
// trades are counted by their fills (the trades themselves the app builds from those).
const hash = (parts) => {
  const keys = parts.map(String).sort();
  let h = 0;
  for (const k of keys) for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) | 0;
  return `${keys.length}.${(h >>> 0).toString(36)}`;
};
const MONEY = ["platform", "cur", "direction", "qty", "entry", "exitPrice", "pnl", "date", "exitDate", "status", "multiplier", "market", "stockName", "segment", "exchange", "isOption", "commission", "swap", "combinedCharges", "exactCharges", "dpCharge", "entryLegs", "exitLegs", "product", "groupId"];
const kiteMade = new Set(KITE_COMPUTED);
// a trade's money as you or an import gave it; Kite's own trades are their fills (counted apart), so only what you typed
// on them; a combined trade is its orders
const tradePart = (t) => Array.isArray(t.parts) ? JSON.stringify(["group", t.groupId || null, t.parts.map(tradePart)])
  : JSON.stringify([t.source === "kite_import" ? null : t.id, ...MONEY.filter(k => !(t.source === "kite_import" && kiteMade.has(k))).map(k => t[k] ?? null)]);
const linePart = (e) => JSON.stringify([e.id, e.type, e.date, e.account || null, +e.amount || 0, +e.usd || 0, e.book || null, e.kind || null, !!e.refund, e.tradeId || null, e.dir || null, !!e.received]);
// Kite's fills, each as a string, sorted once per fills × deletions (every closed month reads a slice of the same list)
const fillCache = new WeakMap();
const fillStrings = (fills, ignored) => {
  let byIg = fillCache.get(fills);
  if (!byIg) { byIg = new WeakMap(); fillCache.set(fills, byIg); }
  const key = Array.isArray(ignored) ? ignored : NO_IGNORED;
  let list = byIg.get(key);
  if (!list) {
    const skip = new Set(key);
    list = fills.filter(x => x.source === "kite" || x.source === "kite_carry")
      .map(x => ({ date: x.date || "", s: `${x.key}:${x.qty}:${x.price}:${x.date}:${skip.has(x.key) ? 1 : 0}:${x.oc ? JSON.stringify(x.oc) : ""}` }))
      .sort((a, b) => (a.s < b.s ? -1 : a.s > b.s ? 1 : 0));
    byIg.set(key, list);
  }
  return list;
};
const NO_IGNORED = [];
const hashSorted = (keys) => {
  let h = 0;
  for (const k of keys) for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) | 0;
  return `${keys.length}.${(h >>> 0).toString(36)}`;
};
const INVEST_EX = new Set(["NSE", "BSE"]);

/** Each book's fingerprint for a month: { kite, invest, prop, offline } (only the books asked for) */
export const monthPrintsOf = ({ month, trades = [], fills = [], ignored = [], settings, books }) => {
  const [from, to] = monthBounds(month), out = {};
  const closed = trades.filter(t => isClosed(t) && closedDate(t) >= from && closedDate(t) <= to);
  const led = ledgerOf(settings), accts = accountsOf(settings), skip = new Set(ignored);
  const inMonth = (e) => e.date >= from && e.date <= to;
  for (const b of books) {
    if (b === "kite") {
      // every Kite fill up to the month's end (an earlier one can be the other side of this month's exit), deletions,
      // your answers about Kite's record, the month's Kite ledger lines, and anything typed on the month's trades
      const f = hashSorted(fillStrings(fills, ignored).filter(x => x.date <= to).map(x => x.s));
      out.kite = f + "|" + hash([JSON.stringify(obj(settings?.kiteAnswers)), JSON.stringify(Object.entries(obj(settings?.kiteCoverage)).map(([seg, rs]) => [seg, (Array.isArray(rs) ? rs : []).filter(r => Array.isArray(r) && String(r[0]) <= to)]).sort()), ...led.filter(e => (e.account || "Kite") === "Kite" && inMonth(e)).map(linePart),
        ...closed.filter(BOOK_TRADES.kite).map(tradePart), JSON.stringify([accountShares(settings).Kite ?? null, accountFees(settings).Kite ?? null])]);
    } else if (b === "invest") {
      const f = fills.filter(x => x.source === "kite" && INVEST_EX.has(String(x.exchange || "").toUpperCase()) && String(x.product || "").toUpperCase() !== "MIS" && (x.date || "") <= to)
        .map(x => `${x.key}:${x.qty}:${x.price}:${x.date}:${x.product || ""}:${skip.has(x.key) ? 1 : 0}`);
      const lines = led.filter(e => (e.type === "investment" || (e.type === "charge" && e.book === "investments")) && (e.date || "") <= to).map(linePart);
      const stmts = Object.keys(obj(settings?.investStatements)).filter(d => d <= to).map(d => `stmt:${d}:${JSON.stringify(settings.investStatements[d])}`);
      out.invest = hash([...f, ...lines, ...stmts, `open:${JSON.stringify(settings?.investOpening || null)}`]);
    } else if (b === "prop") {
      const ids = new Set(accts.filter(a => a.kind === "prop").map(a => a.id));
      out.prop = hash([...closed.filter(BOOK_TRADES.prop).map(tradePart), ...led.filter(e => ids.has(e.account) && inMonth(e)).map(linePart), `ids:${[...ids].sort().join(",")}`]);
    } else if (b === "offline") {
      out.offline = hash([...closed.filter(BOOK_TRADES.offline).map(tradePart), JSON.stringify([accountShares(settings), accountFees(settings)])]);
    }
  }
  return out;
};

// ── Each book's close, as rows (Review → Month, and Do now's count) ──
const lastTradingDayOf = (d) => { let x = d; for (let i = 0; i < 15 && !isTradingDay(x); i++) x = addDays(x, -1); return x; };
/** The month's funds statement is in: its own closing balance read (kiteCash), and the statement reaching the month's
 *  last trading day (a quiet weekend after it has no lines). A later month's statement alone never closes this one. */
export const statementDone = (settings, month) => {
  const to = monthBounds(month)[1], through = settings?.kiteStatementThrough || "";
  return !!obj(settings?.kiteCash)[month] && !!through && (through >= to || through >= lastTradingDayOf(to));
};
/**
 * The rows a month's close is made of, each { id, book, done, na }, and per book whether it's closed. propStates: the
 * prop accounts' states (a settled cycle still waiting for its ₹).
 */
export const closeRowsOf = ({ month, settings, fills = [], ignored = [], trades = [], propStates = [], books }) => {
  const [from, to] = monthBounds(month), rows = [];
  const stmt = statementDone(settings, month);
  if (books.includes("kite")) {
    const traded = !!monthNeeds({ month, fills, ignored, trades });
    // the statement: wanted in any month Kite had something in (a trade, a fill, a line of its ledger)
    const any = traded || trades.some(t => BOOK_TRADES.kite(t) && ((t.date || "") >= from && (t.date || "") <= to || isClosed(t) && closedDate(t) >= from && closedDate(t) <= to))
      || ledgerOf(settings).some(e => (e.account || "Kite") === "Kite" && e.date >= from && e.date <= to);
    rows.push({ id: "kite-tradebook", book: "kite", na: !traded, done: !!monthStatus(settings, month, fills, ignored) });
    rows.push({ id: "kite-statement", book: "kite", na: !any && !stmt, done: stmt });
  }
  if (books.includes("invest")) {
    // MTF in the month: a record in it, or one before it still borrowing (a record is kept only when the amounts change)
    const log = obj(settings?.mtfLog), before = Object.keys(log).filter(d => d < from).sort().pop();
    const mtf = Object.keys(log).some(d => d >= from && d <= to) || (!!before && Object.values(obj(log[before])).some(v => +v > 0))
      || investmentCharges(ledgerOf(settings), settings).list.some(e => e.kind === "mtf" && e.date >= from && e.date <= to);
    rows.push({ id: "invest-interest", book: "invest", na: !mtf, done: stmt });
  }
  if (books.includes("prop")) {
    const waiting = propStates.filter(x => x.st?.awaiting && x.st.awaiting.day >= from && x.st.awaiting.day <= to);
    const ids = new Set(accountsOf(settings).filter(a => a.kind === "prop").map(a => a.id));
    const payouts = ledgerOf(settings).filter(e => e.type === "payout" && ids.has(e.account) && e.date >= from && e.date <= to);
    const unpaid = payouts.filter(e => !(+e.amount > 0));
    rows.push({ id: "prop-payouts", book: "prop", na: !payouts.length && !waiting.length, done: !unpaid.length && !waiting.length, payouts, unpaid, waiting });
  }
  if (books.includes("offline")) {
    const traded = trades.some(t => isClosed(t) && BOOK_TRADES.offline(t) && closedDate(t) >= from && closedDate(t) <= to);
    rows.push({ id: "offline", book: "offline", na: !traded, done: !!settings?.offlineMonths?.[month] });
  }
  const bookDone = Object.fromEntries(books.map(b => [b, rows.filter(r => r.book === b).every(r => r.done || r.na)]));
  // "2 of 3 books done" counts the books with something to close this month (Invest with no MTF in it isn't one)
  const active = books.filter(b => rows.some(r => r.book === b && !r.na));
  return { rows, bookDone, done: active.filter(b => bookDone[b]).length, total: active.length, ready: books.every(b => bookDone[b]),
    active: active.length > 0 };
};

// ── Close month, Re-close ──
/** The month closed: each book's figures and fingerprint saved. open: the rows not done (closed as it stands). */
export const closeMonth = (settings, month, { figures, prints, open = [], at = new Date().toISOString() }) => {
  if (!isMonth(month)) return settings;
  const books = Object.fromEntries(Object.keys(figures).map(b => [b, { f: figures[b], p: prints[b] || null, at }]));
  return { ...settings, closes: { ...obj(settings?.closes), [month]: { at, by: open.length ? "as-is" : "close", ...(open.length ? { open } : {}), books } } };
};
/** One book of a closed month saved again with its figures as they are now (after the tripwire, when the move is right) */
export const recloseBook = (settings, month, book, { figures, prints, at = new Date().toISOString() }) => {
  const c = obj(settings?.closes)[month];
  if (!c || !figures?.[book]) return settings;
  return { ...settings, closes: { ...settings.closes, [month]: { ...c, books: { ...obj(c.books), [book]: { f: figures[book], p: prints?.[book] || null, at } } } } };
};
export const closeOf = (settings, month) => obj(settings?.closes)[month] || null;
export const closedMonths = (settings) => Object.keys(obj(settings?.closes)).filter(isMonth).sort();

/**
 * The tripwire: every closed month's saved figures against the same figures worked out now. now(month, books) gives
 * { figures, prints }. Returns one entry per book that moved, newest month first:
 * { month, book, moves: [{ key, label, unit, was, now, diff }], cause: "data" | "app" }
 */
export const driftsOf = (settings, now) => {
  const out = [];
  for (const month of closedMonths(settings).reverse()) {
    const c = closeOf(settings, month), saved = obj(c?.books);
    const books = ORDER.filter(b => saved[b]?.f);
    if (!books.length) continue;
    const cur = now(month, books);
    for (const b of books) {
      const s = saved[b], f = cur?.figures?.[b];
      if (!f) continue;
      const moves = [];
      for (const [key, label, unit] of FIGURES[b]) {
        if (UNCHECKED[b]?.has(key)) continue;
        const was = s.f[key], is = f[key];
        if (was == null || is == null) continue;
        if (Math.abs(is - was) > TOL[unit]) moves.push({ key, label, unit, was, now: is, diff: r2(is - was) });
      }
      if (moves.length) out.push({ month, book: b, moves, cause: s.p && cur.prints?.[b] && s.p === cur.prints[b] ? "app" : "data" });
    }
  }
  return out;
};

/** The month waiting to be closed (Do now, from the 1st): last month, when anything in it is there to close and it
 *  isn't closed yet. { month, done, total } or null */
export const monthToCloseAll = ({ settings, fills, ignored, trades, propStates, books, now = today() }) => {
  const month = shiftMonth(now.slice(0, 7), -1);
  if (closeOf(settings, month) || !books.length) return null;
  const st = closeRowsOf({ month, settings, fills, ignored, trades, propStates, books });
  return st.active ? { month, done: st.done, total: st.total } : null;
};
