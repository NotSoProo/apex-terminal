import { useState, useEffect, useMemo } from "react";
import { accountById, isOwnUsd, viewOf } from "../lib/accounts.js";
import { capitalModel, dayBaseOf, pledgedOn, rUnits } from "../lib/capital.js";
import { DISPLAY_MODES } from "../lib/constants.js";
import { today } from "../lib/dates.js";
import { combineGroups } from "../lib/groups.js";
import { firmDaysKey } from "../lib/prop.js";
import { isPlan } from "../lib/plans.js";
import { isUsd, platformOf, setRUnit } from "../lib/trades.js";
import { usePersisted } from "../ui/hooks.js";
import { atRiskOf, isOwnUsdView, kiteFreshnessOf, marketLineAt, personalShellOf, propShellOf, propStatesOf, riskOf, roomOf, todayOf, viewCapOf, viewCapitalOf, weeklyCeilingOf } from "../lib/figures.js";

// What every screen shows: the view, capital and R, the shell's figures, risk, prop states (from App.jsx, #84 3a). The
// sums themselves are in lib/figures.js (3c); this keeps each one worked out only when what it reads changes.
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
  const propStates = useMemo(() => propStatesOf(settings, tview), [tview, settings, firmDay]); // eslint-disable-line react-hooks/exhaustive-deps
  const viewTrades = useMemo(() => tview.filter(t => !isPlan(t) && view.has(t)), [tview, view]);
  // ₹ / R display: R is 1% of the view's capital (personal capital now, or the prop accounts' size).
  // Built from plain numbers, so an edit that changes none of them (a note, a grade) keeps the same object and the
  // journal redraws only the row that changed.
  const personalTrades = useMemo(() => tview.filter(t => !isPlan(t) && !isUsd(t)), [tview]);
  // One ₹ account (Kite, Offline) once each has its own capital; else, and for Personal, every ₹ account together.
  // Exness ($, your own) always has its own, apart from your ₹ capital.
  const ownUsdView = isOwnUsdView(view, world);
  const viewCapital = useMemo(() => viewCapitalOf(capital, view, ownUsdView), [capital, view, ownUsdView]);
  // R in the Personal and Kite views is 1% of capital plus today's pledged margin, the base Kite's risk is sized on
  const pledgedToday = pledgedOn(settings, today());
  // 1R today is 1% of the capital at the open, as each trade's own R is (lib/capital.js tradeCapital), never "now" (ST3)
  const viewCap = viewCapOf({ view, viewCapital, ownUsdView, pledgedToday });
  // capHidden: your capital is behind the eye, so nothing shows a % of it beside rupees (that gives it back, ST4).
  // A prop account's size isn't your capital: prop views aren't affected.
  const capHidden = !capShown;
  const disp = useMemo(() => ({ mode: hideMode, cur: view.cur, cap: viewCap, capHidden: view.world !== "prop" && capHidden }), [hideMode, view.cur, viewCap, view.world, capHidden]);
  // The header and sidebar always speak about your own money
  const capOpen = dayBaseOf(capital, today());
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
  const shell = useMemo(() => personalShellOf({ personalTrades, viewTrades, shownTrades, settings, capital, pledgedToday }), [shownTrades, personalTrades, viewTrades, settings, capital, pledgedToday]);
  // Exness ($, your own) on its own: today in its own money
  // At risk now (the phone's strip): what every open trade in view would lose at its stop, your share, a stop at
  // breakeven or better counted out; open ones without a stop said beside it, not guessed
  const atRisk = useMemo(() => atRiskOf(viewTrades), [viewTrades]);
  const ownToday = useMemo(() => todayOf(viewTrades), [viewTrades]);
  // Personal: what one trade may risk today, per account — its own risk % (Accounts & capital, lib/risk.js) of its
  // capital at the start of the day, the base the journal judges each trade on (Kite: plus the margin your pledged
  // holdings give), halved or quartered in drawdown mode; an add risks its add % on top. On Personal the sidebar shows
  // Kite, with any account whose risk differs listed under it.
  const risk = useMemo(() => riskOf({ settings, ddScale: shell.ddScale, viewCapital, capital, view, ownUsdView, kiteLive, pledgedToday }), [settings, shell.ddScale, viewCapital, capital, view, ownUsdView, kiteLive, pledgedToday]);
  // Room (#84 3d): the smaller of today's room and the week's, open trading positions counted; how fresh Kite's figures
  // are, checked each minute so a failed sync shows as stale during market hours
  const weekly = useMemo(() => weeklyCeilingOf({ trades: tview, settings, capital, kiteLive }), [tview, settings, capital, kiteLive]);
  const personalAtRisk = useMemo(() => atRiskOf(personalTrades), [personalTrades]);
  const room = useMemo(() => roomOf({ shell, weekly, kiteLive, atRisk: personalAtRisk, riskAmount: risk.amount }), [shell, weekly, kiteLive, personalAtRisk, risk.amount]);
  const [nowMin, setNowMin] = useState(() => Math.floor(Date.now() / 60e3));
  useEffect(() => { const t = setInterval(() => setNowMin(Math.floor(Date.now() / 60e3)), 60e3); return () => clearInterval(t); }, []);
  const kiteFresh = useMemo(() => kiteFreshnessOf(kiteLive, nowMin * 60e3), [kiteLive, nowMin]);
  const marketLine = useMemo(() => marketLineAt(nowMin * 60e3), [nowMin]); // Today's header (#84 4d)
  // The prop accounts together, on each firm's clock; today for what you're looking at (all prop, a firm, an account)
  const propShell = useMemo(() => propShellOf(propStates, view), [propStates, view]);
  const propDisp = useMemo(() => ({ mode: hideMode, cur: "$", cap: propShell.balance }), [hideMode, propShell.balance]);
  return { capShown, setCapShown, view, shownTrades, tview, capital, rUnit, propStates, viewTrades, personalTrades, ownUsdView, viewCapital, pledgedToday, viewCap, capHidden, disp, pdisp, udisp, usdCapOf, tradeDisp, cycleDisplay, shell, atRisk, personalAtRisk, ownToday, risk, weekly, room, kiteFresh, marketLine, propShell, propDisp };
}
