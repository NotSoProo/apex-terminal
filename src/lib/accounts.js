// Your trading accounts. Broker accounts (Kite, Offline) hold your own money in ₹. Prop-firm accounts trade the firm's
// money in $: their P&L is the account's, and only payouts are yours (see capital.js).
//
// Stored in settings.accounts as { [id]: { name, kind, cur, size, split, phase, archived, order, ... } }, a map rather
// than a list, so two devices that edit different accounts (or different fields of one) merge cleanly. Trades refer to
// their account by id (t.platform); ids never change, names can. The four original accounts keep their old names as ids.
//
// A prop account is one MT5 login (prop.js): firm, program (its rules), phase (p1 / p2 / funded), status, login, start
// date, run (the challenge it belongs to), and your own settings for it (risk per trade, daily stop, commission, rule
// overrides, server clock). Every account has its own risk per trade, with the days it changed (risk.js).
//
// The app is two worlds: Personal (your own money) and Prop (the firms' money, $). Every account lives in one. Your
// own accounts are in ₹, except Exness: your own money in $, a small account for testing ideas (world: "personal").
// It has its own capital and R, and never counts in your ₹ totals.
import { accountIdsOf, bookById, MORE_ACCOUNT_IDS, SWITCHED } from "../books/index.js";
import { cmp } from "./dates.js";
import { defaultProgram, defaultTz, firmOf, FIRMS, PAYOUT_PLANS, PROGRAMS, TZ_IDS } from "./prop.js";
import { cleanRiskLog } from "./risk.js";
import { isOwnUsdTrade, isUsd, platformOf } from "./trades.js";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// A member's app (their own prop journal in your app, or you looking at it): your built-in prop accounts (FundingPips,
// FundedNext) aren't theirs, so they start archived there, hidden from the chips until they restore or set one up.
// Their own accounts are whatever they add. Set by App before anything lists accounts.
let memberApp = false;
export const setMemberApp = (on) => { if (memberApp !== !!on) { memberApp = !!on; last = { s: null, list: [] }; } };
export const isMemberApp = () => memberApp;

export const BUILT_IN = {
  Kite: { name: "Kite", kind: "broker", cur: "₹", order: 0 },
  Offline: { name: "Offline", kind: "broker", cur: "₹", order: 1, lotFee: 5000, share: 50 }, // a flat ₹5,000 a lot, on everything; half a friend's
  FundingPips: { name: "FundingPips", kind: "prop", cur: "$", order: 2 },
  FundedNext: { name: "FundedNext", kind: "prop", cur: "$", order: 3 },
  // Exness is archived as a book (#84): see hiddenAccountIds below. Restore it in Accounts to bring it back.
  ExnessUSD: { name: "Exness", kind: "broker", cur: "$", world: "personal", order: 1.5, risk: 1, tz: "0", archived: true }, // your own $, Personal; MT5 on GMT
  Exness: { name: "Exness (old)", kind: "broker", cur: "$", order: 90, archived: true }, // older trades only (Prop world)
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
  const notTheirs = memberApp && BUILT_IN[id]?.kind === "prop" && !isObj(raw);
  const out = { id, name: String(a.name || id).trim() || id, kind, cur: kind === "prop" || a.cur === "$" ? "$" : "₹", order: Number.isFinite(+a.order) ? +a.order : 50, archived: !!a.archived || notTheirs };
  if (notTheirs) out.unclaimed = true; // not listed in their Accounts unless trades or payouts use it
  if (kind === "prop") {
    out.size = +(a.size ?? sizes?.[id]) > 0 ? +(a.size ?? sizes[id]) : 0;
    out.split = +a.split > 0 && +a.split <= 100 ? +a.split : DEFAULT_SPLIT;
    out.firm = typeof a.firm === "string" ? a.firm : FIRMS.includes(id) ? id : firmOf(out.name);
    out.program = PROGRAMS[a.program] ? a.program : defaultProgram(out.firm);
    out.phase = ["p1", "p2", "funded"].includes(a.phase) ? a.phase : a.phase === "challenge" ? "p1" : "funded"; // "challenge": before phases
    out.status = ["active", "passed", "failed"].includes(a.status) ? a.status : "active";
    out.login = String(a.login ?? "").trim();
    out.start = isDay(a.start) ? a.start : "";
    if (isDay(a.bought)) out.bought = a.bought; // when the challenge was bought or reset (some programs' rules depend on it)
    if (PAYOUT_PLANS[a.payoutPlan]) out.payoutPlan = a.payoutPlan;
    // FundingPips 2-Step saved before payout plans: the plan its split says (60 Weekly, 100 Monthly, 90 On-Demand)
    else if (PROGRAMS[out.program]?.plans) out.payoutPlan = Object.entries(PAYOUT_PLANS).find(([, p]) => p.split === out.split)?.[0] || PROGRAMS[out.program].plan;
    out.run = typeof a.run === "string" && a.run ? a.run : id;
    out.tz = TZ_IDS.includes(a.tz) ? a.tz : defaultTz(out.firm);
    out.risk = optNum(a.risk); out.myDaily = optNum(a.myDaily); out.commission = optNum(a.commission);
    const r = isObj(a.rules) ? a.rules : {};
    out.rules = { target: optNum(r.target), daily: optNum(r.daily), max: optNum(r.max), minDays: optNum(r.minDays), payoutDays: optNum(r.payoutDays) };
  }
  out.world = kind === "prop" ? "prop" : out.cur === "$" && a.world !== "personal" ? "prop" : "personal";
  if (kind === "broker" && (out.cur === "₹" || out.world === "personal")) {
    out.startCapital = optNum(a.startCapital); // its own starting capital (₹ accounts: once split)
    if (out.cur === "$") out.tz = TZ_IDS.includes(a.tz) ? a.tz : "0"; // its MT5 server clock (Exness: GMT)
    out.risk = optNum(a.risk); out.add = optNum(a.add); // its own risk per trade and per add (risk.js); empty = your default
    out.share = +a.share > 0 && +a.share < 100 ? +a.share : 100; // your share of the account, % (the rest is a partner's)
  }
  out.riskLog = cleanRiskLog(a.riskLog); // when its risk changed (risk.js)
  if (kind === "broker" && out.cur === "₹" && id !== "Kite") {
    // Brokers that charge a flat commission per lot instead of Zerodha's rate card; empty = the rate card
    out.lotFee = optNum(a.lotFee); out.lotFeePer = a.lotFeePer === "side" ? "side" : "trade";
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
  // A later phase that doesn't say when its challenge was bought: the day its run began (its first phase's start), not
  // the day it passed into this one
  const runStart = new Map();
  for (const a of list) if (a.kind === "prop" && a.start) runStart.set(a.run, runStart.has(a.run) ? (a.start < runStart.get(a.run) ? a.start : runStart.get(a.run)) : a.start);
  for (const a of list) if (a.kind === "prop" && !a.bought && runStart.get(a.run)) a.bought = runStart.get(a.run);
  last = { s: settings, list };
  return list;
};
/** The accounts charging a flat commission per lot: { [id]: { perLot, per } } (trades.js setAccountFees) */
export const accountFees = (settings) => Object.fromEntries(accountsOf(settings).filter(a => +a.lotFee > 0).map(a => [a.id, { perLot: +a.lotFee, per: a.lotFeePer }]));
/** Accounts you own only part of: { [id]: your share, 0–1 } (trades.js setAccountShares) */
export const accountShares = (settings) => Object.fromEntries(accountsOf(settings).filter(a => a.kind === "broker" && a.share > 0 && a.share < 100).map(a => [a.id, a.share / 100]));
export const accountById = (settings, id) => accountsOf(settings).find(a => a.id === id) || null;
export const accountName = (settings, id) => accountById(settings, id)?.name || id || "Kite";
// Books switched off (#84, src/books/): while a book's switch account is archived (Exness's own-$ account), its trades
// and every account it names (the old Exness account too) are out of every view, chip, stat, queue and alert. App drops
// them before anything else sees them; they stay in your data, backups and sync, untouched. Restoring the account in
// Accounts brings the book back as it was.
export const EXNESS_IDS = accountIdsOf(bookById("exness"));
/** Accounts whose trades nothing on screen should see: those of every book that's switched off, else none */
export const hiddenAccountIds = (settings) => {
  const all = accountsOf(settings);
  return SWITCHED.filter(({ account }) => all.find(a => a.id === account)?.archived).flatMap(({ book }) => accountIdsOf(book));
};
/** Accounts kept under More (Offline, #84), not on their world's chips: a chip shows only while you're on it */
export const MORE_ACCOUNTS = MORE_ACCOUNT_IDS;
/** Accounts to pick from when adding a trade or a plan. */
export const activeAccounts = (settings) => accountsOf(settings).filter(a => !a.archived);
/** Which world an account lives in: Personal (₹, your money) or Prop ($, the firms' money) */
export const worldOfAccount = (a) => !a ? "personal" : a.kind === "prop" ? "prop" : a.world === "personal" ? "personal" : a.cur === "$" ? "prop" : "personal";
export const worldOfTrade = (t) => isUsd(t) && !isOwnUsdTrade(t) ? "prop" : "personal";
/** Your own money in $ (Exness): Personal world, its own capital, never in your ₹ totals */
export const isOwnUsd = (a) => !!a && a.cur === "$" && worldOfAccount(a) === "personal";
export const ownUsdIds = (settings) => accountsOf(settings).filter(isOwnUsd).map(a => a.id);
/** Accounts to pick from in a world (adding a trade, the calculator) */
export const worldAccounts = (settings, world) => activeAccounts(settings).filter(a => worldOfAccount(a) === world);
export const newAccountId = () => "a_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

/**
 * What a view shows: { id, label, cur, kind, has(trade), accounts, world }. A view always belongs to the world it's
 * asked for: Personal (every ₹ trade, your own money) or one ₹ account; Prop (every prop-firm trade, in $) or one $
 * account. An id from the other world falls back to that world's overview.
 */
export const firmOfAccount = (a) => a.firm || "Other";
export const FIRM_VIEW = "firm:";
export const viewOf = (settings, id, world = "personal") => {
  const all = accountsOf(settings);
  // A firm: every account with it (each challenge phase is its own account)
  if (world === "prop" && typeof id === "string" && id.startsWith(FIRM_VIEW)) {
    const firm = id.slice(FIRM_VIEW.length), accts = all.filter(x => x.kind === "prop" && firmOfAccount(x) === firm);
    const ids = new Set(accts.map(x => x.id));
    if (accts.length) return { id, label: firm === "Other" ? "Other firms" : firm, cur: "$", kind: "prop", firm, accounts: accts, world, has: (t) => ids.has(platformOf(t)) && isUsd(t) };
  }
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

/** The chips for a world: its overview, then its active accounts (prop ones next to the others from their firm).
 *  Archived accounts (passed phases, failed challenges, old history) and a firm's combined view get a chip only while
 *  you're looking at them: the sidebar and the Challenges card reach those. A firm's chip reads "All <firm>", so it
 *  never looks like an account named after the firm. */
export const viewChoices = (settings, world = "personal", current = null) => {
  const all = accountsOf(settings);
  const shown = all.filter(a => worldOfAccount(a) === world && (!a.archived || a.id === current));
  if (world === "prop") {
    const props = shown.filter(a => a.kind === "prop"), other = shown.filter(a => a.kind !== "prop");
    const firms = [...new Set(props.map(firmOfAccount))];
    const byFirm = firms.flatMap(f => props.filter(a => firmOfAccount(a) === f));
    const fv = typeof current === "string" && current.startsWith(FIRM_VIEW) ? viewOf(settings, current, world) : null;
    const firmChip = fv?.firm ? [{ id: fv.id, label: fv.firm === "Other" ? "Other firms" : `All ${fv.firm}` }] : [];
    return [...(props.length >= 2 || !props.length ? [{ id: PROP, label: "All prop" }] : []), ...firmChip, ...byFirm.map(a => ({ id: a.id, label: a.name })), ...other.map(a => ({ id: a.id, label: a.name }))];
  }
  return [{ id: PERSONAL, label: "All" }, ...shown.filter(a => !MORE_ACCOUNTS.includes(a.id) || a.id === current).map(a => ({ id: a.id, label: a.name }))];
};
