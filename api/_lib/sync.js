// Core of the NSF² cloud-sync endpoint. Kept free of Vercel imports so it can be tested with an in-memory store.
import { timingSafeEqual, randomUUID } from "node:crypto";

export const STATE_PATH = "nsf/state.json";
const MAX_BYTES = 4_000_000; // stay under Vercel's 4.5 MB request limit

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const sameSecret = (want, got) => {
  const a = Buffer.from(String(want)), b = Buffer.from(String(got));
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
};
const denied = async (delayMs) => { await new Promise(r => setTimeout(r, delayMs)); return json({ error: "Wrong passcode" }, 401); };
const isState = (d) => d && typeof d === "object" && !Array.isArray(d) && Array.isArray(d.trades);
const istDay = (ms) => new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10); // the trading day in India

/**
 * store: { read(path) → string | null, write(path, string) → void }
 * GET  → { data, version, updatedAt }            (data is null until the first upload)
 * PUT  { data, baseVersion, force?, device? } → { version, updatedAt }
 *      409 { error: "conflict", data, version, updatedAt } when the cloud moved on since baseVersion
 */
export async function handle(request, { store, passcode, denyDelayMs = 600, now = Date.now }) {
  if (!passcode) return json({ error: "Cloud sync isn't configured (APP_PASSCODE missing)" }, 503);
  if (!sameSecret(passcode, request.headers.get("x-nsf-passcode") || "")) return denied(denyDelayMs);

  const readState = async () => {
    const text = await store.read(STATE_PATH);
    if (!text) return null;
    try { return JSON.parse(text); } catch { return null; }
  };

  try {
    if (request.method === "GET") {
      const cur = await readState();
      return json({ data: cur?.data ?? null, version: cur?.version ?? null, updatedAt: cur?.updatedAt ?? null });
    }
    if (request.method === "PUT") {
      const raw = await request.text();
      if (raw.length > MAX_BYTES) return json({ error: "Too much data for one sync" }, 413);
      let body;
      try { body = JSON.parse(raw); } catch { return json({ error: "Bad JSON" }, 400); }
      if (!isState(body?.data)) return json({ error: "Missing trades" }, 400);
      const cur = await readState();
      if (!body.force && cur && cur.version !== (body.baseVersion ?? null)) {
        return json({ error: "conflict", data: cur.data, version: cur.version, updatedAt: cur.updatedAt }, 409);
      }
      const t = now();
      const version = randomUUID();
      const updatedAt = new Date(t).toISOString();
      const payload = JSON.stringify({ data: body.data, version, updatedAt, device: String(body.device || "").slice(0, 80) });
      // One backup per day instead of one per upload (Vercel Blob's free plan allows 2,000 writes a month):
      // the first upload of a new day archives the previous day's final state.
      const prevDay = cur?.updatedAt ? istDay(Date.parse(cur.updatedAt)) : null;
      if (prevDay && prevDay !== istDay(t)) await store.write(`nsf/backups/${prevDay}.json`, JSON.stringify(cur));
      await store.write(STATE_PATH, payload);
      return json({ version, updatedAt });
    }
    return json({ error: "Method not allowed" }, 405);
  } catch (err) {
    return json({ error: "Storage error", detail: String(err?.message || err).slice(0, 200) }, 500);
  }
}
