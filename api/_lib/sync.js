// Core of the NSF² cloud-sync endpoint. Kept free of Vercel imports so it can be tested with an in-memory store.
import { randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import { bytesToText, isGzip } from "./codec.js";
import { json, dataJson, checkPasscode, weakPasscode } from "./http.js";

export { json } from "./http.js";
export const STATE_PATH = "nsf/state.json";
export const BACKUP_PREFIX = "nsf/backups/";
const MAX_BYTES = 4_000_000; // stay under Vercel's 4.5 MB request limit (the app uploads gzip, so ~40 MB of data)

// Vercel Blob's free plan allows 2,000 writes a month, and going over locks the store for 30 days. Every write this
// server makes is counted per India day inside the state itself (no extra writes). Over a rolling 30 days: past
// WRITES_SLOW devices upload less often; at WRITES_STOP uploads pause until older days roll out of the window.
export const WRITE_ALLOWANCE = 2000, WRITES_SLOW = 1200, WRITES_STOP = 1800;
const DAY = 864e5;
const istDay = (ms) => new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10); // the trading day in India
// Reads (10,000 a month on the free plan) are counted too, roughly: this instance tallies them in memory and adds
// them to the day's count with its next write. Older states stored a plain number of writes per day.
export const READ_ALLOWANCE = 10000, READS_SLOW = 6000;
const recentUsage = (usage, t) => {
  const from = istDay(t - 29 * DAY), out = {};
  for (const [d, v] of Object.entries(usage && typeof usage === "object" ? usage : {})) {
    if (d < from) continue;
    const w = typeof v === "number" ? v : +v?.w || 0, r = typeof v === "number" ? 0 : +v?.r || 0;
    if (w > 0 || r > 0) out[d] = { w, r };
  }
  return out;
};
const usageSummary = (usage, t) => {
  const days = Object.values(recentUsage(usage, t));
  const writes30 = days.reduce((a, d) => a + d.w, 0), reads30 = days.reduce((a, d) => a + d.r, 0) + pendingReads;
  return { writes30, allowance: WRITE_ALLOWANCE, reads30, readAllowance: READ_ALLOWANCE,
    slow: writes30 >= WRITES_SLOW || reads30 >= READS_SLOW, stopped: writes30 >= WRITES_STOP };
};
let pendingReads = 0;

const isState = (d) => d && typeof d === "object" && !Array.isArray(d) && Array.isArray(d.trades);
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const listBackups = async (store) => {
  try { return (await store.list(BACKUP_PREFIX)).map(p => p.slice(BACKUP_PREFIX.length).replace(/\.json$/, "")).filter(isDay).sort(); }
  catch { return []; }
};

// If the store ever rejects a conditional write although nothing changed, write without the condition for the next
// ten minutes rather than turning every upload into a conflict (or doubling its cost), then try conditions again.
let conditionalOffUntil = 0;

/**
 * store: { read(path, { ifNoneMatch }) → null | { status: 304, etag } | { status: 200, bytes, etag },
 *          write(path, bytes, { ifMatch }) → { etag } (err.precondition when ifMatch fails),
 *          list(prefix) → [pathname] }
 * GET  ?            → { data, version, updatedAt, etag, usage, weakPasscode }   (data is null until the first upload)
 *      x-nsf-etag   → { unchanged: true, etag } when the cloud copy hasn't changed since that etag (nothing downloaded)
 *      ?backups     → { days: ["2026-10-12", …] } newest first      ?backup=YYYY-MM-DD → { data, updatedAt }
 * PUT  { data, baseVersion, force?, device? } (JSON, or gzip of it) → { version, updatedAt, etag, usage }
 *      409 { error: "conflict", data, version, updatedAt } when the cloud moved on since baseVersion
 *      429 { error, usage } when the 30-day write allowance is nearly used up
 */
export async function handle(request, { store, passcode, denyDelayMs = 600, now = Date.now }) {
  const denied = await checkPasscode(request, passcode, { denyDelayMs, now });
  if (denied) return denied;

  const readState = async (ifNoneMatch) => {
    pendingReads++;
    const r = await store.read(STATE_PATH, ifNoneMatch ? { ifNoneMatch } : {});
    if (!r || r.status === 304) return r;
    try { return { obj: JSON.parse(bytesToText(r.bytes)), etag: r.etag, bytes: r.bytes }; } catch { return null; }
  };
  const conflict = (cur) => dataJson(request, { error: "conflict", data: cur.obj.data, version: cur.obj.version, updatedAt: cur.obj.updatedAt, etag: cur.etag }, 409);

  try {
    if (request.method === "GET") {
      const url = new URL(request.url);
      if (url.searchParams.has("backups")) {
        const cur = await readState();
        const days = Array.isArray(cur?.obj?.backups) ? cur.obj.backups : await listBackups(store);
        return json({ days: [...days].filter(isDay).sort().reverse() });
      }
      if (url.searchParams.has("backup")) {
        const day = url.searchParams.get("backup");
        if (!isDay(day)) return json({ error: "Bad date" }, 400);
        pendingReads++;
        const r = await store.read(`${BACKUP_PREFIX}${day}.json`);
        if (!r || r.status !== 200) return json({ error: "No backup for that day" }, 404);
        const obj = JSON.parse(bytesToText(r.bytes));
        return dataJson(request, { data: obj?.data ?? null, updatedAt: obj?.updatedAt ?? null });
      }
      const cur = await readState(request.headers.get("x-nsf-etag") || undefined);
      if (cur?.status === 304) return json({ unchanged: true, etag: cur.etag });
      const o = cur?.obj;
      return dataJson(request, { data: o?.data ?? null, version: o?.version ?? null, updatedAt: o?.updatedAt ?? null, etag: cur?.etag ?? null,
        usage: usageSummary(o?.usage, now()), weakPasscode: weakPasscode(passcode) });
    }

    if (request.method === "PUT") {
      const raw = Buffer.from(await request.arrayBuffer());
      if (raw.length > MAX_BYTES) return json({ error: "Too much data for one sync" }, 413);
      let body;
      try { body = JSON.parse(bytesToText(raw)); } catch { return json({ error: "Bad JSON" }, 400); }
      if (!isState(body?.data)) return json({ error: "Missing trades" }, 400);
      const cur = await readState();
      if (!body.force && cur && cur.obj.version !== (body.baseVersion ?? null)) return conflict(cur);

      const t = now(), today = istDay(t);
      const usage = recentUsage(cur?.obj?.usage, t);
      const summary = usageSummary(usage, t);
      if (summary.stopped) return json({ error: "Cloud sync is paused: this month's free cloud writes are nearly used up", usage: summary }, 429);
      const day = usage[today] || { w: 0, r: 0 };
      const count = (w) => { day.w += w; usage[today] = day; };
      // The list of backup days lives in the state too, so showing it never needs Blob's (metered) list call.
      // Copies made before this list existed are found once, with a single list call.
      let backups = Array.isArray(cur?.obj?.backups) ? cur.obj.backups : null;
      if (!backups) { backups = cur ? await listBackups(store) : []; if (cur) count(1); }
      // One backup per day instead of one per upload: the first upload of a new day archives the previous day's final
      // state. It's written first and listed only once it's there. Backups are gzip: they pile up, and only this
      // version reads them.
      const prevDay = cur?.obj?.updatedAt ? istDay(Date.parse(cur.obj.updatedAt)) : null;
      if (prevDay && prevDay !== today && !backups.includes(prevDay)) {
        count(1);
        try {
          await store.write(`${BACKUP_PREFIX}${prevDay}.json`, isGzip(cur.bytes) ? cur.bytes : gzipSync(cur.bytes));
          backups = [...backups, prevDay].sort();
        } catch { /* the upload still goes through; that day just has no backup */ }
      }
      count(1);
      const readsHere = pendingReads;
      day.r += readsHere;
      const version = randomUUID();
      const updatedAt = new Date(t).toISOString();
      // The live copy stays plain JSON, so an older deployment (a rollback, or a preview build sharing this store) can
      // still read it.
      const bytes = Buffer.from(JSON.stringify({ data: body.data, version, updatedAt, device: String(body.device || "").slice(0, 80), usage, backups }));

      let etag;
      try {
        ({ etag } = await store.write(STATE_PATH, bytes, now() >= conditionalOffUntil && cur?.etag ? { ifMatch: cur.etag } : {}));
      } catch (err) {
        if (!err?.precondition) throw err;
        const fresh = await readState();                 // someone wrote between our read and our write
        if (fresh && fresh.obj.version !== cur?.obj?.version) return conflict(fresh);
        conditionalOffUntil = now() + 10 * 60e3;         // nothing actually changed: the store's check misfired
        console.warn("nsf sync: conditional write misfired; writing without it for 10 minutes");
        ({ etag } = await store.write(STATE_PATH, bytes));
      }
      pendingReads -= readsHere; // now recorded in the state
      return json({ version, updatedAt, etag, usage: usageSummary(usage, t) });
    }
    return json({ error: "Method not allowed" }, 405);
  } catch (err) {
    return json({ error: "Storage error", detail: String(err?.message || err).slice(0, 200) }, 500);
  }
}

export const _resetForTests = () => { conditionalOffUntil = 0; pendingReads = 0; };
