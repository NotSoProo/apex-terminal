// MetaTrader 5 "Trade History Report" files: MT5 desktop → History tab → right-click → Report → Open XML (.xlsx) or
// HTML. Read here without any library: the .xlsx is a zip of XML (unzipped with the browser's own DecompressionStream),
// the .html is a table (often UTF-16).
//
// The report has the account (login, server, firm), and three lists:
//   Positions  one row per closed position: open time/price, final S/L and T/P, close time/price, commission, swap, profit
//   Orders     every order: the opening order of a position has the same number as the position, with the S/L and T/P
//              it was placed with (the original stop, before you trailed it)
//   Deals      every fill, plus balance operations (the initial deposit, withdrawals = payouts)
// Times are the broker's server time (see prop.js for the clock).
//
// Positions become trades the way Kite fills do: from flat to flat on one instrument and direction. Orders opened
// together (10 + 5 + 20 lots in the same second) are one entry; an add while the first is still open is a scale-in.
import { canonSymbol, istOf, pointValue, srvOfUtc, utcOfSrv } from "./prop.js";
import { cmp, daysBetween, isDay } from "./dates.js";
import { fillReview } from "./trades.js";

// ── Reading the file into rows of cells ──
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m);

/** The files inside a zip: { name: Uint8Array }, for the names `want` accepts */
export const unzip = async (bytes, want = () => true) => {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("not a zip file");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = {};
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("damaged zip directory");
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (!want(name)) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + csize);
    if (method === 0) out[name] = data;
    else if (method === 8) out[name] = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    else throw new Error("unsupported compression");
  }
  return out;
};

// MT5 writes the XML inside its .xlsx as UTF-16 (with a byte-order mark); Excel and others write UTF-8
const textOf = (b) => new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? "utf-16le" : b[0] === 0xfe && b[1] === 0xff ? "utf-16be" : "utf-8").decode(b);
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
/** First worksheet of an .xlsx → rows (arrays of cell values; "" where a cell is empty) */
export const readXlsx = async (bytes) => {
  const files = await unzip(bytes, n => n === "xl/sharedStrings.xml" || /^xl\/worksheets\/sheet\d*\.xml$/.test(n));
  const shared = files["xl/sharedStrings.xml"] ? [...textOf(files["xl/sharedStrings.xml"]).matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map(m => decode([...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(""))) : [];
  const sheetName = Object.keys(files).filter(n => n.startsWith("xl/worksheets/")).sort((a, b) => (parseInt(a.match(/\d+/)) || 0) - (parseInt(b.match(/\d+/)) || 0))[0];
  if (!sheetName) throw new Error("no worksheet in this file");
  const xml = textOf(files[sheetName]);
  const rows = [];
  for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>|<row\b([^>]*)\/>/g)) {
    const rn = +(/\br="(\d+)"/.exec(rm[1] || rm[3] || "")?.[1] || rows.length + 1);
    const row = [];
    for (const cm of (rm[2] || "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], inner = cm[2] || "";
      const ref = /\br="([A-Z]+)\d*"/.exec(attrs)?.[1];
      const type = /\bt="(\w+)"/.exec(attrs)?.[1] || "n";
      const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      const val = type === "s" ? shared[+v] ?? ""
        : type === "inlineStr" ? decode([...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(""))
        : type === "str" || type === "e" ? decode(v ?? "")
        : type === "b" ? v === "1"
        : v == null || v === "" ? "" : +v;
      row[ref ? colIndex(ref) : row.length] = val;
    }
    rows[rn - 1] = Array.from(row, x => x ?? "");
  }
  return Array.from(rows, r => r || []);
};

/** An HTML report → rows. Cells spanning several columns keep their place, so columns line up with the header. */
export const readHtml = (text) => {
  const rows = [];
  for (const tr of String(text).matchAll(/<tr\b[^>]*>([\s\S]*?)(?=<tr\b|<\/table>|$)/gi)) {
    const row = [];
    for (const td of tr[1].matchAll(/<t([dh])\b([^>]*)>([\s\S]*?)(?=<t[dh]\b|<\/tr>|$)/gi)) {
      const span = +(/colspan\s*=\s*"?(\d+)/i.exec(td[2])?.[1] || 1);
      const txt = decode(td[3].replace(/<\/t[dh]>[\s\S]*$/i, "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
      row.push(txt);
      for (let i = 1; i < span; i++) row.push("");
    }
    rows.push(row);
  }
  return rows;
};

/** A File (or { name, bytes }) → rows. A File has its own bytes() method in newer browsers (recent Chrome, Safari 18,
 *  Firefox 128): only bytes already read count here, else the file is read. */
export const readReportFile = async (file) => {
  const bytes = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(await file.arrayBuffer());
  const name = String(file.name || "");
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readXlsx(bytes); // "PK": a zip, so .xlsx
  if (/\.xlsx$/i.test(name)) throw new Error("this .xlsx file is damaged");
  const enc = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : bytes[1] === 0 && bytes[3] === 0 ? "utf-16le" : "utf-8";
  return readHtml(new TextDecoder(enc).decode(bytes));
};

// ── Rows → the report ──
const cellNum = (v) => {
  if (typeof v === "number") return v;
  const s = String(v ?? "").replace(/[\s\u00a0\u2009\u202f]/g, "").split("/")[0]; // "1 650.00", "8 / 8"
  return s === "" || isNaN(+s) ? null : +s;
};
const clean = (n, d = 8) => n == null ? null : Math.round(n * 10 ** d) / 10 ** d;
const isTime = (v) => /^\d{4}\.\d{2}\.\d{2} \d{2}:\d{2}(:\d{2})?$/.test(String(v || "").trim());
const srv = (v) => String(v).trim().replace(/\./g, "-").slice(0, 19); // "2026.09.11 10:12:47" → "2026-09-11 10:12:47"
const label = (v) => String(v || "").toLowerCase().replace(/[^a-z]/g, "");
const firstText = (row, from = 1) => { for (let i = from; i < row.length; i++) if (String(row[i] ?? "").trim() !== "") return String(row[i]).trim(); return ""; };

// The table that follows a section title ("Positions"): its header row, then data rows that start with a time
const section = (rows, title) => {
  const i = rows.findIndex(r => label(r[0]) === label(title) && r.slice(1).every(c => String(c ?? "").trim() === ""));
  if (i < 0) return null;
  const head = rows[i + 1] || [];
  const data = [];
  for (let k = i + 2; k < rows.length && isTime(rows[k][0]); k++) data.push(rows[k]);
  // header labels → column numbers; a label used twice (Time, Price) → the first, then the second
  const cols = {};
  head.forEach((h, idx) => { const l = label(h); if (!l) return; if (cols[l] == null) cols[l] = idx; else cols[l + "2"] = idx; });
  return { cols, data };
};
const get = (row, cols, key) => cols[key] == null ? "" : row[cols[key]];

/** Everything the importer needs from a report's rows. Throws with a readable reason when it isn't one. */
export const parseReport = (rows) => {
  const meta = {};
  for (const r of rows.slice(0, 12)) {
    const k = label(r[0]);
    if (["name", "account", "company", "date"].includes(k)) meta[k] = firstText(r);
  }
  const pos = section(rows, "Positions");
  if (!pos || !meta.account) throw new Error("This doesn't look like an MT5 trade history report. In MT5 desktop: History tab → right-click → Report → Open XML (or HTML), with the terminal in English.");
  const am = /^(\d+)\s*(?:\(([^)]*)\))?/.exec(meta.account) || [];
  const parts = (am[2] || "").split(",").map(s => s.trim());
  const login = am[1] || meta.account;
  const p = pos.cols;
  const positions = pos.data.map(r => ({
    id: String(cellNum(get(r, p, "position")) ?? get(r, p, "position")), raw: String(get(r, p, "symbol")), sym: canonSymbol(get(r, p, "symbol")),
    side: /sell/i.test(get(r, p, "type")) ? "sell" : "buy", vol: cellNum(get(r, p, "volume")) || 0,
    openT: srv(get(r, p, "time")), openP: cellNum(get(r, p, "price")), sl: cellNum(get(r, p, "sl")) || null, tp: cellNum(get(r, p, "tp")) || null,
    closeT: srv(get(r, p, "time2")), closeP: cellNum(get(r, p, "price2")),
    comm: cellNum(get(r, p, "commission")) || 0, fee: cellNum(get(r, p, "fee")) || 0, swap: cellNum(get(r, p, "swap")) || 0, profit: cellNum(get(r, p, "profit")) || 0,
  })).filter(x => x.id && x.vol > 0 && isTime(x.openT.replace(/-/g, ".")) && x.closeP != null);
  const ord = section(rows, "Orders");
  const orders = new Map();
  if (ord) for (const r of ord.data) {
    const o = ord.cols, id = String(cellNum(get(r, o, "order")) ?? get(r, o, "order"));
    orders.set(id, { type: String(get(r, o, "type")), sl: cellNum(get(r, o, "sl")) || null, tp: cellNum(get(r, o, "tp")) || null, price: cellNum(get(r, o, "price")), state: String(get(r, o, "state")), placed: srv(get(r, o, "opentime") || get(r, o, "time")) });
  }
  const dl = section(rows, "Deals");
  const deals = [];
  if (dl) for (const r of dl.data) {
    const d = dl.cols;
    deals.push({ id: String(cellNum(get(r, d, "deal")) ?? get(r, d, "deal")), t: srv(get(r, d, "time")), sym: canonSymbol(get(r, d, "symbol")), type: String(get(r, d, "type")).toLowerCase(),
      dir: String(get(r, d, "direction")).toLowerCase(), vol: cellNum(get(r, d, "volume")) || 0, price: cellNum(get(r, d, "price")), order: String(cellNum(get(r, d, "order")) ?? ""),
      comm: cellNum(get(r, d, "commission")) || 0, swap: cellNum(get(r, d, "swap")) || 0, profit: cellNum(get(r, d, "profit")) || 0, comment: String(get(r, d, "comment") || "") });
  }
  const open = section(rows, "Open Positions");
  const balRow = rows.find(r => label(r[0]) === "balance" && r.length > 1);
  const balance = balRow ? cellNum(firstText(balRow)) : null;
  // Balance operations: the first deposit is the account size; money taken out is a payout
  const ops = deals.filter(d => d.type === "balance" || d.type === "credit").map(d => ({ id: d.id, t: d.t, amount: d.profit, comment: d.comment }));
  const deposit = ops.find(o => o.amount > 0) || null;
  return {
    name: meta.name || "", login, currency: parts[0] || "USD", server: parts[1] || "", demo: /demo/i.test(parts[2] || ""), hedge: !/netting/i.test(parts[3] || ""),
    company: meta.company || "", generated: meta.date ? srv(meta.date) : "", positions, orders, deals, ops, deposit,
    withdrawals: ops.filter(o => o.amount < 0), openCount: open ? open.data.length : 0, balance,
    // what's open, at the report's time: its Profit and Swap (null when the report has no such table)
    floating: open ? Math.round(open.data.reduce((s, r) => s + (cellNum(get(r, open.cols, "profit")) || 0) + (cellNum(get(r, open.cols, "swap")) || 0), 0) * 100) / 100 : null,
  };
};

// ── Positions → trades ──
const round = (n, d = 5) => Math.round(n * 10 ** d) / 10 ** d;
// Legs at the same moment (orders sent together) are one leg at their average price
const mergeLegs = (legs) => {
  const out = [];
  for (const l of [...legs].sort((a, b) => a.ms - b.ms)) {
    const last = out[out.length - 1];
    if (last && l.ms - last.ms <= 2000) { const q = last.qty + l.qty; last.price = (last.price * last.qty + l.price * l.qty) / q; last.qty = q; }
    else out.push({ ...l });
  }
  return out;
};
const avg = (legs) => { const q = legs.reduce((s, l) => s + l.qty, 0); return q ? legs.reduce((s, l) => s + l.price * l.qty, 0) / q : 0; };
// Contract value per point per lot: from the money the trade really made, else from the instrument table
const NICE = [1, 10, 100, 1000, 5000, 10000, 100000];
const multiplierOf = (list, long, entry, exit, vol, gross) => {
  const move = (long ? 1 : -1) * (exit - entry) * vol;
  let m = Math.abs(move) > 1e-9 ? gross / move : null;
  if (!(m > 0)) { // a breakeven trade: try position by position
    let money = 0, mv = 0;
    for (const p of list) { const d = (p.side === "buy" ? 1 : -1) * (p.closeP - p.openP) * p.vol; if (Math.abs(d) > 1e-9) { money += p.profit; mv += d; } }
    m = Math.abs(mv) > 1e-9 && money / mv > 0 ? money / mv : null;
  }
  if (m > 0) return NICE.find(n => Math.abs(m - n) / n < 0.005) || round(m, 2);
  return pointValue(list[0].sym, list[0].openP) || 1;
};

/**
 * The report's positions as journal trades for one account. Pure: the same report always gives the same trades.
 * opts: { account: id, tz } — tz is the server clock (prop.js SERVER_TZ).
 */
export const buildTrades = (report, { account, tz = "ny" }) => {
  const ps = report.positions.map(p => ({ ...p, openMs: utcOfSrv(p.openT, tz), closeMs: utcOfSrv(p.closeT, tz) }))
    .sort((a, b) => a.openMs - b.openMs || a.id.localeCompare(b.id));
  // Flat to flat per instrument and direction: a position opened while another is still open joins it
  const groups = [], live = new Map();
  for (const p of ps) {
    const k = p.sym + "|" + p.side, g = live.get(k);
    if (g && p.openMs < g.end) { g.list.push(p); g.end = Math.max(g.end, p.closeMs); }
    else { const ng = { list: [p], end: p.closeMs }; groups.push(ng); live.set(k, ng); }
  }
  const outDeals = report.deals.filter(d => d.dir === "out" || d.dir === "in/out");
  return groups.map(({ list }) => {
    const first = list[0], long = first.side === "buy";
    const start = Math.min(...list.map(p => p.openMs)), end = Math.max(...list.map(p => p.closeMs));
    const vol = list.reduce((s, p) => s + p.vol, 0);
    const entryLegs = mergeLegs(list.map(p => ({ ms: p.openMs, qty: p.vol, price: p.openP })));
    // Exits: the closing deals in this trade's window (partial closes show as separate legs); positions as a fallback
    const closing = outDeals.filter(d => d.sym === first.sym && d.type === (long ? "sell" : "buy") && utcOfSrv(d.t, tz) >= start && utcOfSrv(d.t, tz) <= end);
    const fromDeals = Math.abs(closing.reduce((s, d) => s + d.vol, 0) - vol) < 1e-6;
    const exitRaw = fromDeals ? closing.map(d => ({ ms: utcOfSrv(d.t, tz), qty: d.vol, price: d.price, comment: d.comment })) : list.map(p => ({ ms: p.closeMs, qty: p.vol, price: p.closeP }));
    const exitLegs = mergeLegs(exitRaw);
    const leg = (l) => { const i = istOf(l.ms); return { qty: round(l.qty, 2), price: round(l.price), date: i.date, time: i.time }; };
    // The stop and target you placed: the opening order's, else the position's own (a stop already moved past the
    // entry isn't the original risk, so it's left out)
    const placed = list.map(p => report.orders.get(p.id) || {});
    const riskSide = (p) => p.sl && (long ? p.sl < p.openP : p.sl > p.openP) ? p.sl : null;
    const slOrder = placed.find(o => o.sl)?.sl || null;
    const sl = slOrder || list.map(riskSide).find(Boolean) || null;
    // #84 3e: a stop from the position, not the order, may have been added or trailed after the fill: it can't be the
    // risk planned at entry, so a prop trade's R doesn't rest on it (trades.js plannedRiskOf) until you confirm a stop
    const slFrom = sl && !slOrder ? "position" : null;
    const tp = placed.find(o => o.tp)?.tp || list.find(p => p.tp)?.tp || null;
    const lastComment = (exitRaw[exitRaw.length - 1]?.comment || "");
    const via = /\[tp\b/i.test(lastComment) ? "tp" : /\[sl\b/i.test(lastComment) ? "sl" : /\[so\b/i.test(lastComment) ? "stopout" : null;
    const slHit = via === "sl" ? cellNum(/\[sl\s+([\d.]+)/i.exec(lastComment)?.[1]) : null;
    const entry = avg(entryLegs), exit = avg(exitLegs);
    const gross = list.reduce((s, p) => s + p.profit, 0), comm = list.reduce((s, p) => s + p.comm + p.fee, 0), swap = list.reduce((s, p) => s + p.swap, 0);
    let exitType = null;
    if (via === "tp") exitType = "Target";
    else if (via === "sl" && slHit != null) {
      const risk = sl ? Math.abs(entry - sl) : 0, beyond = long ? slHit - entry : entry - slHit;
      exitType = risk && Math.abs(beyond) <= risk * 0.1 ? "Stopped at BE" : beyond > 0 ? "Trailed" : "Stop";
    }
    const i0 = istOf(start), i1 = istOf(end);
    return {
      id: `mt5_${report.login}_${first.id}`, source: "mt5_import", platform: account, cur: "$", login: report.login,
      positions: list.map(p => p.id), mt5Symbol: first.raw, stockName: first.sym, market: first.sym, direction: long ? "Long" : "Short",
      entry: round(entry), exitPrice: round(exit), qty: round(vol, 2), multiplier: multiplierOf(list, long, entry, exit, vol, gross),
      stopLoss: sl ? round(sl) : "", target: tp ? round(tp) : "", imp: { sl: sl ? round(sl) : "", tp: tp ? round(tp) : "", ...(slFrom ? { slFrom } : {}) },
      pnl: clean(gross, 2), commission: clean(comm, 2), swap: clean(swap, 2), status: "Closed",
      date: i0.date, entryTime: i0.time, exitDate: i1.date, exitTime: i1.time,
      srvOpen: srvOfUtc(start, tz), srvClose: srvOfUtc(end, tz),
      entryLegs: entryLegs.map(leg), exitLegs: exitLegs.map(leg),
      quick: list.filter(p => p.closeMs - p.openMs < 30e3).length, exitVia: via, ...(exitType ? { autoExit: exitType } : {}),
    };
  });
};
/** Net result of a report's closed positions and the balance it should leave, to check the import adds up */
export const reportCheck = (report) => {
  const net = report.positions.reduce((s, p) => s + p.profit + p.comm + p.fee + p.swap, 0);
  const opsTotal = report.ops.reduce((s, o) => s + o.amount, 0);
  const expected = clean(opsTotal + net, 2);
  return { net: clean(net, 2), expected, balance: report.balance, matches: report.balance == null || Math.abs(expected - report.balance) < 0.02 };
};

// ── Into the journal ──
// What an import sets on a trade. Everything else (grade, notes, setup, mood, plan link, a stop you corrected) is
// your review work and survives every re-import.
export const IMPORTED = ["source", "platform", "cur", "login", "positions", "mt5Symbol", "stockName", "market", "direction", "entry", "exitPrice", "qty",
  "multiplier", "pnl", "commission", "swap", "status", "date", "entryTime", "exitDate", "exitTime", "srvOpen", "srvClose", "entryLegs", "exitLegs", "quick", "exitVia", "imp", "tickets"];
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const ignoreKey = (login, posId) => `mt5:${login}:${posId}`;
// A day-only trade (FundedNext's table files it under one day) belongs to a trade open from a day before it opened to
// a day after it closed
const spans = (t, day) => { const d = Date.parse(day); return d >= Date.parse(t.date) - 864e5 && d <= Date.parse(t.exitDate || t.date) + 864e5; };
const minutes = (t) => { const [h, m] = String(t || "").split(":").map(Number); return isFinite(h) && isFinite(m) ? h * 60 + m : null; };

export const pasteIgnoreKey = (account, key) => `paste:${account}:${key}`;
// Where an imported trade's positions are known from: the report (login + position id) or a pasted table (account + row key)
const posKey = (t, p) => t.source === "paste" ? `paste|${t.platform}|${p}` : `${t.login}:${p}`;
const IMPORTS = new Set(["mt5_import", "paste"]);
export const isImportedProp = (t) => IMPORTS.has(t?.source);

// ── A deleted prop trade stays deleted, whichever way it comes back ──
// Deleting an imported prop trade records, besides its own source's keys (above), "gone" keys any import can check:
//  · its MT5 tickets: the report's position ids, and the trade IDs FundedNext's and BrightFunded's tables show (the
//    same numbers), so the report and a paste block each other. Like the report's own keys, a trade stays out only
//    when every ticket in it was deleted (one joined with a position you kept comes back, as itself)
//  · a fingerprint (instrument, side, open minute on the server clock, size) where a ticket can't tell: a report's
//    trade against table rows without one (FundingPips'), counted (#1, #2…), so it keeps out only as many trades
//    like it as you deleted, and only ones coming in the other way (two such trades from one source are told apart by
//    their own keys). A pasted row with a ticket goes by the ticket alone.
// Ignored keys sync like the rest, so a delete on one device also keeps out the copy another device imported.
export const isPropKey = (k) => /^(mt5|paste|gone):/.test(String(k));
const fpOf = (t) => {
  const open = String(t.srvOpen || "").slice(0, 16), sym = canonSymbol(t.stockName || t.market || "");
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(open) && sym && t.direction && +t.qty > 0 ? `${sym}|${t.direction}|${open}|${(+t.qty).toFixed(2)}` : "";
};
const viaOf = (t) => t.source === "paste" ? "paste" : "mt5";
const hasTicket = (t) => t.source === "paste" && (t.tickets || []).length > 0; // a pasted row that carries its ticket
const ticketsOf = (t) => [...new Set([...(t.source === "mt5_import" ? t.positions || [] : []), ...(t.tickets || [])].map(String).filter(Boolean))];
const fpPrefix = (account, via, fp) => `gone:${account}:f:${via}:${fp}#`;
export const countKeys = (keys, prefix) => { let n = 0; for (const k of keys) if (String(k).startsWith(prefix)) n++; return n; };
/** The gone keys deleting t adds, given the ignored keys already there (a second trade like it gets the next count) */
export const goneKeys = (t, have = [], account = t.platform) => {
  if (!account || !isImportedProp(t)) return [];
  const fp = hasTicket(t) ? "" : fpOf(t), tickets = ticketsOf(t).map(k => `gone:${account}:t:${k}`);
  if (!fp) return tickets;
  const pre = fpPrefix(account, viaOf(t), fp);
  return [...tickets, `${pre}${countKeys(have, pre) + 1}`];
};
/** Every ticket in t was deleted */
export const ticketsGone = (t, set, account = t.platform) => {
  const tk = ticketsOf(t);
  return !!account && tk.length > 0 && tk.every(k => set.has(`gone:${account}:t:${k}`));
};
/** The prefix of fingerprint keys that would keep t out (deleted copies of it that came in the other way), or "" */
export const goneFpPrefix = (t, account = t.platform) => { const fp = hasTicket(t) ? "" : fpOf(t); return account && fp ? fpPrefix(account, viaOf(t) === "paste" ? "mt5" : "paste", fp) : ""; };
/** The keys to forget when a trade they keep out is kept after all (your review work on it won over a delete) */
export const keysToForget = (t, keys, account = t.platform) => {
  const out = new Set(ticketsOf(t).map(k => `gone:${account}:t:${k}`));
  for (const p of t.positions || []) { out.add(ignoreKey(t.login, p)); out.add(pasteIgnoreKey(account, p)); }
  for (const pre of [goneFpPrefix(t, account), fpOf(t) ? fpPrefix(account, viaOf(t), fpOf(t)) : ""].filter(Boolean)) {
    const last = keys.filter(k => String(k).startsWith(pre)).sort((a, b) => +a.slice(pre.length) - +b.slice(pre.length)).pop();
    if (last) out.add(last);
  }
  return out;
};

/**
 * Fold freshly built trades (buildTrades, or pasted rows from paste.js) into the journal.
 * Returns { trades, added, updated, matched, unchanged, skipped, known }.
 *  · a trade already imported (any of its positions) is updated in place, keeping your review work
 *  · a trade you added by hand on the same account (same instrument, direction and day, entered within 10 minutes,
 *    or about the same size when you left the time out) gets the exact numbers and becomes the imported trade; so does
 *    a pasted trade when the MT5 report brings it (with the stop you placed, not the trailed one the table shows)
 *    A pasted trade carrying FundedNext's trade IDs goes to the report trade with those positions, whatever the clock.
 *  · a pasted trade the report already brought in is left alone (known): by trade ID, else the same entry time and
 *    size, else (only its day known) an entry at its price while the trade was open
 *  · trades you deleted stay deleted (their positions are in `ignored`), even when they come back the other way (gone keys)
 */
// A FundedNext row's key as older pastes wrote it, without its day ("…|2510@2026-09-02#2" → "…|2510#2")
export const legacyPasteId = (p) => String(p).replace(/@\d{4}-\d{2}-\d{2}(?=#\d+$|$)/, "");
const isFnRow = (p) => /\|/.test(String(p)) && !String(p).startsWith("gone:");
export const mergeMt5 = (trades, built, { account, ignored = [] }) => {
  const skip = new Set(ignored);
  const pasted = built[0]?.source === "paste";
  const ign = (b, p) => pasted ? pasteIgnoreKey(account, p) : ignoreKey(b.login, p);
  const fresh = built.filter(b => !b.positions.every(p => skip.has(ign(b, p))) && !ticketsGone(b, skip, account));
  const skipped = built.length - fresh.length;
  const byPos = new Map();
  // FundedNext rows pasted before rows carried their day: known by their key with the day each closed, numbered per
  // day the way new keys are (two identical rows on two days were "x" and "x#2"; now "x@day1" and "x@day2")
  const legacyRows = [];
  for (const t of trades) if (IMPORTS.has(t.source) && (t.login || t.source === "paste")) for (const p of t.positions || []) {
    byPos.set(posKey(t, p), t);
    if (t.source === "paste" && isFnRow(p) && !String(p).includes("@")) legacyRows.push({ t, p, day: String(t.srvClose || "").slice(0, 10) || t.exitDate || t.date || "" });
  }
  const perDay = new Map();
  for (const { t, p, day } of legacyRows.sort((x, y) => cmp(x.day, y.day) || cmp(String(x.p), String(y.p)))) {
    if (!day) continue;
    const base = String(p).split("#")[0], k = `${base}@${day}`, n = (perDay.get(k) || 0) + 1;
    perDay.set(k, n);
    const alias = n > 1 ? `${k}#${n}` : k;
    if (!byPos.has(posKey(t, alias))) byPos.set(posKey(t, alias), t);
  }
  // Rows deleted under an older key (no day: "x", "x#2"…): as many rows like them stay out per import as were deleted,
  // among those not already in the journal (the ones you kept are matched first)
  const legacyLeft = new Map();
  const baseOf = (p) => String(p).split("@")[0];
  const budget = (base) => {
    if (!legacyLeft.has(base)) {
      const key = pasteIgnoreKey(account, base);
      legacyLeft.set(base, ignored.filter(k => k === key || String(k).startsWith(`${key}#`)).length);
    }
    return legacyLeft.get(base);
  };
  const legacyDeleted = (b) => {
    if (!pasted || !b.positions.length || !b.positions.every(p => isFnRow(p) && String(p).includes("@"))) return false;
    const need = new Map();
    for (const p of b.positions) need.set(baseOf(p), (need.get(baseOf(p)) || 0) + 1);
    if (![...need].every(([base, n]) => budget(base) >= n)) return false;
    for (const [base, n] of need) legacyLeft.set(base, legacyLeft.get(base) - n);
    return true;
  };
  // Details read on the firm's clock name the day a trade closed; an overnight trade from the table may sit on the day
  // it opened: either finds it
  const lookup = (b, p) => {
    const hit = byPos.get(posKey({ ...b, platform: account }, p));
    if (hit || !pasted || !String(p).includes("@")) return hit;
    const openDay = String(b.srvOpen || "").slice(0, 10);
    return openDay ? byPos.get(posKey({ ...b, platform: account }, String(p).replace(/@\d{4}-\d{2}-\d{2}/, `@${openDay}`))) : undefined;
  };
  const used = new Set();
  const replace = new Map(); // old id → new record (null: folded into another)
  const additions = [];
  let added = 0, updated = 0, matched = 0, unchanged = 0, known = 0, goneSkipped = 0;
  const fpLeft = new Map();
  const manual = trades.filter(t => (t.source === "manual" || (!pasted && t.source === "paste")) && t.platform === account && !t.isPaper);
  const reported = pasted ? trades.filter(t => t.source === "mt5_import" && t.platform === account) : [];
  const near = (t, b, mins) => canonSymbol(t.stockName || t.market) === b.stockName && t.direction === b.direction && t.date === b.date
    && minutes(t.entryTime) != null && Math.abs(minutes(t.entryTime) - minutes(b.entryTime)) <= mins;
  const ticketed = (t, ids) => (t.tickets || []).some(k => ids.includes(String(k)));
  const sameSize = (t, b) => Math.abs((+t.qty || 0) - b.qty) <= b.qty * 0.01;
  const sameKind = (t, b) => canonSymbol(t.stockName || t.market) === b.stockName && t.direction === b.direction;
  // Only the day known (FundedNext's table): one of the trade's entries at exactly this price, within a day
  const p5 = (x) => Math.round(+x * 1e5);
  const entryAt = (t, price) => [t.entry, ...(t.entryLegs || []).map(l => l.price)].some(x => p5(x) === p5(price));
  const dayOnly = (t) => t.source === "paste" && !t.entryTime;
  const isKnown = (t, b) => (b.tickets?.length && (t.positions || []).some(p => b.tickets.includes(String(p))))
    || (b.entryTime ? sameSize(t, b) && near(t, b, 1) : sameKind(t, b) && spans(t, b.date) && entryAt(t, b.entry) && b.qty <= (+t.qty || 0) * 1.01);
  for (const b of fresh) {
    const olds = [...new Set(b.positions.map(p => lookup(b, p)).filter(Boolean))];
    if (olds.length) {
      const old = olds[0];
      const userSl = old.stopLoss !== (old.imp?.sl ?? old.stopLoss) ? old.stopLoss : b.stopLoss;
      const userTp = old.target !== (old.imp?.tp ?? old.target) ? old.target : b.target;
      // positions now one trade: the first keeps its review work and takes what the others had that it didn't
      // (how one part was exited isn't how the joined trade was: exit type stays the first's, or the report's)
      const next = fillReview({ ...old, ...pick(b, IMPORTED), id: old.id, stopLoss: userSl, target: userTp }, olds.slice(1), ["exitType", "stopLoss", "target"]);
      if (!next.exitType && b.autoExit) next.exitType = b.autoExit;
      // the platform's stop moved since: it's the newer word than a stop moved here before (#70)
      if (old.stopNow && String(userSl) !== String(old.stopLoss)) next.stopNow = "";
      olds.slice(1).forEach(o => replace.set(o.id, null));
      if (same(next, old) && olds.length === 1) unchanged++; else { replace.set(old.id, next); updated++; }
      olds.forEach(o => used.add(o.id));
      continue;
    }
    if (pasted && reported.some(t => isKnown(t, b))) { known++; continue; }
    if (legacyDeleted(b)) { goneSkipped++; continue; }
    // a trade like one you deleted after it came in the other way (no ticket to tell): as many as you deleted stay out
    const fpp = goneFpPrefix(b, account);
    if (fpp) {
      if (!fpLeft.has(fpp)) fpLeft.set(fpp, countKeys(ignored, fpp));
      if (fpLeft.get(fpp) > 0) { fpLeft.set(fpp, fpLeft.get(fpp) - 1); goneSkipped++; continue; }
    }
    // The report's trade may be several pasted ones: by FundedNext's trade IDs, or day-only rows entered at its prices
    const byTicket = pasted ? [] : manual.filter(t => !used.has(t.id) && ticketed(t, b.positions.map(String)));
    let room = b.qty * 1.01 - byTicket.reduce((s, t) => s + (+t.qty || 0), 0);
    const byDay = pasted ? [] : manual.filter(t => !used.has(t.id) && !byTicket.includes(t) && dayOnly(t) && sameKind(t, b) && spans(b, t.date) && entryAt(b, t.entry))
      .filter(t => (room -= +t.qty || 0) >= 0); // no more than the report's trade holds
    const group = [...byTicket, ...byDay].map(t => ({ t, gap: 0, ok: true }));
    const cands = group.length ? group : manual.filter(t => !used.has(t.id) && !dayOnly(t) && canonSymbol(t.stockName || t.market) === b.stockName && t.direction === b.direction && t.date === b.date)
      .map(t => {
        const mt = minutes(t.entryTime && t.entryTime !== "00:00" ? t.entryTime : null), bt = minutes(b.entryTime);
        const gap = mt != null && bt != null ? Math.abs(mt - bt) : null;
        const sizeOk = Math.abs((+t.qty || 0) - b.qty) <= b.qty * 0.25;
        return { t, gap, ok: gap != null ? gap <= 10 : sizeOk };
      }).filter(x => x.ok).sort((x, y) => (x.gap ?? 999) - (y.gap ?? 999));
    if (cands.length) {
      const t = cands[0].t;
      used.add(t.id);
      // your own numbers win over the import; a pasted stop is the trailed one, so the report's replaces it
      const untouched = (f, k) => t.source === "paste" && t[f] === (t.imp?.[k] ?? t[f]);
      const next = { ...t, ...pick(b, IMPORTED), id: t.id,
        stopLoss: +t.stopLoss > 0 && !untouched("stopLoss", "sl") ? t.stopLoss : b.stopLoss,
        target: +t.target > 0 && !untouched("target", "tp") ? t.target : b.target, imp: b.imp };
      if (!t.exitType && b.autoExit) next.exitType = b.autoExit;
      if (t.stopNow && String(next.stopLoss) !== String(t.stopLoss)) next.stopNow = ""; // the report's stop is newer (#70)
      replace.set(t.id, next);
      group.slice(1).forEach(({ t: o }) => { used.add(o.id); replace.set(o.id, null); }); // pasted apart, one trade in the report
      matched++;
      continue;
    }
    const { autoExit, ...rest } = b;
    additions.push({ ...rest, setupTag: "", checklist: {}, mistakeTag: null, ...(autoExit ? { exitType: autoExit } : {}) });
    added++;
  }
  const out = [];
  for (const t of trades) {
    if (!replace.has(t.id)) { out.push(t); continue; }
    const r = replace.get(t.id);
    if (r) out.push(r);
  }
  return { trades: additions.length || replace.size ? [...additions, ...out] : trades, added, updated, matched, unchanged, skipped: skipped + goneSkipped, known };
};

/**
 * Money taken out of the account (payouts), as ledger entries keyed by the deal, so re-imports never repeat them. The ₹
 * that reached your bank isn't in the report: the entry waits for you to add it. One that's money already recorded is
 * matched, not added (#78): a payout you typed for the account (±3 days, its $ within a dollar, or typed without one:
 * the report's fills it in; it's linked so a re-import skips it), or, on an account the firm settles by cycle
 * (FundedNext), the settlement NSF² worked out at the cycle's end (prop.js accountState settlements). A "Payout
 * received" on a cycle account is the reward reaching your bank, never this.
 * → { add: { id: entry }, patch: { id: entry } (your own, linked), matched }
 */
export const matchPayouts = (report, account, settings, tz = "ny", settlements = []) => {
  const have = settings?.ledger || {};
  const linked = new Set(Object.values(have).filter(e => e && e.mt5).map(e => String(e.mt5)));
  const add = {}, patch = {}, taken = new Set(), usedS = new Set();
  let matched = 0;
  const near = (a, b) => isDay(a) && isDay(b) && Math.abs(daysBetween(a, b)) <= 3;
  for (const w of report.withdrawals || []) {
    const id = `l_mt5_${report.login}_${w.id}`;
    if (have[id] || linked.has(id)) continue;
    const date = istOf(utcOfSrv(w.t, tz)).date, usd = Math.round(-w.amount * 100) / 100;
    const s = settlements.find(x => !usedS.has(x) && near(x.day, date) && Math.abs(x.usd - usd) <= 1);
    if (s) { usedS.add(s); matched++; continue; }
    const cands = Object.entries(have).filter(([k, e]) => e && e.type === "payout" && e.account === account && !e.received && !e.mt5 && !k.startsWith("l_mt5_")
      && !taken.has(k) && near(e.date, date) && (!(+e.usd > 0) || Math.abs(+e.usd - usd) <= 1));
    // the one with its $ (the nearest in date), else the only one typed without
    const by = (a, b) => Math.abs(daysBetween(a[1].date, date)) - Math.abs(daysBetween(b[1].date, date));
    const exact = cands.filter(([, e]) => +e.usd > 0).sort(by);
    const pick = exact.length ? exact[0] : cands.length === 1 ? cands[0] : null;
    if (pick) { taken.add(pick[0]); patch[pick[0]] = { ...pick[1], usd: +pick[1].usd > 0 ? +pick[1].usd : usd, mt5: id }; matched++; continue; }
    add[id] = { type: "payout", account, date, amount: 0, usd, note: w.comment || "From the MT5 report" };
  }
  return { add, patch, matched };
};
/** The new payout entries alone (matchPayouts' add) */
export const payoutsFrom = (report, account, settings, tz = "ny", settlements = []) => matchPayouts(report, account, settings, tz, settlements).add;
