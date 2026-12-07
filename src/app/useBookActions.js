import { accountById, accountsOf, isOwnUsd, newAccountId, PROP } from "../lib/accounts.js";
import { ledgerOf, newLedgerId } from "../lib/capital.js";
import { riskOn } from "../lib/risk.js";
import { daysBetween, isDay, today, fmtDay } from "../lib/dates.js";
import { applyStatement, planStatement, setCapital, sortEntry, suggestCapital } from "../lib/kiteBook.js";
import { buildTrades, matchPayouts, mergeMt5 } from "../lib/mt5.js";
import { reportMs, rulesOf, srvToday, startToInclude } from "../lib/prop.js";
import { fmt } from "../lib/money.js";
import { safeAccountState } from "../lib/figures.js";

// Money and accounts: Kite's statement and capital, MT5 and pasted imports, prop accounts and payouts (from App.jsx, #84 3a)
export function useBookActions({ latest, settings, setSettings, setTrades, tview, fills, kiteLive, capital, capSheet, reflag, setViews, setWorld, setAccount, account, notify, openAccounts }) {
  // ── Kite's funds statement (#77): its lines into the ledger, matched or waiting to be sorted; a DP charge onto the
  // trade that sold that day ──
  const importStatement = (files) => {
    const cur = latest.current.data;
    const plan = planStatement({ ledger: ledgerOf(cur.settings), trades: cur.trades, files });
    setSettings(prev => applyStatement(prev, plan));
    if (plan.dp.length) {
      const dp = new Map(plan.dp);
      setTrades(prev => prev.map(t => dp.has(t.id) ? { ...t, dpCharge: dp.get(t.id) } : t));
    }
    return plan;
  };
  const sortLedger = (id, choice) => setSettings(prev => sortEntry(prev, id, choice));
  const setTradingCapital = (date, amount, sug = null) => {
    setSettings(prev => setCapital(prev, { date, amount, z: sug?.Z ?? null, w: sug?.W ?? null }));
    notify(`Trading capital set from ${fmtDay(date)}`);
  };
  const capSug = capSheet ? suggestCapital({ settings, ledger: ledgerOf(settings), trades: tview, fills, kiteLive, model: capital.account("Kite"), month: capSheet.month, setDate: capSheet.date }) : null;
  const setCapFromSheet = (v) => setTradingCapital(capSheet.date, v, capSug);
  // ── MT5 reports (lib/mt5.js) ──
  // plan: { report, account (id, or null for a new one), patch (fields for the account), tz }
  const importMt5 = (plan) => {
    const { report, patch } = plan;
    const cur = latest.current.data;
    const id = plan.account || newAccountId();
    const tz = patch.tz || accountById(cur.settings, id)?.tz || "ny";
    const built = buildTrades(report, { account: id, tz });
    const res = mergeMt5(cur.trades, built, { account: id, ignored: cur.ignored });
    const own = isOwnUsd(accountById(cur.settings, id)); // Exness: your own money, Personal; no prop payouts
    // Payouts: matched to money already recorded (#78), a FundedNext cycle's settlement included (worked out with the
    // report's trades in), else added
    const acctNow = { ...(accountById(cur.settings, id) || {}), ...patch, id };
    const settled = own ? [] : (safeAccountState(acctNow, res.trades, ledgerOf(cur.settings), cur.settings)?.settlements || []);
    const pm = own ? { add: {}, patch: {}, matched: 0 } : matchPayouts(report, id, cur.settings, tz, settled);
    const payouts = { ...pm.add, ...pm.patch };
    // what's open at the report's time (nothing open is $0): today's, and newer than what you typed, or it's left alone
    const at = report.floating != null && report.generated ? reportMs(report.generated, tz) : null;
    const was = cur.settings.floating?.[id];
    const floating = !own && at && srvToday(tz, at) === srvToday(tz) && !(was?.at >= at) ? { v: report.floating, at, src: "report" } : null;
    setSettings(prev => ({
      ...prev,
      accounts: { ...(prev.accounts || {}), [id]: { ...(prev.accounts?.[id] || {}), ...patch } },
      ...(Object.keys(payouts).length ? { ledger: { ...(prev.ledger || {}), ...payouts } } : {}),
      ...(floating ? { floating: { ...(prev.floating || {}), [id]: floating } } : {}),
    }));
    if (res.trades !== cur.trades) reflag(res.trades);
    setViews(v => ({ ...(v && typeof v === "object" ? v : {}), [own ? "personal" : "prop"]: id }));
    setWorld(own ? "personal" : "prop");
    return { ...res, payouts: Object.keys(pm.add).length, payoutsMatched: pm.matched, account: id };
  };
  // Trades pasted from the firm's dashboard (lib/paste.js), already built for their account
  const importPaste = ({ account: id, built }) => {
    const cur = latest.current.data;
    const res = mergeMt5(cur.trades, built, { account: id, ignored: cur.ignored });
    if (res.trades !== cur.trades) reflag(res.trades);
    // Trades pasted from before the account's start: it started with its first trade, not the day it was added (its
    // cockpit counts trades from its start). Also for an older page pasted after a newer one (prop.js startToInclude).
    const acct = accountById(cur.settings, id), first = built.map(t => (t.srvOpen || "").slice(0, 10) || t.date).filter(isDay).sort()[0];
    const start = acct?.start ? startToInclude(acct, cur.trades, first) : null;
    if (start) setSettings(prev => ({ ...prev, accounts: { ...(prev.accounts || {}), [id]: { ...(prev.accounts?.[id] || {}), start } } }));
    setViews(v => ({ ...(v && typeof v === "object" ? v : {}), prop: id }));
    return res;
  };
  // A challenge phase passed: archive it and open the next phase's account in the same run
  const passAccount = (a, next) => {
    const order = 10 + accountsOf(settings).filter(x => x.order < 90).length;
    const nid = newAccountId();
    setSettings(prev => ({ ...prev, accounts: { ...(prev.accounts || {}),
      [a.id]: { ...(prev.accounts?.[a.id] || {}), status: "passed", archived: true },
      // the next phase keeps your risk per trade; a funded account starts at 1% (change either in Accounts & capital)
      // it keeps when the challenge was bought and its payout plan, which some firms' rules depend on
      ...(next ? { [nid]: { name: next.name, kind: "prop", cur: "$", firm: a.firm, program: a.program, phase: next.phase, size: a.size, split: a.split, run: a.run, start: today(), status: "active", order,
        bought: a.bought || a.start || today(), ...(a.payoutPlan ? { payoutPlan: a.payoutPlan } : {}),
        risk: next.phase === "funded" ? 1 : riskOn(settings, a).per } } : {}),
    } }));
    if (next) setAccount(nid);
    notify(next ? `${a.name} passed · ${next.name} added` : `${a.name} marked passed`);
  };
  // What's open on a prop account now, typed in its cockpit (MT5's Profit); null clears it
  const setFloating = (id, v) => setSettings(prev => ({ ...prev, floating: { ...(prev.floating || {}), [id]: v == null ? null : { v, at: Date.now(), src: "typed" } } }));
  // The day's loss level from the firm's dashboard (#84 3e), on that firm's day: FundingPips and BrightFunded, on a day a
  // position was open over the reset
  const setDayLevel = (id, v) => setSettings(prev => {
    const acct = accountsOf(prev).find(a => a.id === id); // its firm's clock, as the card reads it (built-in accounts have their own)
    return { ...prev, dayLevel: { ...(prev.dayLevel || {}), [id]: v == null ? null : { v, day: srvToday(acct?.tz || "ny") } } };
  });
  const failAccount = (a) => {
    setSettings(prev => ({ ...prev, accounts: { ...(prev.accounts || {}), [a.id]: { ...(prev.accounts?.[a.id] || {}), status: "failed", archived: true } } }));
    if (account === a.id) setAccount(PROP);
    notify(`${a.name} marked failed and archived — its trades stay`);
  };
  // "Payout received" (#78): the ₹ that reached your bank. On a FundedNext cycle account it never moves the balance (the
  // cycle's settlement did); elsewhere its $ is what left the account, as any payout's
  // A payout an MT5 report brought in, still waiting for its ₹ (from 3 days after to 10 before, its $ the same where it's
  // what left the account): the rupees go on it, never a second payout.
  const addPayout = (acct, { date, amount, usd, settles }) => {
    const cycle = rulesOf(acct).settle === "cycle";
    const raw = latest.current.data.settings.ledger || {};
    const twin = Object.entries(raw).filter(([, e]) => e && e.type === "payout" && e.account === acct.id && !(+e.amount > 0) && +e.usd > 0 && isDay(e.date)
      && daysBetween(e.date, date) >= -3 && daysBetween(e.date, date) <= 10 && (cycle || !(+usd > 0) || Math.abs(+e.usd - +usd) <= 1))
      .sort((a, b) => Math.abs(daysBetween(a[1].date, date)) - Math.abs(daysBetween(b[1].date, date)))[0];
    if (twin) {
      setSettings(prev => ({ ...prev, ledger: { ...(prev.ledger || {}), [twin[0]]: { ...twin[1], amount: +amount } } }));
      notify(`${fmt(+amount)} added to the $${(+twin[1].usd).toLocaleString("en-US")} payout from the MT5 report`);
      return;
    }
    setSettings(prev => ({ ...prev, ledger: { ...(prev.ledger || {}), [newLedgerId()]: { type: "payout", account: acct.id, date, amount: +amount, ...(+usd > 0 ? { usd: +usd } : {}), ...(cycle ? { received: true } : {}), ...(cycle && settles ? { settles } : {}) } } }));
    notify(`Payout of ${fmt(+amount)} saved`);
  };
  const propActions = { pass: passAccount, fail: failAccount, open: openAccounts, view: setAccount, floating: setFloating, dayLevel: setDayLevel, payout: addPayout };
  return { importStatement, sortLedger, setTradingCapital, capSug, setCapFromSheet, importMt5, importPaste, propActions };
}
