// Talks to /api/data (Vercel function → private Blob store). Every device keeps a full local copy;
// the cloud copy has a version id so two devices can't silently overwrite each other.
export const cloudCall = async (method, passcode, body, path = "/api/data") => {
  try {
    const r = await fetch(path, { method, cache: "no-store", headers: { "content-type": "application/json", "x-nsf-passcode": passcode }, body: body ? JSON.stringify(body) : undefined });
    let j = {};
    try { j = await r.json(); } catch { /* not JSON (e.g. local preview without the API) */ }
    return { ...j, status: r.status };
  } catch { return { status: 0, error: "No internet connection" }; }
};
export const cloudError = (res) => res.status === 0 ? "No internet connection" : res.status === 401 ? "Wrong passcode" : res.status === 404 ? "Cloud sync isn't deployed yet" : res.error || `Cloud error (${res.status})`;
export const deviceName = () => /iPhone|iPad|Android|Mobi/i.test(navigator.userAgent) ? "Phone" : "Computer";
// Vercel Blob's free plan allows 2,000 writes a month and locks storage for 30 days past that, so the app only
// uploads when your data really changed, waits for a pause in editing, and re-checks the cloud at most twice a minute.
export const PUSH_DEBOUNCE_MS = 3000;
export const PULL_MIN_GAP_MS = 30_000;
export const syncCore = (d) => JSON.stringify([d.trades, d.fills, d.ignored, d.settings, d.reviews]);
export const SYNC_LABELS = { off: "Cloud sync off", idle: "Cloud sync on", syncing: "Syncing…", ok: "Synced", error: "Sync failed — will retry", auth: "Passcode rejected", conflict: "Sync conflict" };
