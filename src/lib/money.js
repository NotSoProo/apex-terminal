export const USD_INR = 100; // only for the old Exness account and ratios across currencies; prop P&L stays in $
// Compact amounts. Rupees in Indian units (₹10.49L, ₹1.28Cr, ₹37.2K), dollars in K and M ($12.5K, $1.2M). Digits
// are cut, not rounded up, so a number never reads higher than it is: ₹11,99,819 shows as ₹11.99L, the same as Kite.
const cut = (x, d) => { const f = 10 ** d; return (Math.floor(x * f + 1e-6) / f).toFixed(d); };
export const fmtAbs = (a, cur) => {
  if (cur === "$") {
    if (a >= 1e6) return "$" + cut(a / 1e6, 2) + "M";
    if (a >= 1e3) return "$" + cut(a / 1e3, 1) + "K";
    return "$" + (a < 100 ? a.toFixed(2).replace(/\.00$/, "") : Math.round(a).toString());
  }
  if (a >= 1e7) return cur + cut(a / 1e7, 2) + "Cr";
  if (a >= 1e5) return cur + cut(a / 1e5, 2) + "L";
  if (a >= 1e3) return cur + cut(a / 1e3, 1) + "K";
  return cur + Math.round(a).toString();
};
// Prices on screen. Rupee prices: whole numbers from 100 up (13,094.88 → 13,095), smaller ones such as option
// premiums keep 2 decimals. USD/prop prices keep their precision, since a forex quote lives in its 4th–5th decimal (1.08345).
export const px = (p, usd = false) => {
  const n = +p;
  if (p === "" || p == null || !Number.isFinite(n)) return "—";
  if (usd) return n.toLocaleString("en-US", { maximumFractionDigits: 5 });
  return Math.abs(n) >= 100 ? Math.round(n).toLocaleString("en-IN") : String(Math.round(n * 100) / 100);
};
// Not a number, or too big to be one ("1e400" typed into a box is Infinity): a dash, never "₹InfinityCr"
export const fmt = (n, cur = "₹") => (n == null || !Number.isFinite(+n)) ? "—" : (n < 0 ? "−" : "") + fmtAbs(Math.abs(n), cur);
/**
 * Format an amount for the current display mode.
 *  disp: { mode: "numbers" | "R" | "hidden", cur, cap } — cap (in disp.cur) is the capital behind what's shown
 *  R: your unit, 1% of that capital (so +₹25K on ₹10L capital reads +2.5R)
 *  o.cur  the amount's currency (default disp.cur); only the old Exness trades ever differ, at the fixed rate
 *  o.signed  prefix + on gains;  o.cap  measure R against this capital instead of disp.cap
 */
export const amt = (n, disp, o = {}) => {
  const { signed = false, cap } = o;
  const base$ = disp?.cur || "₹", cur = o.cur || base$;
  const mode = disp?.mode || "numbers";
  if (mode === "hidden") return "•••";
  if (n == null || !Number.isFinite(+n)) return "—";
  const inBase = cur === base$ ? n : cur === "$" ? n * USD_INR : n / USD_INR;
  const base = cap ?? disp?.cap;
  let s;
  if ((mode === "R" || mode === "pct") && base > 0) { const r = Math.abs(inBase / base * 100); s = (r < 10 ? r.toFixed(2) : r.toFixed(1)) + "R"; }
  else s = fmtAbs(Math.abs(n), cur);
  const neg = n < 0 && Math.abs(n) >= 0.5;
  return (neg ? "−" : signed && n >= 0.5 ? "+" : "") + s;
};
// Compact axis labels: ₹12L, ₹1.5L, ₹20K · $12K, $1.5M
export const axisAmt = (v, disp) => {
  if (disp?.mode !== "numbers") return amt(v, disp);
  const a = Math.abs(v), sign = v < 0 ? "−" : "";
  const trim = (x) => String(+x.toFixed(x >= 10 ? 0 : 1));
  if (disp?.cur === "$") {
    if (a >= 1e6) return `${sign}$${trim(a / 1e6)}M`;
    if (a >= 1e3) return `${sign}$${trim(a / 1e3)}K`;
    return `${sign}$${Math.round(a)}`;
  }
  if (a >= 1e7) return `${sign}₹${trim(a / 1e7)}Cr`;
  if (a >= 1e5) return `${sign}₹${trim(a / 1e5)}L`;
  if (a >= 1e3) return `${sign}₹${trim(a / 1e3)}K`;
  return `${sign}₹${Math.round(a)}`;
};
export const pct = (n, d = 0) => (n == null || isNaN(n)) ? "—" : `${n.toFixed(d)}%`;
