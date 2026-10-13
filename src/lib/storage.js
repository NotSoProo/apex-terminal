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

// ── Your trading data: IndexedDB ──
// localStorage holds ~5 MB and fails silently when full; about five years of fills at a busy pace would hit that.
// IndexedDB holds hundreds of MB, stores objects without converting them to text, and writes all three keys in one
// transaction, so a save is all-or-nothing. If IndexedDB isn't available (some private modes), localStorage is used.
export const BIG_KEYS = ["nsf_trades", "nsf_fills", "nsf_ignored"];
// The copy this device and the cloud last agreed on, kept so two devices' changes can be merged (see merge.js)
export const SYNC_BASE_KEY = "nsf_sync_base";
const DB_NAME = "nsf", DB_STORE = "kv";
let dbPromise = null;
let dbHandle = null; // the open database, once ready: lets a save start synchronously (see dbWrite)
const openDb = () => dbPromise ??= new Promise((resolve, reject) => {
  if (typeof indexedDB === "undefined") return reject(new Error("no IndexedDB"));
  const req = indexedDB.open(DB_NAME, 1);
  req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
  req.onsuccess = () => {
    const db = req.result;
    db.onversionchange = () => { db.close(); dbHandle = null; dbPromise = null; }; // a newer version in another tab needs to upgrade: step aside
    dbHandle = db;
    resolve(db);
  };
  req.onerror = () => reject(req.error);
  req.onblocked = () => reject(new Error("IndexedDB blocked"));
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

let backend = "idb";
export const storageBackend = () => backend;

// Load trades, fills and ignored keys. Data still in localStorage (from before this storage existed, or put there by
// a backup/test) is the most recent explicit write: it wins, moves into IndexedDB, and is then removed from localStorage.
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error("IndexedDB timed out")), ms))]);
export async function loadBig() {
  let fromDb = {};
  // Never leave the app stuck on its splash screen: if IndexedDB doesn't answer in time, carry on with localStorage
  try { fromDb = await withTimeout(dbRead([...BIG_KEYS, SYNC_BASE_KEY]), 4000); } catch { backend = "local"; dbPromise = null; }
  const legacy = Object.fromEntries(BIG_KEYS.map(k => [k, store.get(k, undefined)]));
  const hasLegacy = BIG_KEYS.some(k => legacy[k] !== undefined);
  const data = Object.fromEntries(BIG_KEYS.map(k => [k, hasLegacy ? legacy[k] : fromDb[k]]));
  data[SYNC_BASE_KEY] = fromDb[SYNC_BASE_KEY] ?? null;
  if (hasLegacy && backend === "idb") {
    try {
      await dbWrite(Object.fromEntries(BIG_KEYS.map(k => [k, data[k] ?? []])));
      BIG_KEYS.forEach(k => { try { localStorage.removeItem(k); } catch { /* ignore */ } });
    } catch { backend = "local"; }
  }
  try { navigator.storage?.persist?.(); } catch { /* best effort: ask the browser not to evict this data */ }
  return data;
}

// Save trades, fills and ignored together. Resolves true on success, false if the device refused.
export async function saveBig(obj) {
  if (backend === "idb") {
    try { return await dbWrite(obj); } catch { backend = "local"; }
  }
  return Object.entries(obj).every(([k, v]) => store.set(k, v));
}

// The sync base is a second full copy, so it only lives in IndexedDB. Without it, merges keep everything from both
// sides (nothing counts as deleted), which is safe, just less tidy.
export async function saveSyncBase(value) {
  if (backend !== "idb") return false;
  try { return await dbWrite({ [SYNC_BASE_KEY]: value }); } catch { return false; }
}
