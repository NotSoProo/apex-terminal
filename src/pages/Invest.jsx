import { useMemo, useState } from "react";
import { AreaChart, Area, ResponsiveContainer, ReferenceDot, ReferenceLine, XAxis, YAxis } from "recharts";
import { CashRule } from "../components/Investments.jsx";
import { parseHoldingsStatement } from "../lib/investFy.js";
import { investPeriodOf, cashShareOf } from "../lib/investBook.js";
import { INVEST_PERIODS, leverageOf, levLineOf, levText, p2, pctText, useInvestBook } from "./investShared.js";
import { ledgerOf } from "../lib/capital.js";
import { chargeAmt, investmentCharges } from "../lib/kiteBook.js";
import { parseKiteCsv, splitCsvLine } from "../lib/kite.js";
import { readReportFile } from "../lib/mt5.js";
import { spanOfFills } from "../lib/coverage.js";
import { addDays, daysBetween, fmtDay, today } from "../lib/dates.js";
import { amt } from "../lib/money.js";
import { useIsWide, usePersisted } from "../ui/hooks.js";
import { Badge, Btn, Icon, Input, LimitBar, Modal, Segmented } from "../ui/kit.jsx";
import { C, cx, tone } from "../ui/theme.js";

/**
 * Invest (#84 phase 5): one page in the order every book has, Status → Dashboard → Live → Activity → Money, then All
 * insights. Your equity and the MTF position nearest its call; what you made on your own money after interest, with its
 * curve (Console's statements before the daily record began, the record since) and Invest's own return; leverage and
 * the year's sales; the MTF positions and every holding with the 50:50 rule; this month's buys and sales; this month's
 * interest and charges. Activity, the Ledger and Insights are a step down (InvestMore.jsx). Never trading capital or
 * trading P&L. Every figure comes from lib/investFy.js and lib/investBook.js; this page only shows them.
 */
const MONTH = (d) => fmtDay(d, { month: "long" });

export function InvestPage({ settings, setSettings, kiteLive, mtfBuys, fills, trades, ignored, importTradebook, disp, hidden, bring, setBring, openInvest, openSettings }) {
  const book = useInvestBook({ settings, kiteLive, mtfBuys, fills, trades, ignored });
  const { inv, fy, fyFrom, points, firstDaily, interestTo, activity } = book;
  const wide = useIsWide();
  const m = (n, o) => amt(n, { ...disp, cur: "₹" }, { cur: "₹", ...o });
  const onMtf = (sym, patch) => setSettings(s => ({ ...s, mtf: { ...(s.mtf || {}), [sym]: { ...(s.mtf?.[sym] || {}), ...patch } } }));
  const [period, setPeriod] = usePersisted("nsf_invest_period", "fy");
  const p = INVEST_PERIODS.some(([k]) => k === period) ? period : "fy";
  const from = p === "week" ? weekFrom() : p === "month" ? `${today().slice(0, 7)}-01` : fyFrom;
  const pName = p === "week" ? "this week" : p === "month" ? MONTH(today()) : `FY ${fyFrom.slice(0, 4)}–${String(+fyFrom.slice(0, 4) + 1).slice(2)}`;
  const per = useMemo(() => investPeriodOf(points, from), [points, from]);
  const lev = leverageOf(inv), line = levLineOf(settings);
  const near = inv.mtf.list[0] || null;
  const month = today().slice(0, 7);
  const stmt = useMemo(() => investmentCharges(ledgerOf(settings), settings), [settings]);
  const dpMonth = stmt.list.filter(e => (e.kind === "dp" || e.kind === "pledge") && e.date.slice(0, 7) === month).reduce((s, e) => s + chargeAmt(e), 0);
  const thisMonth = activity.list.filter(x => x.date.slice(0, 7) === month);
  const chargesMonth = thisMonth.reduce((s, x) => s + x.charges, 0);
  const anything = inv.any || fy.any;



  return (
    <div className="bk inv" data-invest-page>
      {!anything && <section className="bk-card empty-period" data-invest-empty><span><b>{kiteLive ? "No holdings in Kite yet" : "Holdings show once Kite syncs"}</b><span className="faint"> · your holdings, MTF and what they make after interest show here</span></span></section>}

      {/* ── Status: your equity, the MTF position nearest its call ── */}
      {anything && <section className="bk-card bk-status inv-st" aria-label="Status" data-invest-status>
        <div className="bk-fig" data-invest-equity>
          <span className="lb">{inv.mtf.borrowed > 0 ? "Your equity" : "Holdings"}</span>
          <b className="tnum" style={{ color: inv.yours < 0 ? C.red : undefined }}>{m(inv.mtf.borrowed > 0 ? inv.yours : inv.value)}</b>
          <span className="lb mu" data-investments="sum" title="Holdings less the MTF loan and the interest not yet debited">{inv.mtf.borrowed > 0
            ? <>{m(inv.value)} holdings − {m(inv.mtf.borrowed)} borrowed{inv.owed > 0 ? <> − {m(inv.owed)} interest</> : ""}{inv.exposure ? <> · {inv.exposure.toFixed(1)}× exposure</> : ""}</>
            : "no MTF loan"}</span>
        </div>
        <div className="bk-fig" data-invest-lev>
          <span className="lb">Leverage</span><b className="tnum" style={{ color: line && lev > line ? C.red : undefined }}>{levText(lev)}</b>
          <span className="lb mu">overall · {line ? `your line ${levText(line, 1)}` : "no line set"}</span>
        </div>
        <div className="bk-fig" data-invest-fy-fig>
          <span className="lb">After interest</span><b className="tnum" style={{ color: tone(fy.net) }}>{m(fy.net, { signed: true })}</b><span className="lb mu">this FY</span>
        </div>
        <div className="bk-fig" data-invest-int>
          <span className="lb">Interest</span><b className="tnum">{inv.mtf.any ? m(-inv.mtf.paid.month, { signed: true }) : "—"}</b>
          <span className="lb mu">{MONTH(today())}, {inv.mtf.paid.actualThrough && inv.mtf.paid.actualThrough >= `${month}-01` ? "actual" : "estimated"}</span>
        </div>
        <NearestCall near={near} m={m} openEdit={() => document.querySelector(`[data-mtf-row="${near?.sym}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" })} />
        {inv.mtf.unknown > 0 && <p className="nsf-hint inv-st-note" style={{ color: C.amber }} data-investments="unknown">Not counting the loan on {inv.mtf.unknown} MTF holding{inv.mtf.unknown !== 1 ? "s" : ""}: Kite hasn't given its margin yet. Set its leverage below.</p>}
      </section>}

      <InvestGaps fy={fy} fyFrom={fyFrom} />

      {/* ── Dashboard: after interest on your own money, its curve and return; leverage; what the year's sales made ── */}
      {fy.any && <>
        <div className="bk-sh"><h2>Dashboard</h2><Segmented label="Period" className="bk-period" options={INVEST_PERIODS} value={p} onChange={setPeriod} /></div>
        <InvestDash per={per} pName={pName} m={m} interestTo={interestTo} firstDaily={firstDaily} hidden={hidden} wide={wide} />
        <div className="bk-tiles">
          <div className="bk-card bk-tile" data-stat="Leverage">
            <div><p className="lb">Leverage</p><p className="bk-fig-l tnum">{levText(lev)}</p></div>
            <div className="bk-tile-bar">
              {line ? <LimitBar used={lev > 1 ? (lev - 1) / (line - 1) : 0} label={`Leverage ${levText(lev)} of your ${levText(line, 1)} line`} />
                : <span className="bk-bar" />}
              <p className="lb bk-line" style={{ marginTop: 12, flexWrap: "wrap" }}>
                {inv.mtf.list.filter(x => x.lev).length ? <span className="tnum">{inv.mtf.list.filter(x => x.lev).slice(0, 4).map(x => `${x.sym} ${x.lev.toFixed(1)}×`).join(" · ")}</span> : <span>Nothing borrowed</span>}
                {line ? <span><span className="tnum hi">{levText(line, 1)}</span> your line</span> : <button type="button" className="link-btn" onClick={openSettings} data-invest-set-line>Set your line</button>}
              </p>
            </div>
          </div>
          <button type="button" className="bk-card bk-tile" onClick={() => openInvest("activity")} data-stat="Sold">
            <div><p className="lb">Sold this FY</p><p className="bk-fig-l tnum">{activity.sold.n}</p></div>
            <div className="bk-tile-bar">
              <p className="tnum b" style={{ fontSize: 17, color: tone(activity.sold.net) }} data-invest-sold-net>{activity.sold.n ? m(activity.sold.net, { signed: true }) : "—"}</p>
              <p className="lb bk-line" style={{ marginTop: 6 }}><span>after interest and charges</span><span className="gold">Activity ›</span></p>
            </div>
          </button>
        </div>
      </>}

      {/* ── Live: MTF nearest its call first, then every holding, the pledge and the 50:50 rule ── */}
      {inv.any && <InvestLive inv={inv} settings={settings} onMtf={onMtf} m={m} hidden={hidden} wide={wide} />}

      {/* ── Activity: this month's buys and sales ── */}
      {fy.any && <>
        <div className="bk-sh"><h2>Activity</h2><small>{MONTH(today())}</small><button type="button" className="bk-sh-x gold" onClick={() => openInvest("activity")} data-invest-activity-link>All activity<Icon name="chevR" size={16} /></button></div>
        <div className="bk-card bk-money" data-invest-activity>
          {!thisMonth.length && <p className="nsf-hint" style={{ padding: "14px 18px", margin: 0 }}>Nothing bought or sold in {MONTH(today())}.{activity.list.length ? ` Last: ${activity.list[0].side === "buy" ? "a buy" : "a sale"} of ${activity.list[0].sym} on ${fmtDay(activity.list[0].date)}.` : ""}</p>}
          {thisMonth.slice(0, 6).map(x => <ActivityRow key={`${x.sym}|${x.date}|${x.side}`} x={x} m={m} hidden={hidden} />)}
          {thisMonth.length > 6 && <button type="button" className="bk-row bk-more" onClick={() => openInvest("activity")}>{thisMonth.length - 6} more in {MONTH(today())}<Icon name="chevR" size={16} /></button>}
        </div>
      </>}

      {/* ── Money: this month's interest and charges ── */}
      {anything && <>
        <div className="bk-sh"><h2>Money</h2><small>{MONTH(today())}</small><button type="button" className="bk-sh-x gold" onClick={() => openInvest("ledger")} data-invest-ledger-link>Ledger<Icon name="chevR" size={16} /></button></div>
        <div className="bk-card bk-money" data-invest-money>
          {inv.mtf.any || inv.mtf.paid.month > 0 ? <div className="bk-row" data-invest-money-int>
            <span className="f1"><span className="rt">MTF interest so far</span><span className="rs">{inv.mtf.paid.actualThrough && inv.mtf.paid.actualThrough >= `${month}-01` ? `Actual from the funds statement through ${fmtDay(inv.mtf.paid.actualThrough)}${inv.mtf.paid.estimatedSince > 0 ? ", estimate since" : ""}` : "Estimate · the actual comes with the funds statement at month close"}</span></span>
            <span className="x tnum b" style={{ color: inv.mtf.paid.month > 0 ? C.red : C.textD }}>{m(-inv.mtf.paid.month, { signed: true })}</span>
          </div> : null}
          <div className="bk-row" data-invest-money-dp>
            <span className="f1"><span className="rt">DP and pledge</span><span className="rs">{dpMonth > 0 ? "From the funds statement" : "From the funds statement at month close"}</span></span>
            <span className="x tnum b" style={{ color: dpMonth > 0 ? C.red : C.textD }}>{dpMonth > 0 ? m(-dpMonth, { signed: true }) : "—"}</span>
          </div>
          <div className="bk-row" data-invest-money-charges>
            <span className="f1"><span className="rt">Charges on buys and sales</span><span className="rs">STT, stamp duty, exchange, MTF brokerage and pledges: Zerodha's rate card</span></span>
            <span className="x tnum b" style={{ color: chargesMonth > 0 ? C.red : C.textD }}>{chargesMonth > 0 ? m(-chargesMonth, { signed: true }) : "—"}</span>
          </div>
        </div>
        <p className="nsf-hint" style={{ margin: "0 4px" }}>Never part of your trading P&amp;L, capital or risk per trade. Not your taxable gain: tax counts from the price you paid, and in its own way.</p>
      </>}

      {fy.any && <button type="button" className="bk-card bk-link" onClick={() => openInvest("insights")} data-invest-insights-link>
        <span className="bk-ic gold" aria-hidden="true"><Icon name="bars" size={17} /></span>All insights on Invest<Icon name="chevR" size={18} />
      </button>}

      {bring && <BringIn settings={settings} setSettings={setSettings} importTradebook={importTradebook} fyFrom={fyFrom} onClose={() => setBring(false)} />}
    </div>
  );
}

/** What doesn't add up in the year's figure (#84 4e), each said with what it does to the figure and what fixes it: on
 *  Invest and above the Ledger's year */
export function InvestGaps({ fy, fyFrom }) {
  const eve = addDays(fyFrom, -1);
  const stmtAsk = `Console's holdings statement as on ${fmtDay(eve)}`;
  const gaps = [
    !fy.synced && { key: "sync", title: "Kite's holdings aren't in yet", sub: "Sync Kite: what you still hold, and its change, count from there." },
    fy.odd.length > 0 && { key: "odd", title: `Not what Kite holds: ${fy.odd.map(o => `${o.sym} (Kite ${o.kite}, here ${o.known})`).join(", ")}`,
      sub: `Shares from before this year${fy.start === "statement" ? "" : " (add " + stmtAsk + ")"}, a split or bonus, or shares moved out. ${fy.odd.some(o => o.kite > 0) ? "Its change counts from Kite's average price; one Kite no longer holds isn't counted." : "Not counted."}` },
    fy.preYear && { key: "pre", title: "Trades from before this year count from what you paid", sub: `So part of this year's figure is last year's change. Add ${stmtAsk} in Bring in: the year then starts from that day's close.` },
    fy.unmatched.length > 0 && { key: "sold", title: `Sold more than is known here: ${fy.unmatched.join(", ")}`, sub: `The part sold beyond what's known isn't counted. Bring in the equity tradebook for the days before${fy.start === "statement" ? "" : `, or ${stmtAsk}`}; a split or bonus does this too.` },
  ].filter(Boolean);
  return gaps.map(g => (
    <div key={g.key} className="bk-card bk-alert t-amber" data-invest-gap={g.key}>
      <span className="bk-ic gold" aria-hidden="true"><Icon name="info" size={17} /></span>
      <span className="f1"><span className="rt">{g.title}</span><span className="rs">{g.sub}</span></span>
    </div>
  ));
}
const weekFrom = () => { const d = today(), w = new Date(d + "T00:00:00Z").getUTCDay(); return addDays(d, -((w + 6) % 7)); };

// The status's bar: how far the MTF position nearest its call has fallen from your buy toward it (100% = the call)
function NearestCall({ near, m, openEdit }) {
  if (!near) return <div className="bk-ceiling" data-invest-near="none"><p className="lb">No MTF holdings: nothing can be called.</p></div>;
  if (near.toCall == null) return (
    <div className="bk-ceiling" data-invest-near="unset">
      <div className="lb bk-line"><span><b className="hi">{near.sym}</b> · its margin call</span><button type="button" className="link-btn" onClick={openEdit}>Set its margin %</button></div>
      <p className="lb mu" style={{ marginTop: 6 }}>{near.needsPct ? "The broker's MTF margin % for the stock says where it calls. Set it on its card below." : "Its loan isn't known yet: set its leverage below."}</p>
    </div>
  );
  const pct = Math.round(near.toCall * 100);
  return (
    <div className="bk-ceiling" data-invest-near={near.sym}>
      <div className="lb bk-line"><span><b className="hi">{near.sym}</b> · nearest to its margin call</span><span><b className="tnum hi">{pct}%</b> of the way</span></div>
      <LimitBar used={near.toCall} label={`${near.sym}: ${pct}% of the way from your buy to its margin call`} style={{ marginTop: 9 }} />
      <div className="lb bk-line tnum" style={{ marginTop: 8 }}><span>bought {p2(near.avg)} · now {p2(near.last)}</span><span>call at {p2(near.callAt)}</span></div>
      {near.pastCall && <p className="lb" style={{ marginTop: 6, color: C.red }}>{near.sym} is past its call{m && near.need > 0 ? ` and needs ${m(near.need)}` : ""}: see its card below.</p>}
    </div>
  );
}

// The dashboard (#84 5): the period's figure after interest on your own money, its return and its curve. Dashed where
// two points are far apart (Console's statements, before the daily record began)
function InvestDash({ per, pName, m, interestTo, firstDaily, hidden, wide }) {
  if (!per || per.empty) return <section className="bk-card empty-period" data-empty-period><span><b>Nothing to show {pName} yet</b><span className="faint"> · the year counts from 31 March</span></span></section>;
  const col = per.net >= 0 ? C.green : C.red;
  const n = per.curve.length;
  const data = per.curve.map((c, i) => {
    const next = per.curve[i + 1];
    return { i, d: c.daily || next?.daily ? c.v : null, s: (i > 0 && !c.daily) || (next && !next.daily) ? c.v : null };
  });
  const sparse = per.curve.some((c, i) => i > 0 && !c.daily);
  const interest = Math.max(0, interestTo(per.last.day) - interestTo(per.base.day));
  const twr = per.twr;
  const first = per.curve[0].day, last = per.curve[n - 1].day;
  const dayFmt = (d) => fmtDay(d, { day: "numeric", month: "short" });
  return (
    <section className="bk-card bk-dash" aria-label={`After interest ${pName}`} data-invest-dash>
      <div className="bk-dash-main">
        <p className="lb">After interest on your money · {pName}</p>
        <p className="bk-hero tnum" style={{ color: tone(per.net) }} data-invest-net>{m(per.net, { signed: true })}</p>
        <p className="bk-hero-sub">
          {!hidden && (twr.pct != null
            ? <span className="tnum hi" data-invest-twr title="Time-weighted: money you put in or take out doesn't move it">{twr.pct >= 0 ? "+" : "−"}{Math.abs(twr.pct).toFixed(1)}%</span>
            : <span className="faint" data-invest-twr="none" title={twr.missing ? `${twr.missing} stretch${twr.missing > 1 ? "es" : ""} with no record of your equity at its start (a loan nothing recorded, or what you held on 31 March)` : "Nothing to measure yet"}>Return not computable</span>)}
          {!hidden && <span className="mu"> · </span>}
          <span>interest <span className="tnum">{m(-interest, { signed: true })}</span></span>
        </p>
        {per.since && <p className="lb mu" style={{ marginTop: 6 }} data-invest-since>Since {fmtDay(per.since)}: the last record before {pName}</p>}
        <div className="bk-peak"><span className="lb">{per.belowPeak >= 0.5 ? <>now <b className="tnum hi">{m(per.belowPeak)}</b> below the peak</> : "at the peak"}</span><span className="lb mu tnum">{dayFmt(first)}–{dayFmt(last)}</span></div>
      </div>
      <div className="bk-curve" role="img" aria-label={`After interest ${pName}${per.belowPeak >= 0.5 ? `, now ${m(per.belowPeak)} below the peak` : ", at the peak"}${sparse ? ". Dashed where days weren't recorded" : ""}`}>
        {n > 1 && (
          <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 160 }}>
            <AreaChart data={data} margin={{ top: 18, right: 8, bottom: 4, left: 4 }} accessibilityLayer={false}>
              <XAxis hide dataKey="i" type="number" domain={["dataMin", "dataMax"]} />
              <YAxis hide domain={["dataMin", "dataMax"]} />
              <ReferenceLine y={per.peak.v} stroke={C.borderH} strokeDasharray="2 4" />
              <Area type="linear" dataKey="s" stroke={col} strokeWidth={1.8} strokeDasharray="4 4" fill="none" dot={false} isAnimationActive={false} connectNulls={false} />
              <Area type="monotone" dataKey="d" stroke={col} strokeWidth={2.2} fill={col} fillOpacity={0.08} dot={false} isAnimationActive={false} connectNulls={false} />
              {per.peak.v > 0 && <ReferenceDot x={per.peak.i} y={per.peak.v} r={3} fill={C.text} stroke="none" label={{ value: "Peak", position: per.peak.i > (data.length - 1) * 0.85 ? "left" : "top", offset: 8, fill: C.textM, fontSize: 11 }} />}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
      {sparse && <p className="nsf-hint inv-dash-note" data-invest-sparse>{firstDaily ? `Dashed: between Console's statements, before the daily record began on ${fmtDay(firstDaily)}.` : "Dashed: between Console's statements, with no daily record yet."}{wide ? " Bring in a month-end statement for each month to fill it in." : ""}</p>}
    </section>
  );
}

// ── Live ──
function InvestLive({ inv, settings, onMtf, m, hidden, wide }) {
  const mtf = inv.mtf;
  const [openSym, setOpen] = useState(null); // the MTF position open on a tap; the nearest opens by itself
  const [all, setAll] = useState(false);
  const share = cashShareOf(inv);
  const rows = all ? inv.holdings : inv.holdings.slice(0, 5);
  const q = (n) => hidden ? "•••" : n;
  return <>
    <div className="bk-sh"><h2>Live</h2><small>{mtf.any ? "MTF · closest to its call first" : `${inv.holdings.length} holding${inv.holdings.length !== 1 ? "s" : ""}`}</small></div>
    {mtf.any && (
      <div className={cx("inv-mtf", wide && "two")} data-mtf="panel">
        <p className="lb mu inv-mtf-sum" data-mtf="interest">MTF · {mtf.list.length} holding{mtf.list.length !== 1 ? "s" : ""} · your money <span className="tnum">{m(mtf.margin)}</span> · borrowed <span className="tnum">{m(mtf.borrowed)}</span> at 0.04% a day (<span className="tnum">{m(mtf.perDay)}</span> a day){mtf.lev ? <> · <span className="tnum">{mtf.lev.toFixed(1)}×</span></> : ""}</p>
        {mtf.list.map((x, i) => {
          const needs = x.needsPct || x.borrowed == null;
          const open = i === 0 || needs || openSym === x.sym || wide;
          return <MtfCard key={x.sym} x={x} mtf={mtf} settings={settings} onMtf={onMtf} m={m} open={open} needs={needs || !(settings?.mtf?.[x.sym]?.since || x.bought)} onToggle={() => setOpen(openSym === x.sym ? null : x.sym)} hidden={hidden} />;
        })}
      </div>
    )}
    <div className="bk-sh inv-sub"><h3>All holdings</h3><small className="tnum">{m(inv.value)} · {inv.holdings.length}</small>
      {inv.holdings.length > 5 && <button type="button" className="bk-sh-x gold" onClick={() => setAll(!all)} aria-expanded={all} data-invest-all>{all ? "Top 5" : `All ${inv.holdings.length}`}</button>}</div>
    <div className="bk-card bk-money" data-investments="panel">
      {wide ? (
        <table className="bk-tbl inv-tbl" data-invest-holdings>
          <colgroup><col /><col style={{ width: "30%" }} /><col style={{ width: 120 }} /><col style={{ width: 120 }} /><col style={{ width: 110 }} /></colgroup>
          <thead><tr><th scope="col" className="l">Holding</th><th scope="col" className="l">Weight</th><th scope="col">Value</th><th scope="col">P&amp;L</th><th scope="col">Today</th></tr></thead>
          <tbody>{rows.map(h => (
            <tr key={h.sym} data-holding={h.sym}>
              <td className="l"><span className="b">{h.sym}</span> {+h.mtf > 0 && <Badge color={C.amber}>{+h.mtf >= +h.qty ? "MTF" : `${h.mtf} on MTF`}</Badge>} {+h.pledged > 0 && <Badge color={C.blue}>{+h.pledged >= +h.qty ? "Pledged" : `${h.pledged} pledged`}</Badge>}<span className="mu tnum"> {q(h.qty)} ×</span></td>
              <td className="l"><span className="inv-w"><i style={{ width: `${inv.value > 0 ? h.value / inv.value * 100 : 0}%` }} /></span>{!hidden && <span className="mu tnum"> {inv.value > 0 ? Math.round(h.value / inv.value * 100) : 0}%</span>}</td>
              <td className="tnum">{m(h.value)}</td>
              <td className="tnum" style={{ color: tone(h.value - h.cost) }}>{m(h.value - h.cost, { signed: true })}</td>
              <td className="tnum dim" style={{ color: tone(h.today) }}>{m(h.today, { signed: true })}</td>
            </tr>))}</tbody>
        </table>
      ) : rows.map(h => (
        <div key={h.sym} className="bk-row" data-holding={h.sym}>
          <span className="f1"><span className="rt">{h.sym} {+h.mtf > 0 && <Badge color={C.amber}>{+h.mtf >= +h.qty ? "MTF" : `${h.mtf} on MTF`}</Badge>} {+h.pledged > 0 && <Badge color={C.blue}>{+h.pledged >= +h.qty ? "Pledged" : `${h.pledged} pledged`}</Badge>}</span>
            <span className="rs tnum">{q(h.qty)} × {p2(h.avg)} → {p2(h.last)}{hidden ? "" : ` · ${inv.value > 0 ? Math.round(h.value / inv.value * 100) : 0}%`}</span></span>
          <span className="x"><span className="tnum b" style={{ display: "block" }}>{m(h.value)}</span><span className="rs tnum" style={{ color: tone(h.value - h.cost) }}>{m(h.value - h.cost, { signed: true })}</span></span>
        </div>
      ))}
      {(inv.pledgedMargin > 0 || inv.pledgedCount > 0) && <div className="bk-row" data-invest-pledged>
        <span className="f1"><span className="rt">Pledged{inv.pledgedCount ? ` · ${inv.pledgedCount} stock${inv.pledgedCount !== 1 ? "s" : ""}, worth ${m(inv.pledgedValue)}` : ""}</span>
          <span className="rs">{inv.collateralUsed > 0 ? <><span className="tnum">{m(inv.collateralUsed)}</span> of it funding trades · </> : ""}margin after the haircut: counts in Kite's risk per trade</span></span>
        <span className="x tnum b">{m(inv.pledgedMargin)}</span>
      </div>}
    </div>
    {share && (
      <div className={cx("bk-card inv-cash", !share.kept && "short")} data-invest-cash={share.kept ? "kept" : "short"}>
        <div className="bk-line"><span className="lb">Cash collateral check</span><span className="lb">{share.kept ? <><b className="tnum hi">{Math.round(share.pct * 100)}%</b> cash · min 50% · <span style={{ color: C.green }}>✓ kept</span></> : <><b className="tnum" style={{ color: C.amber }}>{Math.round(share.pct * 100)}%</b> cash · min 50%</>}</span></div>
        <span className={cx("bk-bar inv-cash-bar", !share.kept && "short")} role="img" aria-label={`Cash covers ${Math.round(share.pct * 100)}% of the F&O margin in use; at least 50% must`}><i className="f" style={{ width: `${share.pct * 100}%` }} /><i className="tk" style={{ left: "50%" }} /></span>
      </div>
    )}
    <CashRule inv={inv} m={(n) => m(n)} />
  </>;
}

// An MTF position (#84 5): the nearest open as a full card, the rest one row that opens on a tap. What it needs from
// you (the broker's margin %, when you bought it, its leverage while Kite hasn't said its margin) shows on the card
// until it's set; Edit brings it back.
function MtfCard({ x, mtf, settings, onMtf, m, open, needs, onToggle, hidden }) {
  const [edit, setEdit] = useState(needs);
  const since = settings?.mtf?.[x.sym]?.since || x.bought || "";
  const days = x.from ? Math.max(0, daysBetween(x.from, today()) + 1) : null;
  const pct = x.toCall == null ? null : Math.round(x.toCall * 100);
  const head = (
    <button type="button" className="inv-mtf-head" onClick={onToggle} aria-expanded={open} data-mtf-head={x.sym}>
      <span className="f1"><span className="rt">{x.sym} {x.lev ? <Badge color={C.amber}>{x.lev.toFixed(1)}×</Badge> : null}</span>
        <span className="rs tnum">{hidden ? "•••" : x.qty} shares{days != null ? ` · ${days} day${days !== 1 ? "s" : ""}` : ""}{x.callAt != null ? ` · call at ${p2(x.callAt)}` : ""}</span></span>
      {x.borrowed != null && <span className="x"><span className="tnum b" style={{ color: tone(x.net), display: "block" }}>{m(x.net, { signed: true })}</span><span className="rs">after interest</span></span>}
    </button>
  );
  return (
    <div className={cx("bk-card inv-mtf-card", open && "open")} data-mtf-row={x.sym}>
      {head}
      {open && <div className="inv-mtf-body">
        {x.borrowed != null ? <>
          {pct != null && <>
            <div className="lb bk-line"><span>Now <b className="tnum hi">{p2(x.last)}</b></span><span><b className="tnum hi">{pct}%</b> of the way to the call</span></div>
            <LimitBar used={x.toCall} label={`${x.sym}: ${pct}% of the way from your buy to its call`} style={{ marginTop: 9 }} />
            <div className="lb bk-line tnum" style={{ marginTop: 8 }}><span>bought {p2(x.avg)}</span><span>call at {p2(x.callAt)}</span></div>
          </>}
          <div className="mtf-figs">
            <Fig label="Your money">{m(x.margin)}</Fig>
            <Fig label="Borrowed">{m(x.borrowed)}</Fig>
            <Fig label="P&L" color={tone(x.pnl)} sub={hidden ? "on your money" : `${pctText(x.pnlPct)} on your money`}>{m(x.pnl, { signed: true })}</Fig>
            <Fig label="Breakeven" sub="with the interest so far">{p2(x.breakeven)}</Fig>
            {x.needsPct
              ? <Fig label="Call at" sub={<span style={{ color: C.amber }}>Set the stock's margin % below to see where the broker calls</span>} data-mtf="call" data-mtf-needs-pct>—</Fig>
              : <Fig label="Call at" sub={x.pastCall ? (mtf.shortfall > 0 ? `past its call · the account is short by ${m(mtf.shortfall)}: add cash or it may be squared off` : `past its call · covered by ${m(mtf.free)} free in the account`) : `${pctText(x.callFromHere)} from here · ${pct ?? 0}% of the way`}
                color={x.toCall == null ? undefined : x.pastCall && !(mtf.shortfall > 0) ? C.amber : x.toCall >= 0.8 ? C.red : x.toCall >= 0.5 ? C.amber : undefined} data-mtf="call">{p2(x.callAt)}</Fig>}
            <Fig label="Margin gone at" sub={`${pctText(x.goneFromHere)} from here`} data-mtf="gone">{p2(x.goneAt)}</Fig>
          </div>
          <p className="lb bk-line" style={{ marginTop: 10 }}><span>Interest <span className="tnum">{m(-x.perDay, { signed: true })}</span> a day · <span className="tnum">{m(-x.paid, { signed: true })}</span> so far</span>
            {!edit && <button type="button" className="link-btn" onClick={() => setEdit(true)} data-mtf-edit>Edit</button>}</p>
        </> : <p className="nsf-hint" style={{ margin: 0 }}>Kite hasn't said the margin you put up yet: set its leverage, or wait for the next sync.</p>}
        {edit && <div className="mtf-row">
          <Input label="Bought on" type="date" value={since} max={today()} onChange={e => onMtf?.(x.sym, { since: e.target.value || undefined })} wrapStyle={{ width: 150 }} />
          <Input label="Broker's margin %" type="number" step="1" min="1" max="99" value={settings?.mtf?.[x.sym]?.callPct || ""} placeholder="e.g. 25" aria-invalid={x.needsPct || undefined} onChange={e => onMtf?.(x.sym, { callPct: +e.target.value > 0 && +e.target.value < 100 ? +e.target.value : undefined })} wrapStyle={{ width: 130 }} />
          {!x.fromKite && <Input label="Leverage ×" type="number" step="0.1" min="1" value={settings?.mtf?.[x.sym]?.lev || ""} placeholder="4.4" onChange={e => onMtf?.(x.sym, { lev: +e.target.value > 1 ? +e.target.value : undefined })} wrapStyle={{ width: 100 }} />}
          <span className="nsf-hint" style={{ flex: "1 1 180px", alignSelf: "center" }}>{since ? <>Interest from {fmtDay(x.from || since)}, the day after you bought.</> : <span style={{ color: C.amber }}>Set when you bought it to count the interest before it was first synced.</span>}</span>
        </div>}
      </div>}
    </div>
  );
}
function Fig({ label, children, color, sub, ...rest }) {
  return (
    <div className="mtf-fig" {...rest}>
      <div className="nsf-stat-label">{label}</div>
      <div className="tnum mtf-fig-v" style={color ? { color } : undefined}>{children}</div>
      {sub ? <div className="nsf-hint mtf-fig-sub">{sub}</div> : null}
    </div>
  );
}

/** A buy or a sale (this page's Activity and All activity) */
export function ActivityRow({ x, m, hidden }) {
  const buy = x.side === "buy";
  return (
    <div className="bk-row" data-activity={`${x.side}:${x.sym}:${x.date}`}>
      <span className={cx("bk-ic", !buy && (x.net > 0 ? "up" : x.net < 0 ? "dn" : null))} aria-hidden="true"><Icon name={buy ? "plus" : "upRight"} size={15} strokeWidth={2.2} /></span>
      <span className="f1"><span className="rt">{buy ? "Bought" : "Sold"} {hidden ? "" : `${x.qty} `}{x.sym}{x.mtf ? " · MTF" : ""}</span>
        <span className="rs">{fmtDay(x.date)}{buy ? ` · charges ${m(x.charges)}` : x.matched < x.qty ? ` · ${hidden ? "some" : x.qty - x.matched} beyond what's known, not counted` : ""}</span></span>
      <span className="x">{buy ? <span className="tnum b">{m(x.amount)}</span>
        : <><span className="tnum b" style={{ color: tone(x.net), display: "block" }}>{m(x.net, { signed: true })}</span><span className="rs">after {x.mtf ? "interest and " : ""}charges</span></>}</span>
    </div>
  );
}

// ── Bring in (#84 4e, 5): Console's equity tradebook, its holdings statement as on 31 March (the year's start), and
// holdings statements as on past days (each a point on the curve before the daily record began) ──
function BringIn({ settings, setSettings, importTradebook, fyFrom, onClose }) {
  const eve = addDays(fyFrom, -1);
  const [msg, setMsg] = useState(null);
  const readTradebook = async (list) => {
    const files = [...(list || [])];
    if (!files.length) return;
    try {
      const byKey = new Map(), spans = [];
      for (const f of files) {
        const r = parseKiteCsv(await f.text());
        if (r.missing.length) { setMsg({ tone: "err", text: `"${f.name}" isn't a Kite tradebook: no ${r.missing.join(", ")} column. Download it from Console → Reports → Tradebook, segment Equity.` }); return; }
        r.fills.forEach(x => byKey.has(x.key) || byKey.set(x.key, x));
        for (const [seg, [a, z]] of Object.entries(spanOfFills(r.fills))) spans.push([seg, a, z]);
      }
      const all = [...byKey.values()];
      if (!all.length) { setMsg({ tone: "err", text: "No trades could be read from it." }); return; }
      const added = importTradebook(all, spans);
      setMsg({ tone: "ok", text: added ? `${added} new fill${added !== 1 ? "s" : ""} brought in. This year's figures count them now.` : `All ${all.length} fills were already here.` });
    } catch (e) { setMsg({ tone: "err", text: "Couldn't read this file: " + e.message }); }
  };
  const readRows = async (file) => /\.csv$/i.test(file.name) ? (await file.text()).replace(/^\uFEFF/, "").split(/\r?\n/).map(l => splitCsvLine(l).map(v => v.replace(/^"|"$/g, ""))) : await readReportFile(file);
  const readOpening = async (file) => {
    if (!file) return;
    try {
      const p = parseHoldingsStatement(await readRows(file));
      if (p.error) { setMsg({ tone: "err", text: `This isn't a holdings statement: ${p.error}.` }); return; }
      if (p.asOf !== eve) { setMsg({ tone: "err", text: `This statement is as on ${fmtDay(p.asOf)}. The year starts from what you held on ${fmtDay(eve)}: pick that day in Console → Portfolio → Holdings, then download.${p.asOf > eve && p.asOf < today() ? " (A statement for another past day goes in the row below.)" : ""}` }); return; }
      setSettings(s => ({ ...s, investOpening: { asOf: p.asOf, lots: p.lots } }));
      const n = Object.keys(p.lots).length;
      setMsg({ tone: "ok", text: n ? `What you held on ${fmtDay(eve)}: ${n} stock${n !== 1 ? "s" : ""}, counted from that day's close.` : `Nothing held on ${fmtDay(eve)}: the year starts from zero.` });
    } catch (e) { setMsg({ tone: "err", text: "Couldn't read this file: " + e.message }); }
  };
  // Past days (#84 5): each statement a point on the curve; 31 March's is the year's start (as above); today's and later
  // are refused (Kite's holdings are today's)
  const readPast = async (list) => {
    const files = [...(list || [])];
    if (!files.length) return;
    const got = [], refused = [];
    let opening = null;
    for (const f of files) {
      try {
        const p = parseHoldingsStatement(await readRows(f));
        if (p.error) { refused.push(`"${f.name}" isn't a holdings statement: ${p.error}`); continue; }
        if (p.asOf === eve) { opening = p; continue; }
        if (p.asOf < fyFrom || p.asOf >= today()) { refused.push(`${fmtDay(p.asOf, { day: "numeric", month: "short", year: "numeric" })} isn't a past day of this year`); continue; }
        got.push(p);
      } catch (e) { refused.push(`"${f.name}": ${e.message}`); }
    }
    if (got.length || opening) setSettings(s => ({ ...s, ...(opening ? { investOpening: { asOf: opening.asOf, lots: opening.lots } } : {}),
      investStatements: { ...(s.investStatements || {}), ...Object.fromEntries(got.map(p => [p.asOf, p.lots])) } }));
    const days = got.map(p => fmtDay(p.asOf)).join(", ");
    setMsg({ tone: refused.length && !got.length && !opening ? "err" : "ok", text: [got.length ? `${got.length} day${got.length !== 1 ? "s" : ""} on the curve: ${days}.` : "", opening ? `${fmtDay(eve)}: the year's start.` : "", refused.length ? `Not used: ${refused.join("; ")}.` : ""].filter(Boolean).join(" ") });
  };
  const days = Object.keys(settings?.investStatements || {}).filter(d => d >= fyFrom).sort();
  return (
    <Modal title="Bring in" eyebrow="Invest" onClose={onClose} width={560} footer={<Btn onClick={onClose}>Done</Btn>}>
      <p className="nsf-hint" style={{ marginTop: 0 }}>Kite's daily sync keeps your holdings and MTF current. These fill in what it can't see.</p>
      <div className="bk-card bk-money inv-bring" data-invest-bring>
        <label className="bk-row bk-file">
          <span className="f1"><span className="rt">Equity tradebook</span><span className="rs">Console → Reports → Tradebook, segment Equity, from {fmtDay(fyFrom)}: the buys and sales the daily sync didn't see</span></span>
          <span className="x gold"><Icon name="upload" size={17} /></span>
          <input type="file" accept=".csv,text/csv" multiple className="sr-only" onChange={(e) => { readTradebook(e.target.files); e.target.value = ""; }} data-invest-tradebook aria-label="Upload the equity tradebook (CSV)" />
        </label>
        <label className="bk-row bk-file">
          <span className="f1"><span className="rt">Holdings statement as on {fmtDay(eve)}</span><span className="rs">{settings?.investOpening?.asOf === eve ? `In: ${Object.keys(settings.investOpening.lots || {}).length} stocks held then` : "Console → Portfolio → Holdings, that day picked, then Download. Only needed if you held anything then"}</span></span>
          <span className="x gold"><Icon name="upload" size={17} /></span>
          <input type="file" accept=".xlsx,.csv" className="sr-only" onChange={(e) => { readOpening(e.target.files?.[0]); e.target.value = ""; }} data-invest-statement aria-label={`Upload the holdings statement as on ${fmtDay(eve)}`} />
        </label>
        <label className="bk-row bk-file">
          <span className="f1"><span className="rt">Holdings statements for past days</span><span className="rs">{days.length ? `In: ${days.map(d => fmtDay(d, { day: "numeric", month: "short" })).join(", ")}. ` : ""}Each month's last day, from April: the curve before the daily record began. Several at once is fine</span></span>
          <span className="x gold"><Icon name="upload" size={17} /></span>
          <input type="file" accept=".xlsx,.csv" multiple className="sr-only" onChange={(e) => { readPast(e.target.files); e.target.value = ""; }} data-invest-statements aria-label="Upload holdings statements for past days" />
        </label>
      </div>
      {msg && <p className="nsf-hint" role="status" style={{ margin: "10px 4px 0", color: msg.tone === "err" ? C.red : C.green }} data-invest-msg={msg.tone}>{msg.text}</p>}
    </Modal>
  );
}
