// Your trades as rows for the strategy pool (#84 phase 7; the pool's rules are in strategyPool.js).
//
// A trade becomes a row when: it's closed on or after the pool's start, on the new review, with an NSS 4H or NSS 1H
// setup, its review done, and on a book that's in use (an archived one, like Exness, isn't). In your app that's
// Kite, Offline and Prop; in NSF² Learn, Prop. Each row holds only the pooled fields: no money, no words, no ids.
// Rows go up with every sync (the cloud keeps them beside your data) and "Mine" is worked out from them on this device.
import { accountById, hiddenAccountIds, worldOfTrade } from "./accounts.js";
import { checklistV2, checklistGradeOf, gapsV2, isV2, SETUPS_V2 } from "./reviewV2.js";
import { leanSides, tradeBias } from "./bias.js";
import { instrumentKey } from "./instruments.js";
import { isPlan } from "./plans.js";
import { utcOfSrv } from "./prop.js";
import { closedDate, isClosed, isPropTrade, isUsd, isOwnUsdTrade, netOf, platformOf, rOf, yourRiskOf } from "./trades.js";
import { ON_TIME_MS, POOL_FROM, POOL_SETUPS, cleanRow } from "./strategyPool.js";

const IST = 5.5 * 3600e3;
const known = (x) => typeof x === "string" && /^\d{2}:\d{2}/.test(x) && x.slice(0, 5) !== "00:00" ? x.slice(0, 5) : "";
const istMs = (day, time) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ""))) return NaN;
  const [y, m, d] = day.split("-").map(Number), [h, mi] = (time || "23:59").split(":").map(Number);
  return Date.UTC(y, m - 1, d, h, mi, time ? 0 : 59) - IST;
};
const tzOf = (t, settings) => accountById(settings, platformOf(t))?.tz || "ny";

/** When a trade closed (ms): the firm's server time, else its last exit order's time or the exit time typed (India),
 *  else the end of its exit day in India. Never its entry time: that would make the 24-hour window shorter than it is */
export const exitMsOf = (t, settings) => {
  if (t.srvClose) { const ms = utcOfSrv(t.srvClose, tzOf(t, settings)); if (Number.isFinite(ms)) return ms; }
  const legs = Array.isArray(t.exitLegs) ? t.exitLegs : [];
  return istMs(closedDate(t), known(legs[legs.length - 1]?.time) || known(t.exitTime));
};
/** When a trade opened (ms), or NaN when its time isn't known */
export const entryMsOf = (t, settings) => {
  if (t.srvOpen) { const ms = utcOfSrv(t.srvOpen, tzOf(t, settings)); if (Number.isFinite(ms)) return ms; }
  const time = known(t.entryTime);
  return time ? istMs(t.date, time) : NaN;
};
/** Was the checklist first saved before the exit or within 24 hours of it? (false with no stamp: it can't be shown) */
export const onTimeOf = (t, settings) => {
  const at = Date.parse(t?.checklistAt || ""), exit = exitMsOf(t, settings);
  return Number.isFinite(at) && Number.isFinite(exit) && at <= exit + ON_TIME_MS;
};

/** Which book a trade is in for the pool: "kite", "offline", "prop", or null (your own $ account: not in use) */
export const poolBookOf = (t) => isUsd(t) ? (isOwnUsdTrade(t) || worldOfTrade(t) !== "prop" ? null : "prop") : platformOf(t) === "Kite" ? "kite" : "offline";

/** R for the pool: what the trade made against the risk at its first stop, on every book, so a Kite trade and a prop
 *  trade mean the same thing. Prop: its R as the app shows it (the risk planned at entry). Kite and Offline: net ÷ your
 *  money at the first stop (their own R view stays 1% of capital; that's a sizing unit, not the setup's). */
export const poolROf = (t) => {
  if (isPropTrade(t)) return rOf(t);
  const risk = yourRiskOf(t);
  return risk > 0 ? netOf(t) / risk : null;
};
/** The monthly and weekly line: with the trade (true) or not (false) only when both are set and lean one way; unknown
 *  (no bias market, not set, neutral) isn't "aligned", so it stays out of the line's figures */
export const mwLineOf = (t, settings) => {
  const b = tradeBias(settings, t);
  if (!b) return undefined;
  const m = leanSides(b.macro, b.sign), w = leanSides(b.weekly, b.sign);
  return m == null || w == null ? undefined : m && w;
};

const EXIT = { Target: "Target", Stop: "Stop", Trailed: "Trailed", "Stopped at BE": "BE", "Closed early (fear)": "Early", "Closed early (plan changed)": "Early" };

/** Does a trade belong in the pool? */
export const inPool = (t, settings, from = POOL_FROM) => !!t && isClosed(t) && !isPlan(t) && closedDate(t) >= from
  && POOL_SETUPS.includes(t.setupTag) && SETUPS_V2.some(([s]) => s === t.setupTag)
  && isV2(t, settings) && !!poolBookOf(t) && !hiddenAccountIds(settings).includes(platformOf(t)) && gapsV2(t, settings).length === 0;

/** One trade's row: only the pooled fields (strategyPool.js REVIEW_FIELDS), cleaned */
export const rowOf = (t, settings) => {
  const book = poolBookOf(t), r = poolROf(t), entry = entryMsOf(t, settings), exit = exitMsOf(t, settings);
  const lines = Object.fromEntries(checklistV2(t, settings).map(x => [x.key, x.value]));
  const b = tradeBias(settings, t);
  let hour;
  if (t.srvOpen) hour = +String(t.srvOpen).slice(11, 13);              // the firm's clock
  else if (known(t.entryTime)) hour = +known(t.entryTime).slice(0, 2);  // India's
  return cleanRow({
    setup: t.setupTag, book, phase: book === "prop" ? accountById(settings, platformOf(t))?.phase : book,
    market: b?.market || instrumentKey(t) || undefined, direction: t.direction,
    month: closedDate(t).slice(0, 7), ...lines, mw: mwLineOf(t, settings),
    grade: checklistGradeOf(t, settings) || undefined, onTime: onTimeOf(t, settings), exit: EXIT[t.exitType],
    r: r == null || !Number.isFinite(r) ? undefined : r,
    hold: Number.isFinite(entry) && Number.isFinite(exit) && exit >= entry ? Math.round((exit - entry) / 60e3) : undefined,
    hour: Number.isFinite(hour) ? hour : undefined,
  });
};

/** Your trades in the pool, as rows: what each sync sends and what "Mine" adds up */
export const strategyRowsOf = (trades, settings, from = POOL_FROM) => {
  const out = [];
  for (const t of trades || []) if (inPool(t, settings, from)) { const row = rowOf(t, settings); if (row) out.push(row); }
  return out;
};
