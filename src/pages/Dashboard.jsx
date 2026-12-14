import { useState, useEffect, useRef } from "react";
import { AreaChart, Area, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine } from "recharts";
import { AccountBar } from "../components/AccountBar.jsx";
import { AddStop } from "../components/AddStop.jsx";
import { ExposureCard } from "../components/Exposure.jsx";
import { BiasEdgeCard } from "../components/BiasEdge.jsx";
import { GradeCard } from "../components/GradeCard.jsx";
import { dailyIfStopsHit, stopLocked } from "../lib/thesis.js";
import { PeriodTabs, RangeBar } from "../components/Period.jsx";
import { Cockpit, CockpitMini, RunsCard } from "../components/Cockpit.jsx";
import { accountName, accountsOf, firmOfAccount, PROP } from "../lib/accounts.js";
import { ledgerOf, propMoney } from "../lib/capital.js";
import { kiteBookOf, twrDaily, twrDetailOf } from "../lib/kiteBook.js";
import { ChargesSheet, FlowsSheet } from "../components/KiteBook.jsx";
import { investmentsOf } from "../lib/investments.js";
import { InvestmentsCard } from "../components/Investments.jsx";
import { CHARGE_PARTS, segOf } from "../lib/charges.js";
import { cmp, pad2, today, addDays, weekStart, monthStart, shiftMonth, fmtDay, fmtClock } from "../lib/dates.js";
import { fmt, fmtAbs, px, amt, axisAmt, pct } from "../lib/money.js";
import { INSIGHT_PERIODS, periodRange, periodName } from "../lib/periods.js";
import { maxDrawdown, thinSeries } from "../lib/series.js";
import { yourRiskNowOf, isUsd, multOf, shareOf, stopNowOf, platformOf, chargesOf, cleanStreakOf, closedAt, costsOf, grossOf, netOf, rOf, riskedROf, isPropTrade, closedDate, isClosed, isOpen, activeFlagsOf, flagLabel } from "../lib/trades.js";
import { isPlan } from "../lib/plans.js";
import { staleOf } from "../lib/needs.js";
import { earlyExitStats } from "../lib/review.js";
import { gradeOf } from "../lib/reviewV2.js";
import { mistakesOf } from "../lib/reviewFields.js";
import { useIsMobile, usePersisted } from "../ui/hooks.js";
import { Icon, Btn, IconBtn, Segmented, Badge, Card, Stat, Meter, Empty, Input } from "../ui/kit.jsx";
import { C, F_MONO, cx, tone } from "../ui/theme.js";
import { codeOf, instrumentKey, labelOf, marketOf } from "../lib/instruments.js";
import { weeklyCeilingOf } from "../lib/figures.js";
import { ideasOf } from "../lib/bookPage.js";

// Your own money (every ₹ account), against a % of your capital as it stood on Monday
function WeeklyCeiling({ trades, settings, disp, kiteLive, capital }) {
  // The figures (lib/figures.js weeklyCeilingOf); this card only shows them
  const w = weeklyCeilingOf({ trades, settings, capital, kiteLive });
  if (!w) return null;
  const { pctLimit, cap, pnl, limit, used, usedPct, room, floating, roomIf, usedIf, showLive, worst } = w;
  const col = usedPct >= 1 ? C.red : usedPct >= 0.7 ? C.amber : C.green;
  // A ceiling in rupees beside its % is your capital: with your capital hidden the card reads in R (ST4)
  const d = { ...disp, cur: "₹", cap, ...(disp.capHidden && disp.mode === "numbers" ? { mode: "R" } : {}) };
  // Open Kite positions at today's last sync: the week as it would stand if they were closed now.
  // Shown beside the realised figures, never mixed into them.
  const colIf = usedIf >= 1 ? C.red : usedIf >= 0.7 ? C.amber : C.green;
  const liveLine = showLive && (
    <div className="ceiling-live" role="note">
      <span>Open positions <span className="tnum" style={{ color: tone(floating) }}>{amt(floating, d, { signed: true })}</span> at {fmtClock(kiteLive.syncedAt)}</span>
      <span>With what's open: <span className="tnum" style={{ color: colIf, fontWeight: 650 }}>{usedIf >= 1 ? `ceiling hit, over by ${amt(-roomIf, d)}` : `${Math.round(usedIf * 100)}% used · ${amt(roomIf, d)} room`}</span></span>
    </div>
  );
  return (
    <Card title="Weekly loss ceiling" sub="Your own money · resets every Monday" toneColor={worst >= 0.7 ? (worst >= 1 ? C.red : C.amber) : undefined}
      aside={<Badge color={C.textM}>{pctLimit}%{d.mode === "numbers" ? ` · ${amt(limit, d)}` : ""}</Badge>}>
      {pnl >= 0 ? (
        <div className="g2-fixed">
          <Stat label="Banked this week" value={amt(pnl, d, { signed: true })} color={C.green} />
          <Stat label="Room before the ceiling" value={amt(room, d)} />
        </div>
      ) : (
        <>
          <div className="between" style={{ alignItems: "baseline", marginBottom: 10 }}>
            <div className="tnum" style={{ fontSize: 24, fontWeight: 700, color: col }}>{Math.round(usedPct * 100)}% used</div>
            <div style={{ fontSize: 13, color: usedPct >= 1 ? C.red : C.textM, textAlign: "right" }}>{usedPct >= 1 ? <>Ceiling hit · over by <span className="tnum">{amt(-room, d)}</span></> : <><span className="tnum">{amt(room, d)}</span> left</>}</div>
          </div>
          <Meter value={usedPct * 100} color={col} label="Weekly loss ceiling used" />
          <div className="nsf-hint" style={{ marginTop: 8 }}>Lost <span className="tnum">{amt(used, d)}</span> of <span className="tnum">{amt(limit, d)}</span> since Monday.{usedPct >= 1 ? " Stop for the week." : ""}</div>
        </>
      )}
      {liveLine}
    </Card>
  );
}

// Read-only snapshot. Floating P&L never enters your stats until the trade closes.
// Counts up/down to a new value (skipped when the person prefers reduced motion)
function AnimatedNumber({ value, format }) {
  const [shown, setShown] = useState(value);
  const fromRef = useRef(value);
  useEffect(() => {
    const from = fromRef.current, to = value;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const dur = reduce || !isFinite(from) || !isFinite(to) || from === to ? 0 : 650;
    let raf, start;
    const step = (ts) => {
      if (start == null) start = ts;
      const k = dur ? Math.min(1, (ts - start) / dur) : 1;
      const v = k >= 1 ? to : from + (to - from) * (1 - Math.pow(1 - k, 3));
      fromRef.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span>{format(shown)}</span>;
}

// besideBar: the daily review bar is on screen, so "nothing to review" would contradict it (DB1)
export function NeedsYou({ items, onAction, besideBar = false, title = "Needs you" }) {
  return (
    <Card title={title} sub={items.length ? null : "All caught up."}>
      {items.length > 0 && (
        <div>
          {items.map(it => (
            <button key={it.kind + (it.account || "") + it.text} type="button" className="need-row" onClick={() => onAction(it)}>
              <span className="row" style={{ gap: 10, minWidth: 0 }}><span className="need-dot" style={{ background: C[it.level] || C.accent }} aria-hidden="true" /><span>{it.text}</span></span>
              <span className="need-action">{it.action}<Icon name="chevR" size={15} /></span>
            </button>
          ))}
        </div>
      )}
      {!items.length && <div className="row" style={{ color: C.green, fontSize: 14 }}><Icon name="check" /> {besideBar ? "Nothing else needs you right now." : "Nothing to review right now."}</div>}
    </Card>
  );
}

// Charges by account: Zerodha's itemised charges for each Zerodha account, and an account's own commission (Offline's,
// per lot) on its own line, never under Zerodha's Brokerage (DB8)
function ChargesCard({ trades, settings, money, sub, totalGross, totalCharges, totalNet, hiddenAmt = false }) {
  const by = new Map();
  for (const t of trades) {
    const c = chargesOf(t);
    if (!c) continue;
    // One group per account and kind: an account's own per-lot commission apart from Zerodha's itemised charges, so
    // its older trades charged on the rate card keep their breakdown
    const id = platformOf(t), flat = !!c.flat, key = `${id}|${flat}`;
    const g = by.get(key) || { key, id, parts: Object.fromEntries(CHARGE_PARTS.map(([k]) => [k, 0])), total: 0, n: 0, exact: 0, flat };
    CHARGE_PARTS.forEach(([k]) => { g.parts[k] += c[k] || 0; });
    g.total += c.totalInr || 0; g.n++;
    if (c.exact) g.exact++;
    by.set(key, g);
  }
  const groups = [...by.values()].filter(g => g.n).sort((a, b) => b.total - a.total);
  return (
    <Card title="Charges & taxes" sub={sub}>
      <div className="g3-fixed">
        <Stat size="sm" label="Gross" value={money(totalGross, { signed: true })} color={tone(totalGross)} />
        <Stat size="sm" label="Charges & taxes" value={money(totalCharges)} color={C.amber} />
        <Stat size="sm" label="Net" value={money(totalNet, { signed: true })} color={tone(totalNet)} />
      </div>
      {groups.map(g => {
        const fee = g.flat ? accountsOf(settings).find(a => a.id === g.id)?.lotFee : null;
        return (
          <div key={g.key} data-charges-account={g.id} data-charges-kind={g.flat ? "own" : "zerodha"} style={{ marginTop: 14 }}>
            <div className="between" style={{ fontSize: 13, fontWeight: 650 }}>
              <span>{accountName(settings, g.id)} <span className="faint" style={{ fontWeight: 500 }}>· {g.flat ? "its own commission" : g.exact === g.n ? "exact from Zerodha" : "Zerodha rate card"}</span></span>
              <span className="tnum">{money(g.total)}</span>
            </div>
            {g.flat ? <p className="nsf-hint" style={{ margin: "4px 0 0" }}>{+fee > 0 ? `${hiddenAmt ? "•••" : fmt(+fee)} a lot` : "Per lot"}, set in Accounts &amp; capital. No Zerodha charges on it.</p> : <>
              <dl className="charge-list">
                {CHARGE_PARTS.filter(([k]) => k !== "dp" || g.parts.dp > 0).map(([k, label]) => (
                  <div key={k} className="between"><dt>{label}</dt><dd className="tnum">{money(g.parts[k])}</dd></div>
                ))}
              </dl>
              <p className="nsf-hint" style={{ marginTop: 8 }}>{g.exact === g.n ? "Every trade here has Zerodha's own figures." : g.exact ? `Exact from Zerodha for ${g.exact} of ${g.n} trades (the days Kite synced); the rest estimated from your fills.` : "Estimated from your fills; your Kite P&L statement is the final word. Days synced from Kite get Zerodha's exact figures."}</p>
            </>}
          </div>
        );
      })}
      {totalGross > 0 && <p className="nsf-hint" style={{ marginTop: 8 }}>All together, {pct(totalCharges / totalGross * 100, 1)} of gross.</p>}
    </Card>
  );
}

// Charts start at 1×1 until their container is measured (the default −1 logs a warning on every first draw)
const CHART_START = { width: 1, height: 1 };
const runWords = (n, win) => `${n} ${win ? (n === 1 ? "win" : "wins") : (n === 1 ? "loss" : "losses")}`;

const SEGMENT_NAMES = { OPT: "Options", COM: "MCX commodities", COM_OPT: "MCX options", CDS_OPT: "Currency options", EQ_FUT: "Index / stock futures", EQ_DELIVERY: "Equity · delivery", EQ_INTRADAY: "Equity · intraday", CDS: "Currency" };

// A position Kite no longer has, and a trade you logged by hand that looks like it but isn't certain (your entry isn't
// Kite's): you choose. Merging keeps Kite's record with your exit and review; or keep only yours.
function LoggedTwin({ pair, onFold, onDelete }) {
  const { kite: k, logged: m } = pair;
  const lots = +m.multiplier > 1 ? ` (${m.qty} lot${+m.qty !== 1 ? "s" : ""})` : "";
  return (
    <div className="inset stack" style={{ flexBasis: "100%", gap: 8, marginTop: 6 }} data-logged-twin={k.id}>
      <div style={{ fontSize: 14 }}>You logged this trade by hand: {m.direction} <span className="tnum">{(+m.qty || 0) * (+m.multiplier || 1)}</span>{lots} @ <span className="tnum">{px(m.entry)} → {px(m.exitPrice)}</span>, closed {fmtDay(closedDate(m))}.</div>
      <div className="nsf-hint">Kite has the entry at <span className="tnum">{px(k.entry)}</span>{k.carriedIn ? " (its price for the position carried in)" : ""}. Merge to keep one trade: Kite's entry, your exit and review.</div>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <Btn size="sm" variant="primary" onClick={() => onFold?.(pair)}>Merge</Btn>
        <Btn size="sm" variant="ghost" onClick={() => onDelete?.(k)}>Keep only mine</Btn>
      </div>
    </div>
  );
}

// An exit price can be 0 (an option that expired worthless), never blank or negative
const pxOk = (v) => String(v).trim() !== "" && Number.isFinite(+v) && +v >= 0;
// A month not yet checked with Kite shows in the bell (needs.js), not on the card (#77)
// Where Kite's later record fits two stories and no tradebook settles it, one question each (kite.js reconcileKite)
export function KiteQuestions({ questions, onAnswer, onUpload }) {
  return (
    <Card title={questions.length === 1 ? "A question about a Kite trade" : `${questions.length} questions about Kite trades`} id="kite-questions"
      sub="Kite's record and an exit you typed disagree. Your answer settles it; the tradebook for those days settles it exactly.">
      <div className="stack" style={{ gap: 12 }} data-kite-questions>
        {questions.map(q => {
          const name = labelOf({ stockName: q.sym, market: q.sym });
          return (
            <div key={q.key} className="kq" data-kite-question={q.key}>
              <p style={{ margin: 0 }}>Kite still held <b className="tnum">{(+q.kiteQty).toLocaleString("en-IN")}</b> of <b>{name}</b> on {fmtDay(q.carryDate)}, after you typed {(+q.typedQty).toLocaleString("en-IN")} closed on {fmtDay(q.typedDate)}. Was it…</p>
              <div className="row" style={{ gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                <Btn size="sm" variant="ghost" onClick={() => onAnswer?.(q.key, "old")}>The rest of my old position</Btn>
                <Btn size="sm" variant="ghost" onClick={() => onAnswer?.(q.key, "new")}>A new one I opened</Btn>
                {onUpload && <button type="button" className="link-btn" onClick={onUpload}>Upload tradebook</button>}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

// The stop on an open position's line: where it stands now, and what that is when it was moved (first stop kept for R)
const slText = (t) => {
  const now = +stopNowOf(t), first = +t.stopLoss, e = +t.entry, u = isUsd(t);
  if (!(now > 0)) return "";
  if (!(+t.stopNow > 0)) return ` · SL ${px(now, u)}`;
  const tag = now === e ? "breakeven" : stopLocked(t) ? "locked" : "moved";
  return ` · SL ${px(now, u)} ${tag}${first > 0 ? ` (first ${px(first, u)})` : ""}`;
};
export function OpenPositions({ trades, settings, disp, onCloseManual, onEditManual, onSettle, onSetStop, kiteLive, onKiteSync, kiteBusy, early, twins = [], onFoldLogged, onDeleteTrade, missed = null, onUpload, ideas = false }) {
  const open = trades.filter(isOpen);
  const [closing, setClosing] = useState(null);
  const [stopping, setStopping] = useState(null); // the position you're adding a stop to
  const [exitPx, setExitPx] = useState("");
  const [exitDt, setExitDt] = useState(today());
  const [showAll, setShowAll] = useState(false);
  const live = (kiteLive?.positions || []).filter(p => p.product !== "CNC"); // delivery buys are investments
  const liveBySym = new Map(live.map(p => [p.sym, p]));
  const matched = new Set(open.filter(t => platformOf(t) === "Kite" && liveBySym.has(t.stockName)).map(t => t.stockName));
  const extra = live.filter(p => !matched.has(p.sym));
  const count = open.length + extra.length;
  if (count === 0) return null;
  const syncedLabel = kiteLive?.syncedAt ? `Kite ${fmtClock(kiteLive.syncedAt)}` : null;
  // A position Kite's sync says is closed (or smaller) asks for the tradebook, the only place its real exit is (needs.js)
  const miss = new Map((missed?.items || []).filter(i => i.kind !== "entry").map(i => [i.t.id, i]));
  const stale = open.filter(t => miss.has(t.id) || staleOf(t, kiteLive));
  // The ones that need you (expired or already closed in Kite) first; a long list shows its first few
  const ordered = stale.length ? [...stale, ...open.filter(t => !stale.includes(t))] : open;
  const missedLive = new Set((missed?.items || []).filter(i => i.kind === "extra").map(i => i.t.stockName));
  const missedHere = stale.some(t => miss.has(t.id)) || extra.some(p => missedLive.has(p.sym));
  const LIMIT = 8;
  // A book page shows every position, grouped by the idea it leans on (#84 4b)
  const shown = showAll || ideas ? ordered : ordered.slice(0, LIMIT);
  const liveOf = (t) => { const lp = platformOf(t) === "Kite" ? liveBySym.get(t.stockName) : null; return lp ? lp.pnl : t.floatingPnl != null ? +t.floatingPnl : null; };
  return (
    <Card title={`Open positions · ${count}`} sub={missedHere ? `Kite missed trades since ${fmtDay(missed.from)}. Upload the tradebook to put them on their real days.` : stale.length ? `${stale.length} can't still be open — close ${stale.length === 1 ? "it" : "them"} to count the P&L.` : "Floating P&L isn't counted in your stats until the trade closes."}
      toneColor={stale.length ? C.amber : undefined}
      aside={onKiteSync && <Btn size="sm" variant="ghost" icon="refresh" onClick={onKiteSync} disabled={kiteBusy}>{kiteBusy ? "Syncing…" : "Sync Kite"}</Btn>}>
      <div id="open-positions">
        {(() => { const row = (t) => {
          const qtyOpen = t.openQty || +t.qty || 0;
          const lp = platformOf(t) === "Kite" ? liveBySym.get(t.stockName) : null;
          const fl = lp ? lp.pnl : t.floatingPnl != null ? +t.floatingPnl : null;
          const st = staleOf(t, kiteLive), m = miss.get(t.id);
          const tw = st || m ? twins.find(p => p.kite.id === t.id) : null; // the same trade, logged by hand (lib/twins.js)
          // A missed close is fixed by the tradebook; typing the exit is the fallback, and only for one closed in full
          const canClose = (t.source === "manual" || !!st) && !tw && !m;
          const badge = m ? (m.kind === "less" ? "Part closed in Kite" : "Closed in Kite") : st?.label;
          return (
            <div key={t.id} className="list-row" style={{ flexWrap: "wrap" }}>
              <div style={{ minWidth: 0, flex: "1 1 180px" }}>
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}><span className="row-title">{labelOf(t)}</span><Badge color={C.textM}>{t.direction}</Badge>{badge && <Badge color={C.amber}>{badge}</Badge>}</div>
                <div className="row-meta tnum">{codeOf(t) ? `${codeOf(t)} · ` : ""}{accountName(settings, platformOf(t))} · {qtyOpen} @ {px(t.entry, isUsd(t))} · {t.carriedIn ? `held before ${fmtDay(t.date)}` : `since ${fmtDay(t.date)}`}{slText(t)}{+t.target > 0 ? ` · target ${px(t.target, isUsd(t))}` : ""}</div>
              </div>
              <div className="row" style={{ gap: 10, marginLeft: "auto" }}>
                <div style={{ textAlign: "right" }}>
                  <div className="tnum" style={{ fontSize: 14, fontWeight: 650, color: fl == null ? C.textD : tone(fl) }}>{fl == null ? "—" : amt(fl, disp, { signed: true, cur: lp ? "₹" : isUsd(t) ? "$" : "₹" })}</div>
                  <div className="row-meta">{lp && !m ? `LTP ${px(lp.last)} · ${syncedLabel}` : m?.kind === "less" ? `Kite holds ${(+m.kiteQty).toLocaleString("en-IN")} of ${(+m.qty).toLocaleString("en-IN")}` : st || m ? "exit missing" : t.source === "manual" ? "manual" : "from import"}</div>
                </div>
                {/* One tap to breakeven while it's in profit (not already at breakeven or better) */}
                {onSetStop && !st && !m && fl != null && fl > 0 && +t.entry > 0 && !stopLocked(t) && closing !== t.id && stopping !== t.id && <Btn size="sm" variant="ghost" data-breakeven onClick={() => onSetStop(t.id, { stopNow: String(t.entry) })}>Breakeven</Btn>}
                {onSetStop && !st && !m && closing !== t.id && stopping !== t.id && <Btn size="sm" variant="ghost" data-add-stop-btn onClick={() => { setStopping(t.id); setClosing(null); }}>{+stopNowOf(t) > 0 ? "Move stop" : "Add stop"}</Btn>}
                {t.source === "manual" && onEditManual && closing !== t.id && <IconBtn icon="edit" label={`Edit ${labelOf(t)}`} className="sm" onClick={() => onEditManual(t)} />}
                {canClose && closing !== t.id && <Btn size="sm" variant={st ? "accent" : "ghost"} onClick={() => { setClosing(t.id); setStopping(null); setExitPx(""); setExitDt(st?.date || today()); }}>Close</Btn>}
                {m && onUpload && <Btn size="sm" variant="accent" icon="upload" data-upload-tradebook onClick={onUpload}>Upload tradebook</Btn>}
              </div>
              {m?.kind === "gone" && !tw && closing !== t.id && (
                <p className="nsf-hint" style={{ flexBasis: "100%", margin: "2px 0 0", textAlign: "right" }}>
                  <button type="button" className="link-btn" data-type-exit onClick={() => { setClosing(t.id); setStopping(null); setExitPx(""); setExitDt(m.exitDate); }}>No CSV? Type the exit</button>
                </p>
              )}
              {tw && <LoggedTwin pair={tw} onFold={onFoldLogged} onDelete={onDeleteTrade} />}
              {stopping === t.id && <AddStop t={t} autoFocus money={(n) => amt(n, disp, { cur: isUsd(t) ? "$" : "₹" })} onSave={(id, v) => { onSetStop(id, v); setStopping(null); }} onCancel={() => setStopping(null)} />}
              {closing === t.id && (
                <form className="stack" style={{ flexBasis: "100%", gap: 8, marginTop: 4 }}
                  onSubmit={(e) => { e.preventDefault(); if (!pxOk(exitPx)) return; if (st) onSettle(t, exitPx, exitDt, st.kind); else onCloseManual(t, exitPx, exitDt); setClosing(null); }}>
                  {st && <p className="nsf-hint">{st.kind === "expired" ? "Enter the final settlement price from your contract note or Console P&L. " : m ? `Kite last showed this on ${fmtDay(m.from)}. The tradebook has its real exit; typed here, the price and day are your best guess. ` : "If you closed it with a normal trade, uploading the tradebook CSV up to today fixes it exactly. Otherwise enter your exit here. "}This adds the missing exit.
                    {st.kind === "gone" && onDeleteTrade && <> Already logged it by hand? <button type="button" className="link-btn" onClick={() => { setClosing(null); onDeleteTrade(t); }}>Delete this copy</button></>}</p>}
                  <div className="row" style={{ flexWrap: "wrap", alignItems: "flex-end", gap: 8 }}>
                    <Input label={st?.kind === "expired" ? "Settlement price" : "Exit price"} type="number" value={exitPx} onChange={e => setExitPx(e.target.value)} placeholder="0.00" wrapStyle={{ flex: "1 1 120px" }} autoFocus />
                    <Input label="Exit date" type="date" value={exitDt} onChange={e => setExitDt(e.target.value)} wrapStyle={{ flex: "1 1 140px" }} />
                    <div className="row" style={{ gap: 6 }}>
                      <Btn type="submit" variant="primary" disabled={!pxOk(exitPx) || !exitDt}>Close trade</Btn>
                      <Btn variant="quiet" onClick={() => setClosing(null)}>Cancel</Btn>
                    </div>
                  </div>
                </form>
              )}
            </div>
          );
        };
        if (!ideas) return shown.map(row);
        return ideasOf(shown).map(g => {
          const known = g.trades.map(liveOf).filter(v => v != null), mtm = known.reduce((x, v) => x + v, 0);
          const risks = g.trades.filter(t => !stopLocked(t)).map(yourRiskNowOf), toStops = risks.filter(r => r != null).reduce((x, r) => x + r, 0);
          return (
            <div key={g.key} className="idea" data-idea={g.key}>
              <div className="idea-head">
                <span><b>{g.name}</b> <span className="faint">{g.side}</span><span className="faint"> · {g.trades.length} position{g.trades.length !== 1 ? "s" : ""}</span></span>
                <span className="tnum">{known.length > 0 && <b style={{ color: tone(mtm) }}>{amt(mtm, disp, { signed: true })}</b>}{toStops > 0 && <span className="faint"> · {amt(toStops, disp)} to stop{risks.length !== 1 ? "s" : ""}</span>}</span>
              </div>
              {g.trades.map(row)}
            </div>
          );
        });
        })()}
        {ordered.length > shown.length && (
          <div style={{ textAlign: "center", paddingTop: 10 }}><Btn size="sm" variant="ghost" onClick={() => setShowAll(true)}>Show all {ordered.length}</Btn></div>
        )}
        {extra.map(p => (
          <div key={"k-" + p.sym} className="list-row" data-kite-extra={p.sym}>
            <div style={{ minWidth: 0 }}>
              <div className="row" style={{ gap: 8 }}><span className="row-title">{p.sym}</span><Badge color={C.textM}>{p.qty > 0 ? "Long" : "Short"}</Badge></div>
              <div className="row-meta tnum">Kite · {Math.abs(p.qty)} @ {px(p.avg)} · {p.product} · not in your trade history yet</div>
            </div>
            <div className="row" style={{ gap: 10, marginLeft: "auto" }}>
              <div style={{ textAlign: "right" }}>
                <div className="tnum" style={{ fontSize: 14, fontWeight: 650, color: tone(p.pnl) }}>{amt(p.pnl, disp, { signed: true })}</div>
                <div className="row-meta">LTP {px(p.last)} · {syncedLabel}</div>
              </div>
              {missedLive.has(p.sym) && onUpload && <Btn size="sm" variant="accent" icon="upload" data-upload-tradebook onClick={onUpload}>Upload tradebook</Btn>}
            </div>
          </div>
        ))}
      </div>
      <HoldToPlan early={early} />
    </Card>
  );
}


// While a trade is open is when the doubt hits: the plan, and the evidence for holding to it
function HoldToPlan({ early }) {
  const told = early && early.answered > 0;
  return (
    <p className="hold-plan" data-hold-plan>
      <Icon name="target" size={15} />
      <span><b>Hold to plan:</b> let your stop or your target close it.{told
        ? ` After your early exits so far, price went on to your target ${early.toTarget}× and to your stop ${early.toStop}×.${early.diffR > 0.05 ? ` Getting out early has cost you ${early.diffR.toFixed(1)}R.` : early.diffR < -0.05 ? ` Getting out early has saved ${(-early.diffR).toFixed(1)}R so far.` : ""}`
        : " Getting out before either is flagged, and the review asks what price did next."}</span>
    </p>
  );
}

// Your constant leak, measured: early exits against what price did after you got out (lib/review.js)
function EarlyExitsCard({ st, money, pName, onOpenTrades }) {
  const cost = st.diffR > 0.05, saved = st.diffR < -0.05;
  return (
    <Card title="Early exits" sub={st.n ? `Out before your stop or target · ${pName}` : `None flagged ${pName}`} toneColor={cost ? C.red : undefined}
      aside={st.answered > 0 && <div className="tnum" style={{ fontSize: 17, fontWeight: 700, color: cost ? C.red : saved ? C.green : C.textM }}>{cost ? "−" : saved ? "+" : ""}{Math.abs(st.diffR).toFixed(1)}R</div>}>
      <div data-early-exits={st.n}>
        {!st.n ? <p className="nsf-hint">A trade is flagged here when you close a loser before its stop, or a winner well short of its target. Record your stop on each trade so it can tell.</p> : (
          <>
            <div className="g3-fixed" style={{ gap: 8 }}>
              <Stat size="sm" label="Went to target" value={String(st.toTarget)} color={st.toTarget ? C.amber : undefined} sub="the exit cost you" />
              <Stat size="sm" label="Went to stop" value={String(st.toStop)} color={st.toStop ? C.green : undefined} sub="the exit saved you" />
              <Stat size="sm" label="Neither" value={String(st.neither)} sub="no difference" />
            </div>
            {st.answered > 0 && (
              <p style={{ margin: "14px 0 0", fontSize: 14, lineHeight: 1.5 }}>
                {cost ? <>Holding to your plan would have made <b className="tnum" style={{ color: C.red }}>{st.diffR.toFixed(1)}R more ({money(st.diffMoney)})</b> on {st.answered} early exit{st.answered !== 1 ? "s" : ""}.</>
                  : saved ? <>Your early exits saved <b className="tnum" style={{ color: C.green }}>{(-st.diffR).toFixed(1)}R ({money(-st.diffMoney)})</b> on {st.answered} trade{st.answered !== 1 ? "s" : ""} so far. Keep answering: a handful can be luck.</>
                  : <>On {st.answered} early exit{st.answered !== 1 ? "s" : ""} it evens out so far.</>}
              </p>
            )}
            {st.unanswered > 0 && <p className="nsf-hint" style={{ marginTop: 8 }}>{st.unanswered} still need{st.unanswered === 1 ? "s" : ""} "After you got out, price…" <button type="button" className="link-btn" onClick={onOpenTrades}>Answer in Trades</button></p>}
            {st.assumed > 0 && <p className="nsf-hint" style={{ marginTop: 6 }}>{st.assumed} had no target recorded, so holding counts as twice what {st.assumed === 1 ? "it" : "each"} risked.</p>}
            <p className="nsf-hint" style={{ marginTop: 8 }}>{st.cuts} loser{st.cuts !== 1 ? "s" : ""} cut before the stop · {st.winners} winner{st.winners !== 1 ? "s" : ""} closed short. What works: place the stop and target as orders when you enter (a GTT OCO on Kite, SL and TP on MT5), then close the chart.</p>
          </>
        )}
      </div>
    </Card>
  );
}

// What really reached you. Personal view: trading on your own accounts plus prop payouts, less prop fees.
// Prop views: payouts and fees, and the profit still sitting in each funded account (only your split of it is yours).
// Prop money for a view (null when the view has nothing to do with prop firms)
const propMoneyFor = (view, settings, allTrades, from, to) => {
  if (view.kind !== "personal" && view.kind !== "prop") return null;
  const ids = view.kind === "personal" ? null : view.accounts.filter(a => a.kind === "prop").map(a => a.id);
  if (ids && !ids.length) return null;
  const pm = propMoney(settings, allTrades, { ids, from, to });
  return pm.accounts.some(a => !a.archived || a.pnl) || pm.any ? pm : null;
};
function MoneyCard({ pm, pName, disp, openAccounts }) {
  const rs = { ...disp, cur: "₹" };
  const m = (n, o) => amt(n, rs, o);
  const u = (n) => disp.mode === "hidden" ? "•••" : fmt(n, "$");
  const unpaid = pm.accounts.filter(a => a.unpaid > 0);
  // Personal: the top card carries Kite's net; this is the prop line only (payouts − fees) (#77)
  const total = pm.net;
  const line = (label, value, color, sub) => (
    <div className="list-row">
      <div><div style={{ fontSize: 14 }}>{label}</div>{sub && <div className="row-meta">{sub}</div>}</div>
      <span className="tnum" style={{ fontWeight: 650, color }}>{value}</span>
    </div>
  );
  return (
    <Card title="Prop money" sub={`What reached you · ${pName}`}
      aside={<div className="tnum" style={{ fontSize: 17, fontWeight: 700, color: tone(total) }}>{Math.abs(total) >= 0.5 ? m(total, { signed: true }) : "—"}</div>}>
      {line("Prop payouts", pm.payouts ? m(pm.payouts, { signed: true }) : "—", pm.payouts ? C.green : C.textD)}
      {line("Prop fees", pm.fees ? m(-pm.fees) : "—", pm.fees ? C.red : C.textD, "Challenges and resets")}
      {unpaid.length > 0 && (
        <p className="nsf-hint" style={{ marginTop: 10 }}>
          Still in the account{unpaid.length > 1 ? "s" : ""}: {unpaid.map(a => `${a.name} ${u(a.unpaid)} profit (your ${a.split}% ≈ ${u(a.share)})`).join(" · ")}. It counts once it's paid out.
        </p>
      )}
      {!pm.any && <p className="nsf-hint" style={{ marginTop: 10 }}>Record payouts and challenge fees in <button type="button" className="link-btn" onClick={openAccounts}>Accounts &amp; capital</button> to see what prop trading really made you.</p>}
    </Card>
  );
}

export function Dashboard({ kiteLive, onKiteSync, kiteBusy, trades, allTrades, settings, setSettings, disp, view, capital, allCapital = capital, setAccount, needs = [], onCloseManual, onEditManual, onSettle, missed = null, kiteQuestions = [], onAnswerKite, onNeed, go, onAdd, openAccounts, propStates = [], propActions, twins, onFoldLogged, onDeleteTrade, onSetStop, onSetDelta, exposureLive = null, mtfBuys = [], reviewBar = false, startPeriod = null, insights = false }) {
  // startPeriod: opened on a period for this visit only (the phone strip's Today), leaving the remembered one alone
  const [savedPeriod, setSavedPeriod] = usePersisted("nsf_period", "month");
  const [period, setPeriodNow] = useState(() => startPeriod || savedPeriod);
  // All insights (#84 4b) opens on its book's period and keeps its own choice off Today's
  const setPeriod = (p) => { setPeriodNow(p); if (!insights) setSavedPeriod(p); };
  const [range, setRange] = usePersisted("nsf_range", { from: monthStart(), to: today() });
  // Opens on Overview each visit: open positions and what needs you live there (DB5)
  const [tab, setTab] = useState("overview");
  const [sheet, setSheet] = useState(null); // the top card's "charges" or "flows" sheet (#77)
  const [eqAll, setEqAll] = usePersisted("nsf_eq_all", false); // the equity curve: the period above, or all time (DB2)
  const [breakdownTab, setBreakdownTab] = useState("instrument");
  const [calMonth, setCalMonth] = useState(today().slice(0, 7));
  const isMobile = useIsMobile();

  const propWorld = view.world === "prop";
  // All prop, or a firm: the cockpits of its live accounts
  const overview = view.kind === "prop" && (view.id === PROP || !!view.firm);
  const liveProps = overview ? propStates.filter(x => view.accounts.some(a => a.id === x.acct.id)) : [];
  if (propWorld && !trades.length && !propStates.some(x => x.st)) {
    return (
      <div className="stack" style={{ gap: 16 }}>
        <AccountBar account={view.id} setAccount={setAccount} settings={settings} world="prop" />
        <Card>
          {/* None set up yet (a member's app starts this way): set one up first, so its rules are there for its trades */}
          {!accountsOf(settings).some(a => a.kind === "prop" && !a.archived) ? (
            <Empty icon="layers" title="Your prop accounts" action={<>
              <Btn variant="primary" icon="plus" onClick={() => openAccounts?.()}>Add your prop account</Btn>
              <Btn icon="upload" onClick={() => go("import")}>Import an MT5 report</Btn>
            </>}>Add your account (firm, program, size) and this page becomes its cockpit: room left today and to the max-loss line, in losses at your size, progress to the target, and every rule checked. Then bring in its trades.</Empty>
          ) : (
          <Empty icon="layers" title="Your prop accounts" action={<>
            <Btn variant="primary" icon="upload" onClick={() => go("import")}>Import an MT5 report</Btn>
            <Btn icon="plus" onClick={onAdd}>Add a trade</Btn>
          </>}>Import an account's MT5 history and this page becomes its cockpit: room left today and to the max-loss line, in losses at your size, progress to the target, and every rule checked.</Empty>
          )}
        </Card>
      </div>
    );
  }
  // No trades yet (a fresh copy): your capital first, so risk per trade and R are right from the first trade. Asked even
  // when one is there, since a new copy starts on the default capital, not yours (ST5)
  const firstRun = !propWorld;
  if (!allTrades.some(t => !isPlan(t))) {
    // Prop, an account set up and no trades yet (a member's first day): its cockpit with the rules, then its trades
    if (propWorld) {
      const one = view.kind === "prop" && view.accounts.length === 1 ? propStates.find(x => x.acct.id === view.accounts[0].id) || null : null;
      const live = one ? [] : propStates.filter(x => x.st && (view.id === PROP || view.accounts.some(a => a.id === x.acct.id)));
      return (
        <div className="stack" style={{ gap: 16 }}>
          <AccountBar account={view.id} setAccount={setAccount} settings={settings} world="prop" />
          {one?.st ? <Cockpit acct={one.acct} st={one.st} disp={disp} actions={propActions} />
            : live.length > 0 && <section aria-label="Prop accounts" className="cockpit-grid">{live.map(x => <CockpitMini key={x.acct.id} acct={x.acct} st={x.st} disp={disp} onOpen={setAccount} />)}</section>}
          <Card>
            <Empty icon="upload" title="Bring in its trades" action={<>
              <Btn variant="primary" icon="upload" onClick={() => go("import")}>Import trades</Btn>
              <Btn icon="plus" onClick={onAdd}>Add a trade</Btn>
            </>}>Import the account's MT5 report (on a laptop: MT5 → History → Report), or add trades by hand. The cockpit fills in as they come: P&amp;L, discipline and what each setup really earns.</Empty>
          </Card>
        </div>
      );
    }
    return (
      <Card>
        <Empty icon="zap" title="Welcome to NSF²" action={<>
          {firstRun && openAccounts && <Btn variant="primary" icon="layers" onClick={() => openAccounts()} data-first-capital>Set your capital</Btn>}
          <Btn variant={firstRun && openAccounts ? undefined : "primary"} icon="upload" onClick={() => go("import")}>Import Kite tradebook</Btn>
          <Btn icon="plus" onClick={onAdd}>Add a trade</Btn>
        </>}>{firstRun && openAccounts ? <>Start with your capital in Accounts &amp; capital, so risk per trade and R are right from the first trade. Then bring in your trades and this page turns into your weekly mirror: P&amp;L, discipline and what each setup really earns.</> : <>Bring in your trades and this page turns into your weekly mirror: P&L, discipline, fear cost and what each setup really earns.</>}</Empty>
      </Card>
    );
  }

  const closedTrades = trades.filter(isClosed);
  const [rFrom, rTo] = periodRange(period, range);
  const filtered = closedTrades.filter(t => { const d = closedDate(t); return d >= rFrom && d <= rTo; });
  const net = (t) => netOf(t); // the view's currency: ₹ for your own accounts, $ for prop accounts
  const usdView = view.cur === "$";
  // % of capital: for your own money, the capital at the start of the period (plus money added or taken out during it)
  const capBase = usdView && view.world === "prop" ? disp.cap : capital.periodBase(rFrom, rTo); // Exness: its own capital
  const d = { ...disp, cap: capBase };

  // ── KPIs ──
  const totalNet = filtered.reduce((s, t) => s + net(t), 0);
  const totalGross = filtered.reduce((s, t) => s + grossOf(t), 0);
  const totalCharges = filtered.reduce((s, t) => s + costsOf(t), 0); // charges & taxes (₹), or commission & swap ($)
  const wins = filtered.filter(t => net(t) > 0);
  const losses = filtered.filter(t => net(t) < 0);
  const winSum = wins.reduce((s, t) => s + net(t), 0);
  const lossSum = Math.abs(losses.reduce((s, t) => s + net(t), 0));
  const winRate = filtered.length ? wins.length / filtered.length * 100 : null;
  const avgWin = wins.length ? winSum / wins.length : null;
  const avgLoss = losses.length ? lossSum / losses.length : null;
  const profitFactor = lossSum > 0 ? winSum / lossSum : wins.length ? Infinity : null;
  const expectancy = filtered.length ? totalNet / filtered.length : null;

  // ── Discipline ──
  const cleanTrades = filtered.filter(t => activeFlagsOf(t).length === 0);
  const flaggedTrades = filtered.filter(t => activeFlagsOf(t).length > 0);
  const adherence = filtered.length ? cleanTrades.length / filtered.length * 100 : null;
  const cleanPnl = cleanTrades.reduce((s, t) => s + net(t), 0);
  const flaggedPnl = flaggedTrades.reduce((s, t) => s + net(t), 0);
  const cleanWR = cleanTrades.length ? cleanTrades.filter(t => net(t) > 0).length / cleanTrades.length * 100 : 0;
  const flaggedWR = flaggedTrades.length ? flaggedTrades.filter(t => net(t) > 0).length / flaggedTrades.length * 100 : 0;
  const discStreak = cleanStreakOf(closedTrades); // the sidebar's count, the same way (DB3)

  // ── Fear cost + mood ──
  let leftOnTable = 0, earlyCount = 0, stopLeak = 0, stopCount = 0, tiltLoss = 0, tiltCount = 0;
  const moodAgg = {};
  filtered.forEach(t => {
    const entry = +t.entry, sl = +t.stopLoss, exit_ = +t.exitPrice, qty = +t.qty;
    // at your share of the account (Offline: half), like the P&L it's set against
    const mult = multOf(t) * shareOf(t);
    const isLong = t.direction === "Long";
    const flags = activeFlagsOf(t);
    if (flags.some(f => f.startsWith("Closed early")) && entry && exit_ && t.target) {
      const captured = isLong ? exit_ - entry : entry - exit_;
      const potential = isLong ? +t.target - entry : entry - +t.target;
      if (potential > captured && captured > 0) { leftOnTable += (potential - captured) * qty * mult; earlyCount++; }
    }
    if (flags.includes("SL not followed") && entry && sl && exit_) {
      // the price beyond the stop, at your share: the charges a stopped trade pays anyway aren't leak
      const beyond = isLong ? sl - exit_ : exit_ - sl;
      if (beyond > 0) { stopLeak += beyond * qty * mult; stopCount++; }
    }
    const isTilt = t.reentryVerdict === "tilt" || (flags.some(f => f.startsWith("Tilt re-entry")) && t.reentryVerdict !== "genuine");
    if (isTilt && net(t) < 0) { tiltLoss += -net(t); tiltCount++; }
    if (t.mood) {
      const m = moodAgg[t.mood] = moodAgg[t.mood] || { rSum: 0, rCount: 0, pnl: 0, n: 0 };
      const r = rOf(t);
      if (r != null) { m.rSum += r; m.rCount++; }
      m.pnl += net(t); m.n++;
    }
  });
  const missedCount = +settings.missedSetups || 0;
  const totalFear = leftOnTable + stopLeak + tiltLoss;

  // ── Streaks ──
  const chrono = [...closedTrades].sort((a, b) => cmp(closedDate(a), closedDate(b)) || cmp(closedAt(a), closedAt(b))); // as the sidebar's runs (DB3)
  let maxWin = 0, maxLoss = 0, w = 0, l = 0;
  chrono.forEach(t => { if (net(t) > 0) { w++; l = 0; maxWin = Math.max(maxWin, w); } else { l++; w = 0; maxLoss = Math.max(maxLoss, l); } });
  const curStreak = w > 0 ? w : -l;

  // ── Equity: the period picked above (like every figure here), or all time with the switch (DB2) ──
  const eqWhole = eqAll || period === "all";
  const equityData = [];
  for (const t of eqWhole ? chrono : chrono.filter(t => { const d = closedDate(t); return d >= rFrom && d <= rTo; }))
    equityData.push({ date: closedDate(t), pnl: (equityData.length ? equityData[equityData.length - 1].pnl : 0) + net(t) });
  const running = equityData.length ? equityData[equityData.length - 1].pnl : 0;
  const drawdown = maxDrawdown(equityData);
  const equityChart = thinSeries(equityData, "pnl", 400); // years of trades draw as fast as a month
  // A handful of evenly spaced dates for the axis, so the chart doesn't measure a label for every point
  const tickCount = isMobile ? 4 : 7;
  const eqTicks = equityChart.length > 1 ? [...new Set(Array.from({ length: tickCount }, (_, i) => equityChart[Math.round(i * (equityChart.length - 1) / (tickCount - 1))].date))] : [];

  // ── Calendar (all closed trades — the month arrows pick the month) ──
  const calData = {};
  closedTrades.forEach(t => { const d = closedDate(t); if (d) calData[d] = (calData[d] || 0) + net(t); });
  const [calY, calM] = calMonth.split("-").map(Number);
  const daysInMonth = new Date(calY, calM, 0).getDate();
  const lead = (new Date(calY, calM - 1, 1).getDay() + 6) % 7; // Monday-first
  const monthTotal = Object.entries(calData).filter(([d]) => d.startsWith(calMonth)).reduce((s, [, v]) => s + v, 0);
  const monthDays = Object.keys(calData).filter(d => d.startsWith(calMonth));

  // ── Weeks ──
  const ws0 = weekStart();
  const weeks = Array.from({ length: 6 }, (_, i) => {
    const ws = addDays(ws0, -7 * i), we = addDays(ws, 7);
    const wt = closedTrades.filter(t => closedDate(t) >= ws && closedDate(t) < we);
    return { label: i === 0 ? "This week" : i === 1 ? "Last week" : fmtDay(ws), pnl: wt.reduce((a, t) => a + net(t), 0), n: wt.length };
  }).reverse();
  const maxWeek = Math.max(1, ...weeks.map(x => Math.abs(x.pnl)));

  // ── Breakdown ──
  const keyFns = {
    instrument: t => instrumentKey(t) || "—", // one row per market: SILVERM26NOVFUT and a hand-logged Silver Mini together (JR1)
    setup: t => t.setupTag || "No setup",
    segment: t => isUsd(t) ? "Prop (USD)" : SEGMENT_NAMES[segOf(t)] || "Other",
    account: t => accountName(settings, platformOf(t)),
  };
  const bd = {};
  filtered.forEach(t => {
    const k = keyFns[breakdownTab](t);
    // a market is named as you'd say it (Gold Mini, Tata Motors as you wrote it), grouped by its key
    const b = bd[k] = bd[k] || { n: 0, w: 0, pnl: 0, label: breakdownTab === "instrument" ? marketOf(t) : k };
    b.n++; if (net(t) > 0) b.w++; b.pnl += net(t);
  });
  const bdRows = Object.entries(bd).sort((a, b) => b[1].pnl - a[1].pnl);
  const bdMax = Math.max(1, ...bdRows.map(([, d]) => Math.abs(d.pnl)));

  const bySetup = {};
  filtered.forEach(t => {
    const k = t.setupTag || "No setup";
    const b = bySetup[k] = bySetup[k] || { n: 0, w: 0, pnl: 0, rSum: 0, rCount: 0 };
    b.n++; if (net(t) > 0) b.w++; b.pnl += net(t);
    const r = rOf(t); if (r != null) { b.rSum += r; b.rCount++; }
  });
  const setupRows = Object.entries(bySetup).sort((a, b) => b[1].pnl - a[1].pnl);

  // ── R distribution: each trade's result in its own R (1% of the capital behind it; prop, the risk planned at entry,
  // #84 3e), in steps of what you usually risk in that same R (a prop trade risks its planned 1R by definition) ──
  const riskedRs = filtered.map(t => isPropTrade(t) ? 1 : riskedROf(t)).filter(r => r > 0).sort((a, b) => a - b);
  const step = riskedRs.length ? Math.max(0.25, Math.round(riskedRs[Math.floor(riskedRs.length / 2)] * 4) / 4) : 1;
  const rl = (x) => `${x < 0 ? "−" : ""}${+Math.abs(x).toFixed(2)}`;
  const buckets = [[-Infinity, -2], [-2, -1], [-1, 0], [0, 1], [1, 2], [2, 3], [3, Infinity]].map(([a, b]) => ({
    min: a * step, max: b * step, color: b <= 0 ? C.red : C.green, n: 0, strong: a <= -2 || a >= 2,
    label: a === -Infinity ? `≤ ${rl(-2 * step)}R` : b === Infinity ? `≥ ${rl(3 * step)}R` : `${rl(a * step)} to ${rl(b * step)}R`,
  }));
  let rCounted = 0;
  filtered.forEach(t => { const r = rOf(t); if (r == null) return; rCounted++; (buckets.find(b => r > b.min && r <= b.max) || buckets[0]).n++; });
  const maxBucket = Math.max(1, ...buckets.map(b => b.n));

  // ── Monthly consistency ──
  const byMonth = {};
  closedTrades.forEach(t => { const m = closedDate(t).slice(0, 7); if (m) byMonth[m] = (byMonth[m] || 0) + net(t); });
  const months = Object.entries(byMonth).sort((a, b) => cmp(a[0], b[0]));
  const profitableMonths = months.filter(([, p]) => p > 0).length;

  const flagCounts = {};
  filtered.forEach(t => activeFlagsOf(t).forEach(f => { const k = flagLabel(f); flagCounts[k] = (flagCounts[k] || 0) + 1; }));
  const flagEntries = Object.entries(flagCounts).sort((a, b) => b[1] - a[1]);

  const pName = periodName(period, range);
  const money = (n, o) => amt(n, d, o);
  const hasOpen = trades.some(isOpen) || !!kiteLive?.positions?.length;
  const hasCeiling = !usdView && +settings.weeklyCeilingPct > 0 && allCapital.on(weekStart()) > 0; // the ceiling is on all your own money
  const pm = propMoneyFor(view, settings, allTrades, rFrom, rTo);

  // Running net P&L inside the selected period, for the hero sparkline
  const periodCurve = [];
  [...filtered].sort((a, b) => cmp(closedDate(a), closedDate(b)) || cmp(closedAt(a), closedAt(b)))
    .forEach(t => periodCurve.push({ v: (periodCurve.length ? periodCurve[periodCurve.length - 1].v : 0) + net(t) }));
  if (periodCurve.length) periodCurve.unshift({ v: 0 });
  // Kite's own book (#77): the period's account charges (AMC, Kite Connect, account fees, delayed-payment interest) are
  // a trading cost, off the net with the trades' own; money in and out shown beside it. Personal views with Kite only.
  const withKite = !usdView && view.world !== "prop" && view.accounts.some(a => a.id === "Kite");
  const book = withKite ? kiteBookOf(ledgerOf(settings), rFrom, rTo) : null;
  const acctCharges = book?.charges || 0;
  const toInv = (book?.transfers || []).filter(f => f.kind !== "out").reduce((x, f) => x + f.v, 0); // trading money into investments (−) or back (+)
  // an investing withdrawal beyond the investing money left in Kite: the rest was trading money withdrawn
  const wdAll = (book?.withdrawals || 0) - (book?.transfers || []).filter(f => f.kind === "out").reduce((x, f) => x + f.v, 0);
  const bookNet = totalNet - acctCharges;
  // Return: time-weighted (TWR, #84 3e). Each day's net on that day's base (a deposit counts from the next day), the
  // days chained, so deposits and withdrawals (and a capital you set) never move it. A refunded charge counts back. A
  // book's own return only once it has its own capital; a day with a result but no capital makes it "not computable"
  // rather than quietly left out. Prop: of the account size, as before.
  const ownBook = view.accounts.length === 1 && view.id !== "All";
  const twr = !filtered.length || usdView ? null : ownBook && !allCapital.split ? { pct: null, days: 0, missing: 0, noOwn: true }
    : twrDetailOf(capital, twrDaily(filtered, book?.chargeList || [], net), rFrom, rTo);
  const retPct = !filtered.length ? null : usdView ? (capBase > 0 ? totalNet / capBase * 100 : null) : twr.pct;
  const tiles = [
    { label: "Win rate", value: winRate, fmtV: v => pct(v), color: winRate == null ? C.textD : winRate >= 55 ? C.green : winRate >= 40 ? undefined : C.amber, sub: filtered.length ? `${wins.length} won · ${losses.length} lost` : "—" }, // L reads as lakh (DB4)
    { label: "Profit factor", value: profitFactor === Infinity ? null : profitFactor, fmtV: v => profitFactor === Infinity ? "∞" : v == null ? "—" : v.toFixed(2), color: profitFactor == null ? C.textD : profitFactor >= 1.5 ? C.green : profitFactor >= 1 ? undefined : C.amber, sub: "Wins ÷ losses" },
    { label: "Trades", value: filtered.length, fmtV: v => String(Math.round(v)), sub: `${cleanTrades.length} clean` },
    { label: "Expectancy", value: expectancy, fmtV: v => v == null ? "—" : money(v, { signed: true }), color: expectancy == null ? C.textD : tone(expectancy), sub: "Net per trade" },
    { label: "Average win", value: avgWin, fmtV: v => v == null ? "—" : money(v), color: avgWin == null ? C.textD : C.green, sub: wins.length ? `${wins.length} trade${wins.length !== 1 ? "s" : ""}` : "—" },
    { label: "Average loss", value: avgLoss == null ? null : -avgLoss, fmtV: v => v == null ? "—" : money(v), color: avgLoss == null ? C.textD : undefined, sub: losses.length ? `${losses.length} trade${losses.length !== 1 ? "s" : ""}` : "—" },
  ];
  const single = propWorld && view.kind === "prop" && view.accounts.length === 1 ? propStates.find(x => x.acct.id === view.accounts[0].id) || null : null;
  // A period with nothing closed: one line instead of a page of dashes (DB6), and only the cards that still have something
  const quiet = filtered.length === 0;
  const lastDay = chrono.length ? closedDate(chrono[chrono.length - 1]) : null;
  const showTab = quiet ? "overview" : tab;
  const cap1 = (x) => x.charAt(0).toUpperCase() + x.slice(1);

  // ── The analysis cards (#84 4f): each once, laid out by the Dashboard's sections, or by All insights' questions ──
  // In a quiet period, the cards with nothing to show stay out (DB6)
  const showEq = !quiet || (eqWhole && equityData.length > 0), showCal = !quiet || monthDays.length > 0, showWeeks = !quiet || weeks.some(x => x.n);
  const showStreaks = chrono.length > 0; // no closed trades at all: no "0 wins" card
  const eqCard = showEq && <Card className="span-all" title="Equity curve" sub={`Cumulative ${usdView ? "account" : "net"} P&L · ${eqWhole ? "all time" : pName}${view.id !== "All" ? ` · ${view.label}` : ""}`}
            aside={equityData.length > 0 && <div className="tnum" style={{ fontSize: 15, fontWeight: 650, color: tone(running) }}>{money(running, { signed: true })}</div>}>
            {period !== "all" && <div className="eq-range"><Segmented label="Equity curve range" options={[["period", period === "custom" ? "Dates above" : cap1(pName)], ["all", "All time"]]} value={eqAll ? "all" : "period"} onChange={v => setEqAll(v === "all")} className="inline" /></div>}
            {equityData.length > 1 ? (
              <div style={{ height: 220, marginLeft: -6 }} role="img" aria-label={`Equity curve from ${fmtDay(equityData[0].date)} to ${fmtDay(equityData[equityData.length - 1].date)}, ending at ${money(running, { signed: true })}`}>
                <ResponsiveContainer width="100%" height="100%" initialDimension={CHART_START}>
                  <AreaChart data={equityChart} margin={{ top: 8, right: 26, bottom: 0, left: 0 }}>{/* room for the last date label */}
                    <defs>
                      <linearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={running >= 0 ? C.green : C.red} stopOpacity={0.28} />
                        <stop offset="100%" stopColor={running >= 0 ? C.green : C.red} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="2 6" stroke={C.border} vertical={false} />
                    <XAxis dataKey="date" ticks={eqTicks} interval={0} tick={{ fontSize: 11, fill: C.textD }} tickLine={false} axisLine={false} tickFormatter={d => fmtDay(d)} />
                    <YAxis tick={{ fontSize: 11, fill: C.textD, fontFamily: F_MONO }} tickLine={false} axisLine={false} width={disp.mode === "hidden" ? 8 : 58} tickFormatter={v => disp.mode === "hidden" ? "" : axisAmt(v, d)} />
                    <ReferenceLine y={0} stroke={C.borderH} strokeDasharray="4 4" />
                    <Tooltip cursor={{ stroke: C.borderH }} contentStyle={{ background: C.surface3, border: `1px solid ${C.borderH}`, borderRadius: 10, fontSize: 12, color: C.text }} labelStyle={{ color: C.textM, marginBottom: 2 }}
                      labelFormatter={x => fmtDay(x, { weekday: "short", day: "numeric", month: "short", year: "numeric" })} formatter={(v) => [amt(v, d, { signed: true }), "Cumulative net"]} />
                    <Area type="monotone" dataKey="pnl" stroke={running >= 0 ? C.green : C.red} strokeWidth={2} fill="url(#eqFill)" dot={false} activeDot={{ r: 4, strokeWidth: 0 }} isAnimationActive={equityChart.length < 200} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : <p className="nsf-hint">{eqWhole ? "The curve appears after your second closed trade." : `The curve appears after the second closed trade ${pName}.`}</p>}
            {drawdown.amount > 0 && (() => {
              // Capital at the high: what was in the account(s) then, plus the P&L made up to it (a period's curve starts
              // from the capital at its start)
              // (deposits and withdrawals up to the high included). Prop: the account size.
              const atPeak = usdView && view.world === "prop" ? disp.cap : capital.contributed(drawdown.peakDate || (eqWhole ? (chrono[0] ? closedDate(chrono[0]) : "0000") : rFrom)) + (eqWhole ? 0 : capital.pnlBefore(rFrom));
              const base = atPeak > 0 ? atPeak + drawdown.peak : 0;
              const span = `${drawdown.peakDate ? fmtDay(drawdown.peakDate, { day: "numeric", month: "short", year: "2-digit" }) : "the start"} → ${fmtDay(drawdown.troughDate, { day: "numeric", month: "short", year: "2-digit" })}`;
              return (
                <div className="dd-line" data-stat="Max drawdown">
                  <span>Max drawdown <b className="tnum">{money(-drawdown.amount)}</b>{base > 0 && disp.mode !== "hidden" && !disp.capHidden ? <span className="tnum faint"> ({(drawdown.amount / base * 100).toFixed(1)}% from the high)</span> : null}</span>
                  <span className="faint">{span} · {drawdown.recovered ? "recovered" : drawdown.current > 0 ? <>now <span className="tnum">{money(drawdown.current)}</span> below the high</> : "at a new high"}</span>
                </div>
              );
            })()}
          </Card>;
  const calCard = showCal && <Card title="Calendar" sub={monthDays.length ? <>{monthDays.length} trading day{monthDays.length !== 1 ? "s" : ""} · <span className="tnum" style={{ color: tone(monthTotal) }}>{money(monthTotal, { signed: true })}</span></> : "No closed trades this month"}
            aside={<div className="row" style={{ gap: 2 }}>
              <IconBtn icon="chevL" label="Previous month" className="sm" onClick={() => setCalMonth(shiftMonth(calMonth, -1))} />
              <span style={{ fontSize: 13, fontWeight: 600, minWidth: 92, textAlign: "center" }} aria-live="polite">{new Date(calY, calM - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "numeric" })}</span>
              <IconBtn icon="chevR" label="Next month" className="sm" onClick={() => setCalMonth(shiftMonth(calMonth, 1))} disabled={calMonth >= today().slice(0, 7)} />
            </div>}>
            <div className="cal" role="list" aria-label={`Daily net P&L, ${new Date(calY, calM - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}`}>
              {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <div key={i} className="cal-dow" aria-hidden="true">{d}</div>)}
              {Array.from({ length: lead }).map((_, i) => <div key={"e" + i} aria-hidden="true" />)}
              {Array.from({ length: daysInMonth }).map((_, i) => {
                const day = i + 1;
                const ds = `${calMonth}-${pad2(day)}`;
                const p = calData[ds];
                const has = p !== undefined;
                const label = `${fmtDay(ds, { weekday: "long", day: "numeric", month: "long" })}: ${has ? money(p, { signed: true }) : "no trades"}`;
                return (
                  <div key={day} role="listitem" title={label} className={cx("cal-day", ds === today() && "today", has && (p >= 0 ? "win" : "loss"))}>
                    <span className="sr-only">{label}</span>
                    <span className="d" aria-hidden="true">{day}</span>
                    {has && disp.mode !== "hidden" && <span className="p" aria-hidden="true">{disp.mode === "numbers" ? (p < 0 ? "−" : "+") + fmtAbs(Math.abs(p), "").replace(/\.\d+(?=[KL])/, "") : amt(p, disp, { signed: true }).replace(/(\.\d)\d/, "$1")}</span>}
                  </div>
                );
              })}
            </div>
          </Card>;
  const weeksCard = showWeeks && <Card title="Week by week" sub="Net P&L, last six weeks">
              <div className="stack" style={{ gap: 10 }}>
                {weeks.map(x => (
                  <div key={x.label} className="row" style={{ gap: 10 }}>
                    <span style={{ fontSize: 12, color: C.textM, width: 72, flexShrink: 0 }}>{x.label}</span>
                    <div className="hbar" aria-hidden="true"><span style={{ width: `${Math.abs(x.pnl) / maxWeek * 100}%`, background: x.pnl >= 0 ? C.green : C.red }} /></div>
                    <span className="tnum" style={{ fontSize: 13, fontWeight: 650, color: x.n ? tone(x.pnl) : C.textD, width: 78, textAlign: "right", flexShrink: 0 }}>{x.n ? money(x.pnl, { signed: true }) : "—"}</span>
                  </div>
                ))}
              </div>
            </Card>;
  const streaksCard = showStreaks && <Card title="Streaks" sub="All time, this account">
              <div className="g3-fixed">
                <Stat size="sm" label="Current" value={chrono.length ? runWords(Math.abs(curStreak), curStreak > 0) : "—"} color={curStreak > 0 ? C.green : curStreak < 0 ? C.amber : C.textD} />
                <Stat size="sm" label="Best run" value={runWords(maxWin, true)} color={C.green} />
                <Stat size="sm" label="Worst run" value={runWords(maxLoss, false)} />
              </div>
            </Card>;
  const adherenceCard = !quiet && <Card title="Adherence" sub={`Trades with no active behaviour flags · ${pName}`}>
            <div className="g2-fixed" style={{ marginBottom: 14 }}>
              <Stat size="lg" label="Clean trades" value={pct(adherence)} color={adherence >= 80 ? C.green : C.amber} sub={`${cleanTrades.length} of ${filtered.length}`} />
              <Stat size="lg" label="Clean streak" value={discStreak} color={discStreak >= 5 ? C.green : C.text} sub="in a row, all time" />
            </div>
            <Meter value={adherence} color={adherence >= 80 ? C.green : C.amber} label="Adherence" />
            {flaggedTrades.length > 0 && (
              <>
                <div className="g2-fixed" style={{ gap: 8, marginTop: 16 }}>
                  <div className="inset" style={{ borderLeft: `3px solid ${C.green}` }}><Stat size="sm" label={`Clean · ${cleanTrades.length}`} value={money(cleanPnl, { signed: true })} color={tone(cleanPnl)} sub={`${cleanWR.toFixed(0)}% win rate`} /></div>
                  <div className="inset" style={{ borderLeft: `3px solid ${C.amber}` }}><Stat size="sm" label={`Flagged · ${flaggedTrades.length}`} value={money(flaggedPnl, { signed: true })} color={tone(flaggedPnl)} sub={`${flaggedWR.toFixed(0)}% win rate`} /></div>
                </div>
                <p className="nsf-hint" style={{ marginTop: 10 }}>{flaggedPnl < cleanPnl ? "Flagged trades are dragging results down — discipline pays." : "Flagged trades held up this period. Small samples can be luck; watch the trend."}</p>
              </>
            )}
          </Card>;
  const earlyCard = !quiet && <EarlyExitsCard st={earlyExitStats(filtered)} money={money} pName={pName} onOpenTrades={() => go("trades")} />;
  const fearCard = !quiet && <Card title="Fear cost" sub="What your three fear patterns cost you" toneColor={totalFear > 0 ? C.red : undefined}
            aside={totalFear > 0 && <div className="tnum" style={{ fontSize: 17, fontWeight: 700, color: C.red }}>{money(-totalFear)}</div>}>
            <div>
              {tiltLoss > 0 && <div className="list-row"><div><div style={{ fontSize: 14 }}>Tilt re-entries after a stop</div><div className="row-meta">{tiltCount} re-entr{tiltCount !== 1 ? "ies" : "y"} that lost</div></div><span className="tnum" style={{ fontWeight: 650 }}>{money(-tiltLoss)}</span></div>}
              {leftOnTable > 0 && <div className="list-row"><div><div style={{ fontSize: 14 }}>Cutting winners early</div><div className="row-meta">{earlyCount} trade{earlyCount !== 1 ? "s" : ""} closed short of target</div></div><span className="tnum" style={{ fontWeight: 650, color: C.amber }}>{money(-leftOnTable)}</span></div>}
              {stopLeak > 0 && <div className="list-row"><div><div style={{ fontSize: 14 }}>Ignoring stops</div><div className="row-meta">{stopCount} trade{stopCount !== 1 ? "s" : ""} lost beyond the planned stop</div></div><span className="tnum" style={{ fontWeight: 650 }}>{money(-stopLeak)}</span></div>}
              <div className="list-row">
                <div><div style={{ fontSize: 14 }}>Setups missed from hesitation</div><div className="row-meta">Tap + each time you skip a valid setup</div></div>
                <div className="row" style={{ gap: 4 }}>
                  <IconBtn icon="chevD" label="Remove one missed setup" className="sm outlined" onClick={() => setSettings({ ...settings, missedSetups: Math.max(0, missedCount - 1) })} disabled={missedCount === 0} />
                  <span className="tnum" style={{ minWidth: 28, textAlign: "center", fontWeight: 700 }} aria-live="polite" aria-label={`${missedCount} missed setups`}>{missedCount}</span>
                  <IconBtn icon="plus" label="Log a missed setup" className="sm outlined" onClick={() => setSettings({ ...settings, missedSetups: missedCount + 1 })} />
                </div>
              </div>
            </div>
            {totalFear === 0 && <p className="nsf-hint" style={{ marginTop: 10 }}>No fear leaks detected {pName}. They show up once stops and targets are recorded.</p>}
          </Card>;
  const flagsCard = !quiet && <Card title="Behaviour flags" sub={flagEntries.length ? `${flaggedTrades.length} trade${flaggedTrades.length !== 1 ? "s" : ""} flagged ${pName}` : `Nothing flagged ${pName}`}
            aside={flagEntries.length > 0 && <Btn size="sm" variant="ghost" onClick={() => go("trades")}>Review</Btn>}>
            {flagEntries.length ? (
              <div className="row" style={{ flexWrap: "wrap" }}>
                {flagEntries.map(([f, n]) => <Badge key={f} color={C.amber}><span className="tnum">{n}×</span> {f}</Badge>)}
              </div>
            ) : <div className="row" style={{ color: C.green, fontSize: 14 }}><Icon name="shield" /> Clean period.</div>}
          </Card>;
  const mistakesCard = !quiet && (() => {
            const tags = {};
            // every mistake on a trade: a trade with two counts under both
            filtered.forEach(t => { for (const k of mistakesOf(t)) { const m = tags[k] = tags[k] || { n: 0, pnl: 0 }; m.n++; m.pnl += net(t); } });
            const top = Object.entries(tags).sort((a, b) => b[1].n - a[1].n || a[1].pnl - b[1].pnl).slice(0, 5);
            // mistakes are logged on the review now (+ Mistake) and counted in Review → Month: this card is for the
            // older tags, and only where some are
            if (!top.length) return null;
            return (
              <Card title="Top mistakes" sub={top.length ? `The mistakes you tagged · ${pName}` : `None tagged ${pName}`} data-top-mistakes>
                {top.length ? top.map(([tag, m]) => (
                  <div key={tag} className="list-row">
                    <div><div style={{ fontSize: 14, fontWeight: 600 }}>{tag}</div><div className="row-meta tnum">{m.n}×</div></div>
                    <span className="tnum" style={{ fontWeight: 650, color: tone(m.pnl) }}>{money(m.pnl, { signed: true })}</span>
                  </div>
                )) : <p className="nsf-hint" style={{ margin: 0 }}>Tag mistakes under More on a trade (as many as happened) to see which ones cost you.</p>}
              </Card>
            );
          })();
  const moodCard = !quiet && <Card title="How you felt → what you made" sub="Tag a mood on each trade to see which state makes money">
            {Object.keys(moodAgg).length ? (
              <div>
                {Object.entries(moodAgg).sort((a, b) => b[1].pnl - a[1].pnl).map(([mood, m]) => {
                  const avgR = m.rCount ? m.rSum / m.rCount : null;
                  return (
                    <div key={mood} className="list-row">
                      <div><div style={{ fontSize: 14, fontWeight: 600 }}>{mood}</div><div className="row-meta">{m.n} trade{m.n !== 1 ? "s" : ""}{avgR != null ? ` · avg ${avgR >= 0 ? "+" : "−"}${Math.abs(avgR).toFixed(2)}R` : ""}</div></div>
                      <span className="tnum" style={{ fontWeight: 650, color: tone(m.pnl) }}>{money(m.pnl, { signed: true })}</span>
                    </div>
                  );
                })}
              </div>
            ) : <p className="nsf-hint">No moods tagged yet. Open a trade in Trades and tap how you felt.</p>}
          </Card>;
  const rCard = !quiet && <Card className="span-all" title="Results in R" sub={rCounted ? `${rCounted} trade${rCounted !== 1 ? "s" : ""} · 1R = 1% of the capital behind each · steps of ${rl(step)}R, what you usually risk` : "Set your capital in Accounts & capital to see results in R"}>
            {rCounted > 0 && (
              <div className="stack" style={{ gap: 8 }}>
                {buckets.map(b => (
                  <div key={b.label} className="row" style={{ gap: 10 }}>
                    <span className="tnum" style={{ fontSize: 12, color: C.textM, width: 96, textAlign: "right", flexShrink: 0 }}>{b.label}</span>
                    <div className="hbar" aria-hidden="true"><span style={{ width: `${b.n / maxBucket * 100}%`, background: b.color, opacity: b.strong ? 1 : 0.7 }} /></div>
                    <span className="tnum" style={{ fontSize: 13, width: 28, textAlign: "right" }}>{b.n}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>;
  const setupCard = !quiet && <Card className="span-all" title="Setup performance" sub={`Net P&L by setup · ${pName}`}>
            <div className="g3" style={{ gap: 8 }}>
              {setupRows.map(([name, d]) => {
                const avgR = d.rCount ? d.rSum / d.rCount : null;
                return (
                  <div key={name} className="inset" style={{ borderLeft: `3px solid ${d.pnl >= 0 ? C.green : C.red}` }}>
                    <div className="between"><span style={{ fontWeight: 650 }}>{name}</span><span className="tnum" style={{ fontWeight: 700, color: tone(d.pnl) }}>{money(d.pnl, { signed: true })}</span></div>
                    <div className="row-meta tnum" style={{ marginTop: 6, display: "flex", gap: 12, flexWrap: "wrap" }}>
                      <span>{d.n} trade{d.n !== 1 ? "s" : ""}</span>
                      <span style={{ color: d.w / d.n >= 0.5 ? C.green : C.amber }}>{Math.round(d.w / d.n * 100)}% win</span>
                      {avgR != null && <span style={{ color: tone(avgR) }}>{avgR >= 0 ? "+" : "−"}{Math.abs(avgR).toFixed(2)}R avg</span>}
                      <span>{money(d.pnl / d.n, { signed: true })}/trade</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>;
  const gradeCard = !quiet && <GradeCard trades={filtered} settings={settings} net={net} money={money} pName={pName} />;
  const biasEdgeCard = !quiet && <BiasEdgeCard settings={settings} trades={filtered} pName={pName} />;
  const breakdownCard = !quiet && <Card title="Breakdown" sub={pName.charAt(0).toUpperCase() + pName.slice(1)}>
            <Segmented label="Group by" options={[["instrument", "Instrument"], ["setup", "Setup"], ["segment", "Segment"], ["account", "Account"]]} value={breakdownTab} onChange={setBreakdownTab} />
            <div style={{ marginTop: 12 }}>
              {bdRows.slice(0, 10).map(([name, d]) => (
                <div key={name} className="list-row" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", rowGap: 6 }}>
                  <div style={{ minWidth: 0 }}><div className="row-title">{d.label}</div><div className="row-meta">{d.n} trade{d.n !== 1 ? "s" : ""} · {Math.round(d.w / d.n * 100)}% win</div></div>
                  <span className="tnum" style={{ fontWeight: 650, color: tone(d.pnl) }}>{money(d.pnl, { signed: true })}</span>
                  <div className="hbar span-all" style={{ height: 4 }} aria-hidden="true"><span style={{ width: `${Math.abs(d.pnl) / bdMax * 100}%`, background: d.pnl >= 0 ? C.green : C.red }} /></div>
                </div>
              ))}
            </div>
          </Card>;
  // Best lists only winners and Worst only losers, so a short period never shows a loss as a best trade (DB8)
  const bestWorstCard = filtered.length >= 2 && (() => {
    const best = [...wins].sort((a, b) => net(b) - net(a)).slice(0, 3), worst = [...losses].sort((a, b) => net(a) - net(b)).slice(0, 3);
    return (
                <Card key="bw" title="Best and worst" sub={cap1(pName)}>
                  {[["Best", best, `No winners ${pName}`], ["Worst", worst, `No losers ${pName}`]].map(([label, list, none]) => (
                    <div key={label} style={{ marginBottom: label === "Best" ? 14 : 0 }} data-best-worst={label}>
                      <div className="nsf-stat-label" style={{ marginBottom: 4 }}>{label}</div>
                      {list.length ? list.map(t => (
                        <div key={t.id} className="list-row">
                          <div style={{ minWidth: 0 }}><div className="row-title">{labelOf(t)}</div><div className="row-meta">{fmtDay(closedDate(t))}{gradeOf(t) ? ` · Grade ${gradeOf(t)}` : ""}</div></div>
                          <span className="tnum" style={{ fontWeight: 650, color: tone(net(t)) }}>{money(net(t), { signed: true })}</span>
                        </div>
                      )) : <p className="nsf-hint" style={{ margin: "4px 0 0" }}>{none}</p>}
                    </div>
                  ))}
                </Card>
    );
  })();
  const chargesCard = !quiet && !usdView && <ChargesCard key="charges" trades={filtered} settings={settings} money={money} hiddenAmt={disp.mode === "hidden"} sub={cap1(pName)} totalGross={totalGross} totalCharges={totalCharges} totalNet={totalNet} />;
  const monthsCard = months.length >= 2 && <Card key="months" title="Monthly consistency" sub={`${profitableMonths} of ${months.length} months profitable · all time`}>
                <div className="between">
                  <div className="tnum" style={{ fontSize: 32, fontWeight: 700, color: profitableMonths / months.length >= 0.7 ? C.green : profitableMonths / months.length >= 0.5 ? C.amber : C.red }}>{Math.round(profitableMonths / months.length * 100)}%</div>
                  <div className="row" style={{ gap: 4, alignItems: "flex-end" }} role="list" aria-label="Last six months">
                    {months.slice(-6).map(([m, p]) => {
                      const label = `${new Date(+m.slice(0, 4), +m.slice(5) - 1).toLocaleDateString("en-GB", { month: "short" })}: ${money(p, { signed: true })}`;
                      return <div key={m} role="listitem" aria-label={label} title={label} style={{ width: 10, height: 34, borderRadius: 4, background: p >= 0 ? C.green : C.red, opacity: 0.85 }} />;
                    })}
                  </div>
                </div>
              </Card>;
  // A grid of cards: each its own cell, a last one left without a partner spans the row (VD3)
  const cardGrid = (cards, start = false) => {
    const list = cards.filter(Boolean), wide = list.map(c => !!c.props?.className?.includes("span-all"));
    // a card spans when it's wide, or when it would sit alone in its row (the last, or the next one wide)
    let col = 0;
    const span = list.map((c, i) => {
      if (wide[i]) { col = 0; return true; }
      const alone = col === 0 && (i === list.length - 1 || wide[i + 1]);
      col = alone ? 0 : (col + 1) % 2;
      return alone;
    });
    return list.length ? <div className="g2" style={start ? { alignItems: "start" } : undefined}>{list.map((c, i) => <div key={i} className={cx("card-cell", span[i] && "span-all")}>{c}</div>)}</div> : null;
  };
  // All insights (#84 4f): every card, by the question it answers
  const INSIGHT_QS = [
    ["edge", "Is there an edge?", [eqCard, monthsCard]],
    ["setups", "Which setups make the money?", [setupCard, gradeCard, biasEdgeCard]],
    ["rules", "Am I following my rules?", [adherenceCard, mistakesCard]],
    ["exits", "How do I exit?", [earlyCard, bestWorstCard]],
    ["risk", "Am I controlling risk?", [rCard, streaksCard]],
    ["when", "When and what works?", [calCard, weeksCard, breakdownCard]],
    ["costs", "What it costs", [chargesCard, fearCard]],
    ["mood", "Mood and flags", [moodCard, flagsCard]],
  ];

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="toolbar">
        {/* All insights (#84 4b) is one book's: its page picked it */}
        {!insights && <AccountBar account={view.id} setAccount={setAccount} settings={settings} world={view.world} />}
        <PeriodTabs value={period} onChange={setPeriod} options={insights ? INSIGHT_PERIODS : undefined} />
      </div>
      {period === "custom" && <RangeBar range={range} setRange={setRange} />}
      {/* The sections up top, where they're seen without scrolling; the act-now cards stay on Overview (DB5) */}
      {!quiet && !insights && <Segmented label="Dashboard section" className="dash-tabs" options={[["overview", "Overview"], ["discipline", "Discipline"], ["breakdown", "Breakdown"]]} value={tab} onChange={setTab} />}

      {single && !insights && <Cockpit acct={single.acct} st={single.st} disp={disp} actions={propActions} stops={dailyIfStopsHit((allTrades || trades).filter(t => isOpen(t) && platformOf(t) === single.acct.id), single.st)} />}
      {propWorld && !single && view.kind === "prop" && view.accounts.length === 1 && (() => { const a = view.accounts[0]; return a.archived ? <p className="nsf-hint">{a.name} is {a.status === "failed" ? "a failed" : a.status === "passed" ? "a passed" : "an archived"} account. Its trades and history stay here.</p> : null; })()}
      {propWorld && overview && !single && !insights && liveProps.length > 0 && (
        <section aria-label="Prop accounts" className="cockpit-grid">
          {liveProps.map(x => <CockpitMini key={x.acct.id} acct={x.acct} st={x.st} disp={disp} onOpen={setAccount} />)}
        </section>
      )}

      {quiet ? (
        <section className="nsf-card empty-period" data-empty-period aria-label={`No closed trades ${pName}`}>
          <span><b>{closedTrades.length ? `No closed trades ${pName}` : "No closed trades yet"}</b>{lastDay && <span className="faint"> · last on {fmtDay(lastDay, { day: "numeric", month: "short", year: lastDay.slice(0, 4) !== today().slice(0, 4) ? "numeric" : undefined })}</span>}</span>
          {period !== "all" && closedTrades.length > 0 && <Btn size="sm" variant="ghost" onClick={() => setPeriod("all")}>Show all time</Btn>}
        </section>
      ) : <>
      {/* Hero: the one number that matters, with its curve */}
      <section className="nsf-card hero" aria-label={`${usdView ? "Account" : "Net"} P&L ${pName}`}>
        <div className="hero-main">
          <div className="nsf-stat-label">{usdView ? <>Account P&amp;L after commission &amp; swap · {pName} · {view.label}</> : <>Net P&amp;L after charges &amp; taxes · {pName}{view.id !== "All" ? ` · ${view.label}` : ""}</>}</div>
          <div className="hero-value tnum" style={{ color: filtered.length ? tone(bookNet) : C.textD }}>
            <AnimatedNumber value={bookNet} format={v => money(v, { signed: true })} />
          </div>
          <div className="hero-sub">
            {filtered.length ? <>
              <span>Gross <span className="tnum">{money(totalGross, { signed: true })}</span></span>
              {usdView ? <span>Commission &amp; swap <span className="tnum">{money(-totalCharges)}</span></span>
                : <button type="button" className="link-btn hero-link" onClick={() => setSheet("charges")} data-hero-charges>Charges &amp; taxes <span className="tnum">{money(-(totalCharges + acctCharges))}</span> ›</button>}
              {/* TWR beside rupees gives your capital away while it's hidden (ST4) */}
              {retPct == null && twr && (twr.missing > 0 || twr.noOwn) && disp.mode !== "hidden" && !disp.capHidden && <span className="faint" data-hero-return="none" title={twr.noOwn ? `Set ${view.label}'s own starting capital in Accounts & capital for its own return` : `${twr.missing} day${twr.missing > 1 ? "s" : ""} with a result had no capital to measure it on`}>{twr.noOwn ? "Return: needs its own capital" : "Return not computable"}</span>}
              {retPct != null && disp.mode !== "hidden" && !disp.capHidden && <span className="tnum" data-hero-return={usdView ? "capital" : "twr"} title={usdView ? undefined : "Time-weighted: deposits and withdrawals don't move it"} style={{ color: tone(retPct) }}>{retPct >= 0 ? "+" : "−"}{Math.abs(retPct).toFixed(2)}%{usdView ? ` of ${view.world === "prop" ? "account size" : "capital"}` : ""}</span>}
            </> : <span>No closed trades {pName}</span>}
            {book && (book.deposits > 0 || wdAll >= 1 || Math.abs(toInv) >= 1) && (
              <button type="button" className="link-btn hero-link" onClick={() => setSheet("flows")} data-hero-flows>
                {[book.deposits > 0 && <span key="d">Deposits <span className="tnum">{money(book.deposits, { signed: true })}</span></span>,
                  wdAll >= 1 && <span key="w">Withdrawals <span className="tnum">{money(-wdAll)}</span></span>,
                  Math.abs(toInv) >= 1 && <span key="i" data-hero-invest>Investments <span className="tnum">{money(toInv, { signed: true })}</span></span>]
                  .filter(Boolean).reduce((a, x, i) => i ? [...a, " · ", x] : [x], [])} ›
              </button>
            )}
          </div>
        </div>
        <div className="hero-chart" aria-hidden="true">
          {periodCurve.length > 1 && (
            <ResponsiveContainer width="100%" height="100%" initialDimension={CHART_START}>
              <AreaChart data={thinSeries(periodCurve, "v", 240)} margin={{ top: 6, right: 0, bottom: 0, left: 0 }} accessibilityLayer={false}>
                <defs><linearGradient id="heroFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={totalNet >= 0 ? C.green : C.red} stopOpacity={0.25} /><stop offset="100%" stopColor={totalNet >= 0 ? C.green : C.red} stopOpacity={0} /></linearGradient></defs>
                <ReferenceLine y={0} stroke={C.borderH} strokeDasharray="3 4" />
                <Area type="monotone" dataKey="v" stroke={totalNet >= 0 ? C.green : C.red} strokeWidth={2} fill="url(#heroFill)" dot={false} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {sheet === "charges" && <ChargesSheet trades={filtered} settings={settings} book={book} money={money} pName={pName} onClose={() => setSheet(null)} />}
      {sheet === "flows" && <FlowsSheet book={book} money={money} pName={pName} onClose={() => setSheet(null)} />}
      {/* Six equal tiles */}
      <div className="tiles" role="list" aria-label="Key numbers">
        {tiles.map(t => (
          <div key={t.label} className="tile" role="listitem" data-stat={t.label}>
            <div className="nsf-stat-label">{t.label}</div>
            <div className="tile-value tnum" style={t.color ? { color: t.color } : undefined}>{t.value == null ? t.fmtV(null) : <AnimatedNumber value={t.value} format={t.fmtV} />}</div>
            <div className="nsf-stat-sub">{t.sub}</div>
          </div>
        ))}
      </div>
      </>}

      {!insights && showTab === "overview" && (() => {
        const runs = propWorld && overview;
        // Your Kite holdings on Personal and Kite (kiteLive only comes for those)
        const inv = !propWorld && kiteLive ? investmentsOf(kiteLive, { settings, fills: mtfBuys }) : null;
        // Your money adds something only once there are prop payouts or fees; without them it repeats the hero (DB7)
        const showMoney = !!pm && (view.kind === "personal" ? pm.payouts > 0 || pm.fees > 0 : pm.any);
        // What you act on (open positions) on the left; where you stand (needs you, ceiling, money) on the right,
        // so neither column runs far past the other (VD3)
        const left = hasOpen || kiteQuestions.length > 0;
        const side = [
          <NeedsYou key="needs" items={needs} onAction={onNeed} besideBar={reviewBar} />,
          hasCeiling && <WeeklyCeiling key="ceiling" trades={allTrades} settings={settings} disp={disp} kiteLive={kiteLive} capital={allCapital} />,
          showMoney && <MoneyCard key="money" pm={pm} pName={pName} disp={disp} openAccounts={openAccounts} />,
          inv?.any && <InvestmentsCard key="inv" inv={inv} disp={disp} onOpen={() => go("invest")} />,
          runs && <RunsCard key="runs" accounts={accountsOf(settings).filter(a => !view.firm || firmOfAccount(a) === view.firm)} ledger={ledgerOf(settings)} disp={disp} onView={setAccount} openAccounts={openAccounts} />,
        ].filter(Boolean);
        return (
          <div className={cx("overview-grid", !left && "no-open", !left && side.length % 2 === 1 && "odd")}>
            {left && (
              <div className="stack" style={{ gap: 16, minWidth: 0 }}>
                {kiteQuestions.length > 0 && <KiteQuestions questions={kiteQuestions} onAnswer={onAnswerKite} onUpload={go ? () => go("import") : undefined} />}
                {hasOpen && <OpenPositions trades={trades} settings={settings} disp={d} onCloseManual={onCloseManual} onEditManual={onEditManual} onSettle={onSettle} onSetStop={onSetStop} kiteLive={kiteLive} onKiteSync={onKiteSync} kiteBusy={kiteBusy} early={earlyExitStats(closedTrades)} twins={twins} onFoldLogged={onFoldLogged} onDeleteTrade={onDeleteTrade} missed={missed} onUpload={go ? () => go("import") : undefined} />}
                {hasOpen && <ExposureCard trades={trades} allTrades={allTrades} view={view} settings={settings} capital={allCapital} kiteLive={exposureLive} disp={d} propStates={propWorld ? propStates : []} onSetStop={onSetStop} onSetDelta={onSetDelta} />}
              </div>
            )}
            <div className="stack side-stack" style={{ gap: 16 }}>{side}</div>
          </div>
        );
      })()}

      {insights && INSIGHT_QS.map(([key, title, cards]) => cards.some(Boolean) && (
        <section key={key} className="stack ins-q" style={{ gap: 12 }} aria-labelledby={`ins-${key}`} data-insights-section={key}>
          <h2 className="sec-h" id={`ins-${key}`}>{title}</h2>
          {cardGrid(cards, true)}
        </section>
      ))}
      {!insights && showTab === "overview" && cardGrid([eqCard, calCard, (showWeeks || showStreaks) && <div className="stack" style={{ gap: 16 }}>{weeksCard}{streaksCard}</div>])}
      {!insights && showTab === "discipline" && cardGrid([adherenceCard, earlyCard, fearCard, flagsCard, mistakesCard, moodCard, rCard], true)}
      {!insights && showTab === "breakdown" && cardGrid([setupCard, gradeCard, biasEdgeCard, breakdownCard, bestWorstCard, chargesCard, monthsCard], true)}
    </div>
  );
}
