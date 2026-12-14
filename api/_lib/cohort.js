// /api/data?cohort: the strategy pool (#84 phase 7). Kept free of Vercel imports so it can be tested with an in-memory store.
//
// Every journal's rows (strategyPool.js: quantitative review fields only, no money, no words) ride along with its sync
// and sit beside its data in the store. Only totals ever leave a server's hands, and only these ways:
//
//   NSF² Learn (NSF_EDITION=student)
//     GET            the pool: everyone's rows added up (the admin's, each student's, and Atul's, which it fetches from
//                    his server with the shared key). Answers a student's or the admin's passcode, or the shared key
//                    (Atul's server asking). Added up at most every six hours per instance; requests arriving
//                    together share one adding-up. Its reads are counted on the admin's journal.
//   Atul's server (the owner edition)
//     GET            his app's passcode: the pool, asked of NSF² Learn with the shared key (at most every 30 minutes)
//     GET ?rows      the shared key only: his own rows, for Learn's pool (/api/data?cohort&rows)
//
// COHORT_KEY (the same on both projects) is the shared key, sent as x-nsf-cohort-key. Wrong keys count towards the same
// lockout as wrong passcodes. Without it the pool is the students' alone and Atul's app says it isn't set up.
import { bytesToText } from "./codec.js";
import { checkSecret, json } from "./http.js";
import { identify, isStudent, loadRegistry, notePoolRead, pathsOf, STATE_PATH } from "./sync.js";
import { cleanRows, cleanTotals, poolTotals } from "../../src/lib/strategyPool.js";

export const POOL_FRESH_MS = 6 * 3600e3;  // NSF² Learn adds everyone up again at most this often (per instance)
export const RELAY_FRESH_MS = 30 * 60e3;  // your server asks NSF² Learn again at most this often
// Atul's server → Learn → Atul's server (?rows): the inner call gives up first, so a slow inner hop still leaves Learn time
// to answer with the students' pool rather than Atul's app getting nothing
const ROWS_MS = 4000, POOL_MS = 9000;
const KEY_HEADER = "x-nsf-cohort-key";
const timeout = (ms) => typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(ms) : undefined;

// Per store, a journal's path → { etag, rows }: an unchanged journal costs a 304, not its bytes
let rowsCaches = new WeakMap();
const cacheOf = (store) => { let c = rowsCaches.get(store); if (!c) rowsCaches.set(store, c = new Map()); return c; };
let poolCache = null, relayCache = null, ownerRows = null, poolLoading = null, relayLoading = null;
// Bumped when an adding-up is given up on: if it finishes later anyway, it leaves the caches to the newer one
let gen = 0;

/** A journal's rows. Its whole state is read only when it changed since the last look. */
const readRows = async (store, path) => {
  const rowsCache = cacheOf(store), was = rowsCache.get(path);
  notePoolRead();
  const r = await store.read(path, was?.etag ? { ifNoneMatch: was.etag } : {});
  if (!r) { rowsCache.delete(path); return []; }
  if (r.status === 304) return was?.rows || [];
  let rows;
  try { rows = cleanRows(JSON.parse(bytesToText(r.bytes))?.strategy); } catch { return was?.rows || []; }
  rowsCache.set(path, { etag: r.etag, rows });
  return rows;
};

/** → { status, body } (status 0: no answer in time) */
const getJson = async (fetchFn, url, key, ms) => {
  try {
    const r = await fetchFn(url, { headers: { [KEY_HEADER]: key }, cache: "no-store", signal: timeout(ms) });
    let body = null;
    try { body = await r.json(); } catch { body = null; }
    return { status: r.status, body };
  } catch { return { status: 0, body: null }; }
};
/** One adding-up shared by every request that arrives while it runs (a cold instance, a burst of devices) */
// It gives up after SHARED_MS, so one read that never comes back can't hold every later request on this instance.
export const SHARED_MS = 12_000;
const shared = (get, set, run, ms = SHARED_MS) => {
  if (get()) return get();
  let timer;
  const limit = new Promise((_, no) => { timer = setTimeout(() => { gen++; no(new Error("the pool took too long")); }, ms); });
  return set(Promise.race([run(), limit]).finally(() => { clearTimeout(timer); set(null); }));
};

/**
 * key: COHORT_KEY. ownerUrl: Atul's app (Learn fetches his rows there). learnUrl: NSF² Learn (his server asks it).
 * fetchFn: fetch (tests pass their own). limitMs: how long one adding-up may take before its waiters are let go.
 */
export async function handleCohort(request, { store, passcode, edition = "owner", key, ownerUrl, learnUrl, fetchFn = fetch, denyDelayMs = 600, now = Date.now, limitMs = SHARED_MS }) {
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
      const got = await shared(() => relayLoading, (p) => { relayLoading = p; return p; }, async () => {
        const g = gen;
        const { status, body: j } = await getJson(fetchFn, `${learnUrl}/api/data?cohort`, key, POOL_MS);
        if (!j?.pool) return { status };
        const body = { pool: cleanTotals(j.pool), people: Math.max(0, Math.floor(+j.people || 0)), asOf: typeof j.asOf === "string" ? j.asOf.slice(0, 30) : null, owner: !!j.owner };
        if (g === gen) relayCache = { at: t, body };
        return { body };
      }, limitMs).catch(() => ({ status: 0 }));
      if (got.body) return json(got.body);
      if (relayCache) return json({ ...relayCache.body, stale: true });
      return got.status === 503 ? json({ error: "NSF² Learn's COHORT_KEY isn't set yet", notSetUp: true }, 503)
        : got.status === 401 ? json({ error: "NSF² Learn has a different COHORT_KEY" }, 502) : json({ error: "NSF² Learn didn't answer" }, 502);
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
    let body;
    try {
      body = await shared(() => poolLoading, (p) => { poolLoading = p; return p; }, async () => {
      const g = gen;
      // one journal at a time, so only one whole state is in memory at once
      const paths = [STATE_PATH, ...Object.keys(members || {}).sort().map(id => pathsOf({ role: "member", id }, members).state)];
      const lists = [];
      for (const p of paths) lists.push(await readRows(store, p).catch(() => cacheOf(store).get(p)?.rows || []));
      // Atul's rows, from his server; the last ones he gave if it doesn't answer this time
      if (key && ownerUrl) {
        const { body: j } = await getJson(fetchFn, `${ownerUrl}/api/data?cohort&rows`, key, ROWS_MS);
        if (Array.isArray(j?.rows) && g === gen) ownerRows = cleanRows(j.rows);
      }
      const all = ownerRows ? [...lists, ownerRows] : lists;
      const b = { pool: poolTotals(all.flat()), people: all.filter(l => l.length).length, asOf: new Date(t).toISOString(), owner: !!ownerRows };
      if (g === gen) poolCache = { at: t, body: b };
      return b;
      }, limitMs);
    } catch (err) {
      if (poolCache) return json({ ...poolCache.body, stale: true }); // the last pool, said to be the last one
      throw err;
    }
    return json(body);
  } catch (err) {
    return json({ error: "Storage error", detail: String(err?.message || err).slice(0, 200) }, 500);
  }
}

export const _resetCohortForTests = () => { rowsCaches = new WeakMap(); poolCache = null; relayCache = null; ownerRows = null; poolLoading = null; relayLoading = null; };
