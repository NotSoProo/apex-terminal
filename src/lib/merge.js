import { addCoverage } from "./coverage.js";
// Combining two copies of your data that both changed since they last matched — the way git combines branches.
//
// base   = the copy this device and the cloud last agreed on (null when unknown: nothing then counts as deleted)
// local  = this device now;  remote = the cloud now
//
// Per record and per field: a change made on only one side is kept; when both sides changed the same field of the
// same record, this device wins. Something deleted on one side and left alone on the other is deleted; deleted on
// one side but edited on the other is kept, so an edit is never silently lost (except on Kite positions, below).

import { KITE_COMPUTED } from "./kite.js";
import { countKeys, goneFpPrefix, IMPORTED, isImportedProp, keysToForget, ticketsGone } from "./mt5.js";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// Structural equality that ignores key order and keys set to undefined (JSON round trips drop those)
export const deepEqual = (a, b) => {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return Number.isNaN(a) && Number.isNaN(b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  const ka = Object.keys(a).filter(k => a[k] !== undefined), kb = Object.keys(b).filter(k => b[k] !== undefined);
  return ka.length === kb.length && ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
};

const blank = (v) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length) || (isObj(v) && !Object.keys(v).length);

// One record, field by field. Nested objects (a trade's checklist, settings.propSizes) merge the same way.
// Without a base, gaps on one side are filled from the other and `first` wins real disagreements.
const unionCoverage = (a, z) => {
  let out = {};
  for (const c of [a, z]) for (const [seg, list] of Object.entries(c && typeof c === "object" ? c : {})) for (const r of Array.isArray(list) ? list : []) out = addCoverage(out, seg, r[0], r[1]);
  return out;
};
export const mergeFields = (b, first, second) => {
  const out = {};
  for (const k of new Set([...Object.keys(first), ...Object.keys(second)])) {
    const fv = first[k], sv = second[k], bv = b ? b[k] : undefined;
    let v;
    if (deepEqual(fv, sv)) v = fv;
    else if (!b) v = blank(fv) ? sv : fv;
    else if (deepEqual(fv, bv)) v = sv;   // only the other side changed it
    else if (deepEqual(sv, bv)) v = fv;   // only this side changed it
    else if (isObj(fv) && isObj(sv)) v = mergeFields(isObj(bv) ? bv : {}, fv, sv);
    else v = fv;                          // both changed it differently
    if (v !== undefined) out[k] = v;
  }
  return out;
};

// Lists of records with a stable id (trades by id, fills by key). Keeps local order, then records new from remote.
// unchanged(x, b) decides whether a record still matches its base copy (by default: exactly equal).
export const mergeRecords = (base, local, remote, idOf, unchanged = deepEqual, keepLocal = false) => {
  const B = base ? new Map(base.map(x => [idOf(x), x])) : null;
  const R = new Map(remote.map(x => [idOf(x), x]));
  const out = [], seen = new Set();
  for (const l of local) {
    const id = idOf(l);
    if (seen.has(id)) continue;
    seen.add(id);
    const r = R.get(id), b = B?.get(id);
    if (r === undefined) { if (keepLocal || !B || b === undefined || !unchanged(l, b)) out.push(l); continue; }
    out.push(deepEqual(l, r) ? l : mergeFields(b ?? null, l, r)); // no base for this record → fill gaps
  }
  for (const r of remote) {
    const id = idOf(r);
    if (seen.has(id)) continue;
    seen.add(id);
    const b = B?.get(id);
    if (!B || b === undefined || !unchanged(r, b)) out.push(r);
  }
  return out;
};

// What you changed about a trade, as opposed to what the app works out: behaviour flags for every trade, and for Kite
// positions everything rebuilt from fills. A difference only there isn't an edit, so it never keeps a trade alive that
// the other device deleted. (For a Kite position the delete always wins: its fills stay ignored.)
const DERIVED = new Set(["behaviourFlags"]), KITE_DERIVED = new Set(["behaviourFlags", ...KITE_COMPUTED]);
const userPart = (t) => {
  if (!isObj(t)) return t;
  const skip = t.source === "kite_import" ? KITE_DERIVED : DERIVED;
  return Object.fromEntries(Object.entries(t).filter(([k]) => !skip.has(k)));
};
const tradeUnchanged = (x, b) => deepEqual(userPart(x), userPart(b));

// A prop trade deleted on one device while the other imported it again (the report, or a paste of the same ticket or
// fingerprint, mt5.js): the delete wins, because the import only brought back what you threw away. Only for records
// one side doesn't have (that side deleted it, or the other imported it) and that are new or changed since the two
// copies last matched; a trade both still have is never touched, however a look-alike was deleted. And only with
// that shared history (without it, as with Combine both, nothing counts as deleted). Your own review work on it since
// (a grade, a note) keeps it, as with any record edited on one side and deleted on the other, and then the keys that
// kept it out are forgotten, so a later sync doesn't take it away. Stop, target and exit type don't count as review
// work: an import fills those in too.
const REVIEW_SKIP = new Set(["id", "behaviourFlags", "stopLoss", "target", "exitType", ...IMPORTED]);
const reviewPart = (t) => Object.fromEntries(Object.entries(t).filter(([k]) => !REVIEW_SKIP.has(k)));
const dropGone = (trades, ignored, base, local, remote) => {
  const gone = ignored.filter(k => String(k).startsWith("gone:"));
  if (!gone.length) return { trades, ignored };
  const set = new Set(gone), B = new Map(base.map(t => [t?.id, t])), fpLeft = new Map(), forget = new Set(), out = [];
  const L = new Set(local.map(t => t?.id)), R = new Set(remote.map(t => t?.id));
  for (const t of trades) {
    const was = isObj(t) ? B.get(t.id) : undefined;
    if (!isObj(t) || !isImportedProp(t) || (L.has(t.id) && R.has(t.id)) || (was && deepEqual(t, was))) { out.push(t); continue; }
    let hit = ticketsGone(t, set);
    const fpp = hit ? "" : goneFpPrefix(t);
    if (fpp) {
      if (!fpLeft.has(fpp)) fpLeft.set(fpp, countKeys(gone, fpp));
      if (fpLeft.get(fpp) > 0) { fpLeft.set(fpp, fpLeft.get(fpp) - 1); hit = true; }
    }
    if (!hit) { out.push(t); continue; }
    if (was && !deepEqual(reviewPart(t), reviewPart(was))) { out.push(t); keysToForget(t, ignored).forEach(k => forget.add(k)); }
  }
  return { trades: out, ignored: forget.size ? ignored.filter(k => !forget.has(k)) : ignored };
};

// Sets of strings (ignored fill keys): added on either side stays; removed on either side goes.
export const mergeSets = (base, local, remote, keepLocal = false) => {
  const B = base ? new Set(base) : null, L = new Set(local), R = new Set(remote);
  const keep = (x, other) => other.has(x) || !B || !B.has(x);
  return [...new Set([...local.filter(x => keepLocal || keep(x, R)), ...remote.filter(x => keep(x, L))])];
};

// Maps of whole entries (reviews by period): when both sides changed the same entry, `pick` chooses one.
export const mergeMap = (base, local, remote, pick) => {
  const out = {};
  for (const k of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    const lv = local[k], rv = remote[k], bv = base ? base[k] : undefined;
    let v;
    if (lv === undefined) v = base && bv !== undefined && deepEqual(rv, bv) ? undefined : rv;
    else if (rv === undefined) v = base && bv !== undefined && deepEqual(lv, bv) ? undefined : lv;
    else if (deepEqual(lv, rv)) v = lv;
    else if (base && deepEqual(lv, bv)) v = rv;
    else if (base && deepEqual(rv, bv)) v = lv;
    else v = pick(lv, rv);
    if (v !== undefined) out[k] = v;
  }
  return out;
};

// When a trade's checklist was first saved (#84 3e): the earliest either device has, never a later one, so a review
// done in time on the phone stays in time after the laptop saves its own first answer
const earliestStamps = (trades, local, remote) => {
  const at = new Map();
  for (const t of [...local, ...remote]) {
    const v = t?.checklistAt;
    if (typeof v === "string" && v && (!at.has(t.id) || v < at.get(t.id))) at.set(t.id, v);
  }
  return at.size ? trades.map(t => at.has(t.id) && t.checklistAt !== at.get(t.id) ? { ...t, checklistAt: at.get(t.id) } : t) : trades;
};
const laterReview = (l, r) => String(r?.completedAt || "") > String(l?.completedAt || "") ? r : l;
const arr = (v) => Array.isArray(v) ? v : [];
const obj = (v) => isObj(v) ? v : {};

// Settings kept as maps of records, by id or by date: how many levels down a record sits (bias: week → instrument)
const KEYED = { accounts: 1, ledger: 1, mtfLog: 1, pledgedLog: 1, investLog: 1, investStatements: 1, mtf: 1, bias: 2, optionPresets: 1, propSizes: 1, groupDismissed: 1, closes: 1 };
const addMissing = (cloud, device, depth) => {
  const out = { ...cloud };
  for (const [id, v] of Object.entries(device)) {
    if (!Object.hasOwn(cloud, id)) out[id] = v;
    else if (depth > 1 && isObj(cloud[id]) && isObj(v)) out[id] = addMissing(cloud[id], v, depth - 1);
  }
  return out;
};
/** Combine both (no shared history) for settings: field by field the cloud wins and gaps are filled (mergeFields), and
 * in the maps of records a record only one side has (an account made on this device, a ledger entry, a day of the MTF
 * or pledged-margin log, an instrument's bias for a week) is kept too. A record both have is the cloud's, whole: an MTF
 * day is a snapshot (a symbol missing from it was sold), and an account's fields (status, archived, risk and its log)
 * go together. */
export const combineSettings = (cloud, device) => {
  const out = mergeFields(null, cloud, device);
  for (const [k, depth] of Object.entries(KEYED)) if (isObj(cloud[k]) && isObj(device[k])) out[k] = addMissing(cloud[k], device[k], depth);
  return out;
};

const later = (a, b) => (String(b?.at || "") > String(a?.at || "") ? b : a);
/** Two devices' closes (#84 6): per month, the month's own fields (when, how, what wasn't done) from the later close,
 *  each book from whichever side saved it later */
export const mergeCloses = (lc, rc) => {
  const out = {};
  for (const m of new Set([...Object.keys(lc), ...Object.keys(rc)])) {
    const l = isObj(lc[m]) ? lc[m] : null, r = isObj(rc[m]) ? rc[m] : null;
    if (!l || !r) { out[m] = l || r; continue; }
    // a book the later close left out (an account archived since) comes back only if the other side saved it after
    const top = later(l, r), other = top === l ? r : l, books = { ...obj(top.books) };
    for (const [b, v] of Object.entries(obj(other.books))) if (!books[b] ? String(v?.at || "") > String(top.at || "") : true) books[b] = later(books[b] || null, v);
    out[m] = { ...top, books };
  }
  return out;
};

/**
 * Merge the synced parts of two copies: { trades, fills, ignored, settings, reviews, kiteLive }.
 * Kite positions are derived from fills, so callers rebuild them from the merged fills afterwards.
 * Without a base (first connect of a device that already has data) everything from both sides is kept and the
 * cloud's settings win, since the cloud copy is the one every other device already uses.
 */
// keepLocal: nothing this device has is deleted because the cloud lacks it (used once after a rollback past the mirror,
// when an older version may have uploaded a near-empty journal); edits still merge against the base.
const ARRIVED = ["dailyBiasFrom", "biasMarketsFrom"];
export const mergeData = (base, local, remote, { keepLocal = false } = {}) => {
  const b = base && typeof base === "object" ? base : null;
  const settings0 = b
    ? mergeFields(obj(b.settings), obj(local.settings), obj(remote.settings))
    : combineSettings(obj(remote.settings), obj(local.settings));
  // The days tradebooks cover only ever grow: both sides' ranges, combined per segment (a field merge would keep one list)
  // …unless one side cleared it since they last agreed (Clear Kite trades): then it stays cleared
  const has = (x) => !!x?.settings?.kiteCoverage;
  const cleared = b && !keepLocal && has(b) && (!has(local) || !has(remote)); // keepLocal: this device's copy stands
  let settings = settings0;
  if (cleared) { settings = { ...settings0 }; delete settings.kiteCoverage; }
  else if (has(local) || has(remote)) settings = { ...settings0, kiteCoverage: unionCoverage(local.settings?.kiteCoverage, remote.settings?.kiteCoverage) };
  // The days a change arrived (the daily bias, #75's markets): the earliest either device saw, so a device that opened
  // the new version later can't move it forward and reopen reviews done in between
  for (const k of ARRIVED) {
    const days = [local.settings?.[k], remote.settings?.[k]].filter(d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    if (days.length) settings = { ...settings, [k]: days[0] };
  }
  // Invest's day (#84 3e) is one sync's snapshot: a day both devices recorded is taken whole from one, never mixed
  const li = obj(local.settings?.investLog), ri = obj(remote.settings?.investLog), si = obj(settings.investLog);
  if (Object.keys(li).length && Object.keys(ri).length) {
    const days = {};
    for (const day of Object.keys(si)) days[day] = ri[day] !== undefined ? ri[day] : si[day];
    settings = { ...settings, investLog: days };
  }
  // Closed months (#84 6): each book's saved figures come whole from the device that saved them last, never field by
  // field (a merge mustn't make a close neither device made); a month only one device closed is kept
  const lc = obj(local.settings?.closes), rc = obj(remote.settings?.closes);
  if (Object.keys(lc).length || Object.keys(rc).length) settings = { ...settings, closes: mergeCloses(lc, rc) };
  // How far Kite's funds statement reaches (#77): the furthest either device has, never moved back
  const thru = [local.settings?.kiteStatementThrough, remote.settings?.kiteStatementThrough].filter(d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().pop();
  if (thru) settings = { ...settings, kiteStatementThrough: thru };
  const lk = local.kiteLive, rk = remote.kiteLive;
  const merged = mergeRecords(b ? arr(b.trades) : null, arr(local.trades), arr(remote.trades), t => t.id, tradeUnchanged, keepLocal);
  const sets = mergeSets(b ? arr(b.ignored) : null, arr(local.ignored), arr(remote.ignored), keepLocal);
  const gone = b && !keepLocal ? dropGone(merged, sets, arr(b.trades), arr(local.trades), arr(remote.trades)) : { trades: merged, ignored: sets };
  const { ignored } = gone, trades = earliestStamps(gone.trades, arr(local.trades), arr(remote.trades));
  return {
    trades,
    fills: mergeRecords(b ? arr(b.fills) : null, arr(local.fills), arr(remote.fills), f => f.key, deepEqual, keepLocal),
    ignored,
    settings,
    reviews: mergeMap(b ? obj(b.reviews) : null, obj(local.reviews), obj(remote.reviews), laterReview),
    kiteLive: (rk?.syncedAt || 0) > (lk?.syncedAt || 0) ? rk : lk ?? rk ?? null,
  };
};
