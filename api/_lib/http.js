// Shared by every endpoint: JSON responses and the passcode check.
import { createHash, timingSafeEqual } from "node:crypto";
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

// A short passcode can be guessed: 6 digits is a million tries. The app suggests a longer one when it sees this.
export const weakPasscode = (p) => { const s = String(p || ""); return s.length < 12 || /^\d+$/.test(s); };

// Wrong guesses each wait 600 ms. Each address gets 20 wrong guesses a minute; after that it's refused for the rest of
// that minute (your own devices on other addresses aren't affected). Across all addresses, 200 wrong guesses a minute
// close the door for everyone for that minute, which caps what even many machines guessing at once can try.
export const WRONG_PER_MINUTE = 20, WRONG_PER_MINUTE_ALL = 200;
const wrongAll = { n: 0, since: 0 };
const wrongBy = new Map(); // address → { n, since }
export const resetPasscodeLimiter = () => { wrongAll.n = 0; wrongAll.since = 0; wrongBy.clear(); };
const addressOf = (request) => (request.headers.get("x-real-ip") || (request.headers.get("x-forwarded-for") || "").split(",")[0] || "unknown").trim();
const windowOf = (w, t) => { if (t - w.since >= 60_000) { w.n = 0; w.since = t; } return w; };

// Members (NSF_MEMBERS: {"id": "passcode", …}) each have their own passcode and their own data; the owner's passcode
// (APP_PASSCODE) opens the owner's data and can look at theirs. Ids are short names; a member's passcode can't be the
// owner's, and an unusable entry is left out.
export const MEMBER_ID = /^[a-z0-9][a-z0-9_-]{0,23}$/i;
export const parseMembers = (raw, ownerPasscode = "") => {
  let o;
  try { o = typeof raw === "string" && raw.trim() ? JSON.parse(raw) : raw; } catch { return {}; }
  if (!o || typeof o !== "object" || Array.isArray(o)) return {};
  const out = {}, seen = new Set([String(ownerPasscode)]);
  for (const [id, p] of Object.entries(o)) {
    if (!MEMBER_ID.test(id) || typeof p !== "string" || p.length < 8 || seen.has(p)) continue;
    seen.add(p); out[id.toLowerCase()] = p;
  }
  return out;
};

/** Who the passcode belongs to: { who: { role: "owner" } | { role: "member", id } } or { denied: response } */
export async function checkAccess(request, passcode, members = {}, opts = {}) {
  const got = request.headers.get("x-nsf-passcode") || "";
  if (passcode) for (const [id, p] of Object.entries(members || {})) if (samePasscode(p, got)) return { who: { role: "member", id } };
  const denied = await checkPasscode(request, passcode, opts);
  return denied ? { denied } : { who: { role: "owner" } };
}

/** Returns null when the request carries the right passcode, otherwise the response to send. */
export async function checkPasscode(request, passcode, { denyDelayMs = 600, now = Date.now } = {}) {
  if (!passcode) return json({ error: "Cloud sync isn't configured (APP_PASSCODE missing)" }, 503);
  const t = now(), ip = addressOf(request);
  const all = windowOf(wrongAll, t);
  let mine = wrongBy.get(ip);
  if (!mine) {
    if (wrongBy.size > 5000) for (const [k, v] of wrongBy) if (t - v.since >= 60_000) wrongBy.delete(k);
    wrongBy.set(ip, mine = { n: 0, since: t });
  }
  windowOf(mine, t);
  if (mine.n >= WRONG_PER_MINUTE || all.n >= WRONG_PER_MINUTE_ALL) return json({ error: "Too many wrong passcodes. Try again in a minute." }, 429, { "retry-after": "60" });
  if (samePasscode(passcode, request.headers.get("x-nsf-passcode") || "")) return null;
  mine.n++; all.n++;
  if (denyDelayMs) await new Promise(r => setTimeout(r, denyDelayMs));
  return json({ error: "Wrong passcode" }, 401);
}
