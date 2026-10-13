export const pad2 = (n) => String(n).padStart(2, "0");
export const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
// Trading days are Indian days. "Today" is the date in India (IST, UTC+5:30) whatever timezone the device is in,
// so a trip abroad never shifts your trades, weeks or the weekly ceiling.
const IST_MS = 5.5 * 3600e3;
const istClock = (ms = Date.now()) => new Date(ms + IST_MS); // read with getUTC* to get Indian date parts
export const istYmd = (ms = Date.now()) => istClock(ms).toISOString().slice(0, 10);
export const today = () => istYmd();
export const istWeekday = () => istClock().getUTCDay();   // 0 = Sunday
export const istDayOfMonth = () => istClock().getUTCDate();
const parseDay = (s) => new Date(s + "T00:00:00");
export const addDays = (s, k) => { const d = parseDay(s); d.setDate(d.getDate() + k); return ymd(d); };
export const weekStart = (s = today()) => { const d = parseDay(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d); }; // Monday
export const monthStart = () => today().slice(0, 7) + "-01";
export const shiftMonth = (ym, k) => { const [y, m] = ym.split("-").map(Number); const d = new Date(y, m - 1 + k, 1); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; };
export const fmtDay = (s, opts = { day: "numeric", month: "short" }) => s ? parseDay(s).toLocaleDateString("en-GB", opts) : "—";
export const fmtToday = () => istClock().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const daysBetween = (a, b) => Math.round((parseDay(b) - parseDay(a)) / 864e5);
export const fmtClock = (ms) => ms ? new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "";
