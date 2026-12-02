import { store } from "./storage.js";
import { today } from "./dates.js";
import { EDITION, STUDENT } from "./edition.js";

// Talks to /api/data (Vercel function → private Blob store). Every device keeps a full local copy. The cloud copy has
// a version id; when this device and the cloud both changed since they last matched, the two are merged (merge.js).

const TIMEOUT_MS = 20_000;
const timeout = (ms) => (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined);

// Uploads are gzip-compressed (sync data shrinks ~10×), so years of fills stay far inside Vercel's 4.5 MB request
// limit. Browsers without CompressionStream send plain JSON; the server accepts both.
const gzip = async (text) => {
  if (typeof CompressionStream === "undefined" || text.length < 2048) return null;
  try { return await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer(); }
  catch { return null; }
};

const canGunzip = typeof DecompressionStream !== "undefined";
const readJson = async (r) => {
  // Big replies come gzip-compressed (see api/_lib/http.js dataJson) and are unpacked here
  if (r.headers.get("x-nsf-encoding") === "gzip") return JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).text());
  return r.json();
};

export const cloudCall = async (method, passcode, body, path = "/api/data", { etag } = {}) => {
  const headers = { "x-nsf-passcode": passcode, "x-nsf-edition": EDITION }; // the server checks it's the same edition
  let payload;
  if (body != null) {
    const text = JSON.stringify(body);
    const z = await gzip(text);
    payload = z || text;
    headers["content-type"] = z ? "application/octet-stream" : "application/json";
  }
  if (etag) headers["x-nsf-etag"] = etag; // "only send the data if it changed since this"
  if (canGunzip) headers["x-nsf-gzip"] = "1";
  try {
    const r = await fetch(path, { method, cache: "no-store", headers, body: payload, signal: timeout(TIMEOUT_MS) });
    let j;
    try { j = await readJson(r); }
    catch (err) {
      // A success or conflict reply that can't be read (cut off by the timeout, corrupt) must never look like an empty
      // cloud. Other statuses say enough on their own (e.g. 404 when the API isn't deployed).
      if (r.ok || r.status === 409) return { status: 0, error: err?.name === "TimeoutError" ? "The cloud didn't answer in time" : "Couldn't read the cloud's reply" };
      return { status: r.status };
    }
    return { ...(j && typeof j === "object" ? j : {}), status: r.status };
  } catch (err) {
    return { status: 0, error: err?.name === "TimeoutError" ? "The cloud didn't answer in time" : "No internet connection" };
  }
};
export const cloudError = (res) => res.status === 0 ? res.error || "No internet connection" : res.status === 401 ? "Wrong passcode"
  : res.status === 404 ? res.error || "Cloud sync isn't deployed yet" : res.error || `Cloud error (${res.status})`;
// Whose journal a cloud reply (or the remembered cloud info) is about: "owner", "member:<id>", or null when it doesn't say
export const WHOSE_KEY = "nsf_data_whose";
export const whoOf = (r) => r?.role === "owner" ? "owner" : r?.role === "member" && r.member ? `member:${r.member}` : null;
const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;
export const whoseLabel = (w) => w === "owner" ? "the owner's journal" : w === "device" ? "the journal on this device" : String(w || "").startsWith("member:") ? `${cap(w.slice(7))}'s journal` : "another journal";
export const otherJournalMsg = (w) => `This passcode now opens ${whoseLabel(w)}, not the one on this device, so nothing was synced. Turn sync off and connect again to switch journals.`;
export const deviceName = () => /iPhone|iPad|Android|Mobi/i.test(navigator.userAgent) ? "Phone" : "Computer";

// Vercel Blob's free plan allows 2,000 writes and 10,000 reads a month, and locks storage for 30 days past either.
// So: upload only when your data really changed, after a pause in editing (or straight away when you leave the app);
// check the cloud when the app opens and then at most every few minutes; and cap automatic checks per day.
// The server counts writes over 30 days and asks devices to slow down well before the limit.
// NSF² Learn (several students on one free allowance) uploads less often: 2 minutes after the last edit (5 once the
// server asks to slow down), and still straight away when you leave the app. Pulls stay as they are (reads are cheap).
export const timingFor = (student) => ({ push: student ? 120_000 : 10_000, pushSlow: student ? 300_000 : 120_000, pull: 5 * 60_000, pullSlow: 15 * 60_000,
  kite: 5 * 60_000, kiteLogin: 15 * 60_000, autoPerDay: 40 });
const TIMING = timingFor(STUDENT);
// Debug/testing knob: localStorage nsf_sync_timing = {"push":500,…} (milliseconds) overrides the defaults
export const SYNC_TIMING = { ...TIMING, ...(store.get("nsf_sync_timing", null) || {}) };
export const PUSH_DEBOUNCE_MS = SYNC_TIMING.push;
export const PULL_MIN_GAP_MS = SYNC_TIMING.pull;

/** Counts an automatic cloud call of `kind` today; false once today's allowance for that kind is used up. */
export const autoAllowance = (kind) => {
  const key = `nsf_auto_${kind}`, day = today();
  const v = store.get(key, null);
  const n = v?.day === day ? +v.n || 0 : 0;
  if (n >= SYNC_TIMING.autoPerDay) return false;
  store.set(key, { day, n: n + 1 });
  return true;
};

// What gets synced. The Kite snapshot changes on every sync, so it isn't a reason to upload on its own.
export const syncCore = (d) => JSON.stringify([d.trades, d.fills, d.ignored, d.settings, d.reviews]);
export const coreOf = (d) => ({ trades: d.trades, fills: d.fills, ignored: d.ignored, settings: d.settings, reviews: d.reviews });
export const sameCore = (a, b) => !!a && !!b && a.trades === b.trades && a.fills === b.fills && a.ignored === b.ignored && a.settings === b.settings && a.reviews === b.reviews;

export const SYNC_LABELS = { off: "Cloud sync off", idle: "Cloud sync on", syncing: "Syncing…", ok: "Synced", error: "Sync failed — will retry", auth: "Passcode rejected", conflict: "Sync conflict", paused: "Cloud sync paused" };

// Zerodha logins start here: the server signs a short-lived state that the callback checks.
export const startKiteLogin = async (passcode) => {
  const res = await cloudCall("GET", passcode, null, "/api/kite/start");
  if (res.status === 200 && res.url) { window.location.href = res.url; return null; }
  return res.notConfigured ? "Kite isn't set up yet — add your Kite API key in Vercel" : cloudError(res);
};
