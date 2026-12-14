import { useCallback, useEffect, useMemo, useState } from "react";
import { closeBooksOf, closeMonth, closeOf, closeRowsOf, closedMonths, driftsOf, monthFiguresOf, monthPrintsOf, monthToCloseAll, recloseBook } from "../lib/closes.js";
import { investBookOf } from "../lib/investAll.js";
import { investLedgerOf } from "../lib/investBook.js";
import { isPlan } from "../lib/plans.js";
import { combineGroups } from "../lib/groups.js";
import { platformOf } from "../lib/trades.js";
import { today } from "../lib/dates.js";

const LONG = (ym) => new Date(`${ym}-15T00:00:00Z`).toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
// The tripwire waits for the data to settle (an import lands as several saves), then works every closed month out again
const SETTLE_MS = 1200;
const closeOfBook = (settings, month, book) => !!closeOf(settings, month)?.books?.[book];

/**
 * Closing a month across the books (#84 6): Review → Month's rows and Close month, Do now's month to close and the
 * tripwire's notes for the bell. Your app only: NSF² Learn keeps its payouts row and nothing else.
 */
export function useCloses({ settings, setSettings, trades, hidden, fills, ignored, kiteLive, mtfBuys, propOnly, propStates, notify, degraded = false }) {
  // Off in NSF² Learn, and while this device can't read its journal (degraded storage): figures worked out from an empty
  // journal would read as every closed month gone to nothing, and a Re-close would save that
  const on = !propOnly && !degraded;
  const books = useMemo(() => on ? closeBooksOf(settings) : [], [settings, on]);
  // The trades as every screen has them (Review's rows, the book pages): a switched-off book's left out, orders
  // combined into one trade are one trade
  const own = useMemo(() => trades.filter(t => !isPlan(t) && !(hidden?.size && hidden.has(platformOf(t)))), [trades, hidden]);
  const list = useMemo(() => combineGroups(own), [own]);

  // Each book's figures and fingerprint for a month, as they are now. withSales: Invest's year worked out too (once per
  // call), for its sales after interest: only when closing, since the tripwire never checks it (closes.js UNCHECKED)
  const nowOf = useCallback((withSales = false) => {
    let rows = null;
    const investRows = () => {
      if (rows) return rows;
      try {
        const ib = investBookOf({ settings, kiteLive, mtfBuys, fills, trades: list, ignored });
        rows = investLedgerOf({ settings, est: ib.est, activity: ib.activity, fyFrom: ib.fyFrom }).rows;
      } catch { rows = []; } // Invest's year can't be worked out (no data): the statement's own lines stand in
      return rows;
    };
    return (month, bks) => ({
      figures: monthFiguresOf({ month, trades: list, settings, investRows: withSales && bks.includes("invest") ? investRows() : null, books: bks }),
      prints: monthPrintsOf({ month, trades: list, fills, ignored, settings, books: bks }),
    });
  }, [settings, kiteLive, mtfBuys, fills, list, ignored]);
  // The tripwire's own: only what a closed month's figures read (no Kite sync's live figures, no Invest year)
  const checkOf = useCallback(() => (month, bks) => ({
    figures: monthFiguresOf({ month, trades: list, settings, investRows: null, books: bks }),
    prints: monthPrintsOf({ month, trades: list, fills, ignored, settings, books: bks }),
  }), [settings, fills, list, ignored]);

  // ── The tripwire ──
  const [found, setFound] = useState([]);
  const anyClosed = on && closedMonths(settings).length > 0;
  useEffect(() => {
    if (!anyClosed) return;
    const id = setTimeout(() => { try { setFound(driftsOf(settings, checkOf())); } catch { /* never let the check break the app */ } }, SETTLE_MS);
    return () => clearTimeout(id);
  }, [anyClosed, settings, checkOf]);
  // a month closed or re-closed since the last check: only what's still saved for it counts
  const drifts = useMemo(() => anyClosed ? found.filter(d => closeOfBook(settings, d.month, d.book)) : [], [anyClosed, found, settings]);

  // ── Each book's rows for a month (Review → Month), and the month Do now asks for ──
  const rowsOf = useCallback((month) => closeRowsOf({ month, settings, fills, ignored, trades: own, propStates, books: closeBooksOf(settings, propOnly) }), [settings, fills, ignored, own, propStates, propOnly]);
  const day = today(); // a new month: last month is a new one
  // (the rows read the orders themselves, uncombined: a combined trade carries only its first order's fills)
  const closeDue = useMemo(() => on ? monthToCloseAll({ settings, fills, ignored, trades: own, propStates, books, now: day }) : null,
    [on, settings, fills, ignored, own, propStates, books, day]);

  // ── Close month, Re-close ──
  const closeNow = (month, { asIs = false } = {}) => {
    if (!on) return;
    const st = rowsOf(month);
    const open = asIs ? st.rows.filter(r => !r.done && !r.na).map(r => r.id) : [];
    const cur = nowOf(true)(month, books);
    setSettings(prev => closeMonth(prev, month, { figures: cur.figures, prints: cur.prints, open }));
    notify(`${LONG(month)} closed${open.length ? " as it stands" : ""}: each book's figures saved`);
  };
  const recloseNow = (month, book) => {
    if (!on) return;
    const cur = nowOf(true)(month, [book]);
    setSettings(prev => recloseBook(prev, month, book, cur));
    setFound(d => d.filter(x => !(x.month === month && x.book === book)));
    notify(`${LONG(month)} re-closed: ${book === "kite" ? "Kite" : book === "invest" ? "Invest" : book === "prop" ? "Prop" : "Offline"}'s figures saved as they are now`);
  };
  return { closeBooks: books, closeRowsFor: rowsOf, closeDue, drifts, closeNow, recloseNow, closesOn: on };
}
