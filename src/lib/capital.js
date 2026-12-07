// Your capital over time, and the money that really reached you from prop firms.
//
// Personal capital (every ₹ account together) = the starting capital + deposits − withdrawals (the ledger) + net P&L of
// every closed ₹ trade. Each account can have its own starting capital (below): then each is tracked apart and
// personal capital is their sum. Risk %, the weekly ceiling, drawdown mode
// and returns all use the capital as it stood at the time, so a withdrawal or a good month moves them the way it
// moves your real account.
//
// Prop accounts trade the firm's money: their P&L stays in $ and in the account. What's yours is what was paid out,
// less what the challenges cost. Both are ledger entries in ₹ (what actually reached / left your bank).
//
// The ledger lives in settings.ledger as { [id]: { date, type, account, amount, usd?, note? } } so each entry merges
// on its own between devices.
import { accountsOf, isOwnUsd } from "./accounts.js";
import { accountState, rulesOf } from "./prop.js";
import { riskOn } from "./risk.js";
import { cmp, daysBetween, today } from "./dates.js";
import { closedDate, isClosed, isOwnUsdTrade, isUsd, netOf, personalCapital, platformOf } from "./trades.js";
import { chargeAmt, investmentFlows, isTradingFlow } from "./kiteBook.js";

// The kinds you add by hand (Accounts & capital), and every kind the ledger holds: since #77 also Kite's statement
// lines (kiteBook.js): charges, money not sorted yet, lines you ignored, and each month's trading capital you set
export const LEDGER_TYPES = [["deposit", "Deposit"], ["withdrawal", "Withdrawal"], ["payout", "Prop payout"], ["fee", "Prop fee"]];
export const LEDGER_LABEL = { ...Object.fromEntries(LEDGER_TYPES), charge: "Charge", unsorted: "Not sorted", ignored: "Ignored", investment: "Investment", "capital-set": "Trading capital set" };
const isDay = (d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
const FLOW = { deposit: 1, withdrawal: -1 };

/** Ledger entries, oldest first. Anything malformed (a half-synced entry, a bad edit) is left out. */
export const ledgerOf = (settings) => {
  const raw = settings?.ledger;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  // A statement line one of your own entries is matched to is that entry, wherever it was imported (#77): another
  // device that imported the line before it had your entry, or an entry typed after the upload, never counts it twice
  const claimed = new Set(Object.values(raw).filter(e => e && typeof e === "object" && e.stmt && e.src !== "statement").map(e => String(e.stmt)));
  return Object.entries(raw)
    .filter(([, e]) => !(e && e.src === "statement" && claimed.has(String(e.stmt))))
    // a payout found in an MT5 report waits for the ₹ that reached you (amount 0, the $ taken out known)
    .filter(([, e]) => e && typeof e === "object" && LEDGER_LABEL[e.type] && isDay(e.date) && (+e.amount > 0 || (e.type === "payout" && +e.usd > 0)))
    .map(([id, e]) => ({ id, date: e.date, type: e.type, account: String(e.account || ""), amount: +e.amount > 0 ? +e.amount : 0, usd: +e.usd > 0 ? +e.usd : 0, note: String(e.note || ""),
      // #77: where it came from and what it is (kiteBook.js)
      ...(e.src ? { src: e.src } : {}), ...(e.stmt ? { stmt: String(e.stmt) } : {}), ...(e.book ? { book: e.book } : {}), ...(e.kind ? { kind: e.kind } : {}),
      ...(e.sym ? { sym: e.sym } : {}), ...(e.tradeId ? { tradeId: e.tradeId } : {}), ...(e.dir ? { dir: e.dir } : {}), ...(Array.isArray(e.cands) ? { cands: e.cands } : {}), ...(e.refund ? { refund: true } : {}),
      ...(+e.z ? { z: +e.z } : {}), ...(+e.w ? { w: +e.w } : {}),
      // #78: a cycle account's reward reaching your bank (never moves the balance); the MT5 deal a typed payout is
      ...(e.received ? { received: true } : {}), ...(e.mt5 ? { mt5: String(e.mt5) } : {}), ...(e.settles ? { settles: String(e.settles) } : {}) }))
    .sort((a, b) => cmp(a.date, b.date) || cmp(a.id, b.id));
};
export const newLedgerId = () => "l_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

// Sum of a sorted [{ date, v }] list up to a date (inclusive or not), by binary search over running totals
const runner = (items) => {
  const dates = items.map(x => x.date), cum = [];
  let s = 0;
  for (const x of items) cum.push(s += x.v);
  const upTo = (d, inclusive) => {
    let lo = 0, hi = dates.length; // first index whose date is past d
    while (lo < hi) { const m = (lo + hi) >> 1; if (inclusive ? dates[m] <= d : dates[m] < d) lo = m + 1; else hi = m; }
    return lo ? cum[lo - 1] : 0;
  };
  return { upTo, first: dates[0] || null };
};

// ── Your own accounts' capital, apart ──
// Each ₹ account (Kite, Offline…) can have its own starting capital; then each one's capital is its start + its
// deposits − withdrawals + its trades' net P&L, and personal capital is their sum. Before any account has its own, the
// one starting capital you had is Kite's (where your history lives) and the rest start at nothing.
const ownAccounts = (settings) => accountsOf(settings).filter(a => a.kind === "broker" && a.cur === "₹");
const hasStart = (a) => a.startCapital !== "" && a.startCapital != null;
export const capitalSplit = (settings) => ownAccounts(settings).some(hasStart);
export const startCapitals = (settings) => {
  const own = ownAccounts(settings), split = own.some(hasStart);
  return Object.fromEntries(own.map(a => [a.id, split ? (+a.startCapital || 0) : a.id === "Kite" ? personalCapital(settings) : 0]));
};
/** Settings with one account's starting capital set: the others become explicit, and the total follows */
export const withStartCapital = (settings, id, v) => {
  const starts = { ...startCapitals(settings), [id]: Math.max(0, +v || 0) };
  const accounts = { ...(settings.accounts || {}) };
  for (const [k, x] of Object.entries(starts)) accounts[k] = { ...(accounts[k] || {}), startCapital: x };
  const total = Object.values(starts).reduce((a, x) => a + x, 0);
  return { ...settings, accounts, totalCapital: total, inrCapital: total };
};
// Deposits and withdrawals before accounts were picked for them are Kite's
const flowAccount = (e) => e.account || "Kite";

let cache = { trades: null, settings: null, model: null };
/**
 * Personal capital through time. Remembered for the last (trades, settings) pair, since several screens ask.
 *  on(d)          capital at the start of day d (that day's deposits/withdrawals already in)
 *  now()          capital right now, every closed trade included
 *  periodBase(from, to)  what a period's return is measured against (Modified Dietz: the capital at the start, plus
 *                 money added or taken out during the period weighted by how long it was there)
 */
export const capitalModel = (trades, settings) => {
  if (cache.trades === trades && cache.settings === settings) return cache.model;
  const split = capitalSplit(settings), starts = startCapitals(settings);
  // Exness ($, your own) has its own capital: its start and its own deposits, never in the ₹ total
  const usdStarts = Object.fromEntries(accountsOf(settings).filter(isOwnUsd).map(a => [a.id, +a.startCapital || 0]));
  const all = ledgerOf(settings);
  // Money in and out that's trading money (#77: investing money in Kite never moves it, a statement line not sorted yet
  // neither); Kite's account charges (AMC, Kite Connect, account fees, delayed-payment interest) come off its P&L
  const entries = all.filter(e => FLOW[e.type] && isTradingFlow(e) && !(e.account in usdStarts));
  const usdEntries = all.filter(e => FLOW[e.type] && isTradingFlow(e) && e.account in usdStarts);
  const charges = all.filter(e => e.type === "charge" && e.book === "trading" && !e.tradeId && flowAccount(e) in starts).map(e => ({ date: e.date, v: -chargeAmt(e), account: flowAccount(e) }));
  // Trading money into investments and back (#77): money out of or into Kite's trading capital, never P&L
  if ("Kite" in starts) for (const f of investmentFlows(all).flows) entries.push({ date: f.date, type: "deposit", amount: 0, v: f.v, account: "Kite" });
  // Trading capital you set (#77): from its day Kite's capital is that amount; the jump is money in or out, never a
  // return. Each is measured against Kite's own capital as it stood, sets before it included.
  const jumps = [];
  if ("Kite" in starts) {
    const kiteOwn = (j) => buildModel(trades, starts.Kite, [...entries.filter(e => flowAccount(e) === "Kite"), ...j], "Kite", charges.filter(c => c.account === "Kite"));
    for (const e of all.filter(x => x.type === "capital-set" && flowAccount(x) === "Kite")) {
      const before = kiteOwn(jumps).startOf(e.date); // the day's start: its own money in or out comes on top
      jumps.push({ date: e.date, type: "deposit", amount: 0, v: e.amount - before, account: "Kite", set: true });
    }
  }
  const model = buildModel(trades, split ? Object.values(starts).reduce((a, x) => a + x, 0) : personalCapital(settings), [...entries, ...jumps], null, charges);
  // One account's own model (Kite, Offline): always available to show; `of` uses it only once capital is split
  const per = new Map();
  model.account = (id) => {
    const usd = id in usdStarts;
    if (!usd && !(id in starts)) return model;
    if (!per.has(id)) {
      const m = usd ? buildModel(trades, usdStarts[id], usdEntries.filter(e => e.account === id), id)
        : buildModel(trades, starts[id], [...entries.filter(e => flowAccount(e) === id), ...jumps.filter(j => j.account === id)], id, charges.filter(c => c.account === id));
      m.account = model.account; m.of = model.of; m.split = split; m.cur = usd ? "$" : "₹"; per.set(id, m);
    }
    return per.get(id);
  };
  /** The capital behind an account: its own once split (Exness: always), else the one personal capital */
  model.of = (id) => id && (id in usdStarts || (split && id in starts)) ? model.account(id) : model;
  model.split = split;
  model.starts = starts;
  cache = { trades, settings, model };
  return model;
};
const buildModel = (trades, opening, entries, account, extra = []) => {
  const flows = entries.map(e => ({ date: e.date, v: e.v != null ? e.v : FLOW[e.type] * e.amount })).sort((a, b) => cmp(a.date, b.date));
  const byDay = new Map();
  for (const c of extra) byDay.set(c.date, (byDay.get(c.date) || 0) + c.v); // account charges: a cost on their day
  for (const t of trades) {
    if (!isClosed(t) || (account ? platformOf(t) !== account : isUsd(t))) continue;
    const d = closedDate(t);
    byDay.set(d, (byDay.get(d) || 0) + netOf(t));
  }
  const pnl = runner([...byDay.keys()].sort(cmp).map(d => ({ date: d, v: byDay.get(d) })));
  const fl = runner(flows);
  const contributed = (d, inclusive = true) => opening + fl.upTo(d, inclusive);
  const on = (d) => contributed(d) + pnl.upTo(d, false);
  const now = () => contributed("9999") + pnl.upTo("9999", true);
  const firstDay = [pnl.first, fl.first].filter(Boolean).sort(cmp)[0] || today();
  const periodBase = (from, to) => {
    const start = !from || from === "0000" || from < firstDay ? firstDay : from;
    const end = !to || to > today() ? today() : to;
    const c0 = contributed(start, false) + pnl.upTo(start, false);
    if (end < start) return c0;
    const span = daysBetween(start, end) + 1;
    let weighted = 0;
    for (const f of flows) if (f.date >= start && f.date <= end) weighted += f.v * (daysBetween(f.date, end) + 1) / span;
    return c0 + weighted;
  };
  // startOf(d): before that day's money in or out
  const startOf = (d) => contributed(d, false) + pnl.upTo(d, false);
  return { opening, on, now, startOf, periodBase, contributed: (d) => contributed(d), pnlBefore: (d) => pnl.upTo(d, false),
    flows: flows.reduce((a, f) => a + f.v, 0), pnl: pnl.upTo("9999", true), jumps: entries.filter(e => e.set).map(e => ({ date: e.date, v: e.v })) };
};

// ── Pledged margin (Kite) ──
// Your pledged holdings give margin, and since 16 Oct 2026 risk per trade on Kite counts it (2.5% of capital + pledged
// margin). The trade's risk and R are measured on the same base, so a trade sized at 2.5% shows 2.5R and isn't called
// over risk. The margin a day had comes from the Kite sync: settings.pledgedLog { [day]: amount }, written when it
// changes (App); before the first record, from 16 Oct, the first one counts.
export const PLEDGED_FROM = "2026-10-16";
const pledgedDays = (settings) => {
  const log = settings?.pledgedLog;
  return log && typeof log === "object" && !Array.isArray(log) ? Object.keys(log).filter(isDay).sort(cmp) : [];
};
export const pledgedOn = (settings, day) => {
  if (!day || day < PLEDGED_FROM) return 0;
  const days = pledgedDays(settings);
  if (!days.length) return 0;
  let v = +settings.pledgedLog[days[0]] || 0;
  for (const d of days) { if (d > day) break; v = +settings.pledgedLog[d] || 0; }
  return Math.max(0, v);
};
/** settings with today's pledged margin recorded, or the same settings when it hasn't changed. One figure a day: the
 *  first sync of the day records it and later syncs that day leave it (#84 3d), so the daily limit and risk per trade
 *  don't move mid-session with your holdings' prices. */
export const withPledgedLog = (settings, day, amount) => {
  const v = Math.max(0, Math.round(+amount || 0)), days = pledgedDays(settings);
  if (days.length && days[days.length - 1] >= day) return settings; // the day's figure is set
  if (!days.length && !v) return settings;
  // Written under the day even when unchanged, so a later sync that day finds it set; the very first record also counts
  // from 16 Oct, when pledged margin started counting
  return { ...settings, pledgedLog: { ...(settings.pledgedLog || {}), ...(days.length ? {} : { [PLEDGED_FROM]: v }), [day]: v } };
};

/** The day's base (#84 3d, 3e): capital at the start of the day, less any money taken out that day; money put in that
 *  day counts from the next. The daily limit, risk per trade and R all start from it. */
export const dayBaseOf = (model, d) => { const start = model.startOf(d); return start + Math.min(0, model.on(d) - start); };

/** The capital a trade's risk is measured against, in the trade's own currency: personal capital at the start of the
 *  day it was entered for ₹ trades (dayBaseOf: a deposit that day counts from the next; Kite: plus that day's pledged
 *  margin, as its risk per trade is sized), the account size for prop trades. R is 1% of it. */
export const tradeCapital = (settings, model) => (t) => {
  if (!isUsd(t) || isOwnUsdTrade(t)) {
    const day = t.date || today();
    return dayBaseOf(model.of ? model.of(platformOf(t)) : model, day) + (!isUsd(t) && platformOf(t) === "Kite" ? pledgedOn(settings, day) : 0);
  }
  const a = accountsOf(settings).find(x => x.id === platformOf(t));
  return a?.kind === "prop" ? a.size : +settings.usdCapital || 0;
};

/** Over your risk per trade: more than 20% above it (1% allows up to 1.2%, 0.5% up to 0.6%), since a stop a few
 *  ticks wide of the plan isn't a sizing mistake; or over your max at all, which the room never stretches.
 *  limits: { def, max } (riskLimits). */
export const RISK_MARGIN = 0.2;
export const overDefault = (riskPct, { def, max }) => riskPct != null && (riskPct > def * (1 + RISK_MARGIN) + 1e-9 || riskPct > max + 1e-9);

/**
 * The risk a trade was allowed, in % of the capital behind it: { def, max, adds }. Its account's risk per trade on the
 * day it was entered (risk.js), plus the add % for each time you added to it (2.5% and another 2.5% on an add = 5%).
 * Prop accounts don't add. max: your red line (Settings), with the same allowance per add.
 */
export const riskLimits = (settings) => {
  const max = +settings?.maxRiskPct > 0 ? +settings.maxRiskPct : 2.5;
  const propMax = +settings?.propMaxRiskPct > 0 ? +settings.propMaxRiskPct : 2.5;
  const accts = new Map(accountsOf(settings).map(a => [a.id, a]));
  const seen = new Map(); // the same limits object for the same case, so journal rows that didn't change don't redraw
  return (t) => {
    const usd = isUsd(t) && !isOwnUsdTrade(t), adds = usd ? 0 : Math.max(0, (t.entryLegs || []).length - 1); // usd: prop
    const a = accts.get(platformOf(t)) || { kind: usd ? "prop" : "broker", cur: usd ? "$" : "₹" };
    const { per, add } = riskOn(settings, a, t.date || today());
    const key = `${platformOf(t)}|${per}|${add}|${adds}`;
    let v = seen.get(key);
    if (!v) seen.set(key, v = usd ? { def: per, max: propMax, adds: 0 } : { def: per + add * adds, max: max + add * adds, adds });
    return v;
  };
};

/**
 * R, your unit: 1% of the capital behind a trade, in its own currency. Personal: its account's capital on the day it
 * was entered; prop: 1% of the account size. Worked out once per account and day. (The app hands this to trades.js.)
 */
export const rUnits = (settings, model) => {
  const capOf = tradeCapital(settings, model), memo = new Map();
  return (t) => {
    const k = `${platformOf(t)}|${t.date || ""}`;
    let u = memo.get(k);
    if (u === undefined) { const c = capOf(t); u = c > 0 ? c / 100 : 0; memo.set(k, u); }
    return u;
  };
};

/** Capital to size a new trade on, in the account's currency: personal capital now, or the prop account's size. */
export const accountCapital = (settings, model, id) => {
  const a = accountsOf(settings).find(x => x.id === id);
  if (!a || a.cur === "₹" || isOwnUsd(a)) { const m = model.of ? model.of(id) : model; return { cap: m.now(), dayStart: dayBaseOf(m, today()), cur: a?.cur || "₹" }; }
  const cap = a.kind === "prop" ? a.size : +settings.usdCapital || 0;
  return { cap, dayStart: cap, cur: "$" };
};

/**
 * Money from prop firms between two dates (ledger dates), and what's still sitting in the accounts.
 *  payouts / fees / net — ₹, inside [from, to]
 *  accounts: [{ id, name, phase, split, pnl ($, all time), withdrawn ($), unpaid ($), share ($ your split of unpaid less any cushion) }]
 */
export const propMoney = (settings, trades, { ids = null, from = "0000", to = "9999", now = Date.now() } = {}) => {
  const props = accountsOf(settings).filter(a => a.kind === "prop" && (!ids || ids.includes(a.id)));
  const pid = new Set(props.map(a => a.id));
  const entries = ledgerOf(settings).filter(e => pid.has(e.account));
  const inside = entries.filter(e => e.date >= from && e.date <= to);
  const payouts = inside.filter(e => e.type === "payout").reduce((s, e) => s + e.amount, 0);
  const fees = inside.filter(e => e.type === "fee").reduce((s, e) => s + e.amount, 0);
  const closedBy = new Map();
  for (const t of trades) if (isClosed(t) && isUsd(t) && pid.has(platformOf(t))) { const k = platformOf(t); if (!closedBy.has(k)) closedBy.set(k, []); closedBy.get(k).push(t); }
  const accounts = props.map(a => {
    const list = closedBy.get(a.id) || [], outs = entries.filter(e => e.account === a.id && e.type === "payout" && !e.received);
    // An account the firm settles by cycle (FundedNext): what's waiting is this cycle's, as the cockpit works it out
    if (rulesOf(a).settle === "cycle" && a.size > 0) {
      const st = accountState(a, trades, entries, settings, now);
      if (st) return { id: a.id, name: a.name, phase: a.phase, split: a.split, size: a.size, archived: a.archived, pnl: st.pnl, withdrawn: st.paidOut, unpaid: st.unpaid, share: st.share };
    }
    const pnl = list.reduce((s, t) => s + netOf(t), 0);
    const withdrawn = outs.reduce((s, e) => s + (+e.usd || 0), 0);
    // A payout saved without its $ took out all the profit there was then, less the cushion a firm keeps in the
    // account (FundingPips Zero's 3%): what stayed, plus what came after it, is waiting
    const cushion = (rulesOf(a).cushion || 0) / 100 * (a.size || 0);
    const blind = outs.filter(e => !(+e.usd > 0)).map(e => e.date).sort(cmp).pop();
    let unpaidNow = pnl - withdrawn;
    if (blind) {
      const before = list.filter(t => closedDate(t) <= blind).reduce((s, t) => s + netOf(t), 0) - outs.filter(e => e.date <= blind && +e.usd > 0).reduce((s, e) => s + +e.usd, 0);
      const after = list.filter(t => closedDate(t) > blind).reduce((s, t) => s + netOf(t), 0) - outs.filter(e => e.date > blind).reduce((s, e) => s + (+e.usd || 0), 0);
      unpaidNow = Math.min(Math.max(0, before), cushion) + after;
    }
    const unpaid = a.phase === "funded" ? Math.max(0, unpaidNow) : 0;
    // your split of what can be paid out: unpaid profit less the cushion the firm keeps
    return { id: a.id, name: a.name, phase: a.phase, split: a.split, size: a.size, archived: a.archived, pnl, withdrawn, unpaid, share: Math.max(0, unpaid - cushion) * a.split / 100 };
  });
  return { payouts, fees, net: payouts - fees, accounts, entries: inside, any: entries.length > 0 };
};

/** ₹ a dollar of prop payouts brings: the rate your recorded payouts came in at (₹ received over $ taken out, your
 *  share), else about ₹95 (late 2026). Only for estimating money still waiting; bank money is never converted. */
export const PAYOUT_INR_DEFAULT = 95;
export const payoutRate = (settings, ids = null) => {
  const accts = new Map(accountsOf(settings).map(a => [a.id, a]));
  let inr = 0, usd = 0;
  for (const e of ledgerOf(settings)) {
    const a = accts.get(e.account);
    if (e.type !== "payout" || !(e.amount > 0) || !(+e.usd > 0) || !a || a.kind !== "prop" || (ids && !ids.includes(a.id))) continue;
    // a cycle account's "Payout received": its $ is what you got; else it's what left the account, your split of it
    inr += e.amount; usd += e.received ? +e.usd : +e.usd * (a.split || 80) / 100;
  }
  const r = usd > 0 ? inr / usd : 0;
  return r >= 50 && r <= 150 ? r : PAYOUT_INR_DEFAULT; // a typo'd entry doesn't skew it
};

