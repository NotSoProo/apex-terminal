export const USD_INR = 100; // prop P&L converts at a fixed ₹100 per $
// Compact Indian amounts (₹10.49L, ₹1.28Cr, ₹37.2K). Digits are cut, not rounded up, so a number
// never reads higher than it is: ₹11,99,819 shows as ₹11.99L, the same as Kite.
const cut = (x, d) => { const f = 10 ** d; return (Math.floor(x * f + 1e-6) / f).toFixed(d); };
export const fmtAbs = (a, cur) => {
  if (a >= 1e7) return cur + cut(a / 1e7, 2) + "Cr";
  if (a >= 1e5) return cur + cut(a / 1e5, 2) + "L";
  if (a >= 1e3) return cur + cut(a / 1e3, 1) + "K";
  return cur + (cur === "$" && a < 100 ? a.toFixed(2).replace(/\.00$/, "") : Math.round(a).toString());
};
// Prices on screen. Rupee prices: whole numbers from 100 up (13,094.88 → 13,095), smaller ones such as option
// premiums keep 2 decimals. USD/prop prices keep their precision, since a forex quote lives in its 4th–5th decimal (1.08345).
export const px = (p, usd = false) => {
  const n = +p;
  if (p === "" || p == null || isNaN(n)) return "—";
  if (usd) return n.toLocaleString("en-US", { maximumFractionDigits: 5 });
  return Math.abs(n) >= 100 ? Math.round(n).toLocaleString("en-IN") : String(Math.round(n * 100) / 100);
};
export const fmt = (n, cur = "₹") => (n == null || isNaN(n)) ? "—" : (n < 0 ? "−" : "") + fmtAbs(Math.abs(n), cur);
/**
 * Format an amount for the current display mode.
 *  disp: { mode: "numbers" | "R" | "pct" | "hidden", cap (₹), avgRisk (₹) }
 *  o.cur  "₹" | "$"   — $ amounts convert at USD_INR for % and R
 *  o.full  show every digit (₹1,23,456) instead of ₹1.23L — not used on screen any more
 *  o.signed  prefix + on gains
 */
export const amt = (n, disp, o = {}) => {
  const { cur = "₹", full = false, signed = false, cap } = o;
  const mode = disp?.mode || "numbers";
  if (mode === "hidden") return "•••";
  if (n == null || isNaN(n)) return "—";
  const inr = n * (cur === "$" ? USD_INR : 1);
  const base = cap ?? disp?.cap;
  let s;
  if (mode === "pct" && base > 0) { const p = Math.abs(inr / base * 100); s = (p < 10 ? p.toFixed(2) : p.toFixed(1)) + "%"; }
  else if (mode === "R" && disp?.avgRisk > 0) s = Math.abs(inr / disp.avgRisk).toFixed(2) + "R";
  else s = full ? `${cur}${Math.round(Math.abs(n)).toLocaleString("en-IN")}` : fmtAbs(Math.abs(n), cur);
  const neg = n < 0 && Math.abs(n) >= 0.5;
  return (neg ? "−" : signed && n >= 0.5 ? "+" : "") + s;
};
// Compact axis labels: ₹12L, ₹1.5L, ₹20K
export const axisAmt = (v, disp) => {
  if (disp?.mode !== "numbers") return amt(v, disp);
  const a = Math.abs(v), sign = v < 0 ? "−" : "";
  const trim = (x) => String(+x.toFixed(x >= 10 ? 0 : 1));
  if (a >= 1e7) return `${sign}₹${trim(a / 1e7)}Cr`;
  if (a >= 1e5) return `${sign}₹${trim(a / 1e5)}L`;
  if (a >= 1e3) return `${sign}₹${trim(a / 1e3)}K`;
  return `${sign}₹${Math.round(a)}`;
};
export const pct = (n, d = 0) => (n == null || isNaN(n)) ? "—" : `${n.toFixed(d)}%`;
