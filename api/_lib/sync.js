// Core of the NSF² cloud-sync endpoint. Kept free of Vercel imports so it can be tested with an in-memory store.
import { randomBytes, randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import { bytesToText, isGzip } from "./codec.js";
import { cleanRows } from "../../src/lib/strategyPool.js";
import { json, dataJson, checkAccess, forgetMembers, hashPasscode, lockedOut, MEMBER_ID, memberOf, samePasscode } from "./http.js";

export { json } from "./http.js";
export const STATE_PATH = "nsf/state.json";
// NSF² Learn's students (added in its app by the admin): { members: { [id]: { salt, hash, addedAt, ns } } }. Passcodes
// only as hashes. Only NSF² Learn has members: the owner's app had them until #84 phase 2, and now refuses them (the
// students moved to NSF² Learn), so its server never reads this file.
export const MEMBERS_PATH = "nsf/members.json";
// NSF² Learn (NSF_EDITION=student, issue #84): its own Vercel account and store, shared only by the students. Its admin
// (APP_PASSCODE) is a student too, and the free allowance is split evenly between everyone on it.
export const MAX_STUDENTS = 10;
export const isStudent = (edition) => edition === "student";
export const BACKUP_PREFIX = "nsf/backups/";
const MAX_BYTES = 4_000_000; // stay under Vercel's 4.5 MB request limit (the app uploads gzip, so ~40 MB of data)
// What an upload may unpack to: about 1 KB a trade or fill, so the owner's 60 MB (what the server could always unpack)
// holds years of heavy F&O fills and a member's prop-only 16 MB about 16,000 trades. A small gzip can't make a member's
// copy hold (and every sync move) far more.
export const MAX_DATA = { owner: 60_000_000, member: 16_000_000 };

// Vercel Blob's free plan allows 2,000 writes a month, and going over locks the store for 30 days. Every write this
// server makes is counted per India day inside the state itself (no extra writes). Over a rolling 30 days: past
// WRITES_SLOW devices upload less often; at WRITES_STOP uploads pause until older days roll out of the window.
export const WRITES_SLOW = 1200, WRITES_STOP = 1800;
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
// The owner's app has the whole allowance (no members share it since #84 phase 2); NSF² Learn splits it evenly.
const OWNER_LIMITS = { stop: WRITES_STOP, slow: WRITES_SLOW, readsSlow: READS_SLOW };
export const limitsFor = (who, memberCount = 0, edition = "owner") => isStudent(edition) ? evenShare(memberCount + 1) : OWNER_LIMITS;
// NSF² Learn: each of n people gets 1/n of the owner's limits (the admin alone has them all)
export const evenShare = (n) => { const k = Math.max(1, n); return { stop: Math.floor(WRITES_STOP / k), slow: Math.floor(WRITES_SLOW / k), readsSlow: Math.floor(READS_SLOW / k) }; };
const usageSummary = (usage, t, lim = limitsFor(null)) => {
  const days = Object.values(recentUsage(usage, t));
  const writes30 = days.reduce((a, d) => a + d.w, 0), reads30 = days.reduce((a, d) => a + d.r, 0) + pendingReads;
  return { writes30, allowance: lim.stop, reads30, readAllowance: READ_ALLOWANCE,
    slow: writes30 >= lim.slow || reads30 >= lim.readsSlow, stopped: writes30 >= lim.stop };
};
let pendingReads = 0;

const isState = (d) => d && typeof d === "object" && !Array.isArray(d) && Array.isArray(d.trades);
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const listBackups = async (store, prefix = BACKUP_PREFIX) => {
  try { return (await store.list(prefix)).map(p => p.slice(prefix.length).replace(/\.json$/, "")).filter(isDay).sort(); }
  catch { return []; }
};
// NSF² Learn's student list, kept in memory so it costs few reads: the admin's requests look again at most every six
// hours (for how many share the allowance), a student's every 30 minutes, and while managing them every minute. A
// request with no passcode never reads it. A passcode it doesn't know (a wrong guess, or a member just added on
// another instance) is first checked against the copy in memory, and the list is read again for one at most once an
// hour, so wrong guesses can't run up reads however they're paced. The instance that adds or removes a member knows
// at once; a member added elsewhere can wait up to an hour on a warm instance (a cold one reads the list anyway).
export const MEMBER_FRESH_MS = 30 * 60e3, MISS_RELOAD_MS = 60 * 60e3;
let registryCache = null, lastMissReload = 0, registryLoading = null, registryGen = 0;
export const loadRegistry = async (store, t, maxAge) => {
  if (registryCache && t - registryCache.at < maxAge) return registryCache.members;
  // Requests arriving together (a burst at a fresh instance) share one read instead of each making their own
  if (registryLoading) return registryLoading;
  const gen = registryGen;
  registryLoading = (async () => {
    pendingReads++;
    let members = {};
    try {
      const r = await store.read(MEMBERS_PATH);
      if (r?.status === 200) { const o = JSON.parse(bytesToText(r.bytes)); if (o?.members && typeof o.members === "object") members = o.members; }
    } catch { members = registryCache?.members || {}; }
    if (gen !== registryGen) return registryCache.members; // the list was saved here meanwhile: that copy is newer
    registryCache = { at: t, members };
    return members;
  })().finally(() => { registryLoading = null; });
  return registryLoading;
};
const saveRegistry = async (store, members, t) => {
  await store.write(MEMBERS_PATH, Buffer.from(JSON.stringify({ members })));
  registryGen++; registryCache = { at: t, members }; forgetMembers();
};
const memberList = (members) => Object.entries(members).map(([id, m]) => ({ id, addedAt: m.addedAt || null })).sort((a, b) => a.id.localeCompare(b.id));

// Where each person's data lives: the owner's (the admin's, in NSF² Learn) where it always was; a student's under
// nsf/members/<ns>/, their entry's own random name made when they're added: someone added later under a removed
// student's name starts with an empty journal, not theirs.
export const pathsOf = (who, members = {}) => {
  if (who?.role !== "member") return { state: STATE_PATH, backups: BACKUP_PREFIX };
  const dir = members[who.id]?.ns || who.id;
  return { state: `nsf/members/${dir}/state.json`, backups: `nsf/members/${dir}/backups/` };
};

// If the store ever rejects a conditional write although nothing changed, write without the condition for the next
// ten minutes rather than turning every upload into a conflict (or doubling its cost), then try conditions again.
let conditionalOffUntil = 0;

/**
 * Whose passcode a request carries: { who, denied, members }. NSF² Learn reads its student list for it, sparingly (see
 * loadRegistry above); the owner's app has no members and never reads one. Shared by /api/data and its ?cohort (the strategy pool).
 */
export const identify = async (request, { store, passcode, edition = "owner", denyDelayMs = 600, now = Date.now, t0 = now() }) => {
  const learn = isStudent(edition), url = new URL(request.url), got = request.headers.get("x-nsf-passcode") || "";
  const owner = !!passcode && samePasscode(passcode, got), managing = url.searchParams.has("members");
  let members = {};
  if (!learn) { /* no member list to read */ }
  else if (passcode && owner) members = await loadRegistry(store, t0, managing ? 60e3 : 6 * 3600e3);
  else if (passcode && got && !lockedOut(request, t0)) {
    members = await loadRegistry(store, t0, Infinity); // the copy in memory (a cold instance reads it once)
    if (memberOf(got, members)) {
      // a member: keep the list fresh, so a removed member or an old passcode stops working
      if (t0 - registryCache.at >= MEMBER_FRESH_MS) members = await loadRegistry(store, t0, 0);
    } else if (t0 - lastMissReload >= MISS_RELOAD_MS && t0 - registryCache.at >= 60e3) {
      lastMissReload = t0; members = await loadRegistry(store, t0, 0);
    }
  }
  const { who, denied } = await checkAccess(request, passcode, members, { denyDelayMs, now });
  return { who, denied, members };
};
/** A Blob read the strategy pool made (/api/data?cohort, the same function, so the same memory): counted on the admin's journal (in your app, yours), with its next
 *  write. It's everyone's, so it mustn't land on whichever student happens to sync next and slow them down. */
let pendingPoolReads = 0;
export const notePoolRead = () => { pendingPoolReads++; };

/**
 * store: { read(path, { ifNoneMatch }) → null | { status: 304, etag } | { status: 200, bytes, etag },
 *          write(path, bytes, { ifMatch }) → { etag } (err.precondition when ifMatch fails),
 *          list(prefix) → [pathname] }
 * GET  ?            → { data, version, updatedAt, etag, usage, role, member | members }   (data is null until the first upload)
 *      x-nsf-etag   → { unchanged: true, etag, role, … } when the cloud copy hasn't changed since that etag (nothing downloaded;
 *                     still says whose passcode it is, so a device learns it without waiting for a change)
 *      ?backups     → { days: ["2026-10-12", …] } newest first      ?backup=YYYY-MM-DD → { data, updatedAt }
 * PUT  { data, baseVersion, force?, device?, expect?, strategy? } (JSON, or gzip of it) → { version, updatedAt, etag, usage }
 *      strategy: the pool's rows for this journal (strategyPool.js), kept beside the data for ?cohort
 *      412 { error, role, member? } when expect ("owner" | "member:<id>", whose journal the device holds) isn't whose
 *          journal this passcode opens: nothing is written, so one person's journal never lands in another's
 *      409 { error: "conflict", data, version, updatedAt } when the cloud moved on since baseVersion
 *      429 { error, usage } when the 30-day write allowance is nearly used up
 */
export async function handle(request, { store, passcode, edition = "owner", denyDelayMs = 600, now = Date.now }) {
  const learn = isStudent(edition), maxMembers = MAX_STUDENTS;
  // The app says which edition it is (x-nsf-edition; older apps don't): NSF² Learn's app talking to a server that isn't
  // set up as NSF² Learn (NSF_EDITION missing), or the other way round, syncs nothing rather than run on the wrong rules
  const claimed = request.headers.get("x-nsf-edition");
  if (claimed && claimed !== (learn ? "student" : "owner")) return json({ error: learn ? "This server is NSF² Learn's; this app isn't" : "This server isn't set up as NSF² Learn (NSF_EDITION=student)" }, 422);
  const url = new URL(request.url), t0 = now();
  // Nobody opens another's journal (the owner's read-only look at members ended with #84 phase 2; NSF² Learn never had it)
  if (url.searchParams.has("member")) return json({ error: learn ? "In NSF² Learn each journal is its owner's alone" : "Members have moved to NSF² Learn" }, learn ? 403 : 410);
  // The strategy pool is /api/data?cohort, answered by _lib/cohort.js (api/data.js sends it there), never as a data GET
  if (url.searchParams.has("cohort")) return json({ error: "The pool is answered by /api/data?cohort's own handler" }, 404);
  // The owner's app has no members: it never reads the list, and managing them is NSF² Learn's
  if (!learn && url.searchParams.has("members")) return json({ error: "Members have moved to NSF² Learn" }, 410);
  const { who, denied, members } = await identify(request, { store, passcode, edition, denyDelayMs, now, t0 });
  if (denied) return denied;
  const memberIds = Object.keys(members).sort();
  const lim = limitsFor(who, memberIds.length, edition);
  const { state: STATE, backups: BACKUPS } = pathsOf(who, members);

  const readState = async (ifNoneMatch) => {
    pendingReads++;
    const r = await store.read(STATE, ifNoneMatch ? { ifNoneMatch } : {});
    if (!r || r.status === 304) return r;
    try { return { obj: JSON.parse(bytesToText(r.bytes)), etag: r.etag, bytes: r.bytes }; } catch { return null; }
  };
  const conflict = (cur) => dataJson(request, { error: "conflict", data: cur.obj.data, version: cur.obj.version, updatedAt: cur.obj.updatedAt, etag: cur.etag }, 409);

  try {
    // NSF² Learn's students: list (GET), add or change a passcode (POST { id, passcode }), remove (DELETE ?members=<id>,
    // their data stays). Only with the admin's passcode.
    if (url.searchParams.has("members")) {
      if (who.role !== "owner") return json({ error: "Only the owner manages members" }, 403);
      if (request.method === "GET") return json({ members: memberList(members) });
      const next = { ...members };
      if (request.method === "POST") {
        let body;
        try { body = JSON.parse(bytesToText(Buffer.from(await request.arrayBuffer()))); } catch { return json({ error: "Bad JSON" }, 400); }
        const id = String(body?.id || "").trim().toLowerCase(), p = String(body?.passcode || "");
        if (!MEMBER_ID.test(id)) return json({ error: "Use a short name: letters, numbers, - or _ (e.g. bhai)" }, 400);
        if (p.length < 12) return json({ error: "Their passcode needs 12 or more characters" }, 400);
        if (samePasscode(passcode, p)) return json({ error: "Their passcode can't be yours" }, 400);
        const other = memberOf(p, Object.fromEntries(Object.entries(members).filter(([k]) => k !== id)));
        if (other) return json({ error: "Another member already has that passcode" }, 400);
        if (!next[id] && Object.keys(next).length >= maxMembers) return json({ error: `Up to ${maxMembers} students (they share one free cloud allowance)` }, 400);
        const salt = randomBytes(16).toString("hex");
        next[id] = { salt, hash: hashPasscode(p, salt), addedAt: next[id]?.addedAt || new Date(now()).toISOString(), ns: next[id]?.ns || `${id}-${randomUUID().slice(0, 8)}` };
      } else if (request.method === "DELETE") {
        const id = String(url.searchParams.get("members") || "").toLowerCase();
        if (!next[id]) return json({ error: "No such member" }, 404);
        delete next[id];
      } else return json({ error: "Method not allowed" }, 405);
      await saveRegistry(store, next, now());
      return json({ members: memberList(next) });
    }
    if (request.method === "GET") {
      if (url.searchParams.has("backups")) {
        const cur = await readState();
        const days = Array.isArray(cur?.obj?.backups) ? cur.obj.backups : await listBackups(store, BACKUPS);
        return json({ days: [...days].filter(isDay).sort().reverse() });
      }
      if (url.searchParams.has("backup")) {
        const day = url.searchParams.get("backup");
        if (!isDay(day)) return json({ error: "Bad date" }, 400);
        pendingReads++;
        const r = await store.read(`${BACKUPS}${day}.json`);
        if (!r || r.status !== 200) return json({ error: "No backup for that day" }, 404);
        const obj = JSON.parse(bytesToText(r.bytes));
        return dataJson(request, { data: obj?.data ?? null, updatedAt: obj?.updatedAt ?? null });
      }
      const cur = await readState(request.headers.get("x-nsf-etag") || undefined);
      const whose = { role: who.role, ...(who.role === "member" ? { member: who.id } : learn ? { members: memberIds } : {}) };
      if (cur?.status === 304) return json({ unchanged: true, etag: cur.etag, ...whose });
      const o = cur?.obj;
      return dataJson(request, { data: o?.data ?? null, version: o?.version ?? null, updatedAt: o?.updatedAt ?? null, etag: cur?.etag ?? null,
        usage: usageSummary(o?.usage, now(), lim), ...whose });
    }

    if (request.method === "PUT") {
      const raw = Buffer.from(await request.arrayBuffer());
      if (raw.length > MAX_BYTES) return json({ error: "Too much data for one sync" }, 413);
      let body, text;
      try { text = bytesToText(raw, learn ? MAX_DATA.member : MAX_DATA.owner); }
      catch { return json({ error: "Too much data for one sync" }, 413); }
      try { body = JSON.parse(text); } catch { return json({ error: "Bad JSON" }, 400); }
      if (!isState(body?.data)) return json({ error: "Missing trades" }, 400);
      const whoseHere = who.role === "member" ? `member:${who.id}` : "owner";
      if (body.expect != null && String(body.expect) !== whoseHere) {
        return json({ error: "This passcode opens a different journal from the one on this device", role: who.role, ...(who.role === "member" ? { member: who.id } : {}) }, 412);
      }
      const cur = await readState();
      if (!body.force && cur && cur.obj.version !== (body.baseVersion ?? null)) return conflict(cur);

      const t = now(), today = istDay(t);
      const usage = recentUsage(cur?.obj?.usage, t);
      const summary = usageSummary(usage, t, lim);
      if (summary.stopped) return json({ error: "Cloud sync is paused: this month's free cloud writes are nearly used up", usage: summary }, 429);
      const day = usage[today] || { w: 0, r: 0 };
      const count = (w) => { day.w += w; usage[today] = day; };
      // The list of backup days lives in the state too, so showing it never needs Blob's (metered) list call.
      // Copies made before this list existed are found once, with a single list call.
      let backups = Array.isArray(cur?.obj?.backups) ? cur.obj.backups : null;
      if (!backups) { backups = cur ? await listBackups(store, BACKUPS) : []; if (cur) count(1); }
      // One backup per day instead of one per upload: the first upload of a new day archives the previous day's final
      // state. It's written first and listed only once it's there. Backups are gzip: they pile up, and only this
      // version reads them.
      const prevDay = cur?.obj?.updatedAt ? istDay(Date.parse(cur.obj.updatedAt)) : null;
      if (prevDay && prevDay !== today && !backups.includes(prevDay)) {
        count(1);
        try {
          await store.write(`${BACKUPS}${prevDay}.json`, isGzip(cur.bytes) ? cur.bytes : gzipSync(cur.bytes));
          backups = [...backups, prevDay].sort();
        } catch { /* the upload still goes through; that day just has no backup */ }
      }
      count(1);
      const poolHere = who.role === "owner" ? pendingPoolReads : 0;
      const readsHere = pendingReads + poolHere;
      day.r += readsHere;
      const version = randomUUID();
      const updatedAt = new Date(t).toISOString();
      // The live copy stays plain JSON, so an older deployment (a rollback, or a preview build sharing this store) can
      // still read it.
      // The strategy pool's rows (#84 phase 7) ride along: no money, no words (cleaned here whatever the app sent). An
      // app that doesn't send them (an older one) leaves the last ones in place. They cost no write of their own.
      const strategy = Array.isArray(body.strategy) ? cleanRows(body.strategy) : cleanRows(cur?.obj?.strategy);
      const bytes = Buffer.from(JSON.stringify({ data: body.data, version, updatedAt, device: String(body.device || "").slice(0, 80), usage, backups, strategy }));

      let etag;
      try {
        ({ etag } = await store.write(STATE, bytes, now() >= conditionalOffUntil && cur?.etag ? { ifMatch: cur.etag } : {}));
      } catch (err) {
        if (!err?.precondition) throw err;
        const fresh = await readState();                 // someone wrote between our read and our write
        if (fresh && fresh.obj.version !== cur?.obj?.version) return conflict(fresh);
        conditionalOffUntil = now() + 10 * 60e3;         // nothing actually changed: the store's check misfired
        console.warn("nsf sync: conditional write misfired; writing without it for 10 minutes");
        ({ etag } = await store.write(STATE, bytes));
      }
      pendingReads -= readsHere - poolHere; pendingPoolReads -= poolHere; // now recorded in the state
      return json({ version, updatedAt, etag, usage: usageSummary(usage, t, lim) });
    }
    return json({ error: "Method not allowed" }, 405);
  } catch (err) {
    return json({ error: "Storage error", detail: String(err?.message || err).slice(0, 200) }, 500);
  }
}

export const _resetForTests = () => { conditionalOffUntil = 0; pendingReads = 0; pendingPoolReads = 0; registryCache = null; lastMissReload = 0; registryLoading = null; forgetMembers(); };
