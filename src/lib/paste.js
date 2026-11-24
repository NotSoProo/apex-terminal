// Trades copied from a prop firm's web dashboard and pasted as text — the phone route, when the MT5 desktop report isn't
// at hand. Four layouts are read:
//  · FundingPips' trade history table: per position symbol, buy/sell, open and close time (in the time zone of the
//    device you looked at it on), prices, TP, SL, lots, commission and profit (after commission)
//  · FundedNext's trade history table: grouped by day, per position gross P&L, symbol, buy/sell, lots, prices,
//    commission and net P&L. No times: those trades are logged on their day only.
//  · FundedNext's trade details (the eye icon), one or several pasted together: open and close time to the second on
//    the firm's clock (or this device's: opts.clock), gross profit, commission, swap and the trade ID. Pasted after the
//    table, a trade's details fill in its times. Copied on a phone the same page comes out laid differently (each
//    section's labels first, then its values: fnPhone) and is read into the same trades, on its own clock setting
//    (opts.phoneClock, the computer's by default).
//  · BrightFunded's trade history table: per position its number, buy/sell, symbol (XAU/USD), volume in units, open and
//    close time to the minute (on this device's clock, or the firm's: opts.clock), prices and profit after commission.
// None gives the stop you first placed, partial closes or payouts, so the next MT5 report upgrades pasted trades in
// place (mt5.js mergeMt5); FundedNext's trade ID and BrightFunded's trade number let the report find their trade
// whatever the clock.
//
// FundingPips' columns are found from the table's header when it's pasted along; without it their order is assumed.
// Rows are positions, grouped into trades exactly as the report's are (mt5.js buildTrades).
import { buildTrades } from "./mt5.js";
import { canonSymbol, pointValue, srvOfUtc, symbolInfo } from "./prop.js";

const num = (s) => {
  const t = String(s ?? "").replace(/[\u2212\u2013]/g, "-").replace(/[$€£¥₹,\s\u00a0]/g, "");
  if (t === "" || t === "-") return null;
  const n = +t;
  return isFinite(n) ? n : null;
};
const DT = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i;
const ISO = /^(\d{4})-(\d{2})-(\d{2})[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?$/;
const isDate = (s) => DT.test(s) || ISO.test(s);
const SIDE = /^(buy|sell|long|short)$/i;
const SYM = /^[A-Za-z][A-Za-z0-9.+_#-]{2,15}$/;
const FIELD = { tp: "tp", "t/p": "tp", takeprofit: "tp", sl: "sl", "s/l": "sl", stoploss: "sl", lots: "lots", lot: "lots", volume: "lots", size: "lots",
  commission: "comm", commissions: "comm", fee: "comm", fees: "comm", swap: "swap", profit: "profit", "p&l": "profit", pnl: "profit", net: "profit", result: "profit" };
const DEFAULT_TAIL = ["tp", "sl", "lots", "comm", "profit"];
// A position closed in parts shows only its last close price; the profit gives the true average exit (instruments whose
// $ per point doesn't depend on the price: dollar-quoted pairs, metals, oil, indices)
const avgExit = (r, gross) => {
  const sym = canonSymbol(r.sym), info = symbolInfo(sym), pv = info && !(info.kind === "fx" && !sym.endsWith("USD")) ? pointValue(sym, r.closeP) : null;
  if (!pv || !(r.lots > 0)) return r.closeP;
  const avg = Math.round((r.openP + (r.side === "buy" ? 1 : -1) * gross / (r.lots * pv)) * 1e5) / 1e5;
  return Math.abs(avg - r.closeP) > 1e-9 && Math.abs(avg - r.closeP) <= r.closeP * 0.002 ? avg : r.closeP;
};
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); };

/**
 * Pasted text → { positions, rows, dmy } (positions in the shape mt5.js uses, times on the firm's clock).
 * opts.utcOf(y, mo, d, h, mi) turns the table's local time into ms (default: this device's time zone).
 * opts.tz is the firm's server clock (prop.js SERVER_TZ).
 */
export const parsePaste = (text, { tz = "ny", clock = "server", phoneClock = clock, utcOf = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi).getTime() } = {}) => {
  const tokens = String(text || "").split(/[\t\r\n]+/).map(s => s.trim()).filter(s => s && !/^share( trade)?$/i.test(s));
  // FundedNext's details seen but none read: another firm's table might still be it, so FundedNext's says so last
  const fn = fundedNext(tokens, { tz, clock, phoneClock, utcOf });
  if (fn?.positions.length) return fn;
  const bf = brightFunded(tokens, { tz, clock, utcOf });
  if (bf) return bf;
  // the header, if pasted: which fields follow the close price, in what order
  const labels = tokens.map(t => t.toLowerCase().replace(/[\s.]/g, ""));
  const closeAt = labels.findIndex((l, i) => (l === "closed" || l === "close" || l === "closeprice" || l === "closedprice") && labels.slice(0, i).some(x => x.startsWith("open")));
  let tail = DEFAULT_TAIL;
  if (closeAt >= 0) {
    const after = [];
    for (let i = closeAt + 1; i < labels.length && FIELD[labels[i]]; i++) after.push(FIELD[labels[i]]);
    if (after.includes("lots") && after.includes("profit")) tail = after;
  }
  const raw = [];
  for (let i = 1; i + 4 + tail.length <= tokens.length; i++) {
    if (!SIDE.test(tokens[i]) || !SYM.test(tokens[i - 1]) || !isDate(tokens[i + 1]) || !isDate(tokens[i + 3])) continue;
    const f = {};
    tail.forEach((k, j) => { f[k] = tokens[i + 5 + j]; });
    const row = { sym: tokens[i - 1], side: /buy|long/i.test(tokens[i]) ? "buy" : "sell", open: tokens[i + 1], openP: num(tokens[i + 2]), close: tokens[i + 3], closeP: num(tokens[i + 4]),
      tp: num(f.tp), sl: num(f.sl), lots: num(f.lots), comm: num(f.comm) || 0, swap: num(f.swap) || 0, profit: num(f.profit) };
    if (row.openP == null || row.closeP == null || !(row.lots > 0) || row.profit == null) continue;
    raw.push(row);
    i += 4 + tail.length;
  }
  // 13/10/2026 can only be day-first; 10/13/2026 only month-first; when every date fits both, month-first (as shown in the US locale)
  const parts = raw.flatMap(r => [r.open, r.close]).map(s => DT.exec(s)).filter(Boolean);
  const dmy = parts.some(m => +m[1] > 12) && !parts.some(m => +m[2] > 12);
  const ms = (s) => {
    const iso = ISO.exec(s);
    if (iso) return utcOf(+iso[1], +iso[2], +iso[3], +iso[4], +iso[5]);
    const m = DT.exec(s);
    let h = +m[4];
    if (m[7]) h = (h % 12) + (/pm/i.test(m[7]) ? 12 : 0);
    const [d, mo] = dmy ? [+m[1], +m[2]] : [+m[2], +m[1]];
    return utcOf(+m[3], mo, d, h, +m[5]);
  };
  const seen = new Map();
  const positions = raw.map(r => {
    const openMs = ms(r.open), closeMs = ms(r.close);
    const gross = Math.round((r.profit - r.comm - r.swap) * 100) / 100;
    const sym = canonSymbol(r.sym), closeP = avgExit(r, gross);
    const base = `${canonSymbol(r.sym)}|${r.side}|${openMs}|${r.lots}|${r.openP}`;
    const n = (seen.get(base) || 0) + 1; seen.set(base, n);
    return {
      id: n > 1 ? `${base}#${n}` : base, raw: r.sym, sym, side: r.side, vol: r.lots,
      openT: srvOfUtc(openMs, tz), openP: r.openP, sl: r.sl || null, tp: r.tp || null, closeT: srvOfUtc(closeMs, tz), closeP,
      // the table's profit is after commission (and any swap): the price move alone is profit − commission − swap
      comm: r.comm, fee: 0, swap: r.swap, profit: gross,
    };
  }).filter(p => p.openT && p.closeT && p.closeT >= p.openT);
  return !positions.length && fn ? fn : { positions, rows: raw.length, dmy, format: "fp-table", firm: raw.length ? "FundingPips" : null };
};

// ── FundedNext ──
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const PCT = /^[+\-\u2212]?\s*[\d.]+\s*%$/;
const isNum = (s) => num(s) != null;
// "Oct 9, 26 ( 16:21:02 )"
const FNT = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{2}|\d{4})\s*\(?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*\)?$/;
const MONTHS = "janfebmaraprmayjunjulaugsepoctnovdec";
const pad = (n) => String(n).padStart(2, "0");
// What a position is known by across FundedNext's table and its details (neither has the time in common): what was
// traded, at what prices, and the day it closed (two identical trades on different days are two trades). Older pastes
// were keyed without the day: mt5.js mergeMt5 still knows those (legacyPasteId).
const fnKey = (sym, side, lots, openP, closeP, day) => `${canonSymbol(sym)}|${side}|${lots}|${openP}|${closeP}@${day}`;
const r2 = (n) => Math.round(n * 100) / 100;
// A trade details time: "Oct 9, 26 ( 16:21:02 )" on a computer, "2026.11.09 18:53:24" or "2026-11-09 21:34:47" on a
// phone. On the firm's clock as written, or read as this device's (opts.clock "local") and put on the firm's.
// (the copy can lose the space between the date and the time: "2026.11.1114:15:54" is the 11th at 14:15:54)
const YMD = /^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})(?:[ T,]+|(?=\d{2}:))(\d{1,2}):(\d{2})(?::(\d{2}))?$/;
const fnWhen = (s, { tz, clock, utcOf }) => {
  const t = String(s || "").trim();
  let y, mo, d, h, mi, sec;
  const m = FNT.exec(t), i = YMD.exec(t);
  if (m) {
    mo = MONTHS.indexOf(m[1].toLowerCase()) / 3 + 1;
    if (!(mo >= 1) || !Number.isInteger(mo)) return null;
    [y, d, h, mi, sec] = [m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[4], +m[5], +m[6] || 0];
  } else if (i) [y, mo, d, h, mi, sec] = [+i[1], +i[2], +i[3], +i[4], +i[5], +i[6] || 0];
  else return null;
  if (mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || sec > 59) return null;
  if (clock === "local") return srvOfUtc(utcOf(y, mo, d, h, mi) + sec * 1000, tz);
  return `${y}-${pad(mo)}-${pad(d)} ${pad(h)}:${pad(mi)}:${pad(sec)}`;
};

// FundedNext's trade details as its phone layout copies them. Each section lists its labels first and then their values
// in the same order, the profit at the top without a label (then the price move in %), amounts with "USD" after them:
//   Trading Cycle History · USDJPY · Swap · Commission · Net PnL · Buy · -$1136.61 · -0.09% · 0.00 USD · -65.00 USD ·
//   -$1071.61 · Trade summary · Lots · Open Price · Close Price · Open Time · Close Time · 13 · 157.97600 · 157.83800 ·
//   2026.11.09 18:53:24 · 2026-11-09 21:34:47 · Trade details · Trade ID · Trade Duration · 291390790 · 2:41:23
// The values are matched to the labels from the end of each run, each of the kind its label takes (an amount, a plain
// number, a date, an ID); ahead of them only the profit, right before its %. Anything else, or a value of the wrong kind,
// and that trade is left out (bad) rather than read wrong. The page's Net PnL adds the commission back instead of
// taking it off (−$1,136.61 with −$65 shows −$1,071.61): the net here is the profit after commission and swap, and
// netOff counts the trades where the page says otherwise.
const FN_LABELS = { swap: "swap", commission: "comm", commissions: "comm", "net pnl": "net", profit: "gross", lots: "lots", "open price": "openP", "close price": "closeP",
  "open time": "open", "close time": "close", "trade id": "ticket", "trade duration": "dur" };
const FN_MONEY = new Set(["swap", "comm", "net", "gross"]);
const FN_HEAD = /^(trading cycle history|trade summary|trade details|pnl summary|snapshot|overview)$/i;
const DUR = /^\d+:\d{2}:\d{2}$/;
const DASH = /^[-–—]$/; // nothing to show: 0
const money = (s) => num(String(s ?? "").replace(/\s*[A-Za-z]{3}$/, "")); // "-65.00 USD"
const isAmount = (v) => DASH.test(v) || (money(v) != null && !PCT.test(v));
const isPlain = (v) => /^[+\-−]?\d[\d,]*(\.\d+)?$/.test(v) || /^\.\d+$/.test(v);
const isTime = (v) => YMD.test(v) || FNT.test(v);
// swap and commission are written "0.00 USD", the profit "+$1234.00": a $ figure is never taken for either (with an
// amount and the profit's % both lost from a copy, the profit would otherwise fill the gap)
const fee = (v) => isAmount(v) && !v.includes("$");
const KIND = { swap: fee, comm: fee, net: isAmount, gross: isAmount, lots: isPlain, openP: isPlain, closeP: isPlain, open: isTime, close: isTime,
  ticket: (v) => /^#?\d+$/.test(v), dur: (v) => DUR.test(v) };
const isValue = (v) => PCT.test(v) || Object.values(KIND).some(f => f(v));
const fnLabel = (t) => FN_LABELS[String(t || "").toLowerCase().replace(/\s+/g, " ").replace(/\s*:$/, "")];
// a symbol as FundedNext writes it (USDJPY, XAUUSD, US30, NAS100): not a word like "Summary" or a button's "Copy"
const FN_SYM = /^[A-Z][A-Z0-9]{2,11}[A-Za-z0-9.+_#-]{0,6}$/;
const sideOf = (t) => /buy|long/i.test(t) ? "buy" : "sell";
// Trade ID and duration: neither can be taken for the other or for anything else, so each takes the one value of its kind
// there is (a duration written another way never costs the trade its ID, or the trade)
const FN_OPTIONAL = new Set(["ticket", "dur"]);
/** The phone layout's trades among the tokens (skipping the computer layout's blocks, which start at `desk`), as records:
 *  { at, r, openT, closeT, ticket } or { at, bad, ticket } */
const fnPhone = (tokens, when, desk = []) => {
  const deskAt = new Set(desk);
  // a trade starts at its symbol, right before its amounts' labels (Swap, Commission, Net PnL), its side maybe between
  const money1 = (t) => FN_MONEY.has(fnLabel(t));
  const isStart = (i) => FN_SYM.test(tokens[i] || "") && !SIDE.test(tokens[i]) && (money1(tokens[i + 1]) || (SIDE.test(tokens[i - 1] || "") && topAt(i + 1)) || (SIDE.test(tokens[i + 1] || "") && (money1(tokens[i + 2]) || topAt(i + 2) || (isValue(tokens[i + 2] || "") && topAt(i + 3)))));
  // the row-by-row copy's profit after the side: an amount, then its % or the first label (a history table row's lots
  // are followed by a price, never pass)
  function topAt(j) { const v = tokens[j] || ""; return isAmount(v) && (PCT.test(tokens[j + 1] || "") || money1(tokens[j + 1])); }
  // Row by row (copied from a screenshot): each label right before its own value, the profit and % after the side.
  // A label takes the value after it when that fits its kind and nothing else is waiting to be paired.
  const ends = (j) => j >= tokens.length || !!fnLabel(tokens[j]) || FN_HEAD.test(tokens[j]) || isStart(j) || deskAt.has(j);
  const trades = [];
  let cur = null, labels = [], values = [], side = null, table = false;
  const pairLead = (c) => {
    const vals = c.lead.filter(v => !PCT.test(v)), p = c.lead.findIndex(v => PCT.test(v));
    const top = p > 0 ? c.lead[p - 1] : vals.length === 1 ? vals[0] : null;
    if (vals.length && (!top || !isAmount(top) || c.lead.slice(p + 1).some(v => !PCT.test(v)) && p >= 0)) c.bad = true;
    else if (top && c.top == null) c.top = top;
  };
  const flush = () => {
    if (cur?.lead && labels.length) { const l = cur.lead; cur.lead = null; values = [...l, ...values]; } // the grouped copy's lead goes with its amounts
    if (cur && labels.length && labels.every(k => FN_OPTIONAL.has(k))) {
      labels.forEach(k => { const fit = values.filter(v => KIND[k](v)); if (fit.length === 1 && cur[k] == null) cur[k] = fit[0]; });
    } else if (cur && labels.length) {
      const vals = values.map((v, i) => ({ v, i })).filter(x => !PCT.test(x.v));
      const n = labels.length, lead = vals.slice(0, Math.max(0, vals.length - n)), tail = vals.slice(Math.max(0, vals.length - n));
      // the profit's % comes ahead of the amounts (a stray one after the last is copied along and passed over): one in
      // between means an amount is missing and the profit was taken for one, so not read rather than saved shifted
      const pctIn = tail.length > 1 && values.some((v, i) => i > tail[0].i && i < tail[tail.length - 1].i && PCT.test(v));
      if (tail.length < n || pctIn || labels.some((k, j) => !KIND[k](tail[j].v))) cur.bad = true;
      else labels.forEach((k, j) => { if (cur[k] == null) cur[k] = tail[j].v; });
      if (labels.some(k => FN_MONEY.has(k))) {
        // ahead of the amounts: the profit, right before its % (anything after the % shifts the amounts: not read)
        const from = tail.length ? tail[0].i : values.length;
        const p = values.findIndex((v, i) => i < from && PCT.test(v));
        const top = p >= 0 ? lead.find(x => x.i === p - 1) : lead.length === 1 ? lead[0] : null;
        // the profit already taken (row by row): anything left over is a stray among the amounts
        if (lead.length && (cur.top != null || !top || !isAmount(top.v) || lead.some(x => x.i > p && p >= 0))) cur.bad = true;
        else if (top && cur.top == null) cur.top = top.v;
      } else if (lead.length) cur.bad = true; // more values than labels: which is which can't be told
    }
    labels = []; values = [];
  };
  const done = () => { flush(); for (const c of trades) if (c.lead) { pairLead(c); c.lead = null; } };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (deskAt.has(i)) { flush(); cur = null; continue; } // a computer layout's block: its own reader's
    if (/^overview$/i.test(t)) { flush(); cur = null; table = true; continue; } // FundedNext's history table from here
    // A heading between labels and their values (the phone's copy can put every label of the page first, then every
    // value, "Trade summary" among the labels): the labels before it still wait for their values
    if (FN_HEAD.test(t)) { if (values.length || !labels.length) flush(); continue; }
    const k = fnLabel(t);
    if (k) {
      if (values.length) flush();
      if (cur && !labels.length && tokens[i + 1] != null && KIND[k](tokens[i + 1]) && ends(i + 2)) {
        // row by row: this label's own value (the profit and its % ahead of the first label are the lead)
        if (cur.lead) { pairLead(cur); cur.lead = null; }
        cur.kind = "rows";
        if (cur[k] == null) cur[k] = tokens[i + 1];
        i++; continue;
      }
      labels.push(k); continue;
    }
    if (isStart(i)) { flush(); table = false; cur = { at: i, sym: t, side }; side = null; trades.push(cur); continue; }
    // Another symbol and side that don't start a trade the reader can place: the trade before ends here, so nothing after
    // fills it in. A history table row (its symbol comes after its %) is just passed over; anything else is a trade
    // that couldn't be read, and counts as one.
    const tableRow = (j) => PCT.test(tokens[j - 1] || "") || (isPlain(tokens[j + 2] || "") && isPlain(tokens[j + 3] || "")); // its %, or lots then a price
    if (cur && FN_SYM.test(t) && !SIDE.test(t) && SIDE.test(tokens[i + 1] || "")) {
      flush();
      cur = null;
      if (!table && !tableRow(i)) trades.push({ at: i, sym: t, bad: true });
      continue;
    }
    if (SIDE.test(t)) {
      if (isStart(i + 1)) side = sideOf(t); // the side written ahead of the symbol
      else if (cur && cur.side && FN_SYM.test(tokens[i + 1] || "") && !SIDE.test(tokens[i + 1])) {
        // a side and a symbol that don't start a trade the reader can place: as above, the trade before ends here
        flush(); cur = null;
        if (!table) trades.push({ at: i + 1, sym: tokens[i + 1], bad: true });
        i++;
      }
      else if (cur && !cur.side) cur.side = sideOf(t);
      continue;
    }
    if (cur && labels.length && isValue(t)) values.push(t);
    else if (cur && !labels.length && isValue(t)) (cur.lead = cur.lead || []).push(t); // ahead of any label: profit, %
  }
  done();
  return trades.map(b => {
    const ticket = String(b.ticket || "").replace(/\D/g, "");
    const r = { sym: b.sym, side: b.side, lots: num(b.lots), openP: num(b.openP), closeP: num(b.closeP), comm: money(b.comm) || 0, swap: money(b.swap) || 0 };
    if (b.bad || !r.side || !(r.lots > 0) || r.openP == null || r.closeP == null) return { at: b.at, bad: true, ticket };
    // the profit is the top figure (the real page's is exactly the price move); none on the page: from the prices
    const pv = pointValue(canonSymbol(r.sym), r.closeP);
    r.gross = money(b.gross ?? b.top) ?? (pv != null ? r2((r.side === "buy" ? 1 : -1) * (r.closeP - r.openP) * r.lots * pv) : null);
    const openT = when(b.open), closeT = when(b.close);
    if (r.gross == null || !openT || !closeT || closeT < openT) return { at: b.at, bad: true, ticket };
    const page = money(b.net);
    return { at: b.at, r, openT, closeT, ticket, phone: true, kind: b.kind || "grouped", netOff: page != null && Math.abs(page - r2(r.gross + r.comm + r.swap)) > 0.02 };
  });
};

const fundedNext = (tokens, { tz, clock, phoneClock, utcOf }) => {
  const low = tokens.map(t => t.toLowerCase());
  const details = low.includes("open time") && low.includes("close time");
  const seen = new Map();
  const keyOf = (base) => { const n = (seen.get(base) || 0) + 1; seen.set(base, n); return n > 1 ? `${base}#${n}` : base; };
  const pos = (r, openT, closeT, extra) => ({
    id: keyOf(fnKey(r.sym, r.side, r.lots, r.openP, r.closeP, String(closeT).slice(0, 10))), raw: r.sym, sym: canonSymbol(r.sym), side: r.side, vol: r.lots,
    openT, openP: r.openP, sl: null, tp: null, closeT, closeP: avgExit(r, r.gross), comm: r.comm, fee: 0, swap: r.swap, profit: r.gross, ...extra,
  });
  if (details) {
    // the computer's layout: one block per trade, from its "Symbol" label to the next (or to a phone trade pasted along)
    const starts = low.map((t, i) => t === "symbol" && SYM.test(tokens[i + 1] || "") && SIDE.test(tokens[i + 2] || "") ? i : -1).filter(i => i >= 0);
    const when = (s) => fnWhen(s, { tz, clock, utcOf });
    const phone = fnPhone(tokens, (s) => fnWhen(s, { tz, clock: phoneClock, utcOf }), starts);
    // neither: another firm's table with the same labels (BrightFunded's Open Time, Close Time)
    if (!starts.length && !phone.length) return null;
    const computer = starts.map((at, k) => {
      const end = Math.min(starts[k + 1] ?? tokens.length, phone.find(p => p.at > at)?.at ?? tokens.length);
      const val = (label) => { const i = low.indexOf(label, at); if (i < 0 || i >= end) return null; let j = i + 1; while (tokens[j] === ":") j++; return j < end ? tokens[j] : null; };
      const r = { sym: tokens[at + 1], side: /buy|long/i.test(tokens[at + 2]) ? "buy" : "sell", lots: num(val("lots")), openP: num(val("open price")), closeP: num(val("close price")),
        gross: num(val("profit")), comm: num(val("commission")) || 0, swap: num(val("swap")) || 0 };
      const net = num(val("net pnl"));
      if (r.gross == null && net != null) r.gross = r2(net - r.comm - r.swap);
      const openT = when(val("open time")), closeT = when(val("close time")), ticket = (val("trade id") || "").replace(/\D/g, "");
      if (!(r.lots > 0) || r.openP == null || r.closeP == null || r.gross == null || !openT || !closeT || closeT < openT) return { at, bad: true, ticket };
      return { at, r, openT, closeT, ticket };
    });
    // One record per trade, in the order pasted, before any gets its key: the same details copied on the computer and
    // the phone are one trade (by its ID, or what was traded and when it opened), and the first copy's key is the one
    // earlier pastes know it by. A trade that couldn't be read counts unless another copy of it (its ID) came in.
    const all = [...computer, ...phone].sort((a, b) => a.at - b.at);
    const same = (rec) => `${canonSymbol(rec.r.sym)}|${rec.r.side}|${rec.r.lots}|${rec.r.openP}|${rec.r.closeP}|${rec.openT}`;
    // (without IDs, only across the two layouts: two alike trades in one layout are two trades, as they always were)
    const byId = new Map(), byTrade = new Map(), good = [];
    for (const rec of all.filter(x => !x.bad)) {
      // copies from different layouts: the computer's, the phone's grouped, the phone's row by row
      const kindOf = (x) => x.phone ? x.kind : "computer";
      const twin = (byTrade.get(same(rec)) || []).find(m => !m.twin && kindOf(m) !== kindOf(rec) && !(m.ticket && rec.ticket && m.ticket !== rec.ticket));
      const seenAs = (rec.ticket && byId.get(rec.ticket)) || twin;
      if (seenAs) {
        seenAs.twin = true;
        if (!seenAs.ticket && rec.ticket) { seenAs.ticket = rec.ticket; byId.set(rec.ticket, seenAs); }
        continue;
      }
      good.push(rec);
      if (rec.ticket) byId.set(rec.ticket, rec);
      byTrade.set(same(rec), [...(byTrade.get(same(rec)) || []), rec]);
    }
    const unread = new Set(all.filter(x => x.bad && !(x.ticket && byId.has(x.ticket))).map(x => x.ticket || `@${x.at}`));
    const positions = good.map(rec => pos(rec.r, rec.openT, rec.closeT, rec.ticket ? { ticket: rec.ticket } : {}));
    const layout = starts.length && phone.length ? "both" : phone.length ? "phone" : "computer";
    return { positions, rows: good.length + unread.size, format: "fn-details", layout, netOff: all.filter(x => x.netOff).length, firm: "FundedNext" };
  }
  // The trade history table: a day, then rows of gross, %, symbol, side, lots, open, close, commission, net
  let day = null;
  const positions = [];
  let rows = 0;
  for (let i = 0; i < tokens.length; i++) {
    const d = DAY.exec(tokens[i]);
    if (d) { day = tokens[i]; continue; }
    if (!day || !SYM.test(tokens[i]) || !SIDE.test(tokens[i + 1] || "") || ![2, 3, 4, 5, 6].every(k => isNum(tokens[i + k]))) continue;
    const g = PCT.test(tokens[i - 1] || "") ? tokens[i - 2] : tokens[i - 1];
    const r = { sym: tokens[i], side: /buy|long/i.test(tokens[i + 1]) ? "buy" : "sell", lots: num(tokens[i + 2]), openP: num(tokens[i + 3]), closeP: num(tokens[i + 4]),
      comm: num(tokens[i + 5]) || 0, gross: num(g) };
    const net = num(tokens[i + 6]);
    if (!(r.lots > 0) || r.gross == null) continue;
    r.swap = r2(net - r.gross - r.comm); // not a column: whatever the net has beyond gross and commission
    rows++;
    // no times: noon on the firm's clock places it on its day; buildPasted marks it day-only
    positions.push(pos(r, `${day} 12:00:00`, `${day} 12:00:00`, { day }));
    i += 6;
  }
  return rows ? { positions, rows, format: "fn-table", firm: "FundedNext" } : null;
};

// ── BrightFunded ──
// Its trade history table: Trade (#7600000), Action, Symbol (XAU/USD), Volume, Open Time, Close Time, Open Price, Close
// Price, Profit, then a "PNL Card" column that copies as nothing or "undefined". Volume is in units: lots × the contract
// (10 of gold is 0.1 lots, 200000 of a pair 2). Times are to the minute, day first, 24-hour with a stray AM/PM
// ("05.11.2026 14:20 PM"), on the clock of the device you looked at it on (opts.clock "local", the default here), or the
// firm's ("server"). Prices carry their currency ($4,000.00, ¥150.000). The profit is after commission (and any swap):
// the price move comes from the prices and whatever the profit has beyond it is the commission, or the swap when it adds.
// The trade number is the MT5 position's, so the report finds the trade whatever the clock.
const BF_ID = /^#\d+$/;
const BF_SYM = /^[A-Za-z][A-Za-z0-9./+_#-]{1,15}$/;
const contractOf = (sym) => symbolInfo(sym)?.contract ?? (/^[A-Z]{6}$/.test(sym) ? 100000 : 1); // a pair not in the list: 100,000
const brightFunded = (tokens, { tz, clock, utcOf }) => {
  const raw = [];
  for (let i = 0; i + 8 < tokens.length; i++) {
    if (!BF_ID.test(tokens[i]) || !SIDE.test(tokens[i + 1]) || !BF_SYM.test(tokens[i + 2]) || !isDate(tokens[i + 4]) || !isDate(tokens[i + 5])) continue;
    const r = { ticket: tokens[i].slice(1), side: /buy|long/i.test(tokens[i + 1]) ? "buy" : "sell", raw: tokens[i + 2], sym: canonSymbol(tokens[i + 2]), vol: num(tokens[i + 3]),
      open: tokens[i + 4], close: tokens[i + 5], openP: num(tokens[i + 6]), closeP: num(tokens[i + 7]), profit: num(tokens[i + 8]) };
    if (!(r.vol > 0) || r.openP == null || r.closeP == null || r.profit == null) continue;
    raw.push(r);
    i += 8;
  }
  if (!raw.length) return null;
  // Day first, as BrightFunded shows it, unless a date can only be month-first (10/13/2026)
  const parts = raw.flatMap(r => [r.open, r.close]).map(s => DT.exec(s)).filter(Boolean);
  const mdy = parts.some(m => +m[2] > 12) && !parts.some(m => +m[1] > 12);
  const when = (s) => {
    const m = DT.exec(s);
    if (!m) return null;
    let h = +m[4];
    if (m[7] && h <= 12) h = (h % 12) + (/pm/i.test(m[7]) ? 12 : 0); // "18:35 PM" is already 24-hour
    const [d, mo] = mdy ? [+m[2], +m[1]] : [+m[1], +m[2]];
    if (clock === "server") return `${m[3]}-${pad(mo)}-${pad(d)} ${pad(h)}:${m[5]}:00`;
    return srvOfUtc(utcOf(+m[3], mo, d, h, +m[5]), tz);
  };
  const positions = raw.map(r => {
    const lots = Math.round(r.vol / contractOf(r.sym) * 1e6) / 1e6;
    const pv = pointValue(r.sym, r.closeP);
    const move = pv != null ? r2((r.side === "buy" ? 1 : -1) * (r.closeP - r.openP) * lots * pv) : null;
    // what the profit has beyond the price move: commission (and swap); past a believable size, the prices can't be
    // the whole story (closed in parts): the profit is taken as it is
    const extra = move != null ? r2(r.profit - move) : null;
    const fits = extra != null && Math.abs(extra) <= lots * 100 + 1;
    const gross = fits ? move : r.profit;
    return { id: `bf:${r.ticket}`, ticket: r.ticket, raw: r.raw, sym: r.sym, side: r.side, vol: lots, openT: when(r.open), openP: r.openP, sl: null, tp: null,
      closeT: when(r.close), closeP: fits ? r.closeP : avgExit({ ...r, lots }, r.profit), comm: fits ? Math.min(0, extra) : 0, fee: 0, swap: fits ? Math.max(0, extra) : 0, profit: gross };
  }).filter(p => p.openT && p.closeT && p.closeT >= p.openT);
  return { positions, rows: raw.length, dmy: !mdy, format: "bf-table", firm: "BrightFunded" };
};

/** Pasted positions → trades for one account, grouped the way the MT5 report's are */
export const buildPasted = (parsed, { account, tz = "ny" }) => {
  const report = { login: "paste", positions: parsed.positions, orders: new Map(), deals: [] };
  const byId = new Map(parsed.positions.map(p => [p.id, p]));
  return buildTrades(report, { account, tz }).map(t => {
    const ps = t.positions.map(id => byId.get(id) || {});
    const tickets = ps.map(p => p.ticket).filter(Boolean);
    const out = { ...t, id: `paste_${account}_${hash(t.positions.join("+"))}`, source: "paste", login: "", ...(tickets.length ? { tickets } : {}) };
    const day = ps.every(p => p.day) ? ps[0].day : null;
    if (!day) return out;
    // only the day is known: no times, so no firm-clock stamps and no quick trades
    const undated = (l) => ({ ...l, date: day, time: "" });
    return { ...out, date: day, exitDate: day, entryTime: "", exitTime: "", srvOpen: "", srvClose: "", quick: 0, entryLegs: out.entryLegs.map(undated), exitLegs: out.exitLegs.map(undated) };
  });
};
