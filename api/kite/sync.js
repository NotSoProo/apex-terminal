// GET /api/kite/sync — today's fills + open positions from Kite. Needs your NSF² passcode.
import { timingSafeEqual } from "node:crypto";
import { KITE_API, SESSION_PATH, sessionValid, tradesToFills, openPositions } from "../_lib/kite.js";
import { blobStore } from "../_lib/blob.js";
import { json } from "../_lib/sync.js";

const sameSecret = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length > 0 && x.length === y.length && timingSafeEqual(x, y); };

export async function GET(request) {
  if (!process.env.APP_PASSCODE) return json({ error: "Cloud sync isn't configured" }, 503);
  if (!sameSecret(process.env.APP_PASSCODE, request.headers.get("x-nsf-passcode") || "")) {
    await new Promise(r => setTimeout(r, 600));
    return json({ error: "Wrong passcode" }, 401);
  }
  const key = process.env.KITE_API_KEY;
  if (!key || !process.env.KITE_API_SECRET) return json({ error: "Kite isn't set up yet", notConfigured: true }, 503);
  let session = null;
  try { session = JSON.parse(await blobStore.read(SESSION_PATH) || "null"); } catch { session = null; }
  if (!sessionValid(session, Date.now())) return json({ needLogin: true }, 200);

  const kite = async (path) => {
    const r = await fetch(KITE_API + path, { headers: { "X-Kite-Version": "3", Authorization: `token ${key}:${session.accessToken}` } });
    const j = await r.json().catch(() => ({}));
    if (r.status === 403 || j?.error_type === "TokenException") { const e = new Error("token"); e.needLogin = true; throw e; }
    if (!r.ok) throw new Error(j?.message || `Kite ${path} failed (${r.status})`);
    return j.data;
  };
  try {
    const [trades, positions] = await Promise.all([kite("/trades"), kite("/portfolio/positions")]);
    return json({ fills: tradesToFills(trades, positions), positions: openPositions(positions), userId: session.userId, syncedAt: new Date().toISOString() });
  } catch (err) {
    if (err.needLogin) return json({ needLogin: true }, 200);
    return json({ error: String(err.message || err).slice(0, 200) }, 502);
  }
}
