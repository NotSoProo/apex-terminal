// The strategy pool (#84 phase 7): everyone trading the same strategy (Atul and every student in NSF² Learn) adds their
// reviewed trades' quantitative fields to one pool. Qualitative fields (how you entered, a fear exit, mistakes,
// strengths, notes, the lesson) never leave the person's own app. No money ever travels: no amounts, account sizes,
// firms, ids, notes or charts. Only totals come back from the pool, never anyone's rows.
//
// Pure, with no imports: the app (Pool · Mine), NSF² Learn's server (which adds everyone up) and Atul's server (which
// hands Learn his rows) all read it, so a figure means the same thing everywhere.
//
// A new review: change REVIEW_FIELDS (and the rows strategy.js makes). The plumbing (sync, servers, totals) doesn't care
// which fields there are. A field you change starts its pool from zero; one kept as it is carries its history over.

/** The pool starts here: trades closed on or after this day (Atul's call, 14 Dec 2026) */
export const POOL_FROM = "2026-12-14";
/** The strategy being taught. Gene's trades and NSS Feel (discretionary) aren't it */
export const POOL_SETUPS = ["NSS 4H", "NSS 1H"];
/** A figure that is a ratio (win rate, expectancy, an average R, a share) shows only once this many trades back it */
export const MIN_TRADES = 20;
/** A grade counts only if its checklist was first saved before the exit or within this long after it (no hindsight) */
export const ON_TIME_MS = 24 * 3600e3;

/** The checklist's lines as the pool reads them: [key, label]. mw: the monthly and weekly both with the trade */
export const POOL_LINES = [
  ["daily", "Daily bias"], ["range", "Dealing range"], ["smt", "SMT"], ["keytime", "Key timing"], ["ob", "Order block"],
  ["closing", "Closing hour"], ["news", "No news-day trading"], ["mw", "Monthly & weekly"],
];
/** Exit reasons as pooled: plain, with no "why". Closed early from fear or from a changed plan are both "Early" here */
export const POOL_EXITS = ["Target", "Stop", "Trailed", "BE", "Early"];
const GRADES = ["A+", "A", "B", "C"];
const BOOKS = ["kite", "offline", "prop"];
const PHASES = ["p1", "p2", "funded", "kite", "offline"];

/**
 * Every field of the review, and where it goes: "pooled" (quantitative, added to the pool) or "personal" (stays on the
 * person's device). The one place to change when the review changes.
 */
export const REVIEW_FIELDS = [
  ["setup", "pooled"], ["market", "pooled"], ["direction", "pooled"], ["daily", "pooled"],
  ["range", "pooled"], ["smt", "pooled"], ["keytime", "pooled"], ["ob", "pooled"], ["closing", "pooled"], ["news", "pooled"],
  ["mw", "pooled"], ["grade", "pooled"], ["exit", "pooled"], ["r", "pooled"], ["hold", "pooled"], ["hour", "pooled"],
  ["phase", "pooled"], ["book", "pooled"],
  ["mood", "personal"], ["fearExit", "personal"], ["mistakes", "personal"], ["strengths", "personal"],
  ["details", "personal"], ["lesson", "personal"],
];
export const POOLED = REVIEW_FIELDS.filter(([, w]) => w === "pooled").map(([k]) => k);

// A row's fields and what each may hold. Anything else is dropped, so a row can never carry money or words.
const str = (ok) => (v) => ok.includes(v) ? v : undefined;
const bool = (v) => typeof v === "boolean" ? v : undefined;
const num = (lo, hi, dp = 2) => (v) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? +v.toFixed(dp) : undefined;
const market = (v) => typeof v === "string" && /^[A-Za-z0-9 &/.+-]{1,24}$/.test(v) ? v : undefined;
const SHAPE = {
  setup: str(POOL_SETUPS), book: str(BOOKS), phase: str(PHASES), market, direction: str(["Long", "Short"]),
  month: (v) => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : undefined,
  ...Object.fromEntries(POOL_LINES.map(([k]) => [k, bool])),
  grade: str(GRADES), onTime: bool, exit: str(POOL_EXITS),
  r: num(-100, 100), hold: num(0, 60 * 24 * 90, 0), hour: num(0, 23, 0),
};
export const MAX_ROWS = 5000;

/** One row as sent or stored: only the fields above, each of its kind, or null for a row that isn't the strategy's */
export const cleanRow = (row) => {
  if (!row || typeof row !== "object" || Array.isArray(row)) return null;
  const out = {};
  for (const [k, ok] of Object.entries(SHAPE)) { const v = ok(row[k]); if (v !== undefined) out[k] = v; }
  return out.setup && out.month && typeof out.onTime === "boolean" ? out : null;
};
/** A list of rows as sent or stored, cleaned (the newest MAX_ROWS) */
export const cleanRows = (rows) => Array.isArray(rows) ? rows.slice(-MAX_ROWS).map(cleanRow).filter(Boolean) : [];

const emptySetup = () => ({ n: 0, wins: 0, sumR: 0, winR: 0, lossR: 0 });
const emptyLine = () => ({ yes: { n: 0, sumR: 0 }, no: { n: 0, sumR: 0 } });
const isWin = (row) => row.r > 0 || row.exit === "BE"; // breakeven counts as a win (Atul, Nov 2026)
const byTheBook = (g) => g === "A+" || g === "A";

/**
 * Rows → the pool's totals: sums only, so they add up across people and say nothing about any one trade.
 *   trades   rows that count (checklist saved in time)       left  rows left out (saved later than ON_TIME_MS after the exit, or never stamped)
 *   setups   per setup, A+ and A trades with an R: n, wins, sumR, winR (R of the wins), lossR (R of the rest)
 *   lines    per checklist line, trades with an R: aligned (yes) and not (no), each n and sumR
 *   months   per month, graded trades: n and how many were by the book (A+ or A)
 */
export const poolTotals = (rows) => {
  const t = { trades: 0, left: 0, setups: {}, lines: {}, months: {} };
  for (const row of rows || []) {
    if (!row?.onTime) { t.left++; continue; }
    t.trades++;
    const hasR = typeof row.r === "number" && Number.isFinite(row.r);
    if (hasR && byTheBook(row.grade)) {
      const s = t.setups[row.setup] ||= emptySetup();
      s.n++; s.sumR += row.r;
      if (isWin(row)) { s.wins++; s.winR += row.r; } else s.lossR += row.r;
    }
    if (hasR) for (const [k] of POOL_LINES) {
      if (typeof row[k] !== "boolean") continue;
      const l = (t.lines[k] ||= emptyLine())[row[k] ? "yes" : "no"];
      l.n++; l.sumR += row.r;
    }
    if (row.grade && row.month) { const m = t.months[row.month] ||= { n: 0, book: 0 }; m.n++; if (byTheBook(row.grade)) m.book++; }
  }
  // R sums to four places: adding hundreds of two-place Rs mustn't leave float dust (1.9500000000000002)
  const r4 = (x) => +x.toFixed(4);
  for (const s of Object.values(t.setups)) { s.sumR = r4(s.sumR); s.winR = r4(s.winR); s.lossR = r4(s.lossR); }
  for (const l of Object.values(t.lines)) { l.yes.sumR = r4(l.yes.sumR); l.no.sumR = r4(l.no.sumR); }
  return t;
};

const ratio = (a, n) => n >= MIN_TRADES ? a / n : null;
const avg = (sum, n) => n > 0 && n >= MIN_TRADES ? sum / n : null;

/**
 * Totals → what the view shows. Every figure carries the trades it rests on (n); a ratio is null under MIN_TRADES.
 *   setups  [{ setup, n, winRate, avgWin, avgLoss, exp }]  (A+ and A trades)
 *   lines   [{ key, label, yes: { n, avg }, no: { n, avg }, edge }]  edge = aligned avg − not, once both have MIN_TRADES;
 *           lines with an edge first, the biggest difference first (a negative one says the line costs)
 *   months  [{ month, n, share }]  oldest first
 */
export const poolFigures = (totals) => {
  const t = totals || poolTotals([]);
  const setups = POOL_SETUPS.map(setup => {
    const s = t.setups?.[setup] || emptySetup(), losses = s.n - s.wins, big = s.n >= MIN_TRADES;
    return { setup, n: s.n, winRate: ratio(s.wins, s.n), exp: avg(s.sumR, s.n),
      avgWin: big && s.wins ? s.winR / s.wins : null, avgLoss: big && losses ? s.lossR / losses : null };
  });
  const lines = POOL_LINES.map(([key, label]) => {
    const l = t.lines?.[key] || emptyLine();
    const yes = { n: l.yes.n, avg: avg(l.yes.sumR, l.yes.n) }, no = { n: l.no.n, avg: avg(l.no.sumR, l.no.n) };
    return { key, label, yes, no, edge: yes.avg != null && no.avg != null ? yes.avg - no.avg : null };
  }).sort((a, b) => (b.edge != null) - (a.edge != null) || Math.abs(b.edge ?? 0) - Math.abs(a.edge ?? 0)); // the biggest difference either way first
  const months = Object.entries(t.months || {}).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([month, m]) => ({ month, n: m.n, share: ratio(m.book, m.n) }));
  return { trades: t.trades || 0, left: t.left || 0, setups, lines, months };
};

/** Totals as stored or sent, made safe to read: numbers only, known keys only */
export const MAX_MONTHS = 60;
export const cleanTotals = (t) => {
  // counts are whole and never below 0; R sums may be negative. Only plain numbers, never true or "12"
  const r = (v) => typeof v === "number" && Number.isFinite(v) ? v : 0, n = (v) => Math.max(0, Math.floor(r(v)));
  const out = { trades: n(t?.trades), left: n(t?.left), setups: {}, lines: {}, months: {} };
  for (const s of POOL_SETUPS) { const x = t?.setups?.[s]; if (x) out.setups[s] = { n: n(x.n), wins: n(x.wins), sumR: r(x.sumR), winR: r(x.winR), lossR: r(x.lossR) }; }
  for (const [k] of POOL_LINES) { const x = t?.lines?.[k]; if (x) out.lines[k] = { yes: { n: n(x.yes?.n), sumR: r(x.yes?.sumR) }, no: { n: n(x.no?.n), sumR: r(x.no?.sumR) } }; }
  const months = Object.entries(t?.months && typeof t.months === "object" ? t.months : {}).filter(([m]) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m)).sort(([a], [b]) => a < b ? -1 : 1).slice(-MAX_MONTHS);
  for (const [m, x] of months) out.months[m] = { n: n(x?.n), book: n(x?.book) };
  return out;
};
