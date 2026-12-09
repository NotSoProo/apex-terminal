import { useState, useMemo } from "react";
import { worldAccounts, worldOfTrade } from "../lib/accounts.js";
import { ledgerOf } from "../lib/capital.js";
import { today, shiftMonth, istWeekday } from "../lib/dates.js";
import { kiteConflicts } from "../lib/kite.js";
import { monthToClose } from "../lib/monthClose.js";
import { kiteMissed, needsYouItems } from "../lib/needs.js";
import { biasReminder } from "../lib/bias.js";
import { capitalDue } from "../lib/kiteBook.js";
import { exposureOpts, fundedTogether, ideasOver } from "../lib/thesis.js";
import { reviewOn, reviewSinceOf, toReview } from "../lib/review.js";
import { fmt } from "../lib/money.js";
import { isPlan } from "../lib/plans.js";
import { platformOf } from "../lib/trades.js";
import { kiteBookStatusOf } from "../lib/figures.js";

// What needs you: the bell, Needs you, the review bar, Kite's book items (from App.jsx, #84 3a)
export function useNeeds({ settings, setSettings, tview, world, propOnly, capital, kiteLive, propStates, reviews, trades, fills, ignored, hideMode, kiteNeedsLogin, kiteSnooze, setTrades, notify }) {
  // ── What needs you (lib/needs.js): the dashboard card, the 🔔 and the daily review all read this ──
  const reviewing = reviewOn(settings), reviewSince = reviewSinceOf(settings);
  // The bias for the week or the month not set on every market (#75): a slim bar on the Dashboard, a dot on Review.
  const biasDue = biasReminder(settings, today(), istWeekday());
  // Ideas past your limits right now (#54): risk if every stop hits, leverage, trades today on one idea (on prop, the
  // funded accounts together, as the Dashboard's card), and each prop account's daily limit if every stop hits
  const ideasDay = today(); // a new day: capital at the new day's open
  const ideas = useMemo(() => {
    const list = tview.filter(t => !isPlan(t) && worldOfTrade(t) === world);
    if (world !== "prop") return ideasOver({ trades: list, settings, opts: exposureOpts(settings, capital, kiteLive) });
    const funded = fundedTogether(worldAccounts(settings, "prop"));
    return ideasOver({ trades: list, ideaTrades: list.filter(t => funded.ids.has(platformOf(t))), settings, opts: exposureOpts(settings, capital, null, { propTotal: funded.size }), propStates });
  }, [tview, world, settings, capital, kiteLive, propStates, ideasDay]); // eslint-disable-line react-hooks/exhaustive-deps
  // Trades the Kite sync missed (needs.js kiteMissed): asked for as a tradebook upload, on the Dashboard, the bell and Import
  const missedDay = today(); // a new day: yesterday's snapshot no longer speaks for today
  const missed = useMemo(() => propOnly ? null : kiteMissed({ trades, fills, kiteLive }), [trades, fills, kiteLive, propOnly, missedDay]); // eslint-disable-line react-hooks/exhaustive-deps
  // Typed exits Kite's later record disagrees with (one question each), and the month waiting to be closed
  const kiteQuestions = useMemo(() => propOnly ? [] : kiteConflicts(fills, ignored, settings), [fills, ignored, settings, propOnly]);
  const monthDue = useMemo(() => propOnly ? null : monthToClose({ fills, ignored, settings, trades }), [fills, ignored, settings, trades, propOnly, missedDay]); // eslint-disable-line react-hooks/exhaustive-deps
  const needs = useMemo(() => needsYouItems({ trades: tview.filter(t => !isPlan(t) && worldOfTrade(t) === world), kiteLive: world === "prop" ? null : kiteLive, reviews: world === "prop" ? null : reviews,
    propStates: world === "prop" ? propStates : [], ledger: world === "prop" ? ledgerOf(settings) : [], reviewSince: reviewing ? reviewSince : null, ideas, missed: world === "prop" ? null : missed, questions: world === "prop" ? [] : kiteQuestions, monthDue: world === "prop" ? null : monthDue }), [tview, world, kiteLive, reviews, propStates, settings, reviewing, reviewSince, ideas, missed, kiteQuestions, monthDue]);
  // Today (#84 4d) shows every book, so the prop accounts' act-now items too, whichever world the bell is in: a limit
  // broken or one loss away, the day's loss level to add, a payout's ₹ to add
  const propNow = useMemo(() => world === "prop" || propOnly ? [] : needsYouItems({ trades: tview.filter(t => !isPlan(t) && worldOfTrade(t) === "prop"), kiteLive: null, reviews: null,
    propStates, ledger: ledgerOf(settings) }).filter(x => x.kind === "view" || x.kind === "ledger").map(x => ({ ...x, prop: true })), [tview, world, propOnly, propStates, settings]);
  // ── Kite's own book (#77): the month's trading capital to set, a capital Kite can't cover, statement lines to sort ──
  const { on: kiteBookOn, ledger: kiteLedger, overBy, unsorted: unsortedN } = kiteBookStatusOf({ world, propOnly, settings, kiteLive, tview, fills, capital });
  const monthLong = (ym) => new Date(`${ym}-15T00:00:00Z`).toLocaleString("en-IN", { month: "long", timeZone: "UTC" });
  const bookItems = !kiteBookOn ? [] : [
    // Monthly once it's a habit: the first set is at a month close (or Recalculate), then the bell asks each 1st
    ...(capitalDue(kiteLedger) && kiteLedger.some(e => e.type === "capital-set") ? [{ kind: "capital-set", text: `Set ${monthLong(today().slice(0, 7))}'s trading capital`, action: "Set", level: "amber" }] : []),
    ...(overBy > 0 ? [{ kind: "capital-over", text: `Your trading capital is ${hideMode === "hidden" ? "more" : `${fmt(overBy)} more`} than Kite holds. Recalculate?`, action: "Recalculate", level: "red" }] : []),
    ...(unsortedN ? [{ kind: "not-sorted", text: `${unsortedN} line${unsortedN !== 1 ? "s" : ""} from Kite's funds statement to sort`, action: "Sort" }] : []),
  ];
  // The sheet: { date it's set from, month whose close it reads (the bell's: last month), title }
  const [capSheet, setCapSheet] = useState(null);
  const openCapital = (mode) => {
    const t = today();
    setCapSheet(mode === "month" ? { date: `${t.slice(0, 7)}-01`, month: shiftMonth(t.slice(0, 7), -1), title: `Trading capital for ${monthLong(t.slice(0, 7))}` }
      : { date: t, month: null, title: "Recalculate trading capital" });
  };
  const otherWorld = world === "prop" ? "personal" : "prop";
  const otherReview = useMemo(() => reviewing ? toReview(tview.filter(t => !isPlan(t) && worldOfTrade(t) === otherWorld), reviewSince).length : 0, [tview, otherWorld, reviewing, reviewSince, settings.bias, settings.dailyBiasFrom, settings.biasMarketsFrom]); // eslint-disable-line react-hooks/exhaustive-deps
  const reviewItem = needs.find(x => x.kind === "review") || null;
  const kiteToday = kiteNeedsLogin && kiteSnooze !== today() && [1, 2, 3, 4, 5].includes(istWeekday());
  // The review bar is the daily review's one place on screen: while it shows, the bell and Needs you leave it out, so
  // the same nudge isn't said four times (DB1)
  const barShown = reviewing && (!!reviewItem || otherReview > 0);
  const offBar = (list) => barShown ? list.filter(x => x.kind !== "review") : list;
  const bellItems = offBar([
    ...(kiteToday && world === "personal" ? [{ kind: "kite", text: "Log in to Zerodha to sync today", action: "Log in", level: "amber" }] : []),
    ...bookItems,
    ...needs,
    ...(otherReview ? [{ kind: "review", world: otherWorld, since: reviewSince, text: `${otherReview} ${otherWorld} trade${otherReview !== 1 ? "s" : ""} to review`, action: "Open" }] : []),
  ]);
  // Skipped trades leave the daily review for good, but stay counted as skipped in the weekly review
  const skipReview = (w) => {
    const ids = new Set(toReview(tview.filter(t => !isPlan(t) && worldOfTrade(t) === w), reviewSince).map(t => t.id));
    if (!ids.size) return;
    setTrades(prev => prev.map(t => ids.has(t.id) ? { ...t, reviewSkipped: true } : t));
    notify(`${ids.size} trade${ids.size !== 1 ? "s" : ""} skipped`, { label: "Undo", fn: () => setTrades(prev => prev.map(t => ids.has(t.id) ? { ...t, reviewSkipped: undefined } : t)) });
  };
  const turnOffReview = () => {
    setSettings(prev => ({ ...prev, reviewReminder: false }));
    notify("Daily review off", { label: "Undo", fn: () => setSettings(prev => ({ ...prev, reviewReminder: true })) });
  };
  return { reviewing, reviewSince, biasDue, ideas, missed, kiteQuestions, monthDue, needs, propNow, kiteBookOn, capSheet, setCapSheet, openCapital, otherWorld, otherReview, reviewItem, kiteToday, barShown, offBar, bellItems, skipReview, turnOffReview };
}
