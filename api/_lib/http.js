// Shared by every endpoint: JSON responses and the passcode check.
import { createHash, scryptSync, timingSafeEqual } from "node:crypto";
import { gzipSync } from "node:zlib";

export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

// Replies that carry your data are gzip-compressed for apps that ask (x-nsf-gzip: 1), so they stay far inside
// Vercel's 4.5 MB response limit as your history grows. Sent as plain bytes with a marker header, so nothing between
// here and the app can re-encode them; the app unpacks them itself.
const GZIP_OVER = 64 * 1024;
export const dataJson = (request, body, status = 200) => {
  const text = JSON.stringify(body);
  if (request.headers.get("x-nsf-gzip") !== "1" || text.length <= GZIP_OVER) {
    return new Response(text, { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  }
  return new Response(gzipSync(Buffer.from(text)), { status, headers: { "content-type": "application/octet-stream", "x-nsf-encoding": "gzip", "cache-control": "no-store" } });
};

// Hashing first makes the comparison constant-time whatever the lengths, so timing reveals nothing about the passcode.
const digest = (s) => createHash("sha256").update(String(s)).digest();
export const samePasscode = (want, got) => String(want).length > 0 && timingSafeEqual(digest(want), digest(got));

// Wrong guesses each wait 600 ms. Each address gets 20 wrong guesses a minute; after that it's refused for the rest of
// that minute (your own devices on other addresses aren't affected). Across all addresses, 200 wrong guesses a minute
// close the door for everyone for that minute, which caps what even many machines guessing at once can try.
export const WRONG_PER_MINUTE = 20, WRONG_PER_MINUTE_ALL = 200;
const wrongAll = { n: 0, since: 0 };
const wrongBy = new Map(); // address → { n, since }
export const resetPasscodeLimiter = () => { wrongAll.n = 0; wrongAll.since = 0; wrongBy.clear(); };
const addressOf = (request) => (request.headers.get("x-real-ip") || (request.headers.get("x-forwarded-for") || "").split(",")[0] || "unknown").trim();
const windowOf = (w, t) => { if (t - w.since >= 60_000) { w.n = 0; w.since = t; } return w; };

// Members: people with their own data (Prop only) whose passcodes the owner adds in the app. Their passcodes are kept
// only as scrypt hashes (salted, slow to guess), in the owner's private store. Checking one costs a few tens of
// milliseconds, so a passcode that matched is remembered (by its SHA-256) for ten minutes.
export const MEMBER_ID = /^[a-z0-9][a-z0-9_-]{0,23}$/;
export const hashPasscode = (p, salt) => scryptSync(String(p), salt, 32, { N: 16384, r: 8, p: 1 }).toString("hex");
const knownMember = new Map(); // sha256(passcode) → { id, at }
export const forgetMembers = () => knownMember.clear();
/** The member a passcode belongs to, or null. registry: { [id]: { salt, hash } } */
export const memberOf = (got, registry) => {
  const g = String(got || ""), ids = Object.keys(registry || {});
  if (!g || !ids.length) return null;
  const key = digest(g).toString("hex"), hit = knownMember.get(key);
  if (hit && Date.now() - hit.at < 10 * 60e3 && registry[hit.id]) return hit.id;
  for (const id of ids) {
    const m = registry[id];
    if (!m?.salt || !m?.hash) continue;
    const h = Buffer.from(hashPasscode(g, m.salt), "hex"), want = Buffer.from(String(m.hash), "hex");
    if (h.length === want.length && timingSafeEqual(h, want)) { knownMember.set(key, { id, at: Date.now() }); return id; }
  }
  return null;
};

/** Who the passcode belongs to: { who: { role: "owner" } | { role: "member", id } } or { denied: response } */
export async function checkAccess(request, passcode, registry = {}, opts = {}) {
  if (!passcode) return { denied: json({ error: "Cloud sync isn't configured (APP_PASSCODE missing)" }, 503) };
  const got = request.headers.get("x-nsf-passcode") || "";
  if (!lockedOut(request, (opts.now || Date.now)())) {
    if (samePasscode(passcode, got)) return { who: { role: "owner" } };
    const id = memberOf(got, registry);
    if (id) return { who: { role: "member", id } };
  }
  const denied = await checkPasscode(request, passcode, opts);
  return denied ? { denied } : { who: { role: "owner" } };
}

/** True while this address (or everyone) is waiting out a minute of too many wrong passcodes */
export const lockedOut = (request, t) => {
  const all = windowOf(wrongAll, t), mine = wrongBy.get(addressOf(request));
  return all.n >= WRONG_PER_MINUTE_ALL || (!!mine && windowOf(mine, t).n >= WRONG_PER_MINUTE);
};

/** Returns null when the request carries the right passcode, otherwise the response to send. */
export const checkPasscode = (request, passcode, opts = {}) =>
  checkSecret(request, passcode, request.headers.get("x-nsf-passcode") || "", { missing: "Cloud sync isn't configured (APP_PASSCODE missing)", ...opts });

/** The same for any secret a request carries (`got`): wrong guesses wait and count towards the same lockout. */
export async function checkSecret(request, want, got, { denyDelayMs = 600, now = Date.now, missing = "Not configured", wrong = "Wrong passcode" } = {}) {
  if (!want) return json({ error: missing }, 503);
  const t = now(), ip = addressOf(request);
  const all = windowOf(wrongAll, t);
  let mine = wrongBy.get(ip);
  if (!mine) {
    if (wrongBy.size > 5000) for (const [k, v] of wrongBy) if (t - v.since >= 60_000) wrongBy.delete(k);
    wrongBy.set(ip, mine = { n: 0, since: t });
  }
  windowOf(mine, t);
  if (mine.n >= WRONG_PER_MINUTE || all.n >= WRONG_PER_MINUTE_ALL) return json({ error: "Too many wrong passcodes. Try again in a minute." }, 429, { "retry-after": "60" });
  if (samePasscode(want, got)) return null;
  mine.n++; all.n++;
  if (denyDelayMs) await new Promise(r => setTimeout(r, denyDelayMs));
  return json({ error: wrong }, 401);
}
