// Your members (the owner's side): the Members tab next to Personal and Prop. Opening a member loads their journal
// read-only in this same tab (/?view=<id>, see storage.js startViewing and main.jsx); the last one opened is
// remembered, so the tab goes straight back to them. These write to localStorage directly: while looking at a
// member, the app's own store saves nothing.
import { addDays, daysBetween, fmtClock, fmtDay, istYmd } from "./dates.js";

export const LAST_MEMBER_KEY = "nsf_last_member";
/** How a member's name shows: as you typed it, first letter capital ("bhai" → "Bhai") */
export const memberName = (id) => { const s = String(id || ""); return s ? s[0].toUpperCase() + s.slice(1) : s; };
const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked: still goes */ } };
/** The member the tab opens: the last one you looked at, if still a member, else the first */
export const lastMember = (ids) => {
  let v = null;
  try { v = JSON.parse(localStorage.getItem(LAST_MEMBER_KEY) || "null"); } catch { /* none yet */ }
  return ids.includes(v) ? v : ids[0];
};
export const memberUrl = (id) => `/?view=${encodeURIComponent(id)}`;
/** Look at a member (remembered for next time) */
export const openMember = (id) => { put(LAST_MEMBER_KEY, id); window.location.assign(memberUrl(id)); };
/** Back to your own journal, on Personal or Prop (or where you were) */
export const leaveMembers = (world) => { if (world === "personal" || world === "prop") put("nsf_world", world); window.location.assign("/"); };

/** When a member's journal last reached the cloud: "today, 9:40 pm", "yesterday", "3 days ago", "2 Oct"; "" if never */
export const syncedWord = (iso, now = Date.now()) => {
  const ms = typeof iso === "number" ? iso : Date.parse(iso || "");
  if (!Number.isFinite(ms)) return "";
  const d = istYmd(ms), t = istYmd(now), n = daysBetween(d, t);
  return n <= 0 ? `today, ${fmtClock(ms)}` : d === addDays(t, -1) ? "yesterday" : n < 7 ? `${n} days ago` : fmtDay(d);
};

/** A short passphrase to give a member: 12 random letters and digits (no look-alikes) in three groups */
export const suggestPasscode = () => {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789", r = new Uint8Array(12);
  crypto.getRandomValues(r);
  const s = [...r].map(x => abc[x % abc.length]).join("");
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
};
