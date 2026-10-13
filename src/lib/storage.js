// ── Small settings: localStorage (synchronous, tiny) ──
export const store = {
  get(key, fallback) {
    let v;
    try { v = localStorage.getItem(key); } catch { return fallback; }
    if (v == null) return fallback;
    try { return JSON.parse(v); } catch { return v; } // a few old keys were saved as plain strings
  },
  // Returns false when the browser refused (storage full or blocked), so callers can say so.
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } },
};

// ── Your trading data: IndexedDB, mirrored to localStorage while it fits ──
// IndexedDB holds hundreds of MB and writes all three keys in one transaction (all or nothing). While the data is
// small enough (years, at a normal pace) the same three keys are also kept in localStorage, where versions of NSF²
// before IndexedDB stored them, so rolling the app back on Vercel still finds your data. A signature of that mirror
// tells the next launch whether something else changed it since (an older version during a rollback, or this version
// while IndexedDB was down); if so, it's the newer copy and moves into IndexedDB.
export const BIG_KEYS = ["nsf_trades", "nsf_fills", "nsf_ignored"];
// The copy this device and the cloud last agreed on, kept so two devices' changes can be merged (see merge.js)
export const SYNC_BASE_KEY = "nsf_sync_base";
const SIG_KEY = "nsf_mirror_sig";
const MIRROR_MAX_CHARS = 3_000_000; // localStorage holds about 5M characters for the whole site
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
// never turn again for this page.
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
const sigOf = (raw) => BIG_KEYS.map(k => raw[k] == null ? "-" : fnv(raw[k])).join("|");
const removeMirror = () => { for (const k of [...BIG_KEYS, SIG_KEY]) { try { localStorage.removeItem(k); } catch { /* ignore */ } } };
// All three keys or none, so a later launch never sees half a save. primary: which copy is the newest —
// "local" until IndexedDB confirms the same save, then "idb".
const writeMirror = (obj, primary) => {
  const roughSize = (obj.nsf_fills?.length || 0) * 280 + (obj.nsf_trades?.length || 0) * 600;
  if (roughSize > MIRROR_MAX_CHARS) { removeMirror(); return false; }
  try {
    const raw = Object.fromEntries(BIG_KEYS.map(k => [k, JSON.stringify(obj[k] ?? [])]));
    if (BIG_KEYS.reduce((n, k) => n + raw[k].length, 0) > MIRROR_MAX_CHARS) { removeMirror(); return false; }
    for (const k of BIG_KEYS) localStorage.setItem(k, raw[k]);
    localStorage.setItem(SIG_KEY, JSON.stringify({ h: sigOf(raw), primary }));
    return true;
  } catch { removeMirror(); return false; }
};
const markMirror = (primary) => { const s = store.get(SIG_KEY, null); if (s) store.set(SIG_KEY, { ...s, primary }); };

let mode = "idb"; // "idb" | "local" (no IndexedDB in this browser, or it isn't answering) | "degraded" (data couldn't be read)
export const storageMode = () => mode;

const parse = (s) => { if (s == null) return undefined; try { return JSON.parse(s); } catch { return undefined; } };
const isEmpty = (d) => BIG_KEYS.every(k => !Array.isArray(d[k]) || d[k].length === 0);
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error("IndexedDB timed out")), ms))]);

// Load trades, fills, ignored keys and the sync base. See the note at the top for which copy wins.
export async function loadBig() {
  let fromDb = null;
  try { fromDb = await withTimeout(dbRead([...BIG_KEYS, SYNC_BASE_KEY]), IDB_TIMEOUT_MS); } catch { forget(); }
  const raw = {};
  let anyLegacy = false;
  for (const k of BIG_KEYS) { let v = null; try { v = localStorage.getItem(k); } catch { /* blocked */ } raw[k] = v; if (v != null) anyLegacy = true; }
  const legacy = anyLegacy ? Object.fromEntries(BIG_KEYS.map(k => [k, parse(raw[k])])) : null;
  try { navigator.storage?.persist?.(); } catch { /* best effort: ask the browser not to evict this data */ }

  if (fromDb) {
    mode = "idb";
    const idb = Object.fromEntries(BIG_KEYS.map(k => [k, fromDb[k]]));
    const hasIdb = BIG_KEYS.some(k => fromDb[k] !== undefined);
    const sig = store.get(SIG_KEY, null);
    const ours = !!(legacy && sig && sig.primary === "idb" && sig.h === sigOf(raw));
    // An empty localStorage copy never replaces real data (an older version that couldn't see it writes "[]")
    const legacyNewer = legacy && (!hasIdb || !ours) && !(hasIdb && isEmpty(legacy) && !isEmpty(idb));
    const data = legacyNewer ? Object.fromEntries(BIG_KEYS.map(k => [k, legacy[k] !== undefined ? legacy[k] : idb[k]])) : idb;
    if (legacyNewer) {
      try { await dbWrite(Object.fromEntries(BIG_KEYS.map(k => [k, data[k] ?? []]))); writeMirror(data, "idb"); }
      catch { /* it stays the newer copy in localStorage; the next save tries IndexedDB again */ }
    } else if (legacy && !ours) {
      writeMirror(data, "idb"); // the localStorage copy was empty or stale: put the real data back there
    }
    return { ...data, [SYNC_BASE_KEY]: fromDb[SYNC_BASE_KEY] ?? null };
  }
  // IndexedDB missing or not answering: carry on from the localStorage copy if there is one
  if (legacy) { mode = "local"; return { ...legacy, [SYNC_BASE_KEY]: null }; }
  mode = typeof indexedDB === "undefined" ? "local" : "degraded";
  return { [SYNC_BASE_KEY]: null };
}

// Save trades, fills and ignored keys. Resolves true when the next launch is sure to find them.
export async function saveBig(obj) {
  if (mode === "degraded") return false; // nothing was loaded: saving would replace real data with nothing
  const mirrored = writeMirror(obj, "local"); // synchronous, so it lands even if the page is closing
  if (mode === "local") return mirrored;
  try {
    await dbWrite(obj);
    if (mirrored) markMirror("idb");
    return true;
  } catch {
    forget(); // reopen next time
    return mirrored;
  }
}

// The sync base is a second full copy, so it only lives in IndexedDB. Without it, merges keep everything from both
// sides (nothing counts as deleted), which is safe, just less tidy.
export async function saveSyncBase(value) {
  if (mode !== "idb") return false;
  try { return await dbWrite({ [SYNC_BASE_KEY]: value }); } catch { forget(); return false; }
}
