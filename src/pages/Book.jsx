import { useEffect, useMemo, useState } from "react";
import { AreaChart, Area, ResponsiveContainer, ReferenceDot, ReferenceLine, XAxis, YAxis } from "recharts";
import { ExposureCard } from "../components/Exposure.jsx";
import { PlansCard } from "../components/Plans.jsx";
import { ChargesSheet } from "../components/KiteBook.jsx";
import { KiteQuestions, OpenPositions } from "./Dashboard.jsx";
import { BOOK_PERIODS, bookPeriodName, bookRange, dashOf, flowsOf, ideasOf, lastClosedOf, weekDaysOf } from "../lib/bookPage.js";
import { ledgerOf } from "../lib/capital.js";
import { fmtDay, today } from "../lib/dates.js";
import { chargeAmt, kiteBookOf, twrDaily, twrDetailOf } from "../lib/kiteBook.js";
import { labelOf } from "../lib/instruments.js";
import { amt, px } from "../lib/money.js";
import { isPlan } from "../lib/plans.js";
import { earlyExitStats, toReview } from "../lib/review.js";
import { checklistV2, gradeOf, isV2 } from "../lib/reviewV2.js";
import { closedDate, costsOf, isClosed, isOpen, isUsd, netOf } from "../lib/trades.js";
import { useIsWide, usePersisted } from "../ui/hooks.js";
import { Btn, Icon, IconBtn, LimitBar, Segmented } from "../ui/kit.jsx";
import { C, cx, tone } from "../ui/theme.js";

const lc = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const DOW = (d) => fmtDay(d, { weekday: "short", day: "numeric", month: "short" });
// How long a trade was held, from its entry to its exit, when both times are there
const heldOf = (t) => {
  if (!t.entryTime || !(t.exitTime || t.exitLegs?.length)) return null;
  const exitT = t.exitLegs?.length ? t.exitLegs[t.exitLegs.length - 1]?.time || t.exitTime : t.exitTime;
  const a = Date.parse(`${t.date}T${t.entryTime}`), b = Date.parse(`${closedDate(t)}T${exitT}`);
  if (!(b > a)) return null;
  const m = Math.round((b - a) / 60e3), days = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60), mm = m % 60;
  return days ? `${days}d ${h}h` : h ? `${h}h ${String(mm).padStart(2, "0")}m` : `${mm}m`;
};
const sideIcon = (t) => <span className={cx("bk-ic", netOf(t) > 0 ? "up" : netOf(t) < 0 ? "dn" : null)} aria-hidden="true"><Icon name={t.direction === "Short" ? "downRight" : "upRight"} size={15} strokeWidth={2.2} /></span>;

/**
 * A book's page (#84 4b): Kite or Offline, top to bottom Status → Dashboard → Live → Trades → Money, then All insights.
 * Every figure is one the app already worked out (lib/figures.js, lib/bookPage.js); this page only shows them.
 */
export function BookPage({ a }) {
  const { view, viewTrades, tview, viewCapital, capital, disp, pdisp, shell, hideMode, capShown, setCapShown, risk, room, weekly, atRisk, personalAtRisk, kiteLive, kiteFresh, kiteBusy, kiteSync, cloud,
    settings, missed, kiteQuestions, answerKite, twins, foldLogged, deleteTrade, closeManualTrade, editTrade, settleKitePosition, setStop, setDelta, plans, go, openReview, openTrade,
    openAccounts, reviewSince, world } = a;
  const kite = view.id === "Kite";
  const wide = useIsWide();
  const [period, setPeriod] = usePersisted("nsf_book_period", "month");
  const p = BOOK_PERIODS.some(([k]) => k === period) ? period : "month";
  const [from, to] = bookRange(p);
  const pName = bookPeriodName(p);
  const trades = viewTrades;
  const scope = useMemo(() => (t) => view.has(t), [view]);
  // Kite's own book: the period's account charges come off its net, as before (#77), on the curve on their day; money in
  // and out beside it
  const book = useMemo(() => kite ? kiteBookOf(ledgerOf(settings), from, to) : null, [kite, settings, from, to]);
  const dash = useMemo(() => dashOf(trades, from, to, (book?.chargeList || []).map(c => ({ date: c.date, v: -chargeAmt(c) }))), [trades, from, to, book]);
  const acctCharges = book?.charges || 0;
  const net = dash.net;
  // R: 1% of the book's capital at the period's start (with money added or taken out in it), as the journal's R
  const d = { ...disp, cap: viewCapital.periodBase(from, to) };
  const money = (n, o) => amt(n, d, o);
  // Return: time-weighted (#84 3e). A book's own once it has its own capital
  const twr = !dash.n ? null : !capital.split ? { pct: null, noOwn: true } : twrDetailOf(viewCapital, twrDaily(dash.trades, book?.chargeList || [], netOf), from, to);
  const showPct = hideMode !== "hidden" && !disp.capHidden;
  const [sheet, setSheet] = useState(false);


  // ── Live ──
  const open = trades.filter(isOpen);
  const liveKite = kite ? (kiteLive?.positions || []).filter(p => p.product !== "CNC") : []; // as the positions list shows them
  const hasLive = open.length > 0 || liveKite.length > 0;
  const openPlans = tview.filter(t => isPlan(t) && t.status === "Planned" && view.has(t));
  const notTaken = tview.filter(t => isPlan(t) && t.status === "Cancelled" && view.has(t)).sort((x, y) => (y.cancelledAt || 0) - (x.cancelledAt || 0));
  const ideaCount = ideasOf(open).length;
  const posCount = open.length + liveKite.filter(p => !open.some(t => t.stockName === p.sym)).length;
  const toStops = atRisk.amount;

  // ── Status ──
  // The status is about all your ₹ money (room, the ceiling, today), so its R is of all of it at today's open, as the
  // strip's always was. With your capital hidden, nothing here gives it away: no ₹ beside your own % (risk per trade,
  // the ceiling), as the rail and the ceiling card never did (ST4)
  const sd = { mode: hideMode, cur: "₹", cap: pdisp.cap };
  const show = (n, o) => amt(n, sd, o);
  const capHid = !capShown || hideMode === "hidden";
  const showOwn = (n, o) => amt(n, capHid && hideMode === "numbers" && sd.cap > 0 ? { ...sd, mode: "R" } : sd, o);
  const pctOf = (x) => `${+(+x).toFixed(2)}%`;
  const capOpen = capShown && hideMode !== "hidden";
  const roomTxt = room == null ? "—" : room.noStop > 0 ? "—" : room.amount <= 0 ? "limit hit" : show(room.amount);
  const roomCol = room == null || kiteFresh?.stale ? C.textD : room.amount <= 0 ? C.red : risk.amount > 0 && room.amount < risk.amount * 1.5 ? C.amber : undefined;
  const wk = weekly;
  const wkIf = wk && wk.limit > 0 ? (wk.used + (personalAtRisk?.amount || 0)) / wk.limit : null;
  // full-size losses left under the ceiling: its room with Kite's open losses counted, as Room counts it
  const wkRoom = room?.week ?? wk?.room;
  const wkLosses = wk && risk.amount > 0 && wkRoom != null ? Math.max(0, wkRoom) / risk.amount : null;

  return (
    <div className="bk" data-book={view.id}>
      <section className="bk-card bk-status" aria-label="Status" data-book-status>
        <button type="button" className="bk-fig" onClick={() => hideMode !== "hidden" && setCapShown(!capShown)} disabled={hideMode === "hidden"} data-strip-capital data-shown={capOpen ? "yes" : "no"}
          aria-label={hideMode === "hidden" ? "Capital hidden (Hide mode)" : capOpen ? `Capital ${amt(risk.capital, { mode: "numbers", cur: "₹" })}. Tap to hide.` : "Show capital"}>
          <span className="lb">Capital</span><b className="tnum">{capOpen ? amt(risk.capital, { mode: "numbers", cur: "₹" }) : "₹•••••"}</b><span className="lb mu">{kite ? "Zerodha" : view.label}</span>
        </button>
        <div className="bk-fig" data-strip-room data-binds={room?.binds || ""} data-stale={kiteFresh?.stale ? "yes" : "no"} title={room?.noStop ? `${room.noStop} open without a stop: room can't be worked out` : kiteFresh?.stale ? `Kite last synced ${kiteFresh.minutes} min ago` : undefined}>
          <span className="lb">Room</span><b className="tnum" style={{ color: roomCol }}>{roomTxt}</b><span className="lb mu">{room == null ? "no limit set" : room.noStop ? `${room.noStop} open, no stop` : room.binds === "week" ? "week binds" : "today binds"}</span>
        </div>
        <div className="bk-fig" data-strip-risk>
          <span className="lb">At risk</span><b className="tnum">{!atRisk.n ? "—" : show(atRisk.amount)}</b><span className="lb mu">{atRisk.noStop ? `+${atRisk.noStop} no stop` : "to stops"}</span>
        </div>
        <div className="bk-fig" data-strip-day>
          <span className="lb">Today</span><b className="tnum" style={{ color: shell.todayCount ? tone(shell.todayNet) : C.textD }}>{shell.todayCount ? show(shell.todayNet, { signed: true }) : "—"}</b><span className="lb mu">booked · ₹ books</span>
        </div>
        <div className="bk-fig" data-strip-per>
          <span className="lb">Risk per trade</span><b className="tnum">{!(risk.amount > 0) ? "—" : capHid && hideMode === "numbers" ? pctOf(risk.pct) : show(risk.amount)}</b><span className="lb mu">{risk.drawdown ? "drawdown size" : "full size"}</span>
        </div>
        {wk && (
          <div className="bk-ceiling" data-week-ceiling>
            <div className="lb bk-line"><span>Week ceiling <span className="tnum dim">{showOwn(wk.limit)}</span></span><span><b className="tnum hi">{Math.round(wk.usedPct * 100)}%</b> used</span></div>
            <LimitBar used={wk.usedPct} ifHit={wkIf} label={`Week ceiling ${Math.round(wk.usedPct * 100)}% used${wkIf != null ? `, ${Math.round(wkIf * 100)}% if every stop hits` : ""}`} style={{ marginTop: 9 }} />
            <div className="lb bk-line" style={{ marginTop: 10 }}>
              <span className="row" style={{ gap: 6 }}><span className="lbar-sw" aria-hidden="true" />{wkIf != null ? <span><span className="tnum">{Math.round(wkIf * 100)}%</span> if every stop hits</span> : null}</span>
              {wkLosses != null && <span><b className="tnum hi">{wkLosses.toFixed(1)}</b> {risk.drawdown ? "losses at this size" : "full-size losses"} left</span>}
            </div>
          </div>
        )}
      </section>

      <DashBlock dash={dash} money={money} p={p} pName={pName} setPeriod={setPeriod} anyClosed={trades.some(isClosed)} lastDay={lastClosedOf(trades)} label="Net after charges" sub={showPct && (twr?.pct != null || twr?.noOwn || twr?.missing > 0) ? <>
        {twr?.pct != null && <span className="tnum hi" data-hero-return="twr" title="Time-weighted: deposits and withdrawals don't move it">{twr.pct >= 0 ? "+" : "−"}{Math.abs(twr.pct).toFixed(2)}%</span>}
        {twr.pct == null && <span className="faint" data-hero-return="none" title={twr.noOwn ? `Set ${view.label}'s own starting capital in Accounts & capital for its own return` : `${twr.missing} day${twr.missing > 1 ? "s" : ""} with a result had no capital to measure it on`}>{twr.noOwn ? "Return: needs its own capital" : "Return not computable"}</span>}
      </> : null} />

      {(hasLive || kiteQuestions.length > 0 || openPlans.length > 0 || notTaken.length > 0) && <>
        <div className="bk-sh"><h2>Live</h2><small className="tnum">{ideaCount ? `${ideaCount} idea${ideaCount !== 1 ? "s" : ""} · ` : ""}{posCount} position{posCount !== 1 ? "s" : ""}</small>
          {toStops > 0 && <span className="lb bk-sh-x"><b className="tnum hi">{money(toStops)}</b> to stops</span>}</div>
        <div className="stack" style={{ gap: 12 }}>
          {kiteQuestions.length > 0 && <KiteQuestions questions={kiteQuestions} onAnswer={answerKite} onUpload={() => go("import")} />}
          {hasLive && <OpenPositions ideas trades={trades} settings={settings} disp={d} onCloseManual={closeManualTrade} onEditManual={editTrade} onSettle={settleKitePosition} onSetStop={setStop} kiteLive={kite ? kiteLive : null} onKiteSync={kite && cloud.enabled ? kiteSync : null} kiteBusy={kiteBusy} early={earlyExitStats(trades.filter(isClosed))} twins={twins.filter(x => !x.sure)} onFoldLogged={(x) => foldLogged([x])} onDeleteTrade={deleteTrade} missed={missed} onUpload={() => go("import")} />}
          {hasLive && <ExposureCard trades={trades} allTrades={tview} view={view} settings={settings} capital={capital} kiteLive={kiteLive} disp={d} onSetStop={setStop} onSetDelta={setDelta} />}
          <PlansCard plans={openPlans} notTaken={notTaken} settings={settings} hidden={hideMode === "hidden"} onEdit={plans.edit} onEnter={plans.enter} onCancel={plans.cancel} onReopen={plans.reopen} onRemove={plans.remove} />
        </div>
      </>}

      <WeekTrades trades={trades} scope={scope} tview={tview} reviewSince={reviewSince} money={money} wide={wide} openReview={openReview} openTrade={openTrade} world={world} go={go} />

      <div className="bk-sh"><h2>Money</h2><small>{pName.charAt(0).toUpperCase() + pName.slice(1)}</small><button type="button" className="bk-sh-x gold" onClick={() => openAccounts(kite ? "kite-book" : "ledger")} data-book-ledger>Ledger<Icon name="chevR" size={16} /></button></div>
      <MoneyRows net={net} gross={dash.gross} charges={dash.charges} money={money} n={dash.n} onCharges={() => setSheet(true)} acct={acctCharges}
        // trading money into investments and back; an investing withdrawal beyond the investing money left is trading money
        // withdrawn (as the old dashboard counted it)
        flows={[...flowsOf(ledgerOf(settings), view.id, from, to), ...(book?.transfers || []).filter(f => f.kind === "out").map(f => ({ date: f.date, kind: "withdrawal", v: f.v, note: "beyond the investing money" }))].sort((x, y) => y.date.localeCompare(x.date))}
        toInv={(book?.transfers || []).filter(f => f.kind !== "out").reduce((s, f) => s + f.v, 0)} />
      {sheet && <ChargesSheet trades={dash.trades} settings={settings} book={book} money={money} pName={pName} onClose={() => setSheet(false)} />}

      <button type="button" className="bk-card bk-link" onClick={() => go("insights")} data-book-insights>
        <span className="bk-ic gold" aria-hidden="true"><Icon name="bars" size={17} /></span>All insights on {view.label}<Icon name="chevR" size={18} />
      </button>
    </div>
  );
}

// The dashboard (#84 4b, 4c): the period, the net with what sits beside it (a return, a % of account size) and the gross,
// the curve with its peak, then Won against break-even and Payoff
export function DashBlock({ dash, money, p, pName, setPeriod, anyClosed, label, sub, lastDay = null }) {
  const curveCol = dash.net >= 0 ? C.green : C.red;
  return <>
      <div className="bk-sh"><h2>Dashboard</h2><Segmented label="Period" className="bk-period" options={BOOK_PERIODS} value={p} onChange={setPeriod} /></div>
      {!dash.n ? (
        <section className="bk-card empty-period" data-empty-period aria-label={`No closed trades ${pName}`}>
          <span><b>No closed trades {p === "month" ? `in ${pName}` : pName}</b>{lastDay && <span className="faint"> · last on {fmtDay(lastDay, { day: "numeric", month: "short", year: lastDay.slice(0, 4) !== today().slice(0, 4) ? "numeric" : undefined })}</span>}</span>
          {p !== "all" && anyClosed && <Btn size="sm" variant="ghost" onClick={() => setPeriod("all")}>Show all time</Btn>}
        </section>
      ) : <>
        <section className="bk-card bk-dash" aria-label={`Net P&L ${pName}`}>
          <div className="bk-dash-main">
            <p className="lb">{label} · {pName}</p>
            <p className="bk-hero tnum" style={{ color: tone(dash.net) }} data-book-net>{money(dash.net, { signed: true })}</p>
            <p className="bk-hero-sub">
              {sub}{sub && <span className="mu"> · </span>}
              <span>gross <span className="tnum">{money(dash.gross, { signed: true })}</span></span>
            </p>
            <div className="bk-peak"><span className="lb">{dash.belowPeak >= 0.5 ? <>now <b className="tnum hi">{money(dash.belowPeak)}</b> below the peak</> : "at the peak"}</span><span className="lb mu tnum">{fmtDay(dash.first, { day: "numeric", month: "short" })}–{fmtDay(dash.last, { day: "numeric", month: "short" })}</span></div>
          </div>
          <div className="bk-curve" role="img" aria-label={`${label} ${pName}${dash.belowPeak >= 0.5 ? `, now ${money(dash.belowPeak)} below the peak` : ", at the peak"}`}>
            {dash.curve.length > 1 && (
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 160 }}>
                <AreaChart data={dash.curve.map((c, i) => ({ i, v: c.v }))} margin={{ top: 18, right: 8, bottom: 4, left: 4 }} accessibilityLayer={false}>
                  <XAxis hide dataKey="i" type="number" domain={["dataMin", "dataMax"]} />
                  <YAxis hide domain={["dataMin", "dataMax"]} />
                  <ReferenceLine y={dash.peak.v} stroke={C.borderH} strokeDasharray="2 4" />
                  <Area type="monotone" dataKey="v" stroke={curveCol} strokeWidth={2.2} fill={curveCol} fillOpacity={0.08} dot={false} isAnimationActive={false} />
                  {dash.peak.v > 0 && <ReferenceDot x={dash.peak.i} y={dash.peak.v} r={3} fill={C.text} stroke="none" label={{ value: "Peak", position: "top", fill: C.textM, fontSize: 11 }} />}
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>
        <div className="bk-tiles">
          <div className="bk-card bk-tile" data-stat="Won">
            <div><p className="lb">Won</p><p className="bk-fig-l tnum">{Math.round(dash.winRate)}%</p></div>
            <div className="bk-tile-bar">
              <span className="bk-bar au" role="img" aria-label={`Won ${Math.round(dash.winRate)}%${dash.breakEven != null ? `, break-even at ${Math.round(dash.breakEven)}%` : ""}`}><i className="f" style={{ width: `${dash.winRate}%` }} />{dash.breakEven != null && <i className="tk" style={{ left: `${dash.breakEven}%` }} />}</span>
              <p className="lb bk-line" style={{ marginTop: 12 }}>{dash.breakEven != null ? <><span>needs <span className="tnum hi">{Math.round(dash.breakEven)}%</span> to break even</span><span><span className="tnum hi">{Math.abs(Math.round(dash.winRate - dash.breakEven))}</span> points {dash.winRate >= dash.breakEven ? "clear" : "short"}</span></> : <span>{dash.wins} won · {dash.losses} lost</span>}</p>
            </div>
          </div>
          <div className="bk-card bk-tile" data-stat="Payoff">
            <div><p className="lb">Payoff</p><p className="bk-fig-l tnum">{dash.payoff == null ? "—" : `${dash.payoff.toFixed(1)} : 1`}</p></div>
            <div className="bk-tile-bar">
              {dash.avgWin != null && dash.avgLoss != null ? <span className="bk-bar two" role="img" aria-label={`Average win ${money(dash.avgWin, { signed: true })}, average loss ${money(-dash.avgLoss)}`}><i style={{ width: `${dash.avgWin / (dash.avgWin + dash.avgLoss) * 100}%`, background: C.green }} /><i style={{ left: `calc(${dash.avgWin / (dash.avgWin + dash.avgLoss) * 100}% + 3px)`, right: 0, background: C.red }} /></span> : <span className="bk-bar" />}
              <p className="lb bk-line tnum" style={{ marginTop: 12 }}><span>avg win <span style={{ color: C.green }}>{dash.avgWin == null ? "—" : money(dash.avgWin, { signed: true })}</span></span><span>avg loss <span style={{ color: C.red }}>{dash.avgLoss == null ? "—" : money(-dash.avgLoss)}</span></span></p>
            </div>
          </div>
        </div>
      </>}
  </>;
}

// This week's trades by day (#84 4b, 4c): a table with the picked trade beside it on a computer (j / k move, r reviews,
// Enter opens it in Trades); rows on a phone that open the trade. acctName: which account each is on (Prop)
export function WeekTrades({ trades, scope, tview, reviewSince, money, wide, openReview, openTrade, world, go, acctName = null }) {
  // ── Trades this week ──
  const days = useMemo(() => weekDaysOf(trades), [trades]);
  const weekList = useMemo(() => days.flatMap(x => x.trades), [days]);
  const weekNet = days.reduce((s, x) => s + x.net, 0);
  const reviewIds = useMemo(() => toReview(tview.filter(t => !isPlan(t) && scope(t)), reviewSince).map(t => t.id), [tview, scope, reviewSince]);
  const reviewSet = new Set(reviewIds);
  const [selId, setSel] = useState(null); // "none": the panel closed
  const sel = selId === "none" ? null : weekList.find(t => t.id === selId) || weekList[0] || null;
  // j / k move, r reviews, Enter opens it in Trades (a computer, the week's table)
  useEffect(() => {
    if (!wide || !weekList.length) return;
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input, textarea, select, [contenteditable], [role=dialog]") || document.querySelector("[role=dialog]")) return;
      const at = weekList.findIndex(t => t.id === sel?.id), i = Math.max(0, at);
      if (e.key === "j" || e.key === "k") { e.preventDefault(); const n = at < 0 ? weekList[0] : weekList[Math.min(weekList.length - 1, Math.max(0, i + (e.key === "j" ? 1 : -1)))]; setSel(n.id); document.querySelector(`[data-week-trade="${n.id}"]`)?.scrollIntoView({ block: "nearest" }); }
      else if (e.key === "r" && sel) { e.preventDefault(); openReview(world, [sel.id]); }
      else if (e.key === "Enter" && sel && e.target === document.body) { e.preventDefault(); openTrade(sel.id); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [wide, weekList, sel, openReview, openTrade, world]);
  return <>
      <div className="bk-sh"><h2>Trades</h2><small className="tnum">{weekList.length} this week</small>
        {reviewIds.length > 0 && <button type="button" className="bk-sh-x gold" onClick={() => openReview(world, reviewIds)} data-book-review><span className="pip" aria-hidden="true" />{reviewIds.length} to review</button>}</div>
      <div className={cx("bk-trades", wide && weekList.length > 0 && "split")}>
        <div className="bk-card bk-list">
          {!weekList.length && <p className="nsf-hint" style={{ padding: "14px 18px", margin: 0 }}>No trades closed this week yet.</p>}
          {weekList.length > 0 && (wide ? (
            <table className="bk-tbl" data-week-table>
              <colgroup><col style={{ width: 70 }} /><col /><col style={{ width: 62 }} /><col style={{ width: 54 }} /><col style={{ width: 92 }} /><col style={{ width: 64 }} /><col style={{ width: 80 }} /><col style={{ width: 100 }} /></colgroup>
              <thead><tr><th scope="col">Time</th><th scope="col" className="l">Instrument</th><th scope="col" className="l">Side</th><th scope="col">Qty</th><th scope="col" className="l">Setup</th><th scope="col" className="l">Grade</th><th scope="col">Charges</th><th scope="col">Net</th></tr></thead>
              <tbody>
                {days.map(x => [
                  <tr key={x.day} className="dy"><td colSpan={6} className="lb">{DOW(x.day)}</td><td colSpan={2} className="tnum" style={{ color: tone(x.net) }}>{money(x.net, { signed: true })}</td></tr>,
                  ...x.trades.map(t => (
                    <tr key={t.id} className={cx(sel?.id === t.id && "sel")} data-week-trade={t.id} tabIndex={0} onClick={() => setSel(t.id)} onFocus={() => setSel(t.id)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); openTrade(t.id); } }} aria-label={`${labelOf(t)}, ${t.direction || ""}, ${money(netOf(t), { signed: true })}${sel?.id === t.id ? ", shown beside" : ""}`}>
                      <td className="tnum dim">{t.entryTime || "—"}</td>
                      <td className="l b">{labelOf(t)}{reviewSet.has(t.id) && <span className="pip" role="img" aria-label="needs review" />}{acctName && <span className="bk-acct">{acctName(t)}</span>}</td>
                      <td className="l dim">{t.direction || "—"}</td>
                      <td className="tnum">{(+t.qty || 0).toLocaleString("en-IN")}</td>
                      <td className="l">{t.setupTag ? <span className="tag">{t.setupTag}</span> : <span className="mu">—</span>}</td>
                      <td className="l">{gradeOf(t) ? <span className="tag gold">{gradeOf(t)}</span> : <span className="mu">—</span>}</td>
                      <td className="tnum dim">{money(costsOf(t))}</td>
                      <td className="tnum b" style={{ color: tone(netOf(t)) }}>{money(netOf(t), { signed: true })}</td>
                    </tr>
                  )),
                ])}
              </tbody>
            </table>
          ) : (
            <div data-week-list>
              {weekList.map(t => (
                <button key={t.id} type="button" className="bk-row" data-week-trade={t.id} onClick={() => openTrade(t.id)}>
                  {sideIcon(t)}
                  <span className="f1"><span className="rt">{labelOf(t)} <span className="dim">{t.direction}</span>{reviewSet.has(t.id) && <span className="pip" role="img" aria-label="needs review" />}</span>
                    <span className="rs">{acctName ? `${acctName(t)} · ` : ""}{fmtDay(closedDate(t), { weekday: "short" })}{t.setupTag ? <> <span className="tag">{t.setupTag}</span></> : null}{gradeOf(t) ? <> <span className="tag gold">{gradeOf(t)}</span></> : null}</span></span>
                  <span className="x tnum b" style={{ color: tone(netOf(t)) }}>{money(netOf(t), { signed: true })}</span>
                </button>
              ))}
            </div>
          ))}
          <button type="button" className="bk-row bk-more" onClick={() => go("trades")} data-book-all-trades>
            <span className="dim">{weekList.length ? <>Week so far <span className="tnum" style={{ color: tone(weekNet) }}>{money(weekNet, { signed: true })}</span> · </> : null}all trades</span><Icon name="chevR" size={18} />
          </button>
        </div>
        {wide && sel && <TradeAside t={sel} money={money} review={reviewSet.has(sel.id)} onReview={() => openReview(world, [sel.id])} onOpen={() => openTrade(sel.id)} onClose={() => setSel("none")} />}
      </div>
  </>;
}

function MoneyRows({ net, gross, charges, flows, toInv, money, n, acct, onCharges }) {
  const share = gross > 0 ? Math.round(charges / gross * 100) : null;
  return (
    <div className="bk-card bk-money" data-book-money>
      <button type="button" className="bk-row" onClick={onCharges} disabled={!n && !acct} data-hero-charges>
        <span className="f1"><span className="rt">Net after charges</span><span className="rs">charges <span className="tnum" style={{ color: C.red }}>{money(-charges)}</span>{share != null ? <> · <span className="tnum">{share}%</span> of gross</> : null}</span></span>
        <span className="x tnum b" style={{ color: tone(net) }}>{n || acct ? money(net, { signed: true }) : "—"}</span>
      </button>
      {flows.map((f, i) => (
        <div key={i} className="bk-row" data-flow={f.kind}>
          <span className="f1"><span className="rt">{f.kind === "deposit" ? "Deposit" : "Withdrawal"}</span><span className="rs tnum">{fmtDay(f.date)}{f.note ? ` · ${f.note}` : ""}</span></span>
          <span className="x tnum b" style={{ color: tone(f.v) }}>{money(f.v, { signed: true })}</span>
        </div>
      ))}
      {Math.abs(toInv) >= 1 && (
        <div className="bk-row" data-hero-invest>
          <span className="f1"><span className="rt">Investments</span><span className="rs">trading money {toInv < 0 ? "into" : "back from"} holdings</span></span>
          <span className="x tnum b">{money(toInv, { signed: true })}</span>
        </div>
      )}
    </div>
  );
}

// The trade picked in the week's table, at full height beside it (a computer)
function TradeAside({ t, money, review, onReview, onOpen, onClose }) {
  const n = netOf(t);
  const v2 = isV2(t);
  const rows = v2 ? checklistV2(t) : [];
  const met = rows.filter(r => r.value === true).length;
  const exitPx = t.exitLegs?.length ? t.exitLegs[t.exitLegs.length - 1]?.price || t.exitPrice : t.exitPrice;
  return (
    <aside className="bk-card bk-aside" aria-label="Selected trade" data-trade-aside={t.id}>
      <div className="row" style={{ gap: 12 }}>
        {sideIcon(t)}
        <div className="f1" style={{ minWidth: 0 }}><p className="rt">{labelOf(t)} <span className="dim">{t.direction}</span>{review && <span className="pip" role="img" aria-label="needs review" />}</p>
          <p className="rs">{DOW(closedDate(t))}{t.entryTime ? <> · <span className="tnum">{t.entryTime}{t.exitTime ? `–${t.exitTime}` : ""}</span></> : null}</p></div>
        <IconBtn icon="x" label="Close trade" onClick={onClose} />
      </div>
      <div className="bk-line" style={{ margin: "16px 2px 0", alignItems: "baseline" }}><span className="bk-fig-l tnum" style={{ color: tone(n) }}>{money(n, { signed: true })}</span><span className="lb">net after charges</span></div>
      <div className="bk-inset bk-quad">
        <div><p className="lb">Entry</p><p className="tnum b">{px(t.entry, isUsd(t))}</p></div>
        <div><p className="lb">Exit</p><p className="tnum b">{exitPx ? px(exitPx, isUsd(t)) : "—"}</p></div>
        <div><p className="lb">Held</p><p className="tnum b">{heldOf(t) || "—"}</p></div>
        <div><p className="lb">Charges</p><p className="tnum b">{money(costsOf(t))}</p></div>
      </div>
      <div className="bk-inset bk-pair">
        <div><p className="lb">Setup</p><p style={{ marginTop: 5 }}>{t.setupTag ? <span className="tag">{t.setupTag}</span> : <span className="dim">not set</span>}</p></div>
        <div><p className="lb">Checklist</p>{v2 ? <p className="row" style={{ gap: 8, marginTop: 4, flexWrap: "nowrap", whiteSpace: "nowrap" }}><span className="bk-pips" role="img" aria-label={`${met} of ${rows.length} checklist lines met`}>{rows.map(r => <i key={r.key} className={r.value === true ? "on" : undefined} />)}</span><span className="tnum b">{met} <span className="mu">of {rows.length}</span></span></p> : <p className="dim">—</p>}</div>
        <div><p className="lb">Grade</p><p className={gradeOf(t) ? "b" : "dim"}>{gradeOf(t) || "not set"}</p></div>
        <div><p className="lb">Exit reason</p><p className={t.exitType ? "b" : "dim"}>{t.exitType ? lc(t.exitType) : "not set"}</p></div>
      </div>
      <div className="stack" style={{ gap: 8, marginTop: "auto", paddingTop: 14 }}>
        <Btn variant="primary" block onClick={onReview} data-aside-review>Review this trade <kbd>r</kbd></Btn>
        <Btn variant="ghost" block onClick={onOpen}>Open in Trades</Btn>
      </div>
    </aside>
  );
}
