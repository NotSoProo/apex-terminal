// Your members at a glance (the owner's Prop dashboard): each one's week and month, trades waiting for review, open
// trades and when they last synced. Read from the cloud with your passcode (read-only), worked out with the app's own
// maths, and kept for ten minutes so the dashboard doesn't spend reads every time it draws.
import { cloudCall, cloudError } from "./cloud.js";
import { addDays, fmtDay, monthStart, today, weekStart } from "./dates.js";
import { reviewSinceOf, toReview } from "./review.js";
import { closedDate, isClosed, isOpen, netOf } from "./trades.js";

export const MEMBER_CACHE_MS = 10 * 60e3;
const cache = new Map(); // id → { at, summary }

/** { week, month, monthTrades, toReview, open, updatedAt, empty } from a member's data */
export const memberSummary = (data, updatedAt = null) => {
  const trades = Array.isArray(data?.trades) ? data.trades.filter(t => t && typeof t === "object") : [];
  const closed = trades.filter(isClosed), wk = weekStart(), mo = monthStart();
  const sum = (from) => closed.filter(t => closedDate(t) >= from).reduce((s, t) => s + (netOf(t) || 0), 0);
  return {
    week: sum(wk), month: sum(mo), monthTrades: closed.filter(t => closedDate(t) >= mo).length,
    lastTrade: closed.map(closedDate).sort().pop() || null, toReview: toReview(trades, reviewSinceOf(data?.settings)).length,
    open: trades.filter(isOpen).length, updatedAt, empty: !trades.length,
  };
};

/** A member's summary: { summary } or { error }. `fresh` skips the ten-minute cache. */
export const loadMember = async (passcode, id, { fresh = false, now = Date.now } = {}) => {
  const hit = cache.get(id);
  if (!fresh && hit && now() - hit.at < MEMBER_CACHE_MS) return { summary: hit.summary };
  const res = await cloudCall("GET", passcode, null, `/api/data?member=${encodeURIComponent(id)}`);
  if (res.status !== 200) return { error: cloudError(res) };
  const summary = memberSummary(res.data, res.updatedAt || null);
  cache.set(id, { at: now(), summary });
  return { summary };
};
export const forgetMemberSummaries = () => cache.clear();

/** "today", "yesterday", or the date */
export const dayWord = (d) => !d ? "" : d === today() ? "today" : d === addDays(today(), -1) ? "yesterday" : fmtDay(d);

/** A short passphrase to give a member: 12 random letters and digits (no look-alikes) in three groups */
export const suggestPasscode = () => {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789", r = new Uint8Array(12);
  crypto.getRandomValues(r);
  const s = [...r].map(x => abc[x % abc.length]).join("");
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
};
