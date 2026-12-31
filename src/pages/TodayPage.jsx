import { useMemo } from "react";
import { NeedsYou } from "./Dashboard.jsx";
import { ReviewQueue } from "../components/ReviewQueue.jsx";
import { reviewQueueOf } from "../lib/review.js";
import { BOOK_PERIODS, bookRange, ideasOf, propRowsOf } from "../lib/bookPage.js";
import { accountsOf, worldOfTrade } from "../lib/accounts.js";
import { propMoney } from "../lib/capital.js";
import { atRiskOf, todayOf } from "../lib/figures.js";
import { investYearOf } from "../lib/investFy.js";
import { leverageOf } from "./investShared.js";
import { labelOf } from "../lib/instruments.js";
import { amt } from "../lib/money.js";
import { fyRange } from "../lib/periods.js";
import { isPlan } from "../lib/plans.js";
import { isOpen, platformOf, yourRiskNowOf } from "../lib/trades.js";
import { stopLocked } from "../lib/thesis.js";
import { fmtDay, today } from "../lib/dates.js";
import { Btn, Card, Empty, Icon, LimitBar } from "../ui/kit.jsx";
import { usePersisted } from "../ui/hooks.js";
import { C, cx, tone } from "../ui/theme.js";

// What Do now holds beyond Kite's login and sync and a settled cycle's ₹ (#84 4d, "Do now vs the bell"): an idea past
// your limits right now, a prop account's limit, a payout's ₹, and last month to close (#84 6, the spec's "month close
// due"). Everything else (the review, a question, last week's review, trades without a stop, a closed month that moved)
// waits in the bell.
const DO_NOW = new Set(["exposure", "view", "ledger", "month-close"]);
const pct = (x) => `${Math.round(x * 100)}%`;

/**
 * Today (#84 4d): how is each book, what must I do now, what's waiting for review. No charts. Do now holds only what you
 * can act on right away (the rest is in the bell); then a summary per book (Kite with Offline's line, Invest, Prop: three
 * tiles on a phone, three columns on a computer, each opening its tab); then one review queue across the books.
 * Every figure is one the app already works out (lib/figures.js, lib/investments.js, lib/prop.js, lib/capital.js).
 */
export function TodayPage({ a, reminders = null, reminderCount = 0 }) {
  const { tview, trades: allTrades = [], fills = [], ignored = [], settings, hideMode, capShown, capital, disp, kiteLive, kiteFresh, kiteToday, kiteLogin, kiteSync, kiteBusy, cloud, mtfBuys, propStates, needs, propNow = [], onNeed, go, openTab,
    openAccounts, setQuickAdd, openScreen, openReview, reviewSince, reviewing, risk, room, weekly, personalAtRisk, pdisp, tradeDisp, isMobile } = a;
  const [bookPeriod] = usePersisted("nsf_book_period", "month");
  const trades = useMemo(() => tview.filter(t => !isPlan(t)), [tview]);
  const kiteT = useMemo(() => trades.filter(t => platformOf(t) === "Kite"), [trades]);
  const offT = useMemo(() => trades.filter(t => platformOf(t) === "Offline"), [trades]);
  const propT = useMemo(() => trades.filter(t => worldOfTrade(t) === "prop"), [trades]);

  // ₹ books: the line reads in R of all your ₹ money at today's open, as the strip always did
  const sd = { mode: hideMode, cur: "₹", cap: pdisp.cap };
  const r = (n, o) => amt(n, sd, o);
  // your own capital hidden: risk per trade as its %, never rupees beside it (ST4), as Kite's page has it
  const capHid = !capShown || hideMode === "hidden";
  const riskTxt = capHid && hideMode === "numbers" ? `${+(+risk.pct).toFixed(2)}%` : r(risk.amount);
  // Kite's live ideas in the R Kite's page gives them (its period's capital), so a row reads the same on both
  const kp = BOOK_PERIODS.some(([k]) => k === bookPeriod) ? bookPeriod : "month";
  const kd = { ...disp, cap: (capital.split ? capital.of("Kite") : capital).periodBase(...bookRange(kp)) };
  const kr = (n, o) => amt(n, kd, o);
  // Kite: booked today, open P&L (live where Kite sends it), at risk to the stops
  const live = new Map((kiteLive?.positions || []).filter(p => p.product !== "CNC").map(p => [p.sym, p])); // delivery is Invest's, as on Kite's page
  const liveOf = (t) => live.get(t.stockName)?.pnl ?? (t.floatingPnl != null ? +t.floatingPnl : null);
  const kOpen = kiteT.filter(isOpen), kToday = todayOf(kiteT), kRisk = atRiskOf(kiteT);
  const kOpenPnl = kOpen.map(liveOf).filter(v => v != null);
  const ideas = ideasOf(kOpen);
  const oOpen = offT.filter(isOpen), oToday = todayOf(offT), oRisk = atRiskOf(offT);
  const wk = weekly, wkIf = wk && wk.limit > 0 ? (wk.used + (personalAtRisk?.amount || 0)) / wk.limit : null;
  const wkRoom = room?.week ?? wk?.room;
  // Invest: what the Invest tab works out (your equity after the loan and the interest owed)
  // and its year (#84 4e): after charges and interest, as the Invest tab's headline
  const year = useMemo(() => investYearOf({ settings, kiteLive, mtfBuys, fills, trades: allTrades, ignored }), [settings, kiteLive, mtfBuys, fills, allTrades, ignored]);
  const inv = year.inv, invFy = year.fy;
  const nearCall = inv?.mtf?.list?.[0] || null, invLev = leverageOf(inv);
  // Prop
  const propIds = useMemo(() => accountsOf(settings).filter(x => x.kind === "prop").map(x => x.id), [settings]);
  const traded = useMemo(() => new Set(propT.map(platformOf)), [propT]);
  const mine = useMemo(() => propStates.filter(x => x.acct.size > 0 || traded.has(x.acct.id)), [propStates, traded]);
  const { rows, nextPayout } = useMemo(() => propRowsOf(mine), [mine]);
  const fy = useMemo(() => propMoney(settings, tview, { ids: propIds, from: fyRange().from }), [settings, tview, propIds]);
  const month = useMemo(() => propMoney(settings, tview, { ids: propIds, from: today().slice(0, 7) + "-01" }), [settings, tview, propIds]);
  const rs = { mode: hideMode === "hidden" ? "hidden" : "numbers", cur: "₹" };
  const rupees = (n, o) => amt(n, rs, { cur: "₹", ...o });
  // Invest's figures as the Invest tab shows them (₹, R or hidden as the switch says)
  const inr = (n, o) => amt(n, pdisp, o);
  const nameOf = useMemo(() => { const m = new Map(accountsOf(settings).map(x => [x.id, x.name])); return (id) => m.get(id) || id; }, [settings]);
  const sizeOf = useMemo(() => { const m = new Map(accountsOf(settings).map(x => [x.id, x.size])); return (id) => m.get(id) || 0; }, [settings]);
  const usd = (id) => (n, o) => amt(n, { mode: hideMode, cur: "$", cap: sizeOf(id) }, { cur: "$", ...o });
  const propOpen = useMemo(() => {
    const by = new Map();
    for (const t of propT.filter(isOpen)) { const id = platformOf(t); if (!by.has(id)) by.set(id, []); by.get(id).push(t); }
    return [...by.entries()].map(([id, list]) => ({ id, list, mtm: list.reduce((s, t) => s + (+t.floatingPnl || 0), 0), known: list.some(t => t.floatingPnl != null),
      toStop: list.filter(t => !stopLocked(t)).map(yourRiskNowOf).filter(x => x != null).reduce((s, x) => s + x, 0) }));
  }, [propT]);

  // ── Do now: only what you can act on right away ──
  const awaiting = propStates.filter(x => x.st?.awaiting);
  const paying = new Set(awaiting.map(x => x.acct.id));
  // a settled cycle has its own card above; the rest of the prop accounts' items open the account, or the ledger
  const rest = [...needs.filter(i => DO_NOW.has(i.kind)), ...propNow.filter(i => !(i.kind === "view" && paying.has(i.account) && /cycle settled/.test(i.text)))];
  const act = (i) => !i.prop ? onNeed(i) : i.kind === "ledger" ? openAccounts("ledger") : openScreen({ world: "prop", page: "dashboard", account: i.account });
  const doNow = [
    ...(kiteToday ? [{ key: "kite", title: "Kite login expired", sub: "Sync and live figures paused", action: "Log in", run: kiteLogin, tone: "red" }] : []),
    ...(!kiteToday && kiteFresh?.stale ? [{ key: "stale", title: `Kite hasn't synced for ${kiteFresh.minutes} min`, sub: "Room, at risk and today may be out of date", action: cloud?.enabled ? (kiteBusy ? "Syncing…" : "Sync now") : null, run: kiteSync, tone: "amber" }] : []),
    ...awaiting.map(({ acct, st }) => ({ key: `pay-${acct.id}`, title: `${acct.name} paid ≈ ${usd(acct.id)(st.awaiting.usd * st.split / 100)}`, sub: "What reached the bank in ₹?", action: "Enter ₹", tone: "gold",
      run: () => openScreen({ world: "prop", page: "dashboard", account: acct.id }) })),
  ];

  // ── To review: one queue across your books ──
  const queue = useMemo(() => reviewQueueOf(trades, reviewing, reviewSince), [trades, reviewing, reviewSince]);

  const tile = (id, title, body, extra = null) => (
    <section className={cx("bk-card td-col", `td-${id}`)} data-today-book={id} aria-label={title}>
      <button type="button" className="td-head" onClick={() => openTab(id)} aria-label={`Open ${title}`}>
        <h2>{title}</h2><Icon name="chevR" size={18} />
      </button>
      {body}
      {!isMobile && extra}
    </section>
  );

  // Nothing yet: the first steps, as the dashboard always had them
  if (!trades.length && !inv?.any && !propStates.some(x => x.st)) return (
    <div className="bk td" data-today>
      <Card>
        <Empty icon="zap" title="Welcome to NSF²" action={<>
          <Btn variant="primary" icon="layers" onClick={() => openAccounts()} data-first-capital>Set your capital</Btn>
          <Btn icon="upload" onClick={() => go("import")}>Import Kite tradebook</Btn>
          <Btn icon="plus" onClick={() => setQuickAdd({ prefill: null })}>Add a trade</Btn>
        </>}>Start with your capital in Accounts &amp; capital, so risk per trade and R are right from the first trade. Then bring in your trades and Today shows how each book stands, what to do now and what's waiting for review.</Empty>
      </Card>
    </div>
  );

  return (
    <div className="bk td" data-today>
      {(doNow.length > 0 || rest.length > 0 || reminders) && <>
        <div className="bk-sh"><h2>Do now</h2><small className="tnum">{doNow.length + rest.length + reminderCount}</small></div>
        <div className="td-donow" data-do-now>
          {reminders}
          {doNow.map(x => (
            <div key={x.key} className={cx("bk-card bk-alert", `t-${x.tone}`)} data-do={x.key}>
              <span className={cx("bk-ic", x.tone === "red" ? "dn" : "gold")} aria-hidden="true"><Icon name={x.key === "kite" || x.key === "stale" ? "refresh" : "check"} size={17} /></span>
              <span className="f1"><span className="rt">{x.title}</span><span className="rs">{x.sub}</span></span>
              {x.action && <Btn variant="primary" onClick={x.run} disabled={x.action === "Syncing…"}>{x.action}</Btn>}
            </div>
          ))}
          {rest.length > 0 && <NeedsYou items={rest} onAction={act} title={null} />}
        </div>
      </>}

      <div className="td-books">
        {tile("kite", "Kite", <>
          <div className="td-fig">
            <span className="lb">Booked today</span>
            <b className="td-hero tnum" style={{ color: kToday.count ? tone(kToday.net) : C.textD }} data-today-kite>{kToday.count ? r(kToday.net, { signed: true }) : "—"}</b>
            <span className="lb">{kOpenPnl.length ? <>open <span className="tnum" style={{ color: tone(kOpenPnl.reduce((s, v) => s + v, 0)) }}>{r(kOpenPnl.reduce((s, v) => s + v, 0), { signed: true })}</span> · </> : null}at risk <span className="tnum hi">{kRisk.n ? r(kRisk.amount) : "—"}</span></span>
          </div>
          {wk && (
            <div className="bk-ceiling" data-week-ceiling>
              <div className="lb bk-line"><span>Week ceiling</span><span><b className="tnum hi">{pct(wk.usedPct)}</b> used</span></div>
              <LimitBar used={wk.usedPct} ifHit={wkIf} label={`Week ceiling ${pct(wk.usedPct)} used${wkIf != null ? `, ${pct(wkIf)} if every stop hits` : ""}`} style={{ marginTop: 9 }} />
              <div className="lb bk-line" style={{ marginTop: 10 }}>
                <span data-today-room>{room == null ? "no limit set" : room.noStop ? `${room.noStop} open, no stop` : <>{room.amount <= 0 ? <b style={{ color: kiteFresh?.stale ? C.textD : C.red }}>limit hit</b> : <span className="tnum hi" style={kiteFresh?.stale ? { color: C.textD } : undefined}>{r(room.amount)}</span>}{room.amount > 0 ? " room" : ""} · {room.binds === "week" ? "week" : "today"} binds</>}</span>
                {wkRoom != null && risk.amount > 0 && <span><span className="tnum hi">{(Math.max(0, wkRoom) / risk.amount).toFixed(1)}</span> full-size losses</span>}
              </div>
            </div>
          )}
          {ideas.length > 0 && (
            <div className="td-list" data-today-ideas>
              <p className="lb">Live · {ideas.length} idea{ideas.length !== 1 ? "s" : ""} · {kOpen.length} position{kOpen.length !== 1 ? "s" : ""}</p>
              {ideas.map(g => {
                const known = g.trades.map(liveOf).filter(v => v != null), mtm = known.reduce((s, v) => s + v, 0);
                const stop = g.trades.filter(t => !stopLocked(t)).map(yourRiskNowOf).filter(x => x != null).reduce((s, x) => s + x, 0);
                return (
                  <div key={g.key} className="td-row" data-idea={g.key}>
                    <span className="f1"><span className="rt">{g.name} <span className="dim">{g.side}</span></span><span className="rs">{g.trades.length} position{g.trades.length !== 1 ? "s" : ""}</span></span>
                    <span className="x"><span className="tnum b" style={{ color: known.length ? tone(mtm) : C.textD }}>{known.length ? kr(mtm, { signed: true }) : "—"}</span><span className="rs tnum">{stop > 0 ? `${kr(stop)} to stop${g.trades.length > 1 ? "s" : ""}` : ""}</span></span>
                  </div>
                );
              })}
            </div>
          )}
          {(oOpen.length > 0 || oToday.count > 0) && (
            <button type="button" className="td-row td-off" onClick={() => openTab("offline")} data-today-offline>
              <span className="f1"><span className="rt">Offline</span><span className="rs">{oOpen.length} open{oRisk.n ? ` · ${r(oRisk.amount)} at risk` : ""}</span></span>
              <span className="x tnum b" style={{ color: oToday.count ? tone(oToday.net) : C.textD }}>{oToday.count ? r(oToday.net, { signed: true }) : "—"}</span>
            </button>
          )}
        </>, risk.amount > 0 && <p className="lb td-foot" data-today-risk>Risk per trade <span className="tnum hi">{riskTxt}</span> · {risk.drawdown ? "drawdown size" : "full size"}</p>)}

        {/* Invest (#84 5, the spec's tile): your equity; the MTF position nearest its call as the bar; leverage overall, the
            year after interest and this month's interest as the line */}
        {tile("invest", "Invest", inv?.any || invFy.any ? <>
          {inv.any && <div className="td-fig">
            <span className="lb">{inv.mtf.borrowed > 0 ? "Your equity" : "Holdings"}</span>
            <b className="td-hero tnum" style={{ color: inv.yours < 0 ? C.red : undefined }} data-today-invest>{inr(inv.mtf.borrowed > 0 ? inv.yours : inv.value)}</b>
            <span className="lb">{inv.mtf.borrowed > 0 ? "holdings − MTF loan − interest" : "no MTF loan"}</span>
          </div>}
          {nearCall && (nearCall.toCall != null ? <div className="td-bar" data-today-mtf={nearCall.sym}>
            <div className="lb bk-line"><span><b className="hi">{nearCall.sym}</b> · nearest its call</span><span><b className="tnum hi">{pct(nearCall.toCall)}</b> of the way</span></div>
            <LimitBar used={nearCall.toCall} label={`${nearCall.sym}: ${pct(nearCall.toCall)} of the way from your buy to its margin call`} style={{ marginTop: 8 }} />
          </div> : <p className="lb td-bar" data-today-mtf={nearCall.sym}><b className="hi">{nearCall.sym}</b> · {nearCall.needsPct ? "set its MTF margin % on Invest to see its call" : "its loan isn't known yet"}</p>)}
          {invFy.any && (
            <div className="lb bk-line" data-today-invest-fy>
              <span>This FY · after charges{invFy.interest > 0 ? " and interest" : ""}{invFy.start === "unknown" ? " · start unknown" : invFy.odd.length || invFy.unmatched.length ? " · see Invest" : ""}</span>
              <span className="tnum b" style={{ color: tone(invFy.net) }}>{inr(invFy.net, { signed: true })}</span>
            </div>
          )}
        </> : <p className="nsf-hint" style={{ margin: 0 }}>{kiteLive ? "No holdings in Kite." : "Holdings show once Kite syncs."}</p>,
        inv?.any && <p className="lb td-foot" data-today-invest-line><span className="tnum hi">{invLev == null ? "—" : `${invLev.toFixed(2)}×`}</span> leverage{inv.mtf.any ? <> · interest <span className="tnum hi">{inr(inv.mtf.paid.month)}</span> this month</> : null}</p>)}

        {tile("prop", "Prop", <>
          <div className="td-fig">
            <span className="lb">Payouts − fees, FY</span>
            {fy.any ? <b className="td-hero tnum" style={{ color: tone(fy.net) }} data-today-prop>{rupees(fy.net, { signed: true })}</b>
              : <b className="td-none" data-today-prop>No payouts yet</b>}
            <span className="lb">{month.any ? <>this month <span className="tnum" style={{ color: tone(month.net) }}>{rupees(month.net, { signed: true })}</span></> : "nothing this month"}{nextPayout ? <> · {nextPayout.acct.name} {nextPayout.payout <= today() ? "payout open" : `pays ${fmtDay(nextPayout.payout, { day: "numeric", month: "short" })}`}</> : null}</span>
          </div>
          {propOpen.length > 0 && (
            <div className="td-list" data-today-prop-live>
              <p className="lb">Live · {propOpen.length} account{propOpen.length !== 1 ? "s" : ""} with positions</p>
              {propOpen.map(x => (
                <div key={x.id} className="td-row">
                  <span className="f1"><span className="rt">{x.list.length === 1 ? `${labelOf(x.list[0])} ${x.list[0].direction || ""}` : `${x.list.length} positions`}</span><span className="rs">{nameOf(x.id)}</span></span>
                  <span className="x"><span className="tnum b" style={{ color: x.known ? tone(x.mtm) : C.textD }}>{x.known ? usd(x.id)(x.mtm, { signed: true }) : "—"}</span><span className="rs tnum">{x.toStop > 0 ? `${usd(x.id)(x.toStop)} to stop` : ""}</span></span>
                </div>
              ))}
            </div>
          )}
          {rows.some(x => x.st) && (
            <div className="td-list" data-today-prop-lines>
              <p className="lb">Limits · {rows.filter(x => x.st).length} accounts · nearest first</p>
              {rows.filter(x => x.st).slice(0, isMobile ? 1 : 8).map(x => (
                <button key={x.acct.id} type="button" className="td-row" onClick={() => openScreen({ world: "prop", page: "dashboard", account: x.acct.id })} data-today-account={x.acct.id}>
                  <span className="f1"><span className="rt">{x.acct.name}</span><span className="rs">{x.st.breached ? "limit broken" : `${x.binds === "daily" ? "today's" : "overall"} line · ${x.line.used ? `${pct(x.line.used)} used` : "nothing used"}`}{x.dayUnknown ? " · level needed" : ""}</span></span>
                  <span className="x tnum b" style={{ color: x.st.breached ? C.red : undefined }}>{usd(x.acct.id)(x.line.left)}<span className="rs"> left</span></span>
                </button>
              ))}
            </div>
          )}
        </>)}
      </div>

      {reviewing && <>
        <div className="bk-sh"><h2>To review</h2><small className="tnum">{queue.length}</small>
          {/* Review and Skip: the review bar above, on every screen while there's a queue (DB1: one call to action) */}
        </div>
        <div data-today-review><ReviewQueue queue={queue} settings={settings} tradeDisp={tradeDisp} openReview={openReview} limit={8} empty="Nothing to review. Every closed trade since you turned the review on has been looked at." /></div>
      </>}
      {/* your ₹ books' journal together (Kite and Offline), as it always was at /today/trades */}
      <button type="button" className="bk-card bk-link" onClick={() => go("trades")} data-today-all-trades>
        <span className="bk-ic gold" aria-hidden="true"><Icon name="list" size={17} /></span>All trades in your ₹ books<Icon name="chevR" size={18} />
      </button>
    </div>
  );
}
