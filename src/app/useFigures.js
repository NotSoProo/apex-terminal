import { useState, useEffect, useMemo } from "react";
import { accountById, accountsOf, isOwnUsd, PERSONAL, viewOf } from "../lib/accounts.js";
import { capitalModel, ledgerOf, pledgedOn, rUnits } from "../lib/capital.js";
import { riskOn } from "../lib/risk.js";
import { DISPLAY_MODES } from "../lib/constants.js";
import { today, monthStart } from "../lib/dates.js";
import { pledgedMarginOf } from "../lib/investments.js";
import { combineGroups } from "../lib/groups.js";
import { stopLocked } from "../lib/thesis.js";
import { firmDaysKey } from "../lib/prop.js";
import { isPlan } from "../lib/plans.js";
import { isUsd, netOf, yourRiskNowOf, closedDate, isClosed, isOpen, activeFlagsOf, platformOf, cleanStreakOf, resultRunOf, setRUnit } from "../lib/trades.js";
import { usePersisted } from "../ui/hooks.js";
import { safeAccountState } from "./boot.js";

// What every screen shows: the view, capital and R, the shell's figures, risk, prop states (from App.jsx, #84 3a)
export function useFigures({ settings, trades, hidden, account, world, kiteLive, hideMode, setHideMode }) {
  // Your capital stays hidden until you tap it on the strip; the choice is remembered on this device (#77)
  const [capShown, setCapShown] = usePersisted("nsf_cap_shown", false);
  // ── Views and capital ──
  // A view is a world's overview (Personal: every ₹ account; All prop) or one account (lib/accounts.js). Amounts in a
  // view are all in its currency; prop P&L is never converted into your rupees.
  const view = useMemo(() => viewOf(settings, account, world), [settings, account, world]);
  // Orders combined into one trade are one trade on every screen (lib/groups.js); edits still go to the orders
  const shownTrades = useMemo(() => hidden.size ? trades.filter(t => !hidden.has(platformOf(t))) : trades, [trades, hidden]);
  const tview = useMemo(() => combineGroups(shownTrades), [shownTrades]);
  const capital = useMemo(() => capitalModel(tview, settings), [tview, settings]);
  // R, your unit: 1% of the capital behind each trade (before anything below shows a trade's R)
  const rUnit = useMemo(() => rUnits(settings, capital), [settings, capital]);
  setRUnit(rUnit);
  // Where every live prop account stands against its rules (prop.js). The firm's day is part of the key, so the
  // numbers roll over at the firm's midnight even when nothing else changes.
  // Every firm clock's day (BrightFunded's rolls an hour after the rest): checked each minute, so an open screen moves
  // to the new day for each account when its own firm's day starts, without waiting for a trade or a setting to change
  const [firmDay, setFirmDay] = useState(() => firmDaysKey());
  useEffect(() => { const t = setInterval(() => { const d = firmDaysKey(); setFirmDay(p => p === d ? p : d); }, 60e3); return () => clearInterval(t); }, []);
  const propStates = useMemo(() => {
    const ledger = ledgerOf(settings);
    return accountsOf(settings).filter(a => a.kind === "prop" && !a.archived).map(a => ({ acct: a, st: safeAccountState(a, tview, ledger, settings) }));
  }, [tview, settings, firmDay]); // eslint-disable-line react-hooks/exhaustive-deps
  const viewTrades = useMemo(() => tview.filter(t => !isPlan(t) && view.has(t)), [tview, view]);
  // ₹ / R display: R is 1% of the view's capital (personal capital now, or the prop accounts' size).
  // Built from plain numbers, so an edit that changes none of them (a note, a grade) keeps the same object and the
  // journal redraws only the row that changed.
  const personalTrades = useMemo(() => tview.filter(t => !isPlan(t) && !isUsd(t)), [tview]);
  // One ₹ account (Kite, Offline) once each has its own capital; else, and for Personal, every ₹ account together.
  // Exness ($, your own) always has its own, apart from your ₹ capital.
  const ownUsdView = world === "personal" && view.id !== PERSONAL && view.accounts.length === 1 && isOwnUsd(view.accounts[0]);
  const viewCapital = useMemo(() => (view.cur === "₹" || ownUsdView) && view.id !== PERSONAL && view.accounts.length === 1 ? capital.of(view.id) : capital, [capital, view, ownUsdView]);
  // R in the Personal and Kite views is 1% of capital plus today's pledged margin, the base Kite's risk is sized on
  const pledgedToday = pledgedOn(settings, today());
  // 1R today is 1% of the capital at the open, as each trade's own R is (lib/capital.js tradeCapital), never "now" (ST3)
  const viewCap = ownUsdView ? viewCapital.on(today()) : view.cur === "₹" ? viewCapital.on(today()) + (view.id === PERSONAL || view.id === "Kite" ? pledgedToday : 0)
    : view.accounts.filter(a => a.kind === "prop" && (!a.archived || view.accounts.length === 1)).reduce((s, a) => s + (a.size || 0), 0);
  // capHidden: your capital is behind the eye, so nothing shows a % of it beside rupees (that gives it back, ST4).
  // A prop account's size isn't your capital: prop views aren't affected.
  const capHidden = !capShown;
  const disp = useMemo(() => ({ mode: hideMode, cur: view.cur, cap: viewCap, capHidden: view.world !== "prop" && capHidden }), [hideMode, view.cur, viewCap, view.world, capHidden]);
  // The header and sidebar always speak about your own money
  const capOpen = capital.on(today());
  const pdisp = useMemo(() => ({ mode: hideMode, cur: "₹", cap: capOpen + pledgedToday, capHidden }), [hideMode, capOpen, pledgedToday, capHidden]);
  // Prop trades in the journal's lists: R of each one's account size (set per account in the journal)
  const udisp = useMemo(() => ({ mode: hideMode, cur: "$", cap: 0 }), [hideMode]);
  // One trade's amounts outside the journal (review mode, the Review page), in R as the journal shows them: a ₹ trade
  // against the view's capital when you're on a ₹ view, else yours; a $ trade against its own account
  // A $ account's 1R: 1% of its own capital (yours on Exness), or of its size (a prop account), never all of them added up
  const usdCapOf = (a) => isOwnUsd(a) ? capital.of(a.id).now() : a?.size || 0;
  const tradeDisp = (t) => {
    if (!isUsd(t)) return view.cur === "₹" ? disp : pdisp;
    return { ...udisp, cap: usdCapOf(accountById(settings, platformOf(t))) };
  };
  const cycleDisplay = () => setHideMode(m => DISPLAY_MODES[(DISPLAY_MODES.findIndex(([k]) => k === m) + 1) % DISPLAY_MODES.length][0]);

  // ── Shell metrics (your own money: every ₹ account) ──
  const shell = useMemo(() => {
    const closed = personalTrades.filter(isClosed);
    const t = today();
    const todayNet = closed.filter(x => x.exitDate === t).reduce((a, x) => a + netOf(x), 0);
    const todayCount = closed.filter(x => x.exitDate === t).length;
    // Room left today: your daily loss limit less today's losses (PH1), a % of the same base as R (capital at the open
    // plus pledged margin), so a 3% limit is 3R before the day's first loss
    const dayLimit = settings.dailyDDLimit || 3, dayBase = capital.on(t) + pledgedToday;
    const roomToday = dayBase > 0 ? dayBase * dayLimit / 100 + Math.min(0, todayNet) : null;
    const allTimePersonal = closed.reduce((a, x) => a + netOf(x), 0);
    const m0 = monthStart();
    const monthNet = closed.filter(x => closedDate(x) >= m0).reduce((a, x) => a + netOf(x), 0);
    const cap = capital.on(m0);
    const monthPct = cap > 0 ? monthNet / cap * 100 : 0;
    const mLimit = settings.monthlyDDLimit || 10;
    // Drawdown mode scales each account's risk: half after 40% of the monthly limit is gone, a quarter after 70%
    const ddScale = monthPct <= -(mLimit * 0.7) ? 0.25 : monthPct <= -(mLimit * 0.4) ? 0.5 : 1;
    const all = viewTrades.filter(isClosed); // discipline, for what you're looking at: its world, firm or account
    const clean = all.filter(x => activeFlagsOf(x).length === 0).length;
    const streak = cleanStreakOf(all); // the same count as the dashboard's Discipline (DB3)
    return {
      todayNet, todayCount, roomToday, dayLimit, allTimePersonal, ddScale, streak, capitalNow: capital.now(),
      adherence: all.length ? clean / all.length * 100 : null,
      resultRun: resultRunOf(all),
      openCount: shownTrades.filter(isOpen).length,
    };
  }, [shownTrades, personalTrades, viewTrades, settings, capital, pledgedToday]);
  // Exness ($, your own) on its own: today in its own money
  // At risk now (the phone's strip): what every open trade in view would lose at its stop, your share, a stop at
  // breakeven or better counted out; open ones without a stop said beside it, not guessed
  const atRisk = useMemo(() => {
    let amount = 0, noStop = 0, n = 0;
    for (const t of viewTrades) {
      if (!isOpen(t) || stopLocked(t)) continue;
      n++;
      const r = yourRiskNowOf(t); // at the stop where it stands now (trailed or not)
      if (r == null) noStop++; else amount += r;
    }
    return { amount, noStop, n };
  }, [viewTrades]);
  const ownToday = useMemo(() => { const td = viewTrades.filter(x => isClosed(x) && x.exitDate === today()); return { net: td.reduce((a, x) => a + netOf(x), 0), count: td.length }; }, [viewTrades]);
  // Personal: what one trade may risk today, per account — its own risk % (Accounts & capital, lib/risk.js) of its
  // capital at the start of the day, the base the journal judges each trade on (Kite: plus the margin your pledged
  // holdings give), halved or quartered in drawdown mode; an add risks its add % on top. On Personal the sidebar shows
  // Kite, with any account whose risk differs listed under it.
  const risk = useMemo(() => {
    const scale = shell.ddScale, pledgedNow = pledgedMarginOf(kiteLive);
    const lines = accountsOf(settings).filter(a => a.kind === "broker" && a.cur === "₹" && !a.archived).map(a => {
      const { per, add } = riskOn(settings, a);
      const pledged = a.id === "Kite" ? pledgedNow : 0, cap = capital.of(a.id).on(today()) + pledged;
      return { id: a.id, name: a.name, base: per, pct: per * scale, add: add * scale, amount: cap * per * scale / 100, addAmount: cap * add * scale / 100, oneR: cap / 100 };
    });
    if (ownUsdView) {
      const a = view.accounts[0], { per, add } = riskOn(settings, a), cap = viewCapital.on(today());
      return { id: a.id, name: a.name, base: per, pct: per, add, amount: cap * per / 100, addAmount: cap * add / 100, oneR: cap / 100, cur: "$", drawdown: false, others: [], account: a.name,
        capital: viewCapital.now(), pledged: 0, allTime: viewCapital.pnl };
    }
    const single = view.id !== PERSONAL ? lines.find(l => l.id === view.id) : null;
    const main = single || lines.find(l => l.id === "Kite") || lines[0];
    const others = single ? [] : lines.filter(l => l !== main && (l.pct !== main.pct || l.add !== main.add || Math.abs(l.amount - main.amount) >= 1));
    return { ...main, drawdown: scale < 1, others, account: single ? view.label : others.length ? main.name : null, capital: viewCapital.now(),
      pledged: view.id === PERSONAL || view.id === "Kite" ? pledgedNow : 0, allTime: viewCapital !== capital ? viewCapital.pnl : null };
  }, [settings, shell.ddScale, viewCapital, capital, view.label, view.id, view.accounts, ownUsdView, kiteLive]);
  // The prop accounts together, on each firm's clock; today for what you're looking at (all prop, a firm, an account)
  const propShell = useMemo(() => {
    const live = propStates.filter(x => x.st);
    const seen = live.filter(x => view.accounts.some(a => a.id === x.acct.id));
    return { n: live.length, balance: live.reduce((s, x) => s + x.st.balance, 0), today: seen.reduce((s, x) => s + x.st.todayPnl, 0), todayCount: seen.reduce((s, x) => s + x.st.todayCount, 0) };
  }, [propStates, view]);
  const propDisp = useMemo(() => ({ mode: hideMode, cur: "$", cap: propShell.balance }), [hideMode, propShell.balance]);
  return { capShown, setCapShown, view, shownTrades, tview, capital, rUnit, propStates, viewTrades, personalTrades, ownUsdView, viewCapital, pledgedToday, viewCap, capHidden, disp, pdisp, udisp, usdCapOf, tradeDisp, cycleDisplay, shell, atRisk, ownToday, risk, propShell, propDisp };
}
