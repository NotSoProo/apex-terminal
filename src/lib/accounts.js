// Your trading accounts. Broker accounts (Kite, Offline) hold your own money in ₹. Prop-firm accounts trade the firm's
// money in $: their P&L is the account's, and only payouts are yours (see capital.js).
//
// Stored in settings.accounts as { [id]: { name, kind, cur, size, split, phase, archived, order, ... } }, a map rather
// than a list, so two devices that edit different accounts (or different fields of one) merge cleanly. Trades refer to
// their account by id (t.platform); ids never change, names can. The four original accounts keep their old names as ids.
//
// A prop account is one MT5 login (prop.js): firm, program (its rules), phase (p1 / p2 / funded), status, login, start
// date, run (the challenge it belongs to), and your own settings for it (risk per trade, daily stop, commission, rule
// overrides, server clock).
//
// The app is two worlds: Personal (your own money, ₹) and Prop (the firms' money, $). Every account lives in one.
import { cmp } from "./dates.js";
import { defaultProgram, firmOf, FIRMS, PROGRAMS } from "./prop.js";
import { isUsd, platformOf } from "./trades.js";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export const BUILT_IN = {
  Kite: { name: "Kite", kind: "broker", cur: "₹", order: 0 },
  Offline: { name: "Offline", kind: "broker", cur: "₹", order: 1 },
  FundingPips: { name: "FundingPips", kind: "prop", cur: "$", order: 2 },
  FundedNext: { name: "FundedNext", kind: "prop", cur: "$", order: 3 },
  Exness: { name: "Exness", kind: "broker", cur: "$", order: 90, archived: true }, // older trades only
};
export const DEFAULT_SPLIT = 80;

// Views of the data: your own money (every ₹ account), every prop account together, or one account
export const PERSONAL = "All";
export const PROP = "Prop";
export const WORLDS = [["personal", "Personal"], ["prop", "Prop"]];
const isDay = (d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
const optNum = (v) => v === "" || v == null || !isFinite(+v) ? "" : +v;

const clean = (id, raw, sizes) => {
  const a = { ...(BUILT_IN[id] || {}), ...(isObj(raw) ? raw : {}) };
  const kind = a.kind === "prop" ? "prop" : "broker";
  const out = { id, name: String(a.name || id).trim() || id, kind, cur: kind === "prop" || a.cur === "$" ? "$" : "₹", order: Number.isFinite(+a.order) ? +a.order : 50, archived: !!a.archived };
  if (kind === "prop") {
    out.size = +(a.size ?? sizes?.[id]) > 0 ? +(a.size ?? sizes[id]) : 0;
    out.split = +a.split > 0 && +a.split <= 100 ? +a.split : DEFAULT_SPLIT;
    out.firm = typeof a.firm === "string" ? a.firm : FIRMS.includes(id) ? id : firmOf(out.name);
    out.program = PROGRAMS[a.program] ? a.program : defaultProgram(out.firm);
    out.phase = ["p1", "p2", "funded"].includes(a.phase) ? a.phase : a.phase === "challenge" ? "p1" : "funded"; // "challenge": before phases
    out.status = ["active", "passed", "failed"].includes(a.status) ? a.status : "active";
    out.login = String(a.login ?? "").trim();
    out.start = isDay(a.start) ? a.start : "";
    out.run = typeof a.run === "string" && a.run ? a.run : id;
    out.tz = ["ny", "3", "2"].includes(a.tz) ? a.tz : "ny";
    out.risk = optNum(a.risk); out.myDaily = optNum(a.myDaily); out.commission = optNum(a.commission);
    const r = isObj(a.rules) ? a.rules : {};
    out.rules = { target: optNum(r.target), daily: optNum(r.daily), max: optNum(r.max), minDays: optNum(r.minDays), payoutDays: optNum(r.payoutDays) };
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
/** Which world an account lives in: Personal (₹, your money) or Prop ($, the firms' money) */
export const worldOfAccount = (a) => a && (a.kind === "prop" || a.cur === "$") ? "prop" : "personal";
export const worldOfTrade = (t) => isUsd(t) ? "prop" : "personal";
/** Accounts to pick from in a world (adding a trade, the calculator) */
export const worldAccounts = (settings, world) => activeAccounts(settings).filter(a => worldOfAccount(a) === world);
export const newAccountId = () => "a_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

/**
 * What a view shows: { id, label, cur, kind, has(trade), accounts, world }. A view always belongs to the world it's
 * asked for: Personal (every ₹ trade, your own money) or one ₹ account; Prop (every prop-firm trade, in $) or one $
 * account. An id from the other world falls back to that world's overview.
 */
export const viewOf = (settings, id, world = "personal") => {
  const all = accountsOf(settings);
  const a = id && id !== PERSONAL && id !== PROP ? all.find(x => x.id === id) : null;
  if (a && worldOfAccount(a) === world) return { id: a.id, label: a.name, cur: a.cur, kind: a.kind, accounts: [a], world, has: (t) => platformOf(t) === a.id };
  if (world === "prop") {
    const props = all.filter(x => x.kind === "prop");
    const live = props.filter(x => !x.archived);
    if (live.length === 1 && !a) return viewOf(settings, live[0].id, world); // one account: its cockpit is the overview
    const ids = new Set(props.map(x => x.id));
    return { id: PROP, label: "All prop", cur: "$", kind: "prop", accounts: props, world, has: (t) => ids.has(platformOf(t)) && isUsd(t) };
  }
  return { id: PERSONAL, label: "Personal", cur: "₹", kind: "personal", accounts: all.filter(x => x.cur === "₹"), world, has: (t) => !isUsd(t) };
};

/** The chips for a world: its overview, then its accounts. An archived broker account keeps its chip while it has
 *  trades (the old Exness history); archived prop accounts (passed phases, failed challenges) only show while being
 *  looked at, and the Challenges card reaches them. */
export const viewChoices = (settings, world = "personal", current = null, trades = []) => {
  const used = new Set(trades.map(platformOf));
  const shown = accountsOf(settings).filter(a => worldOfAccount(a) === world && (!a.archived || a.id === current || (a.kind !== "prop" && used.has(a.id))));
  if (world === "prop") {
    const props = shown.filter(a => a.kind === "prop"), other = shown.filter(a => a.kind !== "prop");
    return [...(props.length >= 2 || !props.length ? [{ id: PROP, label: "All prop" }] : []), ...props.map(a => ({ id: a.id, label: a.name })), ...other.map(a => ({ id: a.id, label: a.name }))];
  }
  return [{ id: PERSONAL, label: "All" }, ...shown.map(a => ({ id: a.id, label: a.name }))];
};
