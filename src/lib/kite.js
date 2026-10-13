import { pad2 } from "./dates.js";
import { reflagAll } from "./flags.js";

export const ENGINE_VERSION = 3; // bump when the Kite position builder changes, to rebuild stored positions once

export const rebuildKite = (trades, fills, ignored, settings) => {
  const skip = new Set(ignored);
  const base = trades.filter(t => !(t.source === "kite_import" && !t.fillKeys)); // old-importer trades are replaced
  return reflagAll(mergeKitePositions(base, buildKitePositions(fills.filter(f => f.source === "kite" && !skip.has(f.key)))), settings);
};

// Kite's tradebook CSV names F&O fills NSE/BSE + segment FO; the Kite API names the same fills NFO/BFO.
// Both now become NFO/BFO, so a fill that arrives both ways (daily sync, then a CSV upload) is counted once.
// Older data is renamed in place (and any fill already counted twice is dropped) whenever it's loaded.
const KITE_FO_EXCH = { NSE: "NFO", BSE: "BFO" };
const kiteExchange = (exchange, segment, sym) => {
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
const expiryFromSymbol = (sym) => {
  const m = /(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(?:FUT|\d+(?:\.\d+)?(?:CE|PE))$/i.exec(sym || '');
  if (!m) return '';
  const y = 2000 + +m[1], mo = MONTHS[m[2].toUpperCase()];
  return `${y}-${pad2(mo)}-${pad2(new Date(y, mo, 0).getDate())}`;
};

// One CSV row = one fill. Rows without a trade id get a content-based key so re-uploads still dedupe.
export const parseKiteCsvFills = (csvText) => {
  const lines = csvText.replace(/\r/g, '').trim().split('\n');
  const headers = lines[0].split(',').map(h => h.trim().replace(/"/g, '').toLowerCase().replace(/ /g, '_'));
  const out = [];
  lines.slice(1).forEach((line, idx) => {
    if (!line.trim()) return;
    const vals = line.split(',').map(v => v.trim().replace(/"/g, ''));
    const r = Object.fromEntries(headers.map((h, i) => [h, vals[i] || '']));
    const sym = r.symbol || r.tradingsymbol || r.trading_symbol || '';
    const qty = Math.abs(+r.quantity || 0), price = +r.price || 0;
    if (!sym || !qty || !price) return;
    const tt = (r.trade_type || r.transaction_type || '').toUpperCase();
    const side = (tt === 'B' || tt === 'BUY') ? 'buy' : 'sell';
    const dt = r.order_execution_time || r.trade_date || '';
    const date = (r.trade_date || dt).slice(0, 10);
    const time = dt.length > 10 ? dt.slice(11, 16) : '00:00';
    const tid = r.trade_id || `${sym}|${r.order_id}|${dt}|${side}|${qty}|${price}|${idx}`;
    const expiry = /^\d{4}-\d{2}-\d{2}/.test(r.expiry_date || '') ? r.expiry_date.slice(0, 10) : '';
    const exchange = kiteExchange(r.exchange, r.segment, sym);
    out.push({ key: fillKey('kite', exchange, tid), source: 'kite', sym, side, qty, price, date, time, ts: dt || date, orderId: r.order_id || tid, exchange, segment: r.segment || '', expiry });
  });
  return out;
};

// Rebuild positions from fills: collapse each order into one leg, then walk legs FIFO per symbol.
export const buildKitePositions = (fills) => {
  const legsBySym = {};
  const orders = {};
  fills.forEach(f => {
    const k = `${f.sym}|${f.orderId}|${f.side}`;
    const o = orders[k] = orders[k] || { sym: f.sym, side: f.side, qty: 0, val: 0, date: f.date, time: f.time, ts: f.ts, keys: [], segment: f.segment, exchange: f.exchange, expiry: f.expiry || '' };
    if (!o.expiry && f.expiry) o.expiry = f.expiry;
    o.qty += f.qty; o.val += f.qty * f.price; o.keys.push(f.key);
    if ((f.ts || '') < (o.ts || '')) { o.ts = f.ts; o.date = f.date; o.time = f.time; }
  });
  Object.values(orders).forEach(o => { (legsBySym[o.sym] = legsBySym[o.sym] || []).push({ ...o, price: o.val / o.qty }); });

  const positions = [];
  Object.entries(legsBySym).forEach(([sym, legs]) => {
    legs.sort((a, b) => (a.ts || a.date).localeCompare(b.ts || b.date));
    const lot = 1; // Kite tradebook quantities are already in units (shares, kg, barrels) — never multiply by lot size
    let pos = null;
    const expiryOf = () => [...legs].map(l => l.expiry).find(Boolean) || expiryFromSymbol(sym);
    const r2 = n => Math.round(n * 100) / 100;
    const legOut = l => ({ qty: l.qty, price: r2(l.price), date: l.date, time: l.time });
    const make = (id, keys, entryLegs, exitLegs, dir, qty, avgE, avgX, open) => ({
      id, tradeId: keys[0], fillKeys: keys,
      date: entryLegs[0].date, entryTime: entryLegs[0].time,
      exitDate: exitLegs.length ? exitLegs[exitLegs.length - 1].date : '',
      market: sym, stockName: sym, segment: kiteIsOpt(sym) ? 'FO' : (entryLegs[0].segment || 'COM'), exchange: entryLegs[0].exchange || '',
      direction: dir, entry: String(r2(avgE)), exitPrice: avgX ? String(r2(avgX)) : '',
      qty: String(r2(qty)), openQty: open ? r2(open) : 0, multiplier: lot,
      status: open ? 'Open' : 'Closed',
      pnl: avgX ? r2((dir === 'Long' ? avgX - avgE : avgE - avgX) * (open ? 0 : qty) * lot) : 0,
      isOption: kiteIsOpt(sym), source: 'kite_import', platform: 'Kite', expiry: expiryOf(),
      entryLegs: entryLegs.map(legOut), exitLegs: exitLegs.map(legOut),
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
// (stop, grade, mood, notes…) from any old position that shares one of its fills.
const KITE_COMPUTED = ['tradeId', 'fillKeys', 'date', 'entryTime', 'exitDate', 'market', 'stockName', 'segment', 'exchange', 'direction', 'entry', 'exitPrice', 'qty', 'openQty', 'multiplier', 'status', 'pnl', 'isOption', 'source', 'platform', 'expiry', 'entryLegs', 'exitLegs'];
const mergeKitePositions = (trades, rebuilt) => {
  const others = trades.filter(t => t.source !== 'kite_import');
  const oldKite = trades.filter(t => t.source === 'kite_import' && t.fillKeys);
  const byKey = {};
  oldKite.forEach(t => t.fillKeys.forEach(k => { byKey[k] = t; }));
  const byId = new Map(oldKite.map(t => [t.id, t]));
  const used = new Set();
  const merged = rebuilt.map(p => {
    // Same id first; otherwise any old position sharing a fill. Review work is inherited either way,
    // but each old id is reused once so a partly-closed split never produces duplicate ids.
    const sameId = byId.get(p.id);
    const prev = sameId || p.fillKeys.map(k => byKey[k]).find(Boolean);
    const base = prev ? Object.fromEntries(Object.entries(prev).filter(([k]) => !KITE_COMPUTED.includes(k))) : { stopLoss: '', target: '', setupTag: '', checklist: {}, mistakeTag: null };
    const id = prev && !used.has(prev.id) && (sameId || !rebuilt.some(q => q !== p && q.id === prev.id)) ? prev.id : p.id;
    used.add(id);
    return { ...base, ...p, id };
  });
  return [...merged, ...others];
};
