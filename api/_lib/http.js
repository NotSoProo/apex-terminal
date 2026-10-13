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

// Wrong guesses each wait 600 ms, and after 20 wrong guesses in a minute this server instance refuses every
// passcode for the rest of that minute — a guesser gets ~20 tries a minute instead of thousands.
export const WRONG_PER_MINUTE = 20;
const wrong = { n: 0, since: 0 };
export const resetPasscodeLimiter = () => { wrong.n = 0; wrong.since = 0; };

/** Returns null when the request carries the right passcode, otherwise the response to send. */
export async function checkPasscode(request, passcode, { denyDelayMs = 600, now = Date.now } = {}) {
  if (!passcode) return json({ error: "Cloud sync isn't configured (APP_PASSCODE missing)" }, 503);
  const t = now();
  if (t - wrong.since >= 60_000) { wrong.n = 0; wrong.since = t; }
  if (wrong.n >= WRONG_PER_MINUTE) return json({ error: "Too many wrong passcodes. Try again in a minute." }, 429, { "retry-after": "60" });
  if (samePasscode(passcode, request.headers.get("x-nsf-passcode") || "")) return null;
  wrong.n++;
  if (denyDelayMs) await new Promise(r => setTimeout(r, denyDelayMs));
  return json({ error: "Wrong passcode" }, 401);
}
