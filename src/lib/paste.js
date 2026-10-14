// Trades copied from a prop firm's web dashboard (its trade history table) and pasted as text — the phone route, when
// the MT5 desktop report isn't at hand. The table gives, per position: symbol, buy/sell, open and close time (in the
// time zone of the device you looked at it on), open and close price, TP, SL, lots, commission and profit (after
// commission). It doesn't give position numbers, seconds, the stop you first placed (only where it ended up), partial
// closes, deposits or payouts, so the next MT5 report upgrades pasted trades in place (mt5.js mergeMt5).
//
// Columns are found from the table's header when it's pasted along; without it the order FundingPips' dashboard uses
// is assumed. Rows are positions, grouped into trades exactly as the report's are (mt5.js buildTrades).
import { buildTrades } from "./mt5.js";
import { canonSymbol, pointValue, srvOfUtc, symbolInfo } from "./prop.js";

const num = (s) => {
  const t = String(s ?? "").replace(/[\u2212\u2013]/g, "-").replace(/[$,\s\u00a0]/g, "");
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
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); };

/**
 * Pasted text → { positions, rows, dmy } (positions in the shape mt5.js uses, times on the firm's clock).
 * opts.utcOf(y, mo, d, h, mi) turns the table's local time into ms (default: this device's time zone).
 * opts.tz is the firm's server clock (prop.js SERVER_TZ).
 */
export const parsePaste = (text, { tz = "ny", utcOf = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi).getTime() } = {}) => {
  const tokens = String(text || "").split(/[\t\r\n]+/).map(s => s.trim()).filter(s => s && !/^share( trade)?$/i.test(s));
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
    // A position closed in parts shows only its last close price; the profit gives the true average exit (instruments
    // whose $ per point doesn't depend on the price: dollar-quoted pairs, metals, oil, indices)
    const sym = canonSymbol(r.sym), info = symbolInfo(sym), pv = info && !(info.kind === "fx" && !sym.endsWith("USD")) ? pointValue(sym, r.closeP) : null;
    let closeP = r.closeP;
    if (pv && r.lots > 0) {
      const avg = Math.round((r.openP + (r.side === "buy" ? 1 : -1) * gross / (r.lots * pv)) * 1e5) / 1e5;
      if (Math.abs(avg - r.closeP) > 1e-9 && Math.abs(avg - r.closeP) <= r.closeP * 0.002) closeP = avg;
    }
    const base = `${canonSymbol(r.sym)}|${r.side}|${openMs}|${r.lots}|${r.openP}`;
    const n = (seen.get(base) || 0) + 1; seen.set(base, n);
    return {
      id: n > 1 ? `${base}#${n}` : base, raw: r.sym, sym, side: r.side, vol: r.lots,
      openT: srvOfUtc(openMs, tz), openP: r.openP, sl: r.sl || null, tp: r.tp || null, closeT: srvOfUtc(closeMs, tz), closeP,
      // the table's profit is after commission (and any swap): the price move alone is profit − commission − swap
      comm: r.comm, fee: 0, swap: r.swap, profit: gross,
    };
  }).filter(p => p.openT && p.closeT && p.closeT >= p.openT);
  return { positions, rows: raw.length, dmy };
};

/** Pasted positions → trades for one account, grouped the way the MT5 report's are */
export const buildPasted = (parsed, { account, tz = "ny" }) => {
  const report = { login: "paste", positions: parsed.positions, orders: new Map(), deals: [] };
  return buildTrades(report, { account, tz }).map(t => ({ ...t, id: `paste_${account}_${hash(t.positions.join("+"))}`, source: "paste", login: "" }));
};
