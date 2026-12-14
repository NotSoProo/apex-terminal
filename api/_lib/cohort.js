// /api/cohort: the strategy pool (#84 phase 7). Kept free of Vercel imports so it can be tested with an in-memory store.
//
// Every journal's rows (strategyPool.js: quantitative review fields only, no money, no words) ride along with its sync
// and sit beside its data in the store. Only totals ever leave a server's hands, and only these ways:
//
//   NSF² Learn (NSF_EDITION=student)
//     GET            the pool: everyone's rows added up (the admin's, each student's, and Atul's, which it fetches from
//                    his server with the shared key). Answers a student's or the admin's passcode, or the shared key
//                    (Atul's server asking). Added up at most every three hours per instance.
//   Atul's server (the owner edition)
//     GET            his app's passcode: the pool, asked of NSF² Learn with the shared key (at most every 30 minutes)
//     GET ?rows      the shared key only: his own rows, for Learn's pool
//
// COHORT_KEY (the same on both projects) is the shared key, sent as x-nsf-cohort-key. Wrong keys count towards the same
// lockout as wrong passcodes. Without it the pool is the students' alone and Atul's app says it isn't set up.
import { bytesToText } from "./codec.js";
import { checkSecret, json } from "./http.js";
import { identify, isStudent, loadRegistry, noteRead, pathsOf, STATE_PATH } from "./sync.js";
import { cleanRows, cleanTotals, poolTotals } from "../../src/lib/strategyPool.js";

export const POOL_FRESH_MS = 3 * 3600e3;  // NSF² Learn adds everyone up again at most this often (per instance)
export const RELAY_FRESH_MS = 30 * 60e3;  // your server asks NSF² Learn again at most this often
const FETCH_MS = 8000;
const KEY_HEADER = "x-nsf-cohort-key";
const timeout = (ms) => typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(ms) : undefined;

// Per store, a journal's path → { etag, rows }: an unchanged journal costs a 304, not its bytes
let rowsCaches = new WeakMap();
const cacheOf = (store) => { let c = rowsCaches.get(store); if (!c) rowsCaches.set(store, c = new Map()); return c; };
let poolCache = null, relayCache = null, ownerRows = null;

/** A journal's rows. Its whole state is read only when it changed since the last look. */
const readRows = async (store, path) => {
  const rowsCache = cacheOf(store), was = rowsCache.get(path);
  noteRead();
  const r = await store.read(path, was?.etag ? { ifNoneMatch: was.etag } : {});
  if (!r) { rowsCache.delete(path); return []; }
  if (r.status === 304) return was?.rows || [];
  let rows;
  try { rows = cleanRows(JSON.parse(bytesToText(r.bytes))?.strategy); } catch { return was?.rows || []; }
  rowsCache.set(path, { etag: r.etag, rows });
  return rows;
};

const getJson = async (fetchFn, url, key) => {
  try {
    const r = await fetchFn(url, { headers: { [KEY_HEADER]: key }, cache: "no-store", signal: timeout(FETCH_MS) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
};

/**
 * key: COHORT_KEY. ownerUrl: Atul's app (Learn fetches his rows there). learnUrl: NSF² Learn (his server asks it).
 * fetchFn: fetch (tests pass their own).
 */
export async function handleCohort(request, { store, passcode, edition = "owner", key, ownerUrl, learnUrl, fetchFn = fetch, denyDelayMs = 600, now = Date.now }) {
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const learn = isStudent(edition), url = new URL(request.url), t = now();
  const claimed = request.headers.get("x-nsf-edition");
  if (claimed && claimed !== (learn ? "student" : "owner")) return json({ error: learn ? "This server is NSF² Learn's; this app isn't" : "This server isn't set up as NSF² Learn (NSF_EDITION=student)" }, 422);
  // The shared key, when one is sent: right, or a wrong guess like a wrong passcode
  const sent = request.headers.get(KEY_HEADER);
  if (sent != null) {
    const denied = await checkSecret(request, key, sent, { denyDelayMs, now, missing: "The pool isn't set up (COHORT_KEY missing)", wrong: "Wrong key" });
    if (denied) return denied;
  }
  const byKey = sent != null;

  try {
    if (!learn) {
      if (url.searchParams.has("rows")) {
        if (!byKey) return json({ error: "Only NSF² Learn asks for these" }, 403);
        return json({ rows: await readRows(store, STATE_PATH) });
      }
      if (byKey) return json({ error: "NSF² Learn adds up the pool; ask it" }, 404);
      const { denied } = await identify(request, { store, passcode, edition, denyDelayMs, now });
      if (denied) return denied;
      if (!key || !learnUrl) return json({ error: "The pool isn't set up yet: COHORT_KEY is missing in Vercel", notSetUp: true }, 503);
      if (relayCache && t - relayCache.at < RELAY_FRESH_MS) return json(relayCache.body);
      const j = await getJson(fetchFn, `${learnUrl}/api/cohort`, key);
      if (!j?.pool) return relayCache ? json({ ...relayCache.body, stale: true }) : json({ error: "NSF² Learn didn't answer" }, 502);
      const body = { pool: cleanTotals(j.pool), people: Math.max(0, Math.floor(+j.people || 0)), asOf: typeof j.asOf === "string" ? j.asOf.slice(0, 30) : null, owner: !!j.owner };
      relayCache = { at: t, body };
      return json(body);
    }

    if (url.searchParams.has("rows")) return json({ error: "Not here" }, 404);
    let members;
    if (byKey) members = await loadRegistry(store, t, 6 * 3600e3);
    else {
      const id = await identify(request, { store, passcode, edition, denyDelayMs, now });
      if (id.denied) return id.denied;
      members = id.members;
    }
    if (poolCache && t - poolCache.at < POOL_FRESH_MS) return json(poolCache.body);
    const paths = [STATE_PATH, ...Object.keys(members || {}).sort().map(id => pathsOf({ role: "member", id }, members).state)];
    const lists = await Promise.all(paths.map(p => readRows(store, p).catch(() => cacheOf(store).get(p)?.rows || [])));
    // Atul's rows, from his server; the last ones he gave if it doesn't answer this time
    if (key && ownerUrl) {
      const j = await getJson(fetchFn, `${ownerUrl}/api/cohort?rows`, key);
      if (Array.isArray(j?.rows)) ownerRows = cleanRows(j.rows);
    }
    const all = ownerRows ? [...lists, ownerRows] : lists;
    const body = { pool: poolTotals(all.flat()), people: all.filter(l => l.length).length, asOf: new Date(t).toISOString(), owner: !!ownerRows };
    poolCache = { at: t, body };
    return json(body);
  } catch (err) {
    return json({ error: "Storage error", detail: String(err?.message || err).slice(0, 200) }, 500);
  }
}

export const _resetCohortForTests = () => { rowsCaches = new WeakMap(); poolCache = null; relayCache = null; ownerRows = null; };
