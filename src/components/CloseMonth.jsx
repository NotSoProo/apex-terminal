import { useMemo, useState } from "react";
import { accountsOf } from "../lib/accounts.js";
import { BOOK_NAME, FIGURES, closeOf } from "../lib/closes.js";
import { fmtDay, istYmd, shiftMonth, today } from "../lib/dates.js";
import { investLedgerOf } from "../lib/investBook.js";
import { monthBounds } from "../lib/monthClose.js";
import { amt } from "../lib/money.js";
import { useInvestBook } from "../pages/investShared.js";
import { kiteBookActionsOf } from "../app/kiteBookActions.js";
import { Statement, TradebookClose } from "./MonthClose.jsx";
import { Btn, Icon, Input } from "../ui/kit.jsx";
import { C, cx } from "../ui/theme.js";

// ── Review → Month: close each book, then Close month (#84 6) ──
// One row per thing a book's close needs, done or not, each opening below itself: Kite's tradebook check and its funds
// statement, Invest's MTF interest estimated against the statement's actual, Prop's payouts and the ₹ that reached the
// bank, Offline's confirm. Then Close month saves each book's figures (closes.js), and a closed month shows them, with
// anything that has moved since and Re-close beside it. Nothing is locked: a late import still lands, and says so.
const LONG = (ym, year = false) => new Date(`${ym}-15T00:00:00Z`).toLocaleString("en-GB", { month: "long", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
const ROW_TITLE = {
  "kite-tradebook": "Kite: tradebook", "kite-statement": "Kite: funds statement", "invest-interest": "Invest: actual MTF interest",
  "prop-payouts": "Prop: payouts received in ₹", offline: "Offline: confirmed",
};
// the day a close was made, in India (it's saved as a moment)
const dayLong = (iso) => { const ms = Date.parse(iso); return Number.isFinite(ms) ? fmtDay(istYmd(ms), { day: "numeric", month: "short", year: "numeric" }) : "—"; };

export function CloseMonth({ a, month }) {
  const { settings, setSettings, fills, ignored, trades, propOnly, closeRowsFor, notify, importTradebook, setKiteIgnored, markMonth, drifts = [], closeNow, recloseNow, closesOn, hideMode, pdisp, capital } = a;
  const [open, setOpen] = useState(null); // the row opened below itself
  const [asking, setAsking] = useState(false); // Close as it stands: asked first
  const thisMonth = today().slice(0, 7), ended = month < thisMonth, older = month < shiftMonth(thisMonth, -1);
  const st = closeRowsFor(month);
  const closed = closesOn ? closeOf(settings, month) : null;
  const [from, to] = monthBounds(month);
  const hidden = hideMode === "hidden";

  // Each book's money as its own page shows it: Kite and Offline in ₹ or R (on the book's capital for the month), Invest
  // in ₹ or R, Prop's $ and its ₹ payouts and fees as they are; nothing with Hide
  const money = (book, unit, v, signed = false) => {
    if (hidden) return "•••";
    if (book === "kite" || book === "offline") {
      const d = { ...pdisp, cap: capital.of(book === "kite" ? "Kite" : "Offline").periodBase(from, to), ...(pdisp.capHidden && pdisp.mode === "numbers" ? { mode: "R" } : {}) };
      return amt(v, d, { signed });
    }
    if (book === "invest") return amt(v, { ...pdisp, cur: "₹" }, { cur: "₹", signed });
    return amt(v, { mode: "numbers", cur: unit }, { cur: unit, signed });
  };
  // trades and net always; the rest only when there's something (a month with no deposits doesn't say "deposits ₹0"), and
  // never money in and out as R (capital moving isn't a result)
  const inR = (book) => (book === "kite" || book === "offline") && (pdisp.mode === "R" || (pdisp.capHidden && pdisp.mode === "numbers"));
  const figLine = (book, f) => FIGURES[book].filter(([k]) => f?.[k] != null && (k === "trades" || k === "net" || Math.abs(f[k]) >= 0.005) && !((k === "deposits" || k === "withdrawals") && inR(book)))
    .map(([k, label, unit]) => unit === "n" ? `${f[k]} trade${f[k] !== 1 ? "s" : ""}` : `${label} ${money(book, unit, f[k], k === "net" || k === "sold")}`).join(" · ");

  const sub = (r) => {
    if (r.id === "kite-tradebook") return r.na ? "No Kite trades this month" : r.done ? "Checked against the month's tradebook" : ended ? "Upload the month's tradebook to check it" : "Once the month ends";
    if (r.id === "kite-statement") return r.na ? "Nothing in Kite this month" : r.done ? "The month's charges and money in and out, from the statement" : ended ? "Upload the funds statement through the month's end" : "Once the month ends";
    if (r.id === "invest-interest") return r.na ? "No MTF this month" : r.done ? "From the funds statement" : "Estimated until the funds statement is in";
    if (r.id === "prop-payouts") { const n = (r.unpaid?.length || 0) + (r.waiting?.length || 0); return n ? `${n} payout${n !== 1 ? "s" : ""} without the ₹ that reached the bank` : r.payouts?.length ? "Every payout this month has its ₹" : "No payouts this month"; }
    return r.na ? "No Offline trades this month" : r.done ? "You confirmed its trades" : ended ? "Check its trades are all in, then confirm" : "Once the month ends";
  };
  const action = (r) => r.id === "kite-tradebook" || r.id === "kite-statement" ? "Upload" : r.id === "invest-interest" ? "Check" : r.id === "prop-payouts" ? "Enter ₹" : "Confirm";
  // Opens below itself once there's something to do there: a past month (payouts any time)
  const can = (r) => !r.na && (ended || r.id === "prop-payouts");

  const panel = (r) => {
    if (r.id === "kite-tradebook") return <TradebookClose month={month} trades={trades} fills={fills} ignored={ignored} settings={settings} onImportBook={importTradebook} onKiteIgnored={setKiteIgnored} onMonthChecked={markMonth} notify={notify} />;
    if (r.id === "kite-statement") return <Statement month={month} settings={settings} trades={trades} fills={fills} book={kiteBookActionsOf(a)} notify={notify} />;
    if (r.id === "invest-interest") return <InterestPanel a={a} month={month} done={r.done} onStatement={() => setOpen("kite-statement")} />;
    if (r.id === "prop-payouts") return <PayoutsPanel a={a} row={r} />;
    return (
      <div className="stack mc-body" style={{ gap: 8 }} data-offline-panel>
        <span>{r.done ? `You confirmed Offline's ${LONG(month)} trades.` : `Every Offline trade of ${LONG(month)} is in, with its exit? Confirm it.`}</span>
        <div className="row" style={{ gap: 8 }}>
          {!r.done
            ? <Btn size="sm" variant="accent" onClick={() => setSettings(s => ({ ...s, offlineMonths: { ...(s.offlineMonths || {}), [month]: Date.now() } }))} data-offline-confirm>Confirm</Btn>
            : <Btn size="sm" variant="quiet" onClick={() => setSettings(s => { const m = { ...(s.offlineMonths || {}) }; delete m[month]; return { ...s, offlineMonths: m }; })}>Undo</Btn>}
        </div>
      </div>
    );
  };

  const notDone = st.rows.filter(r => !r.done && !r.na);
  if (!st.rows.length) return null; // NSF² Learn with no prop account yet: nothing to close
  return (
    <>
      <div className="bk-sh"><h2>{propOnly ? "Close the month" : "Close each book"}</h2>{!propOnly && <small className="tnum" data-close-count>{st.done} of {st.total}</small>}</div>
      <div className="bk-card bk-money" data-month-close={month}>
        {st.rows.map(r => {
          const tappable = can(r), isOpen = open === r.id && tappable;
          const body = <>
            <span className={cx("bk-ic", r.na ? null : r.done ? "up" : "gold")} aria-hidden="true"><Icon name={r.na ? "minus" : r.done ? "check" : "clock"} size={15} />{/* not needed: a neutral dash, not an ✕ */}</span>
            <span className="f1"><span className="rt">{propOnly && r.id === "prop-payouts" ? "Payouts received in ₹" : ROW_TITLE[r.id]}</span><span className="rs">{sub(r)}</span></span>
            {tappable && <span className="x mc-act">{!r.done && <span className="mc-do">{action(r)}</span>}<span className="mc-chev" aria-hidden="true"><Icon name="chevD" size={16} /></span></span>}
          </>;
          return (
            <div key={r.id} className={cx("mc-row", isOpen && "open")} data-close={r.id} data-done={r.na ? "na" : r.done ? "yes" : "no"}>
              {tappable
                ? <button type="button" className="bk-row" aria-expanded={isOpen} aria-controls={`close-${month}-${r.id}`} onClick={() => setOpen(isOpen ? null : r.id)}>{body}</button>
                : <div className="bk-row">{body}</div>}
              {isOpen && <div className="mc-panel" id={`close-${month}-${r.id}`} data-close-panel={r.id}>{panel(r)}</div>}
            </div>
          );
        })}
      </div>

      {closesOn && (closed ? (
        <div className="bk-card mc-closed" id="month-closed" data-month-closed={month} data-closed-by={closed.by}>
          <div className="bk-row">
            <span className="bk-ic up" aria-hidden="true"><Icon name="check" size={15} /></span>
            <span className="f1"><span className="rt">Closed {dayLong(closed.at)}{closed.by === "as-is" ? " as it stands" : ""}</span>
              <span className="rs">{closed.by === "as-is" ? `Not done then: ${(closed.open || []).map(id => ROW_TITLE[id] || id).join(", ")}` : "Each book's figures saved. Anything that moves them later shows in the bell."}</span></span>
            {closed.by === "as-is" && st.ready && <span className="x"><Btn size="sm" variant="ghost" onClick={() => closeNow(month)} data-close-again>Close again</Btn></span>}
          </div>
          {Object.keys(FIGURES).filter(b => closed.books?.[b]?.f).map(b => {
            const d = drifts.find(x => x.month === month && x.book === b);
            return (
              <div key={b} className="bk-row mc-book" data-closed-book={b} data-moved={d ? d.cause : undefined}>
                <span className="f1"><span className="rt">{BOOK_NAME[b]}</span>
                  <span className="rs mc-figs tnum">{figLine(b, closed.books[b].f)}</span>
                  {d && <span className="mc-moved" style={{ color: d.cause === "app" ? C.red : C.amber }} data-drift={b}>
                    {d.moves.map(m => {
                      // money in and out is never shown as R (capital moving isn't a result): named, without the amount
                      const bare = m.unit !== "n" && (hidden || ((m.key === "deposits" || m.key === "withdrawals") && inR(b)));
                      return `${m.label} moved${bare ? "" : ` ${m.unit === "n" ? `${m.diff > 0 ? "+" : "−"}${Math.abs(m.diff)}` : money(b, m.unit, m.diff, true)} (now ${m.unit === "n" ? m.now : money(b, m.unit, m.now)})`}`;
                    }).join(" · ")}
                    {" · "}{d.cause === "app" ? "its data unchanged: an app update?" : "after a change to its data"}</span>}
                </span>
                {d && <span className="x"><Btn size="sm" variant="ghost" onClick={() => recloseNow(month, b)} aria-label={`Re-close ${BOOK_NAME[b]} for ${LONG(month, true)}`} data-reclose={b}>Re-close</Btn></span>}
              </div>
            );
          })}
        </div>
      ) : !ended ? (
        <p className="nsf-hint" style={{ margin: "0 4px" }} data-close-later>Close month opens once {LONG(month)} ends: it saves each book's figures, and the bell tells you if anything moves them later.</p>
      ) : (
        <div className="stack" style={{ gap: 10 }} data-close-month={st.ready ? "ready" : "waiting"}>
          <div className="row mc-go" style={{ gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <Btn variant="primary" icon="checklist" disabled={!st.ready} onClick={() => closeNow(month)} data-close-month-btn>Close {LONG(month)}</Btn>
            <span className="nsf-hint" style={{ margin: 0 }}>{st.ready ? "Saves each book's figures for the month. Nothing is locked: a late import still comes in, and the bell says what it moved." : `${notDone.length} thing${notDone.length !== 1 ? "s" : ""} to do first`}</span>
          </div>
          {!st.ready && older && !asking && <div><Btn size="sm" variant="ghost" onClick={() => setAsking(true)} data-close-as-is>Close as it stands</Btn></div>}
          {!st.ready && older && asking && (
            <div className="inset stack" style={{ gap: 8 }} data-close-as-is-ask>
              <span>Close {LONG(month)} with {notDone.map(r => ROW_TITLE[r.id]).join(", ")} not done? Its figures are saved as they are now, and the close says what wasn't done.</span>
              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                <Btn size="sm" variant="accent" onClick={() => { closeNow(month, { asIs: true }); setAsking(false); }} data-close-as-is-yes>Close as it stands</Btn>
                <Btn size="sm" variant="quiet" onClick={() => setAsking(false)}>Cancel</Btn>
              </div>
            </div>
          )}
        </div>
      ))}
    </>
  );
}

// Invest's interest for the month: what the app estimated (0.04% a day on the loan) and what the statement charged
function InterestPanel({ a, month, done, onStatement }) {
  const { settings, kiteLive, mtfBuys, fills, trades, ignored, pdisp, hideMode } = a;
  const book = useInvestBook({ settings, kiteLive, mtfBuys, fills, trades, ignored });
  const row = useMemo(() => investLedgerOf({ settings, est: book.est, activity: book.activity, fyFrom: book.fyFrom }).rows.find(r => r.ym === month) || null, [settings, book, month]);
  const m = (v) => hideMode === "hidden" ? "•••" : amt(v, { ...pdisp, cur: "₹" }, { cur: "₹" });
  return (
    <div className="stack mc-body" style={{ gap: 8 }} data-interest-panel>
      {row
        ? <span className="tnum" data-interest-figs>Estimated <b>{m(row.estimate)}</b> · actual <b>{done || row.covered ? m(row.actual) : "not in yet"}</b>{done && row.actual > 0 && row.estimate > 0 ? ` · ${row.actual > row.estimate ? "more" : row.actual < row.estimate ? "less" : "as"} than estimated` : ""}</span>
        : <span>Before this financial year: the actual is the statement's.</span>}
      {!done && <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <span className="nsf-hint" style={{ margin: 0 }}>The actual comes from Kite's funds statement.</span>
        <Btn size="sm" variant="ghost" onClick={onStatement}>Upload the statement</Btn>
      </div>}
    </div>
  );
}

// The month's payouts: each one without its ₹ gets a field, and so does a settled cycle still waiting for it
function PayoutsPanel({ a, row }) {
  const { settings, setSettings, notify, propActions, hideMode } = a;
  const accts = useMemo(() => new Map(accountsOf(settings).map(x => [x.id, x])), [settings]);
  const [val, setVal] = useState({});
  const save = (key, run) => { const v = +val[key]; if (!(v > 0)) { notify("Enter the ₹ that reached your bank"); return; } run(v); setVal(s => ({ ...s, [key]: "" })); };
  const setInr = (id, v) => { setSettings(prev => ({ ...prev, ledger: { ...(prev.ledger || {}), [id]: { ...(prev.ledger?.[id] || {}), amount: v } } })); notify("Payout's ₹ saved"); };
  // a settled cycle's ₹ also asks the day it reached the bank (from the settlement's day, never later than today): the
  // month it counts in, and the payout the firm's record it goes on
  const [dates, setDates] = useState({});
  const dayOf = (d) => (d > today() ? today() : d);
  const field = (key, label, onSave, day = null) => (
    <div key={key} className="row mc-pay" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }} data-payout-row={key}>
      <span className="f1" style={{ minWidth: 160 }}>{label}</span>
      <Input className="mc-inr" type="number" min="0" placeholder="₹ received" aria-label={`₹ received: ${label}`} value={val[key] || ""} onChange={e => setVal(s => ({ ...s, [key]: e.target.value }))} />
      {day && <Input className="mc-day" type="date" max={today()} aria-label={`Day it reached the bank: ${label}`} value={dates[key] || day} onChange={e => setDates(s => ({ ...s, [key]: e.target.value }))} />}
      <Btn size="sm" variant="accent" onClick={() => save(key, onSave)} data-payout-inr-save>Save</Btn>
    </div>
  );
  const name = (id) => accts.get(id)?.name || id;
  const paid = (row.payouts || []).filter(e => +e.amount > 0);
  return (
    <div className="stack mc-body" style={{ gap: 10 }} data-payouts-panel>
      {(row.unpaid || []).map(e => field(e.id, `${name(e.account)} · $${(+e.usd || 0).toLocaleString("en-US")} on ${fmtDay(e.date)}`, (v) => setInr(e.id, v)))}
      {(row.waiting || []).map(({ acct, st }) => field(`cycle-${acct.id}`, `${acct.name} · cycle settled ${fmtDay(st.awaiting.day)}`,
        (v) => propActions.payout(acct, { date: dayOf(dates[`cycle-${acct.id}`] || st.awaiting.day), amount: v, settles: st.awaiting.day }), dayOf(st.awaiting.day)))}
      {paid.length > 0 && <div className="stack" style={{ gap: 4 }}>
        {paid.map(e => <span key={e.id} className="nsf-hint tnum" style={{ margin: 0 }}>{name(e.account)} · {fmtDay(e.date)} · {hideMode === "hidden" ? "•••" : amt(e.amount, { mode: "numbers", cur: "₹" })}{e.usd ? ` for $${e.usd.toLocaleString("en-US")}` : ""}</span>)}
      </div>}
      {!(row.payouts || []).length && !(row.waiting || []).length && <span className="nsf-hint" style={{ margin: 0 }}>No payouts this month.</span>}
    </div>
  );
}
