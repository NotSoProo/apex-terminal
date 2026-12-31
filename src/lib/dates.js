export const pad2 = (n) => String(n).padStart(2, "0");
// Sorting ISO dates and HH:MM times: plain character order is exactly time order, and many times faster than
// localeCompare (which goes through the full Unicode collation rules).
export const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// NSE equity trading holidays on weekdays (nseindia.com's list for 2026; add next year's when NSE publishes it)
export const NSE_HOLIDAYS = new Set([
  "2025-10-02", "2025-10-21", "2025-10-22", "2025-11-05", "2025-12-25",
  "2026-01-15", "2026-01-26", "2026-03-03", "2026-03-26", "2026-03-31", "2026-04-03", "2026-04-14", "2026-05-01", "2026-05-28",
  "2026-06-26", "2026-09-14", "2026-10-02", "2026-10-20", "2026-11-10", "2026-11-24", "2026-12-25",
]);
/** A day NSE trades: a weekday that isn't a listed holiday */
export const isTradingDay = (s) => { const w = new Date(s + "T00:00:00Z").getUTCDay(); return w !== 0 && w !== 6 && !NSE_HOLIDAYS.has(s); };
/** "YYYY-MM-DD" naming a real day (not 2026-02-30, not 03/11/2026) */
export const isDay = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10))).toISOString().slice(0, 10) === s;
export const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
// Trading days are Indian days. "Today" is the date in India (IST, UTC+5:30) whatever timezone the device is in,
// so a trip abroad never shifts your trades, weeks or the weekly ceiling.
const IST_MS = 5.5 * 3600e3;
const istClock = (ms = Date.now()) => new Date(ms + IST_MS); // read with getUTC* to get Indian date parts
export const istYmd = (ms = Date.now()) => istClock(ms).toISOString().slice(0, 10);
// Asked for thousands of times per render with a big history; the answer only changes once a day
let todayCache = { at: -Infinity, v: "" };
export const today = () => {
  const now = Date.now();
  if (now - todayCache.at > 1000 || now < todayCache.at) todayCache = { at: now, v: istYmd(now) };
  return todayCache.v;
};
export const istWeekday = () => istClock().getUTCDay();   // 0 = Sunday
export const istDayOfMonth = () => istClock().getUTCDate();
const parseDay = (s) => new Date(s + "T00:00:00");
export const addDays = (s, k) => { const d = parseDay(s); d.setDate(d.getDate() + k); return ymd(d); };
export const weekStart = (s = today()) => { const d = parseDay(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d); }; // Monday
/** A week's id as the addresses write it ("2026-W49", ISO: the week with the year's first Thursday is W01), from any
 *  day in it, and back to its Monday */
export const weekIdOf = (s) => {
  const mon = parseDay(weekStart(s)), thu = new Date(mon); thu.setDate(mon.getDate() + 3);
  const y = thu.getFullYear(), jan4 = new Date(y, 0, 4), w1 = parseDay(weekStart(ymd(jan4)));
  return `${y}-W${pad2(Math.round((mon - w1) / 6048e5) + 1)}`;
};
export const mondayOfWeekId = (id) => {
  const m = /^(\d{4})-W(\d{2})$/.exec(String(id || ""));
  if (!m || +m[2] < 1 || +m[2] > 53) return null;
  const w1 = weekStart(`${m[1]}-01-04`), mon = addDays(w1, (+m[2] - 1) * 7);
  return weekIdOf(mon) === id ? mon : null;
};
export const monthStart = () => today().slice(0, 7) + "-01";
export const shiftMonth = (ym, k) => { const [y, m] = ym.split("-").map(Number); const d = new Date(y, m - 1 + k, 1); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; };
// Building a date formatter is slow (charts format hundreds of labels to measure them), so formatters and the
// labels they produce are kept and reused.
const formatters = new Map(), labels = new Map();
export const fmtDay = (s, opts = DAY_MONTH) => {
  if (!s) return "—";
  const key = JSON.stringify(opts);
  const k = key + s;
  let v = labels.get(k);
  if (v === undefined) {
    let f = formatters.get(key);
    if (!f) formatters.set(key, f = new Intl.DateTimeFormat("en-GB", opts));
    const d = parseDay(s);
    v = Number.isFinite(d.getTime()) ? f.format(d) : String(s); // a date written some other way shows as written, never a crash
    if (labels.size > 20000) labels.clear();
    labels.set(k, v);
  }
  return v;
};
const DAY_MONTH = { day: "numeric", month: "short" };
export const fmtToday = () => istClock().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** The short form, for a phone header with its tools beside it: "Thu 31 Dec" */
export const fmtTodayShort = () => istClock().toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "");
export const daysBetween = (a, b) => Math.round((parseDay(b) - parseDay(a)) / 864e5);
export const fmtClock = (ms) => ms ? new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "";
