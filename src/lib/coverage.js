// ── Days a Kite tradebook covers ──
// Kite's sync only ever sees the day it runs; Zerodha Console's tradebook is the full record. Each upload notes the days
// it covers, per segment (Console downloads one segment at a time), in settings.kiteCoverage: { [segment]: [[from, to]…] }.
// On a covered day the tradebook is the final word: an exit typed by hand there gives way to the real fills (kite.js),
// except a settlement at expiry, which no tradebook has.
import { addDays } from "./dates.js";

export const SEGMENTS = ["F&O", "Commodity", "Equity", "Currency"];
const BY_EXCHANGE = { MCX: "Commodity", NFO: "F&O", BFO: "F&O", CDS: "Currency", BCD: "Currency", NSE: "Equity", BSE: "Equity" };
const BY_SEGMENT = { COM: "Commodity", FO: "F&O", CDS: "Currency", EQ: "Equity" };

/** The Console segment a fill or trade belongs to */
export const segOf = (f) => BY_EXCHANGE[String(f?.exchange || "").toUpperCase()] || BY_SEGMENT[String(f?.segment || "").toUpperCase()]
  || (/(FUT|CE|PE)$/i.test(f?.sym || f?.stockName || "") ? "F&O" : "Equity");

// Ranges merged when they overlap or touch, so the list stays short
const merge = (list) => {
  const out = [];
  for (const [a, b] of [...list].filter(r => r && r[0] && r[1] && r[0] <= r[1]).sort((x, y) => x[0].localeCompare(y[0]))) {
    const last = out[out.length - 1];
    if (last && a <= addDays(last[1], 1)) { if (b > last[1]) last[1] = b; } else out.push([a, b]);
  }
  return out;
};

/** settings.kiteCoverage with [from, to] added for a segment */
export const addCoverage = (cov, seg, from, to) => {
  const c = cov && typeof cov === "object" ? cov : {};
  return { ...c, [seg]: merge([...(Array.isArray(c[seg]) ? c[seg] : []), [from, to]]) };
};

/** Does a tradebook cover this segment on this day? */
export const isCovered = (cov, seg, day) => !!day && Array.isArray(cov?.[seg]) && cov[seg].some(([a, b]) => day >= a && day <= b);

/** Is the whole span [from, to] covered for a segment? */
export const coversSpan = (cov, seg, from, to) => Array.isArray(cov?.[seg]) && merge(cov[seg]).some(([a, b]) => a <= from && b >= to);

/** The first and last trade day in a set of tradebook fills, per segment: { [segment]: [from, to] } */
export const spanOfFills = (fills) => {
  const out = {};
  for (const f of fills || []) {
    if (!f?.date) continue;
    const s = segOf(f), r = out[s];
    out[s] = r ? [f.date < r[0] ? f.date : r[0], f.date > r[1] ? f.date : r[1]] : [f.date, f.date];
  }
  return out;
};
