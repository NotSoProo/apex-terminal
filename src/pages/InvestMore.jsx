import { useMemo } from "react";
import { LineChart, Line, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { ActivityRow, InvestGaps } from "./Invest.jsx";
import { levLineOf, levText, useInvestBook } from "./investShared.js";
import { borrowingOf, investByStockOf, investLedgerOf, investMonthsOf, leverageSeriesOf } from "../lib/investBook.js";
import { addDays, fmtDay } from "../lib/dates.js";
import { amt } from "../lib/money.js";
import { useIsWide } from "../ui/hooks.js";
import { C, cx, tone } from "../ui/theme.js";

/**
 * Invest, a step down (#84 phase 5): /invest/activity (every buy and sale this year), /invest/ledger (how the year adds
 * up, then month by month: interest estimated and charged, DP and pledge, charges, money into and out of investments)
 * and /invest/insights (did borrowing pay, month by month, by stock, leverage over time). Every figure comes from
 * lib/investBook.js; these pages only show them.
 */
const YM = (ym, o = { month: "short" }) => fmtDay(`${ym}-01`, o);
const span = (a, b) => a === b ? YM(a, { month: "long" }) : `${YM(a)}–${YM(b)}`;

export function InvestMorePage({ at, settings, kiteLive, mtfBuys, fills, trades, ignored, disp, hidden }) {
  const book = useInvestBook({ settings, kiteLive, mtfBuys, fills, trades, ignored });
  const m = (n, o) => amt(n, { ...disp, cur: "₹" }, { cur: "₹", ...o });
  if (at === "activity") return <ActivityPage book={book} m={m} hidden={hidden} />;
  if (at === "ledger") return <LedgerPage book={book} settings={settings} m={m} />;
  return <InsightsPage book={book} settings={settings} m={m} hidden={hidden} />;
}

// ── Every buy and sale this year, by month ──
function ActivityPage({ book, m, hidden }) {
  const { activity, fyFrom } = book;
  const months = useMemo(() => {
    const by = new Map();
    for (const x of activity.list) { const k = x.date.slice(0, 7); if (!by.has(k)) by.set(k, []); by.get(k).push(x); }
    return [...by.entries()];
  }, [activity]);
  return (
    <div className="bk inv" data-invest-activity-page>
      <section className="bk-card bk-status inv-st two" aria-label="This financial year">
        <div className="bk-fig"><span className="lb">Sold this FY</span><b className="tnum" style={{ color: tone(activity.sold.net) }} data-invest-sold-net>{activity.sold.n ? m(activity.sold.net, { signed: true }) : "—"}</b><span className="lb mu">{activity.sold.n} sale{activity.sold.n !== 1 ? "s" : ""}, after interest and charges</span></div>
        <div className="bk-fig"><span className="lb">Charges</span><b className="tnum">{m(-activity.charges, { signed: true })}</b><span className="lb mu">this FY, Zerodha's rate card</span></div>
      </section>
      {!months.length && <p className="nsf-hint" style={{ margin: "0 4px" }}>Nothing bought or sold since {fmtDay(fyFrom)}.</p>}
      {months.map(([ym, list]) => {
        const sold = list.filter(x => x.side === "sell"), bought = list.filter(x => x.side === "buy");
        return <section key={ym} aria-label={YM(ym, { month: "long", year: "numeric" })}>
          <div className="bk-sh"><h2>{YM(ym, { month: "long" })}</h2><small className="tnum">{bought.length ? `${m(bought.reduce((s, x) => s + x.amount, 0))} bought` : ""}{bought.length && sold.length ? " · " : ""}{sold.length ? `sales ${m(sold.reduce((s, x) => s + x.net, 0), { signed: true })}` : ""}</small></div>
          <div className="bk-card bk-money" data-invest-month={ym}>{list.map(x => <ActivityRow key={`${x.sym}|${x.date}|${x.side}`} x={x} m={m} hidden={hidden} />)}</div>
        </section>;
      })}
      <p className="nsf-hint" style={{ margin: "0 4px" }}>The oldest shares sold first, as Zerodha counts them. A sale is after its own charges and its shares' buy charges; an MTF sale after the interest its shares cost too. Delivery and MTF stay out of your trade journal.</p>
    </div>
  );
}

// ── The ledger: how the year adds up, then month by month ──
function LedgerPage({ book, settings, m }) {
  const { fy, fyFrom, est, activity } = book;
  const wide = useIsWide();
  const led = useMemo(() => investLedgerOf({ settings, est, activity, fyFrom }), [settings, est, activity, fyFrom]);
  const eve = addDays(fyFrom, -1);
  const startNote = fy.start === "statement" ? `From what you held on ${fmtDay(eve)} (Console's statement), at that day's close`
    : fy.start === "empty" ? `Nothing held on ${fmtDay(eve)}: this year's trades account for everything you hold` : "The year's start isn't known yet: bring in the 31 March holdings statement on Invest";
  const row = (label, sub, v, attr) => (
    <div className="bk-row" {...attr}>
      <span className="f1"><span className="rt">{label}</span>{sub && <span className="rs">{sub}</span>}</span>
      <span className="x tnum b" style={{ color: tone(v) }}>{m(v, { signed: true })}</span>
    </div>
  );
  const cell = (v, neg = true) => v ? <span style={{ color: neg ? C.red : undefined }}>{m(neg ? -v : v, { signed: neg })}</span> : <span className="mu">—</span>;
  return (
    <div className="bk inv" data-invest-ledger-page>
      <section className="bk-card bk-status inv-fy" aria-label="This financial year" data-invest-fy>
        <div className="bk-fig" style={{ gridColumn: "1 / -1" }}>
          <span className="lb">After charges{fy.interest > 0 ? " and interest" : ""} · this FY, from {fmtDay(fyFrom)}</span>
          <b className="tnum" style={{ color: tone(fy.net), fontSize: 30 }} data-invest-fy-net>{m(fy.net, { signed: true })}</b>
          <span className="lb mu">{startNote}</span>
        </div>
      </section>
      <InvestGaps fy={fy} fyFrom={fyFrom} />
      <div className="bk-card bk-money" data-invest-sum>
        {row("Sold this year", `${fy.closed.length} round trip${fy.closed.length !== 1 ? "s" : ""}: the sale less what the shares cost`, fy.realised, { "data-invest-realised": "" })}
        {row("On what you hold", fy.start === "statement" ? "its change since 31 March's close, or since you bought it" : "its change since you bought it", fy.unrealised, { "data-invest-unrealised": "" })}
        {row("Charges", "STT, stamp duty, exchange, DP, MTF brokerage and pledges: Zerodha's rate card", -fy.charges, { "data-invest-charges": "" })}
        {fy.interest > 0 && row("MTF interest", "this year, from 1 April: the funds statements', then the estimate", -fy.interest, { "data-invest-interest": "" })}
      </div>
      <p className="nsf-hint" style={{ margin: "0 4px" }}>Not your taxable gain: tax counts from the price you paid, and in its own way. Charges are estimated from the rate card; the month's funds statement has the exact ones.</p>

      <div className="bk-sh"><h2>Month by month</h2><small>{led.through ? `funds statement through ${fmtDay(led.through)}` : "no funds statement yet"}</small></div>
      <div className="bk-card bk-money" data-invest-ledger>
        {wide ? (
          <table className="bk-tbl inv-tbl">
            <thead><tr><th scope="col" className="l">Month</th><th scope="col">Interest, estimate</th><th scope="col">Interest, charged</th><th scope="col">DP and pledge</th><th scope="col">Charges</th><th scope="col">Into investments</th><th scope="col">Out of them</th><th scope="col">Sales</th></tr></thead>
            <tbody>{led.rows.map(r => (
              <tr key={r.ym} data-ledger-month={r.ym}>
                <td className="l b">{YM(r.ym, { month: "short", year: "2-digit" })}</td>
                <td className="tnum dim">{cell(r.estimate)}</td>
                <td className="tnum">{r.covered || r.actual ? cell(r.actual) : <span className="mu">at month close</span>}</td>
                <td className="tnum">{cell(r.dp + r.pledge)}</td>
                <td className="tnum">{cell(r.rateCard)}</td>
                <td className="tnum">{cell(r.into, false)}</td>
                <td className="tnum">{cell(r.outOf, false)}</td>
                <td className="tnum" style={{ color: tone(r.sold) }}>{r.sales ? m(r.sold, { signed: true }) : <span className="mu">—</span>}</td>
              </tr>))}</tbody>
          </table>
        ) : led.rows.map(r => (
          <div key={r.ym} className="bk-row inv-led" data-ledger-month={r.ym}>
            <span className="f1"><span className="rt">{YM(r.ym, { month: "long" })}</span>
              <span className="rs tnum">interest {r.covered || r.actual ? <>{m(-r.actual, { signed: true })} charged</> : <>{m(-r.estimate, { signed: true })} estimated</>}{r.dp + r.pledge ? <> · DP and pledge {m(-(r.dp + r.pledge), { signed: true })}</> : ""}{r.rateCard ? <> · charges {m(-r.rateCard, { signed: true })}</> : ""}</span>
              {(r.into || r.outOf) ? <span className="rs tnum">{r.into ? <>{m(r.into)} in</> : ""}{r.into && r.outOf ? " · " : ""}{r.outOf ? <>{m(r.outOf)} out</> : ""}</span> : null}</span>
            <span className="x tnum b" style={{ color: tone(r.sold) }}>{r.sales ? m(r.sold, { signed: true }) : ""}</span>
          </div>
        ))}
      </div>
      <p className="nsf-hint" style={{ margin: "0 4px" }}>Interest: the estimate is 0.04% a day on what's borrowed; the charged figure comes from Kite's funds statement at month close and replaces it. Into and out of investments: the funds statement's lines (buys settling, MTF margin, sales paying back).</p>

      {led.lines.length > 0 && <>
        <div className="bk-sh"><h2>Money into and out of investments</h2><small className="tnum">{led.lines.length}</small></div>
        <div className="bk-card bk-money" data-invest-lines>
          {led.lines.slice(0, 40).map(e => (
            <div key={e.id} className="bk-row">
              <span className="f1"><span className="rt">{e.dir === "in" ? "Back from investments" : "Into investments"}</span><span className="rs">{fmtDay(e.date)}{e.note ? ` · ${e.note}` : ""}</span></span>
              <span className="x tnum b">{m(e.amount)}</span>
            </div>
          ))}
        </div>
      </>}
    </div>
  );
}

// ── Insights: did borrowing pay, month by month, by stock, leverage over time ──
function InsightsPage({ book, settings, m, hidden }) {
  const { inv, fy, fyFrom, points, est, activity } = book;
  const borrow = useMemo(() => borrowingOf(inv, activity), [inv, activity]);
  const months = useMemo(() => investMonthsOf(points, fyFrom), [points, fyFrom]);
  const stocks = useMemo(() => investByStockOf(fy, activity, est, fyFrom), [fy, activity, est, fyFrom]);
  const lev = useMemo(() => leverageSeriesOf(points), [points]);
  const line = levLineOf(settings);
  const maxAbs = (xs) => Math.max(1, ...xs.map(x => Math.abs(x)));
  const mMax = maxAbs(months.map(r => r.net)), sMax = maxAbs(stocks.rows.map(r => r.net));
  const bar = (v, max) => <span className="inv-pn" aria-hidden="true"><i className={v >= 0 ? "up" : "dn"} style={{ width: `${Math.abs(v) / max * 50}%` }} /></span>;
  const levHi = lev.reduce((a, x) => (!a || x.lev > a.lev ? x : a), null), levLo = lev.reduce((a, x) => (!a || x.lev < a.lev ? x : a), null);
  return (
    <div className="bk inv" data-invest-insights-page>
      {/* Did borrowing pay? */}
      <div className="bk-sh"><h2>Did borrowing pay?</h2><small>held: since you bought · sold: this FY</small></div>
      <section className="bk-card inv-ins" data-invest-borrow>
        {!borrow.any ? <p className="nsf-hint" style={{ margin: 0 }}>Nothing on MTF this year{borrow.unknown ? ` that can be measured: ${borrow.unknown} position${borrow.unknown !== 1 ? "s" : ""} with no record of what was borrowed` : ""}.</p> : <>
          <p className="lb">What the borrowed part made, less its interest</p>
          <p className="bk-fig-l tnum" style={{ color: tone(borrow.net) }} data-invest-borrow-net>{m(borrow.net, { signed: true })}</p>
          <p className="lb" style={{ marginTop: 6 }}>{borrow.net >= 0 ? "Borrowing paid" : "Borrowing cost you"}: the borrowed part made <span className="tnum hi">{m(borrow.earned, { signed: true })}</span> and its interest was <span className="tnum hi">{m(-borrow.interest, { signed: true })}</span>.{borrow.unknown ? ` ${borrow.unknown} position${borrow.unknown !== 1 ? "s" : ""} left out: no record of what was borrowed.` : ""}</p>
          <div className="bk-money" style={{ marginTop: 10 }}>
            {[...borrow.held, ...borrow.sold].map(x => (
              <div key={`${x.sym}|${x.date || "held"}`} className="bk-row" data-borrow={x.sym}>
                <span className="f1"><span className="rt">{x.sym} <span className="mu" style={{ fontWeight: 500 }}>{x.held ? "held" : `sold ${fmtDay(x.date)}`}</span></span>
                  <span className="rs tnum">{Math.round(x.share * 100)}% borrowed · made {m(x.earned, { signed: true })} · interest {m(-x.interest, { signed: true })}</span></span>
                <span className="x tnum b" style={{ color: tone(x.net) }}>{m(x.net, { signed: true })}</span>
              </div>
            ))}
          </div>
        </>}
      </section>

      {/* Month by month */}
      <div className="bk-sh"><h2>Month by month</h2><small>after interest</small></div>
      <section className="bk-card bk-money" data-invest-months>
        {!months.length && <p className="nsf-hint" style={{ padding: "14px 18px", margin: 0 }}>The months show once Invest has a record past 31 March.</p>}
        {months.map(r => (
          <div key={`${r.from}-${r.to}`} className="bk-row" data-invest-month-row={r.from === r.to ? r.to : `${r.from}..${r.to}`}>
            <span className="inv-lbl"><span className="rt">{span(r.from, r.to)}</span>{r.from !== r.to && <span className="rs">no month-end record between</span>}</span>
            {bar(r.net, mMax)}
            <span className="x"><span className="tnum b" style={{ color: tone(r.net), display: "block" }}>{m(r.net, { signed: true })}</span>{!hidden && <span className="rs tnum">{r.twr == null ? "—" : `${r.twr >= 0 ? "+" : "−"}${Math.abs(r.twr).toFixed(1)}%`}</span>}</span>
          </div>
        ))}
      </section>

      {/* By stock */}
      <div className="bk-sh"><h2>By stock</h2><small>this FY, after charges and interest</small></div>
      <section className="bk-card bk-money" data-invest-stocks>
        {!stocks.rows.length && <p className="nsf-hint" style={{ padding: "14px 18px", margin: 0 }}>Nothing yet this year.</p>}
        {stocks.rows.map(r => (
          <div key={r.sym} className="bk-row" data-invest-stock={r.sym}>
            <span className="inv-lbl"><span className="rt">{r.sym}</span><span className="rs tnum">{r.realised ? `sold ${m(r.realised, { signed: true })}` : ""}{r.realised && r.unrealised ? " · " : ""}{r.unrealised ? `held ${m(r.unrealised, { signed: true })}` : ""}</span></span>
            {bar(r.net, sMax)}
            <span className="x tnum b" style={{ color: tone(r.net) }}>{m(r.net, { signed: true })}</span>
          </div>
        ))}
        {stocks.rest > 0 && <div className="bk-row"><span className="f1"><span className="rt">Interest not put on a stock</span><span className="rs">charged before the daily estimate began</span></span><span className="x tnum b" style={{ color: C.red }}>{m(-stocks.rest, { signed: true })}</span></div>}
      </section>

      {/* Leverage over time */}
      <div className="bk-sh"><h2>Leverage over time</h2><small>holdings per rupee of yours</small></div>
      <section className={cx("bk-card inv-ins")} data-invest-levtime>
        {lev.length < 2 ? <p className="nsf-hint" style={{ margin: 0 }}>Shows once the daily record has a few days{lev.length ? `: now ${levText(lev[lev.length - 1].lev)}` : ""}.</p> : <>
          <p className="lb bk-line"><span>now <b className="tnum hi">{levText(lev[lev.length - 1].lev)}</b>{line ? <> · your line <span className="tnum">{levText(line, 1)}</span></> : ""}</span>
            <span className="tnum">highest {levText(levHi.lev)} on {fmtDay(levHi.day, { day: "numeric", month: "short" })} · lowest {levText(levLo.lev)}</span></p>
          <div className="inv-levchart" role="img" aria-label={`Leverage from ${levText(lev[0].lev)} on ${fmtDay(lev[0].day)} to ${levText(lev[lev.length - 1].lev)} now`}>
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 90 }}>
              <LineChart data={lev.map((x, i) => ({ i, v: x.lev }))} margin={{ top: 8, right: 6, bottom: 4, left: 6 }} accessibilityLayer={false}>
                <XAxis hide dataKey="i" type="number" domain={["dataMin", "dataMax"]} />
                <YAxis hide domain={[1, Math.max(line || 0, levHi.lev) * 1.05]} />
                {line && <ReferenceLine y={line} stroke={C.amber} strokeDasharray="3 4" />}
                <Line type="monotone" dataKey="v" stroke={C.accent} strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </>}
      </section>
      <p className="nsf-hint" style={{ margin: "0 4px" }}>Invest only, never combined with Kite or Prop. Returns are time-weighted: money you put in or take out doesn't move them.</p>
    </div>
  );
}
