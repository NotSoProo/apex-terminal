// Your trading accounts. Broker accounts (Kite, Offline) hold your own money in ₹. Prop-firm accounts trade the firm's
// money in $: their P&L is the account's, and only payouts are yours (see capital.js).
//
// Stored in settings.accounts as { [id]: { name, kind, cur, size, split, phase, archived, order } }, a map rather than
// a list, so two devices that edit different accounts (or different fields of one) merge cleanly. Trades refer to their
// account by id (t.platform); ids never change, names can. The four original accounts keep their old names as ids.
import { cmp } from "./dates.js";
import { isUsd, platformOf } from "./trades.js";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export const BUILT_IN = {
  Kite: { name: "Kite", kind: "broker", cur: "₹", order: 0 },
  Offline: { name: "Offline", kind: "broker", cur: "₹", order: 1 },
  FundingPips: { name: "FundingPips", kind: "prop", cur: "$", order: 2 },
  FundedNext: { name: "FundedNext", kind: "prop", cur: "$", order: 3 },
  Exness: { name: "Exness", kind: "broker", cur: "$", order: 90, archived: true }, // older trades only
};
export const PHASES = [["challenge", "Challenge"], ["funded", "Funded"]];
export const DEFAULT_SPLIT = 80;

// Views of the data: your own money (every ₹ account), every prop account together, or one account
export const PERSONAL = "All";
export const PROP = "Prop";
export const EVERY = "Every"; // the journal only: every trade, each in its own currency

const clean = (id, raw, sizes) => {
  const a = { ...(BUILT_IN[id] || {}), ...(isObj(raw) ? raw : {}) };
  const kind = a.kind === "prop" ? "prop" : "broker";
  const out = { id, name: String(a.name || id).trim() || id, kind, cur: kind === "prop" || a.cur === "$" ? "$" : "₹", order: Number.isFinite(+a.order) ? +a.order : 50, archived: !!a.archived };
  if (kind === "prop") {
    out.size = +(a.size ?? sizes?.[id]) > 0 ? +(a.size ?? sizes[id]) : 0;
    out.split = +a.split > 0 && +a.split <= 100 ? +a.split : DEFAULT_SPLIT;
    out.phase = a.phase === "challenge" ? "challenge" : "funded";
  }
  if (id === "Kite") Object.assign(out, { name: "Kite", kind: "broker", cur: "₹", archived: false }); // Zerodha sync lands here
  return out;
};

// Remembered per settings object: asked for on every render by several screens
let last = { s: null, list: [] };
/** Every account, built-in ones included, in display order. */
export const accountsOf = (settings) => {
  if (last.s === settings) return last.list;
  const saved = isObj(settings?.accounts) ? settings.accounts : {};
  const ids = new Set([...Object.keys(BUILT_IN), ...Object.keys(saved)]);
  const list = [...ids].map(id => clean(id, saved[id], settings?.propSizes)).sort((a, b) => a.order - b.order || cmp(a.name, b.name));
  last = { s: settings, list };
  return list;
};
export const accountById = (settings, id) => accountsOf(settings).find(a => a.id === id) || null;
export const accountName = (settings, id) => accountById(settings, id)?.name || id || "Kite";
/** Accounts to pick from when adding a trade or a plan. */
export const activeAccounts = (settings) => accountsOf(settings).filter(a => !a.archived);
export const isPropAccount = (settings, id) => accountById(settings, id)?.kind === "prop";
export const newAccountId = () => "a_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

/**
 * What a view shows: { id, label, cur, has(trade), accounts }. Unknown ids fall back to Personal.
 * Personal is every trade in ₹ (your own money); Prop is every prop-firm trade (in $).
 */
export const viewOf = (settings, id, { mixed = false } = {}) => {
  const all = accountsOf(settings);
  if (mixed && id === EVERY) return { id: EVERY, label: "All accounts", cur: null, kind: "all", accounts: all, has: () => true };
  if (id === PROP) {
    const props = all.filter(a => a.kind === "prop");
    const ids = new Set(props.map(a => a.id));
    return { id: PROP, label: "Prop firms", cur: "$", kind: "prop", accounts: props, has: (t) => ids.has(platformOf(t)) && isUsd(t) };
  }
  const a = id && id !== PERSONAL ? all.find(x => x.id === id) : null;
  if (a) return { id: a.id, label: a.name, cur: a.cur, kind: a.kind, accounts: [a], has: (t) => platformOf(t) === a.id };
  return { id: PERSONAL, label: "Personal", cur: "₹", kind: "personal", accounts: all.filter(x => x.cur === "₹"), has: (t) => !isUsd(t) };
};

/** The chips to offer: Personal, each ₹ account, Prop (when there are two or more), each prop account. Archived
 *  accounts only appear while they still have trades. */
export const viewChoices = (settings, trades, { mixed = false } = {}) => {
  const used = new Set(trades.map(platformOf));
  const shown = accountsOf(settings).filter(a => !a.archived || used.has(a.id));
  const inr = shown.filter(a => a.cur === "₹"), props = shown.filter(a => a.kind === "prop"), other = shown.filter(a => a.cur === "$" && a.kind !== "prop");
  return [
    ...(mixed ? [{ id: EVERY, label: "All accounts" }] : []),
    { id: PERSONAL, label: "Personal" },
    ...inr.map(a => ({ id: a.id, label: a.name })),
    ...(props.length >= 2 ? [{ id: PROP, label: "Prop firms" }] : []),
    ...props.map(a => ({ id: a.id, label: a.name })),
    ...other.map(a => ({ id: a.id, label: a.name })),
  ];
};
