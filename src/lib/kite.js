import { cmp, pad2 } from "./dates.js";
import { isCovered, segOf } from "./coverage.js";
import { reflagAll } from "./flags.js";
import { fillReview } from "./trades.js";

// The thing you actually traded, without the contract: DIXON26OCTFUT → DIXON, NIFTY26OCT25000CE → NIFTY,
// NIFTY2660923900CE (weekly: YY + M + DD + strike) → NIFTY, SILVERM26JUNFUT → SILVERM. Anything else stays as is.
export const underlyingOf = (sym) => {
  const s = String(sym || "").trim();
  const monthly = /^(.+?)\d{2}(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(?:FUT|\d+(?:\.\d+)?(?:CE|PE))$/i.exec(s);
  if (monthly) return monthly[1].toUpperCase();
  const weekly = /^([A-Z]+)\d{2}[1-9OND]\d{2}\d+(?:\.\d+)?(?:CE|PE)$/i.exec(s);
  if (weekly) return weekly[1].toUpperCase();
  return s;
};

export const ENGINE_VERSION = 5; // bump when the Kite position builder changes, to rebuild stored positions once

export const rebuildKite = (trades, fills, ignored, settings, report = null) => {
  const base = trades.filter(t => !(t.source === "kite_import" && !t.fillKeys)); // old-importer trades are replaced
  const { flow, byKey, gone } = streamOf(fills, ignored, settings, report);
  const built = buildKitePositions(flow).filter(p => !isInvestment(p, byKey) && !gone(p));
  return reflagAll(mergeKitePositions(base, built), settings);
};
const streamOf = (fills, ignored, settings, report = null) => {
  const skip = new Set(ignored);
  // A day a tradebook covers is settled by its real fills: an exit typed there gives way (an expiry settlement stays:
  // no tradebook has it). coverage.js
  const cov = settings?.kiteCoverage;
  const replaced = (f) => isStandInExit(f) && !f.atExpiry && isCovered(cov, segOf(f), f.date);
  const real = fills.filter(f => f.source === "kite" && !skip.has(f.key) && !replaced(f));
  // A carried position you deleted stays deleted. In its contract the deleted fills are built too, so the deleted
  // record still accounts for what you held (the next day's carried record isn't a new position) and the deleted exit
  // still closes it (later trades in the contract stand on their own); then every position made only of deleted fills,
  // or holding the deleted carried record, stays out
  const carries = fills.filter(f => f.source === CARRY && f.product !== "CNC");
  const goneSyms = new Set(carries.filter(f => skip.has(f.key)).map(f => f.sym));
  const stream = goneSyms.size ? fills.filter(f => f.source === "kite" && !replaced(f) && (!skip.has(f.key) || goneSyms.has(f.sym))) : real;
  const live = goneSyms.size ? carries.filter(f => !skip.has(f.key) || goneSyms.has(f.sym)) : carries.filter(f => !skip.has(f.key));
  const byKey = new Map(stream.map(f => [f.key, f]));
  const gone = (p) => goneSyms.has(p.stockName) && (p.fillKeys.every(k => skip.has(k)) || p.fillKeys.some(k => skip.has(k) && /^carry:/.test(k)));
  return { flow: reconcileKite(stream, live, { answers: settings?.kiteAnswers, report }), byKey, gone };
};
/** The Kite fills as the journal settles them (real, carried-in gaps, typed exits still needed): month checks read it */
export const kiteFlow = (fills, ignored, settings) => streamOf(fills, ignored, settings).flow;
/** Typed exits Kite's later record disagrees with, where no tradebook settles it: asked as one question each */
export const kiteConflicts = (fills, ignored, settings) => { const r = []; streamOf(fills, ignored, settings, r); return r; };

// ── Exits added by hand ──
// An exit Kite never sent, added to a Kite position by hand: an expiry settlement or a close outside the synced days
// (the Open positions row), or the exit of the same trade you logged yourself (twins.js). Real fills win: once an
// upload brings the fill that closes the position, the stand-in steps aside (or keeps only the part still open), so a
// position is never closed twice and the second exit never opens a phantom one. A stand-in closes only a position
// that was open by its time; one opened later is left alone.
export const isStandInExit = (f) => f.via === "settlement" || f.via === "logged" || /^(settle|logged):/.test(f.key || "");
export const trimStandIns = (fills) => {
  const stand = fills.filter(isStandInExit);
  if (!stand.length) return fills;
  const open = buildKitePositions(fills.filter(f => !isStandInExit(f))).filter(p => p.status === "Open")
    .sort((a, b) => cmp(`${a.date}T${a.entryTime || "00:00"}`, `${b.date}T${b.entryTime || "00:00"}`));
  const room = new Map(open.map(p => [p, +p.openQty || +p.qty || 0]));
  const keep = new Map();
  for (const s of [...stand].sort((a, b) => cmp(a.ts || a.date, b.ts || b.date))) {
    const dir = s.side === "buy" ? "Short" : "Long", at = s.ts || s.date;
    let left = +s.qty || 0;
    for (const p of open) {
      if (left <= 1e-7) break;
      if (p.stockName !== s.sym || p.direction !== dir || `${p.date}T${p.entryTime || "00:00"}` > at) continue;
      const q = Math.min(left, room.get(p));
      if (q > 1e-7) { room.set(p, room.get(p) - q); left -= q; }
    }
    const used = (+s.qty || 0) - left;
    if (used > 1e-7) keep.set(s.key, used);
  }
  return fills.flatMap(f => !isStandInExit(f) ? [f] : !keep.has(f.key) ? [] : Math.abs(keep.get(f.key) - f.qty) < 1e-7 ? [f] : [{ ...f, qty: keep.get(f.key) }]);
};

// ── Carried-in records and exits added by hand, together ──
// Kite's carried-in record is the truth about what you held at a day's open; an exit added by hand is a stand-in that
// steps aside once real fills close the position. The two meet: a stand-in counted in "what you held" would make a
// carried-in record look short of it and invent an entry nobody took (a 500 position read as 1,500, then asked to be
// closed again: an exit typed for a position real fills had already closed). So the carried-in gaps are worked out
// only with the stand-ins still needed, and which ones are needed depends on those gaps. Both are settled together,
// from real fills alone first, until they agree (two rounds in practice).
// An answer belongs to one typed exit: its key (contract, day, quantity) and its price, so a re-typed one is asked again
const answerKey = (s) => `${s.key}@${s.price}`;
export const reconcileKite = (fills, carries, { answers = null, report = null } = {}) => {
  const stand = fills.filter(isStandInExit);
  if (!stand.length) return trimStandIns(withCarries(fills, carries));
  let asks = new Map(); // the typed exits whose later record still disagrees after all that (reported once, from the last round)
  const real = fills.filter(f => !isStandInExit(f));
  const gapsOf = (base) => withCarries(base, carries).filter(f => f.carried && f.source === CARRY);
  const sig = (list) => list.map(f => `${f.key}:${f.qty}`).sort().join("|");
  const sgn = (f) => (f.side === "buy" ? 1 : -1) * (+f.qty || 0);
  const at = (f) => f.ts || f.date;
  // Kite's next carried-in record outranks a typed exit, but only where real fills between the typed day and the record
  // close part of the earlier position: then Kite still holding more than the journal means the
  // typed exit claimed more than was closed (a full close typed, half of it real), and it gives way by at most that much. With no real fills there, the record may be a new position opened
  // on a missed day: the typed exit stands and the gap is added (no guessing from prices).
  const byCarry = (kept) => kept.map(s => {
    const c = carries.filter(x => x.sym === s.sym && x.date > s.date).sort((a, b) => a.date.localeCompare(b.date))[0];
    if (!c) return s;
    const held = [...real, ...kept].filter(f => f.sym === s.sym && at(f) < c.date).reduce((n, f) => n + sgn(f), 0);
    const short = s.side === "sell" ? sgn(c) - held : held - sgn(c); // what Kite still held beyond what the journal thinks
    if (short <= 1e-7) return s;
    // Your answer settles it: "old" — Kite still held part of the position the typed exit closed; "new" — a position
    // opened on a day the sync missed (the typed exit stands, the gap is added)
    const said = answers?.[answerKey(s)];
    if (said === "new") return s;
    if (said === "old") { const rest = s.qty - Math.min(s.qty, short); return rest > 1e-7 ? { ...s, qty: rest } : null; }
    // Only real fills that close the earlier position are proof: a closing fill first undoes what was opened inside the
    // window (a scalp in and out proves nothing), and an add inside the window doesn't hide a real close
    let inside = 0, closing = 0;
    for (const f of real.filter(f => f.sym === s.sym && f.date >= s.date && f.date < c.date).sort((x, y) => at(x).localeCompare(at(y)))) {
      const q = +f.qty || 0;
      if (f.side === s.side) { const undo = Math.min(inside, q); inside -= undo; closing += q - undo; } else inside += q;
    }
    // What real fills explain of Kite's holding: the real closes the typed exit duplicated, and real adds still open
    // (with no real close in the window, nothing: Kite's extra may be a position opened on a missed day)
    const cut = closing > 1e-7 ? Math.min(s.qty, short, closing + inside) : 0;
    const left = s.qty - cut;
    // Still more held than the typed exit leaves, and nothing to tell the two stories apart: ask
    if (left > 1e-7 && short - cut > 1e-7) asks.set(s.key, { key: answerKey(s), sym: s.sym, exchange: s.exchange, side: s.side, typedDate: s.date, typedQty: s.qty, carryDate: c.date, kiteQty: Math.abs(sgn(c)) });
    if (!cut) return s;
    return left > 1e-7 ? { ...s, qty: left } : null;
  }).filter(Boolean);
  let gaps = gapsOf(real), kept = null;
  for (let i = 0; i < 6; i++) {
    asks = new Map();
    kept = byCarry(trimStandIns([...real, ...gaps, ...stand]).filter(isStandInExit));
    const next = gapsOf([...real, ...kept]);
    if (sig(next) === sig(gaps)) break;
    gaps = next;
  }
  if (report) report.push(...asks.values());
  return trimStandIns([...real, ...gaps, ...kept]);
};

// ── Investments aren't trades ──
// Stocks bought for delivery are your long-term holdings (the Investments tab, from Kite's holdings), not trades: you
// don't swing-trade in delivery. So an equity position is a trade only when it's opened and closed the same day, or
// its orders were intraday (MIS). Everything else — a delivery buy, or selling shares you've held (which would
// otherwise read as a short nobody took) — stays out of the journal; its fills are kept.
const EQUITY_EXCH = new Set(["NSE", "BSE"]);
export const isInvestment = (p, byKey) => {
  if (!EQUITY_EXCH.has(String(p.exchange || "").toUpperCase()) || p.isOption || /FUT$/i.test(p.stockName || "")) return false;
  const fills = (p.fillKeys || []).map(k => byKey.get(k)).filter(Boolean);
  if (fills.some(f => f.product === "MIS")) return false;
  return !(p.status === "Closed" && p.exitDate === p.date);
};
export const hasKiteFills = (fills) => fills.some(f => f.source === "kite" || f.source === CARRY);

// ── Positions carried in from before your history here ──
// Kite's sync only has the day's fills, so a position opened on a day that never synced (or before you started) has no
// opening fill here, and selling it would read as opening a short. Each sync records what Kite says you carried into
// that day (`kite_carry`: symbol, side, quantity, Kite's traded price for it). Where the fills before that day don't
// account for it, the gap becomes an entry at Kite's price, dated the day it was seen carried (the true date isn't
// known) and marked `carried`. Real fills win: once a tradebook upload brings the opening fill, the gap is gone and so
// is the stand-in entry.
export const CARRY = "kite_carry";
export const carryKey = (exchange, sym, date) => `carry:${String(exchange || "").toUpperCase()}:${sym}:${date}`;
export const carryFills = (carried, date) => (carried || []).filter(c => c && c.sym && +c.qty > 0 && +c.price > 0 && (c.side === "buy" || c.side === "sell") && String(c.product || "").toUpperCase() !== "CNC") // delivery: an investment
  .map(c => {
    const key = carryKey(c.exchange, c.sym, date);
    return { key, source: CARRY, sym: c.sym, side: c.side, qty: +c.qty, price: +c.price, date, time: "00:00", ts: `${date}T00:00:00`, orderId: key,
      exchange: String(c.exchange || "").toUpperCase(), segment: c.segment || "", ...(c.from && c.from !== "traded" ? { priceFrom: c.from } : {}) };
  });
const withCarries = (fills, carries) => {
  if (!carries.length) return fills;
  const out = [...fills];
  const bySym = new Map();
  for (const c of [...carries].sort((a, b) => cmp(a.date, b.date))) { if (!bySym.has(c.sym)) bySym.set(c.sym, []); bySym.get(c.sym).push(c); }
  for (const [sym, list] of bySym) {
    const mine = fills.filter(f => f.sym === sym), added = [];
    for (const c of list) {
      const held = [...mine, ...added].filter(f => f.date < c.date).reduce((s, f) => s + (f.side === "buy" ? f.qty : -f.qty), 0);
      const want = c.side === "buy" ? c.qty : -c.qty, gap = want - held;
      if (Math.abs(gap) < 1e-7 || Math.sign(gap) !== Math.sign(want)) continue; // explained (or a missing exit: not guessed)
      const g = { ...c, qty: Math.abs(gap), carried: true };
      added.push(g); out.push(g);
    }
  }
  return out;
};

// Kite's tradebook CSV names F&O fills NSE/BSE + segment FO; the Kite API names the same fills NFO/BFO.
// Both now become NFO/BFO, so a fill that arrives both ways (daily sync, then a CSV upload) is counted once.
// Older data is renamed in place (and any fill already counted twice is dropped) whenever it's loaded.
const KITE_FO_EXCH = { NSE: "NFO", BSE: "BFO" };
export const kiteExchange = (exchange, segment, sym) => {
  const e = String(exchange || "").toUpperCase();
  if (!KITE_FO_EXCH[e]) return e;
  const fo = segment ? /^(FO|NFO|BFO)$/i.test(segment) : /(FUT|\d(CE|PE))$/i.test(sym || "");
  return fo ? KITE_FO_EXCH[e] : e;
};
export const normalizeKiteData = (data, settings) => {
  const fills = Array.isArray(data.fills) ? data.fills : [], ignored = Array.isArray(data.ignored) ? data.ignored : [];
  const trades = Array.isArray(data.trades) ? data.trades : [];
  const ren = {}, seen = new Map();
  let touched = false;
  for (const f of fills) {
    let g = f;
    if (f && f.source === "kite") {
      const ex = kiteExchange(f.exchange, f.segment, f.sym);
      if (ex !== String(f.exchange || "").toUpperCase()) {
        const key = /^kite:[^:]*:/.test(f.key) ? f.key.replace(/^kite:[^:]*:/, `kite:${ex}:`) : f.key;
        if (key !== f.key) ren[f.key] = key;
        g = { ...f, key, exchange: ex }; touched = true;
      }
    }
    if (g && !seen.has(g.key)) seen.set(g.key, g); else touched = true;
  }
  if (!touched) return { trades, fills, ignored };
  const rk = (k) => ren[k] || k;
  const nFills = [...seen.values()], nIgnored = [...new Set(ignored.map(rk))];
  const renamed = trades.map(t => t.fillKeys ? { ...t, fillKeys: [...new Set(t.fillKeys.map(rk))], tradeId: rk(t.tradeId) } : t);
  return { fills: nFills, ignored: nIgnored, trades: rebuildKite(renamed, nFills, nIgnored, settings) };
};

// Every broker fill is stored once, keyed by exchange + trade id. Positions are rebuilt from
// fills with FIFO, so a CSV upload and a daily sync can overlap without double-counting.
const kiteIsOpt = (s) => /\d+(CE|PE)$/i.test(s);
const fillKey = (src, exchange, tradeId) => `${src}:${(exchange || '').toUpperCase()}:${tradeId}`;
const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
// Monthly F&O / MCX symbols carry their expiry month (CRUDEOIL26NOVFUT, NIFTY26OCT25000CE). Without an exact date we
// treat the contract as expired only after the last day of that month — never too early.
export const expiryFromSymbol = (sym) => {
  const m = /(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(?:FUT|\d+(?:\.\d+)?(?:CE|PE))$/i.exec(sym || '');
  if (!m) return '';
  const y = 2000 + +m[1], mo = MONTHS[m[2].toUpperCase()];
  return `${y}-${pad2(mo)}-${pad2(new Date(y, mo, 0).getDate())}`;
};

// ── Tradebook CSV ──
// Quoted fields ("1,234.50"), Windows line endings and a byte-order mark are all handled.
export const splitCsvLine = (line) => {
  const out = []; let cur = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else quoted = false; }
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { out.push(cur.trim()); cur = ""; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
};
// Dates as Kite writes them (2026-05-27, 2026-05-27T09:40:07) or as Excel re-saves them (27-05-2026, 27/05/2026 09:40).
// Day-first is assumed for d/m/y (India); a month above 12 means the file is month-first and is read that way.
const validYmd = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return y >= 2000 && y <= 2100 && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};
export const parseDateTime = (raw) => {
  const v = String(raw || "").trim();
  const time = (h, mi, se) => h != null ? `${pad2(+h)}:${mi}:${se || "00"}` : "";
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(v);
  if (m && validYmd(+m[1], +m[2], +m[3])) return { date: `${m[1]}-${pad2(+m[2])}-${pad2(+m[3])}`, time: time(m[4], m[5], m[6]) };
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[T ]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(v);
  if (m) {
    let d = +m[1], mo = +m[2];
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    if (validYmd(+m[3], mo, d)) return { date: `${m[3]}-${pad2(mo)}-${pad2(d)}`, time: time(m[4], m[5], m[6]) };
  }
  return null;
};
const SIDES = { B: "buy", BUY: "buy", S: "sell", SELL: "sell" };

// One CSV row = one fill. Rows without a trade id get a content-based key so re-uploads still dedupe.
// Returns { fills, skipped: [{ row, reason }], missing: [required columns not found] }.
export const parseKiteCsv = (csvText) => {
  const lines = String(csvText || "").replace(/^\uFEFF/, "").replace(/\r/g, "").split("\n").filter(l => l.trim());
  if (!lines.length) return { fills: [], skipped: [], missing: ["header"] };
  const headers = splitCsvLine(lines[0]).map(h => h.replace(/"/g, "").toLowerCase().replace(/[\s-]+/g, "_"));
  const has = (...names) => names.some(n => headers.includes(n));
  const missing = [
    !has("symbol", "tradingsymbol", "trading_symbol") && "symbol",
    !has("trade_type", "transaction_type") && "trade_type",
    !has("quantity") && "quantity",
    !has("price") && "price",
    !has("trade_date", "order_execution_time") && "trade_date",
  ].filter(Boolean);
  if (missing.length) return { fills: [], skipped: [], missing };
  const fills = [], skipped = [];
  lines.slice(1).forEach((line, idx) => {
    const vals = splitCsvLine(line);
    const r = Object.fromEntries(headers.map((h, i) => [h, vals[i] ?? ""]));
    const row = idx + 2; // spreadsheet row number, counting the header
    const sym = (r.symbol || r.tradingsymbol || r.trading_symbol || "").trim();
    const qty = Math.abs(+String(r.quantity).replace(/,/g, "") || 0), price = +String(r.price).replace(/,/g, "") || 0;
    const side = SIDES[String(r.trade_type || r.transaction_type || "").trim().toUpperCase()];
    const exec = parseDateTime(r.order_execution_time);
    const day = parseDateTime(r.trade_date) || exec;
    const reason = !sym ? "no symbol" : !side ? "no buy/sell" : !(qty > 0) ? "no quantity" : !(price > 0) ? "no price" : !day ? `unreadable date "${r.trade_date || r.order_execution_time}"` : null;
    if (reason) { skipped.push({ row, reason }); return; }
    const date = day.date;
    const time = exec && exec.date === date && exec.time ? exec.time.slice(0, 5) : "00:00";
    const ts = exec && exec.time ? `${exec.date}T${exec.time}` : date;
    const tid = r.trade_id || `${sym}|${r.order_id}|${ts}|${side}|${qty}|${price}|${idx}`;
    const exp = parseDateTime(r.expiry_date);
    const exchange = kiteExchange(r.exchange, r.segment, sym);
    fills.push({ key: fillKey("kite", exchange, tid), source: "kite", sym, side, qty, price, date, time, ts, orderId: r.order_id || tid, exchange, segment: r.segment || "", expiry: exp ? exp.date : "" });
  });
  return { fills, skipped, missing: [] };
};

// Exact charges for one order (from Kite's charges API) arrive on its fills as `oc`. A position's share of an order's
// charges follows the quantity it used from that order.
const CHARGE_KEYS = ['total', 'brokerage', 'stt', 'exchange', 'sebi', 'gst', 'stamp'];
const validOc = (oc) => !!oc && typeof oc === 'object' && +oc.total >= 0 && CHARGE_KEYS.every(k => isFinite(+oc[k] || 0));

// Rebuild positions from fills: collapse each order into one leg, then walk legs FIFO per symbol.
export const buildKitePositions = (fills) => {
  const legsBySym = {};
  const orders = {};
  fills.forEach(f => {
    const k = `${f.sym}|${f.orderId}|${f.side}`;
    const o = orders[k] = orders[k] || { sym: f.sym, side: f.side, qty: 0, val: 0, date: f.date, time: f.time, ts: f.ts, keys: [], segment: f.segment, exchange: f.exchange, expiry: f.expiry || '', oc: undefined, carried: !!f.carried, atExpiry: !!f.atExpiry };
    if (!o.expiry && f.expiry) o.expiry = f.expiry;
    o.qty += f.qty; o.val += f.qty * f.price; o.keys.push(f.key);
    // every fill of the order must carry the charges, or the order counts as estimated
    o.oc = o.oc === null ? null : validOc(f.oc) ? (o.oc || f.oc) : null;
    if ((f.ts || '') < (o.ts || '')) { o.ts = f.ts; o.date = f.date; o.time = f.time; }
  });
  Object.values(orders).forEach(o => { (legsBySym[o.sym] = legsBySym[o.sym] || []).push({ ...o, oq: o.qty, price: o.val / o.qty }); });

  const positions = [];
  Object.entries(legsBySym).forEach(([sym, legs]) => {
    legs.sort((a, b) => cmp(a.ts || a.date, b.ts || b.date));
    const lot = 1; // Kite tradebook quantities are already in units (shares, kg, barrels) — never multiply by lot size
    let pos = null;
    const expiryOf = () => [...legs].map(l => l.expiry).find(Boolean) || expiryFromSymbol(sym);
    const r2 = n => Math.round(n * 100) / 100;
    // settling at expiry (entered on the dashboard) isn't an order: no brokerage on it (charges.js)
    const legOut = l => ({ qty: l.qty, price: r2(l.price), date: l.date, time: l.carried ? '' : l.time, ...(l.carried ? { carried: true } : {}), ...(l.atExpiry ? { atExpiry: true } : {}) });
    // This position's share of its orders' exact charges: entries scaled to the quantity it closed, exits as used
    const exactOf = (entryLegs, exitLegs, qty) => {
      const legs = [...entryLegs, ...exitLegs];
      if (!legs.length || legs.some(l => !l.oc || !(l.oq > 0))) return undefined;
      const eQty = entryLegs.reduce((s, l) => s + l.qty, 0);
      const k = eQty > 0 ? qty / eQty : 0;
      const out = Object.fromEntries(CHARGE_KEYS.map(c => [c, 0]));
      const add = (l, share) => CHARGE_KEYS.forEach(c => { out[c] += (+l.oc[c] || 0) * share; });
      entryLegs.forEach(l => add(l, l.qty / l.oq * k));
      exitLegs.forEach(l => add(l, l.qty / l.oq));
      CHARGE_KEYS.forEach(c => { out[c] = r2(out[c]); });
      return out;
    };
    const make = (id, keys, entryLegs, exitLegs, dir, qty, avgE, avgX, open) => ({
      id, tradeId: keys[0], fillKeys: keys,
      date: entryLegs[0].date, entryTime: entryLegs[0].carried ? '' : entryLegs[0].time, carriedIn: entryLegs[0].carried ? true : undefined,
      exitDate: exitLegs.length ? exitLegs[exitLegs.length - 1].date : '',
      market: sym, stockName: sym, segment: kiteIsOpt(sym) ? 'FO' : (entryLegs[0].segment || 'COM'), exchange: entryLegs[0].exchange || '',
      // an exit at 0 (an option that expired worthless) is still an exit: the whole premium is the result
      direction: dir, entry: String(r2(avgE)), exitPrice: exitLegs.length ? String(r2(avgX)) : '',
      qty: String(r2(qty)), openQty: open ? r2(open) : 0, multiplier: lot,
      status: open ? 'Open' : 'Closed',
      pnl: exitLegs.length ? r2((dir === 'Long' ? avgX - avgE : avgE - avgX) * (open ? 0 : qty) * lot) : 0,
      isOption: kiteIsOpt(sym), source: 'kite_import', platform: 'Kite', expiry: expiryOf(),
      entryLegs: entryLegs.map(legOut), exitLegs: exitLegs.map(legOut),
      exactCharges: open ? undefined : exactOf(entryLegs, exitLegs, qty),
    });
    const emit = () => {
      if (!pos || !pos.entry.length) { pos = null; return; }
      const eQty = pos.entry.reduce((s, l) => s + l.qty, 0), xQty = pos.exit.reduce((s, l) => s + l.qty, 0);
      const avgE = pos.entry.reduce((s, l) => s + l.qty * l.price, 0) / eQty;
      const avgX = xQty ? pos.exit.reduce((s, l) => s + l.qty * l.price, 0) / xQty : 0;
      const keys = [...pos.entry, ...pos.exit].flatMap(l => l.keys);
      const baseId = 'kite_' + keys[0].replace(/[^A-Za-z0-9]/g, '_');
      if (pos.openQty <= 1e-7) {
        positions.push(make(baseId, keys, pos.entry, pos.exit, pos.dir, eQty, avgE, avgX, 0));
      } else if (xQty > 1e-7) {
        // Partly closed: book the closed part now (it's realised P&L) and keep the rest open
        positions.push(make(baseId, keys, pos.entry, pos.exit, pos.dir, xQty, avgE, avgX, 0));
        positions.push(make(baseId + '_open', pos.entry.flatMap(l => l.keys), pos.entry, [], pos.dir, pos.openQty, avgE, 0, pos.openQty));
      } else {
        positions.push(make(baseId, keys, pos.entry, [], pos.dir, eQty, avgE, 0, pos.openQty));
      }
      pos = null;
    };
    legs.forEach(leg => {
      if (!pos) { pos = { dir: leg.side === 'buy' ? 'Long' : 'Short', entry: [leg], exit: [], openQty: leg.qty }; return; }
      const adding = (pos.dir === 'Long') === (leg.side === 'buy');
      if (adding) { pos.entry.push(leg); pos.openQty += leg.qty; return; }
      const closeQty = Math.min(leg.qty, pos.openQty);
      pos.exit.push({ ...leg, qty: closeQty });
      pos.openQty -= closeQty;
      const leftover = leg.qty - closeQty;
      if (pos.openQty <= 1e-7) {
        emit();
        if (leftover > 1e-7) pos = { dir: leg.side === 'buy' ? 'Long' : 'Short', entry: [{ ...leg, qty: leftover }], exit: [], openQty: leftover };
      }
    });
    emit();
  });
  return positions;
};

// Merge rebuilt Kite positions into the trade list. A rebuilt position inherits your review work
// (stop, grade, mood, notes…) from any old position that shares one of its fills. Old positions it swallowed (the open
// part of a partial close, now closed with the rest) hand over what they had that it doesn't, so a review written on
// the part still open isn't lost when it closes.
export const KITE_COMPUTED = ['tradeId', 'fillKeys', 'carriedIn', 'date', 'entryTime', 'exitDate', 'market', 'stockName', 'segment', 'exchange', 'direction', 'entry', 'exitPrice', 'qty', 'openQty', 'multiplier', 'status', 'pnl', 'isOption', 'source', 'platform', 'expiry', 'entryLegs', 'exitLegs', 'exactCharges'];
const mergeKitePositions = (trades, rebuilt) => {
  const others = trades.filter(t => t.source !== 'kite_import');
  const oldKite = trades.filter(t => t.source === 'kite_import' && t.fillKeys);
  const byKey = {}, allByKey = new Map();
  oldKite.forEach(t => t.fillKeys.forEach(k => { byKey[k] = t; if (!allByKey.has(k)) allByKey.set(k, []); allByKey.get(k).push(t); }));
  const byId = new Map(oldKite.map(t => [t.id, t]));
  // Each rebuilt position's own old record: same id first; otherwise the old position (not already some position's by
  // id) sharing the most of its fills, an open one for an open one and a closed one for a closed one; else, as before,
  // any old position sharing a fill (a position splitting for the first time: both parts inherit its review)
  const claimed = new Set(rebuilt.map(p => byId.get(p.id)).filter(Boolean));
  const prevOf = rebuilt.map(p => {
    const same = byId.get(p.id);
    if (same) return same;
    const n = new Map();
    for (const k of p.fillKeys) for (const o of allByKey.get(k) || []) if (!claimed.has(o)) n.set(o, (n.get(o) || 0) + 1);
    let best = null, score = -1;
    for (const [o, c] of n) { const s = c * 2 + (o.status === p.status ? 1 : 0); if (s > score) { score = s; best = o; } }
    return best || p.fillKeys.map(k => byKey[k]).find(Boolean);
  });
  const someonesOwn = new Set(prevOf.filter(Boolean));
  const used = new Set();
  const merged = rebuilt.map((p, i) => {
    // Review work is inherited either way, but each old id is reused once so a partly-closed split never produces
    // duplicate ids. Old positions no rebuilt one owns any more (swallowed) hand over what they had.
    const sameId = byId.get(p.id);
    const prev = prevOf[i];
    const own = prev ? Object.fromEntries(Object.entries(prev).filter(([k]) => !KITE_COMPUTED.includes(k))) : { stopLoss: '', target: '', setupTag: '', checklist: {}, mistakeTag: null };
    const swallowed = prev ? [...new Set(p.fillKeys.flatMap(k => allByKey.get(k) || []))].filter(o => o !== prev && !someonesOwn.has(o)) : [];
    const base = fillReview(own, swallowed);
    const id = prev && !used.has(prev.id) && (sameId || !rebuilt.some(q => q !== p && q.id === prev.id)) ? prev.id : p.id;
    used.add(id);
    return { ...base, ...p, id };
  });
  return [...merged, ...others];
};
