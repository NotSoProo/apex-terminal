// GET /api/kite/callback?request_token=… — Zerodha redirects here after you log in.
// Exchanges the one-time request token for today's access token and keeps it in private storage.
import { KITE_API, SESSION_PATH, checksum } from "../_lib/kite.js";
import { blobStore } from "../_lib/blob.js";

const back = (hash) => new Response(null, { status: 302, headers: { location: "/#" + hash, "cache-control": "no-store" } });

export async function GET(request) {
  const url = new URL(request.url);
  const requestToken = url.searchParams.get("request_token");
  const key = process.env.KITE_API_KEY, secret = process.env.KITE_API_SECRET;
  if (!key || !secret) return back("kite=error:" + encodeURIComponent("Kite isn't set up yet"));
  if (url.searchParams.get("status") !== "success" || !requestToken) return back("kite=error:" + encodeURIComponent("Zerodha login was cancelled"));
  try {
    const r = await fetch(`${KITE_API}/session/token`, {
      method: "POST",
      headers: { "X-Kite-Version": "3", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ api_key: key, request_token: requestToken, checksum: checksum(key, requestToken, secret) }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.data?.access_token) return back("kite=error:" + encodeURIComponent(j?.message || `Zerodha said ${r.status}`));
    await blobStore.write(SESSION_PATH, JSON.stringify({ accessToken: j.data.access_token, userId: j.data.user_id, loginAt: Date.now() }));
    return back("kite=ok");
  } catch (err) {
    return back("kite=error:" + encodeURIComponent(String(err?.message || err).slice(0, 120)));
  }
}
