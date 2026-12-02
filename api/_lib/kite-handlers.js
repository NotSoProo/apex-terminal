// The three Kite endpoints, with their storage, environment, clock and network passed in so they can be tested.
// env: { APP_PASSCODE, KITE_API_KEY, KITE_API_SECRET, KITE_USER_ID? }
import { KITE_API, SESSION_PATH, chargeOrders, chargesByOrder, checksum, loginStateValid, loginUrl, carriedPositions, holdingsOf, makeLoginState, marginsOf, openPositions, sessionValid, tradesToFills } from "./kite.js";
import { checkPasscode, json } from "./http.js";

const KITE_TIMEOUT_MS = 10_000; // never let a slow Zerodha API hold a function open
const back = (hash) => new Response(null, { status: 302, headers: { location: "/#" + hash, "cache-control": "no-store" } });
const backError = (msg) => back("kite=error:" + encodeURIComponent(msg));
const readSession = async (store) => { try { return JSON.parse(await store.readText(SESSION_PATH) || "null"); } catch { return null; } };
// The linked Zerodha account, remembered on a warm server. Logins that come back without the signed state (only as a
// fallback, below) may read it from storage at most every 15 minutes, and try at most 10 token exchanges a minute,
// so nobody can turn the callback into a stream of storage reads or Zerodha calls.
let linkedSeen = { id: "", at: -Infinity };
const noState = { n: 0, since: 0 };
// NSF² Learn (NSF_EDITION=student, issue #84) is Prop only: there's no Kite there, so these endpoints aren't either
export const kiteOff = (env) => env?.NSF_EDITION === "student" ? json({ error: "Kite isn't part of NSF² Learn" }, 404) : null;
export const _resetCallbackForTests = () => { linkedSeen = { id: "", at: -Infinity }; noState.n = 0; noState.since = 0; };

// GET /api/kite/start (passcode) → { url }: the Zerodha login page for this app, carrying a signed state
export async function handleStart(request, { env, now = Date.now, denyDelayMs }) {
  const off = kiteOff(env); if (off) return off;
  const denied = await checkPasscode(request, env.APP_PASSCODE, { denyDelayMs, now });
  if (denied) return denied;
  if (!env.KITE_API_KEY || !env.KITE_API_SECRET) return json({ error: "Kite isn't set up yet", notConfigured: true }, 503);
  return json({ url: loginUrl(env.KITE_API_KEY, makeLoginState(env.KITE_API_SECRET, now())) });
}

// GET /api/kite/callback?status=success&request_token=…&state=… — Zerodha sends you here after logging in.
// Exchanges the one-time request token for today's access token and keeps it in private storage. Only the Zerodha
// account already linked is accepted (KITE_USER_ID, or the first one that logged in). A login must also carry the
// signed state from /api/kite/start; the one exception is a login with no state at all for the linked account (in
// case Zerodha ever stops passing it back), since the account check alone already keeps other accounts out.
export async function handleCallback(request, { store, env, now = Date.now, fetchImpl = fetch }) {
  const off = kiteOff(env); if (off) return off;
  const url = new URL(request.url);
  const requestToken = url.searchParams.get("request_token");
  const key = env.KITE_API_KEY, secret = env.KITE_API_SECRET;
  if (!key || !secret) return backError("Kite isn't set up yet");
  if (url.searchParams.get("status") !== "success" || !requestToken) return backError("Zerodha login was cancelled");
  const state = url.searchParams.get("state") || new URLSearchParams(url.searchParams.get("redirect_params") || "").get("state");
  const again = () => backError("That Zerodha login didn't start from NSF² or took too long. Tap Log in again.");
  const t = now();
  // A state that's there must be ours and fresh: checked before any storage read or Zerodha call
  if (state && !loginStateValid(secret, state, t)) return again();
  let linked = env.KITE_USER_ID || "";
  if (state) {
    if (!linked) linked = (await readSession(store))?.userId || ""; // a login you started: worth the read
  } else {
    // No state at all: only for the account already linked, and cheaply
    if (t - noState.since >= 60e3) { noState.n = 0; noState.since = t; }
    if (++noState.n > 10) return again();
    if (!linked && linkedSeen.id) linked = linkedSeen.id;
    if (!linked && t - linkedSeen.at >= 15 * 60e3) {
      linkedSeen = { id: (await readSession(store))?.userId || "", at: t };
      linked = linkedSeen.id;
    }
    if (!linked) return again();
  }
  try {
    const r = await fetchImpl(`${KITE_API}/session/token`, {
      method: "POST",
      headers: { "X-Kite-Version": "3", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ api_key: key, request_token: requestToken, checksum: checksum(key, requestToken, secret) }),
      signal: AbortSignal.timeout(KITE_TIMEOUT_MS),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.data?.access_token) return backError(j?.message || `Zerodha said ${r.status}`);
    const userId = String(j.data.user_id || "");
    if (linked && userId !== linked) return backError(`Zerodha account ${userId} isn't the one linked to NSF² (${linked}).`);
    await store.write(SESSION_PATH, JSON.stringify({ accessToken: j.data.access_token, userId, loginAt: now() }));
    linkedSeen = { id: userId, at: now() };
    return back("kite=ok");
  } catch (err) {
    return backError(String(err?.message || err).slice(0, 120));
  }
}

// GET /api/kite/sync (passcode) → today's fills, open positions and exact charges per order. The session is kept in memory between calls on a
// warm server, so most syncs cost no storage read at all (reads are metered on Vercel's free plan).
export function makeSyncHandler() {
  let cached = null;
  return async function handleSync(request, { store, env, now = Date.now, fetchImpl = fetch, denyDelayMs }) {
    const off = kiteOff(env); if (off) return off;
    const denied = await checkPasscode(request, env.APP_PASSCODE, { denyDelayMs, now });
    if (denied) return denied;
    const key = env.KITE_API_KEY;
    if (!key || !env.KITE_API_SECRET) return json({ error: "Kite isn't set up yet", notConfigured: true }, 503);
    const t = now();
    let session = cached;
    if (!sessionValid(session, t)) { session = cached = await readSession(store); }
    if (!sessionValid(session, t)) return json({ needLogin: true });

    const kite = async (s, path) => {
      const r = await fetchImpl(KITE_API + path, { headers: { "X-Kite-Version": "3", Authorization: `token ${key}:${s.accessToken}` }, signal: AbortSignal.timeout(KITE_TIMEOUT_MS) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 403 || j?.error_type === "TokenException") { const e = new Error("token"); e.needLogin = true; throw e; }
      if (!r.ok) throw new Error(j?.message || `Kite ${path} failed (${r.status})`);
      return j.data;
    };
    const pull = (s) => Promise.all([kite(s, "/trades"), kite(s, "/portfolio/positions")]);
    // Exact charges for today's orders. A bonus: if Zerodha won't give them, the app keeps its own estimate.
    const exactCharges = async (s, trades) => {
      const orders = chargeOrders(trades);
      if (!orders.length) return null;
      try {
        const r = await fetchImpl(KITE_API + "/charges/orders", { method: "POST", headers: { "X-Kite-Version": "3", Authorization: `token ${key}:${s.accessToken}`, "content-type": "application/json" },
          body: JSON.stringify(orders), signal: AbortSignal.timeout(KITE_TIMEOUT_MS) });
        if (!r.ok) return null;
        const j = await r.json().catch(() => null);
        const out = chargesByOrder(orders, j?.data);
        return Object.keys(out).length ? out : null;
      } catch { return null; }
    };
    try {
      let trades, positions;
      try { [trades, positions] = await pull(session); }
      catch (err) {
        if (!err.needLogin) throw err;
        // The remembered token may have been replaced by a newer login: look once more before asking for a login
        const fresh = await readSession(store);
        cached = fresh;
        if (!sessionValid(fresh, t) || fresh.accessToken === session.accessToken) { cached = null; return json({ needLogin: true }); }
        session = fresh;
        [trades, positions] = await pull(session);
      }
      // Holdings and margins are a bonus: a sync never fails over them
      const [holdings, margins] = await Promise.all([kite(session, "/portfolio/holdings").catch(() => null), kite(session, "/user/margins").catch(() => null)]);
      return json({ fills: tradesToFills(trades, positions), positions: openPositions(positions), carried: carriedPositions(positions), charges: await exactCharges(session, trades),
        ...(holdings ? { holdings: holdingsOf(holdings) } : {}), ...(margins ? { margins: marginsOf(margins) } : {}),
        userId: session.userId, syncedAt: new Date(t).toISOString() });
    } catch (err) {
      if (err.needLogin) { cached = null; return json({ needLogin: true }); }
      return json({ error: String(err.message || err).slice(0, 200) }, 502);
    }
  };
}
