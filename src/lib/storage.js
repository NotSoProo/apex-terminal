// ── Looking at a member's data (the owner's read-only view: main.jsx, /?view=<id>) ──
// Their data comes from the cloud and stays in memory: nothing is saved on this device or uploaded, so it never mixes
// with yours and never changes theirs. Their settings and reviews stand in for yours; the world is Prop.
// viewing: { id, error, updatedAt (when their journal last reached the cloud; null = never), owner (this device syncs
// with the owner's passcode), members (your member list, for switching between them; [] on a device that isn't yours) }
let viewing = null;
export const viewingMember = () => viewing;
export const startViewing = (id, { data = null, updatedAt = null, error = null } = {}) => {
  const d = data && typeof data === "object" ? data : {};
  const day = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  let info = null;
  try { info = JSON.parse(localStorage.getItem("nsf_cloud_info") || "null"); } catch { /* none */ }
  const owner = info?.role === "owner";
  const list = owner && Array.isArray(info.members) ? info.members.map(String) : [];
  id = String(id);
  viewing = { id, error, updatedAt: error ? null : updatedAt, owner, members: list, keys: { nsf_settings: d.settings || {}, nsf_reviews: d.reviews || {}, nsf_kite_live: null, nsf_world: "prop",
    nsf_views: { personal: "All", prop: "Prop" }, nsf_cloud: { enabled: false, passcode: "", version: null, syncedAt: null, etag: null }, nsf_cloud_info: null,
    nsf_weekly_snooze: day, nsf_monthly_snooze: day } };
  return { nsf_trades: Array.isArray(d.trades) ? d.trades : [], nsf_fills: Array.isArray(d.fills) ? d.fills : [], nsf_ignored: Array.isArray(d.ignored) ? d.ignored : [] };
};

// ── Small settings: localStorage (synchronous, tiny) ──
export const store = {
  get(key, fallback) {
    if (viewing && key in viewing.keys) return viewing.keys[key] ?? fallback;
    let v;
    try { v = localStorage.getItem(key); } catch { return fallback; }
    if (v == null) return fallback;
    try { return JSON.parse(v); } catch { return v; } // a few old keys were saved as plain strings
  },
  /** This device's own value, even while a member's journal is on screen (the crash screen's backup is yours) */
  own(key, fallback) {
    let v;
    try { v = localStorage.getItem(key); } catch { return fallback; }
    if (v == null) return fallback;
    try { return JSON.parse(v); } catch { return v; }
  },
  // Returns false when the browser refused (storage full or blocked), so callers can say so.
  set(key, value) { if (viewing) return true; try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } },
};

// ── Your trading data ──
// IndexedDB is the main store: it holds hundreds of MB and writes all keys in one transaction (all or nothing).
// While the data is small enough (about two years at a normal pace) the same three keys are also mirrored to
// localStorage, where versions of NSF² before IndexedDB kept them, so rolling the app back on Vercel still finds your
// data. Every save carries an increasing sequence number in both places, so the next launch knows which copy is newer:
//   · mirror written by this version, newer than IndexedDB → the IndexedDB write didn't land: use the mirror
//   · mirror changed by something else (an older version during a rollback, a tool) → combine it into IndexedDB's copy
//     (records from both are kept; where both have one, the other version's wins), so neither side's work is lost
//   · otherwise IndexedDB.
// A copy is never removed before IndexedDB has confirmed a newer save.
export const BIG_KEYS = ["nsf_trades", "nsf_fills", "nsf_ignored"];
// The copy this device and the cloud last agreed on, kept so two devices' changes can be merged (see merge.js)
export const SYNC_BASE_KEY = "nsf_sync_base";
const META_KEY = "nsf_meta";          // in IndexedDB: { seq } of the saved data
const MIRROR_META = "nsf_mirror_meta"; // in localStorage: { seq, h } — h fingerprints the three mirrored strings
const HINT_KEY = "nsf_idb_hint";       // in localStorage: { seq, n } after each confirmed IndexedDB save
const MIRROR_MAX_CHARS = 1_500_000;    // localStorage is ~5 MB, and Safari counts 2 bytes per character
const IDB_TIMEOUT_MS = 10_000;
const DB_NAME = "nsf", DB_STORE = "kv";

let dbPromise = null;
let dbHandle = null; // the open database, once ready: lets a save start synchronously (see dbWrite)
const forget = () => { dbHandle = null; dbPromise = null; };
const openDb = () => dbPromise ??= new Promise((resolve, reject) => {
  if (typeof indexedDB === "undefined") return reject(new Error("no IndexedDB"));
  const req = indexedDB.open(DB_NAME, 1);
  req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
  req.onsuccess = () => {
    const db = req.result;
    db.onversionchange = () => { db.close(); forget(); }; // a newer version in another tab needs to upgrade: step aside
    db.onclose = forget;                                 // closed by the browser (Safari can): reopen on the next save
    dbHandle = db;
    resolve(db);
  };
  req.onerror = () => { forget(); reject(req.error); };
  req.onblocked = () => { forget(); reject(new Error("IndexedDB blocked")); };
});
const dbRead = async (keys) => {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, "readonly"), st = tx.objectStore(DB_STORE), out = {};
    keys.forEach(k => { const r = st.get(k); r.onsuccess = () => { out[k] = r.result; }; });
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
  });
};
// When the database is already open, the transaction starts in the same tick and is committed at once. That matters
// when the app is being closed: a save started from the close handler must not wait for the event loop, which may
// never turn again for this page. Transactions commit in the order they start.
const writeTx = (db, obj) => new Promise((resolve, reject) => {
  const tx = db.transaction(DB_STORE, "readwrite"), st = tx.objectStore(DB_STORE);
  Object.entries(obj).forEach(([k, v]) => st.put(v, k));
  tx.oncomplete = () => resolve(true);
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error || new Error("write aborted"));
  try { tx.commit?.(); } catch { /* older browsers commit on their own */ }
});
const dbWrite = async (obj) => writeTx(dbHandle || await openDb(), obj);

// ── The localStorage mirror ──
const fnv = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36) + "." + s.length; };
const fingerprint = (raw) => BIG_KEYS.map(k => raw[k] == null ? "-" : fnv(raw[k])).join("|");
const removeMirror = () => { for (const k of [MIRROR_META, ...BIG_KEYS]) { try { localStorage.removeItem(k); } catch { /* ignore */ } } };
const tooBigToMirror = (obj) => (obj.nsf_fills?.length || 0) * 280 + (obj.nsf_trades?.length || 0) * 600 > MIRROR_MAX_CHARS;
// The three keys, then the meta that vouches for them. If any key fails, the meta is removed, so whatever is left
// reads as "written by something else" and gets combined, never trusted as complete.
const writeMirror = (obj, seq) => {
  if (tooBigToMirror(obj)) return false;
  try {
    const raw = Object.fromEntries(BIG_KEYS.map(k => [k, JSON.stringify(obj[k] ?? [])]));
    if (BIG_KEYS.reduce((n, k) => n + raw[k].length, 0) > MIRROR_MAX_CHARS) return false;
    try { localStorage.removeItem(MIRROR_META); } catch { /* ignore */ }
    for (const k of BIG_KEYS) localStorage.setItem(k, raw[k]);
    localStorage.setItem(MIRROR_META, JSON.stringify({ seq, h: fingerprint(raw) }));
    return true;
  } catch {
    try { localStorage.removeItem(MIRROR_META); } catch { /* ignore */ }
    return false;
  }
};

let lastSeq = 0;
const nextSeq = () => (lastSeq = Math.max(Date.now(), lastSeq + 1)); // comparable across tabs and launches

let mode = "idb"; // "idb" | "local" (IndexedDB unavailable: localStorage is the store) | "degraded" (saved data couldn't be read)
export const storageMode = () => mode;

const parse = (s) => { if (s == null) return undefined; try { return JSON.parse(s); } catch { return undefined; } };
const arr = (v) => Array.isArray(v) ? v : [];
const unionBy = (mine, theirs, keyOf) => {
  const m = new Map();
  for (const x of [...arr(mine), ...arr(theirs)]) if (x && typeof x === "object" && keyOf(x) != null) m.set(keyOf(x), x); // theirs wins a clash
  return [...m.values()];
};
const combine = (mine, theirs) => ({
  nsf_trades: unionBy(mine.nsf_trades, theirs.nsf_trades, t => t.id),
  nsf_fills: unionBy(mine.nsf_fills, theirs.nsf_fills, f => f.key),
  nsf_ignored: [...new Set([...arr(mine.nsf_ignored), ...arr(theirs.nsf_ignored)].filter(k => typeof k === "string"))],
});
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error("IndexedDB timed out")), ms))]);

/** Load trades, fills and ignored keys (and the sync base). See the note above for which copy wins.
 *  foreign says whether another version's copy came in (then Kite positions are rebuilt and saved):
 *    "migrated"   — IndexedDB had nothing yet (first launch after upgrading): that copy simply becomes the data
 *    "descendant" — an older version carried on from our last save (a rollback): its copy is taken whole
 *    "union"      — an older version started from nothing while IndexedDB held data (rolled back past the mirror):
 *                   both are combined, and the result may hold more than the cloud does */
export async function loadBig() {
  let fromDb = null;
  try { fromDb = await withTimeout(dbRead([...BIG_KEYS, META_KEY, SYNC_BASE_KEY]), IDB_TIMEOUT_MS); } catch { forget(); }
  const raw = {};
  let hasMirror = false;
  for (const k of BIG_KEYS) { let v = null; try { v = localStorage.getItem(k); } catch { /* blocked */ } raw[k] = v; if (v != null) hasMirror = true; }
  const mirror = hasMirror ? Object.fromEntries(BIG_KEYS.map(k => [k, parse(raw[k])])) : null;
  const meta = store.get(MIRROR_META, null);
  const mirrorOurs = !!(mirror && meta && meta.h === fingerprint(raw));
  try { navigator.storage?.persist?.(); } catch { /* best effort: ask the browser not to evict this data */ }

  if (fromDb) {
    mode = "idb";
    const idb = Object.fromEntries(BIG_KEYS.map(k => [k, fromDb[k]]));
    const idbSeq = +fromDb[META_KEY]?.seq || 0;
    lastSeq = Math.max(idbSeq, +meta?.seq || 0);
    let data = idb, foreign = null, resave = false;
    const hasIdb = BIG_KEYS.some(k => fromDb[k] !== undefined);
    const keyByKey = () => Object.fromEntries(BIG_KEYS.map(k => [k, mirror[k] !== undefined ? mirror[k] : idb[k]]));
    if (mirror && mirrorOurs && +meta.seq > idbSeq) { data = mirror; resave = true; }  // IndexedDB missed the last save
    else if (mirror && !mirrorOurs) {
      // Another version changed the mirror. If it started from our latest save (the meta is still there and at least
      // as new as IndexedDB), its copy carries on from ours, deletions included: take it. If IndexedDB is empty, it's
      // the first launch after upgrading: take it. Otherwise it started from nothing while IndexedDB held data: combine.
      if (!hasIdb) { data = keyByKey(); foreign = "migrated"; }
      else if (meta && +meta.seq >= idbSeq) { data = keyByKey(); foreign = "descendant"; }
      else { data = combine(idb, mirror); foreign = "union"; }
      resave = true;
    }
    if (resave) {
      const seq = nextSeq();
      mirrorFor(data, seq);
      try { await dbWrite({ ...data, [META_KEY]: { seq } }); noteSaved(seq, data); } catch { forget(); }
    }
    return { ...data, [SYNC_BASE_KEY]: fromDb[SYNC_BASE_KEY] ?? null, foreign };
  }
  // IndexedDB missing or not answering. Carry on from the mirror unless IndexedDB is known to hold more or newer data
  // than it (then saving here would later replace that data): in that case stay read-only.
  const hint = store.get(HINT_KEY, null), cloud = store.get("nsf_cloud", null);
  const count = (d) => arr(d.nsf_trades).length + arr(d.nsf_fills).length;
  if (mirror) {
    const idbAhead = hint && (mirrorOurs ? +meta.seq < +hint.seq : +hint.n > count(mirror));
    mode = idbAhead ? "degraded" : "local";
    lastSeq = +meta?.seq || 0;
    return idbAhead ? { [SYNC_BASE_KEY]: null, foreign: null } : { ...mirror, [SYNC_BASE_KEY]: null, foreign: mirrorOurs ? null : "migrated" };
  }
  // No copy here at all. If IndexedDB held data before, or this device was synced, don't pretend the journal is empty.
  mode = (hint && +hint.n > 0) || (cloud?.enabled && cloud?.version) ? "degraded" : "local";
  return { [SYNC_BASE_KEY]: null, foreign: null };
}
// When a save can't be mirrored (too big, or localStorage full), the mirror left behind is older than the data. It
// isn't removed until IndexedDB confirms that same save, so it can never be the only copy that goes missing.
let dropMirrorAtSeq = 0;
const mirrorFor = (obj, seq) => {
  if (writeMirror(obj, seq)) { dropMirrorAtSeq = 0; return true; }
  dropMirrorAtSeq = seq;
  return false;
};
const noteSaved = (seq, data) => {
  store.set(HINT_KEY, { seq, n: arr(data.nsf_trades).length + arr(data.nsf_fills).length });
  if (dropMirrorAtSeq === seq) { removeMirror(); dropMirrorAtSeq = 0; }
};

/** Save trades, fills and ignored keys. Resolves true only when the main store has them (IndexedDB, or localStorage
 *  in "local" mode), so the app can warn otherwise. */
export async function saveBig(obj) {
  if (viewing) return true; // a member's data: never saved here
  if (mode === "degraded") return false; // nothing was loaded: saving would replace real data with nothing
  const seq = nextSeq();
  const mirrored = mirrorFor(obj, seq); // synchronous, so it lands even as the page closes
  if (mode === "local") return mirrored;
  try {
    await dbWrite({ ...obj, [META_KEY]: { seq } });
    noteSaved(seq, obj);
    return true;
  } catch {
    forget(); // reopen next time
    return false;
  }
}

// The sync base is a second full copy, so it only lives in IndexedDB. Without it, merges keep everything from both
// sides (nothing counts as deleted), which is safe, just less tidy.
export async function saveSyncBase(value) {
  if (viewing || mode !== "idb") return false;
  try { return await dbWrite({ [SYNC_BASE_KEY]: value }); } catch { forget(); return false; }
}
