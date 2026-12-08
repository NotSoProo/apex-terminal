import { useMemo, useState } from "react";
import { Cockpit, RunsCard } from "../components/Cockpit.jsx";
import { ExposureCard } from "../components/Exposure.jsx";
import { PlansCard } from "../components/Plans.jsx";
import { NeedsYou, OpenPositions } from "./Dashboard.jsx";
import { DashBlock, WeekTrades } from "./Book.jsx";
import { BOOK_PERIODS, bookPeriodName, bookRange, dashOf, lastClosedOf, propRowsOf } from "../lib/bookPage.js";
import { PROP, accountsOf, firmOfAccount } from "../lib/accounts.js";
import { ledgerOf, payoutRate, propMoney } from "../lib/capital.js";
import { fmtDay, today } from "../lib/dates.js";
import { amt } from "../lib/money.js";
import { fyRange } from "../lib/periods.js";
import { isPlan } from "../lib/plans.js";
import { phaseName, srvOffset } from "../lib/prop.js";
import { earlyExitStats } from "../lib/review.js";
import { dailyIfStopsHit } from "../lib/thesis.js";
import { isClosed, isOpen, platformOf } from "../lib/trades.js";
import { useIsWide, usePersisted } from "../ui/hooks.js";
import { Btn, Icon, LimitBar } from "../ui/kit.jsx";
import { C, cx, tone } from "../ui/theme.js";

const day = (d) => d ? fmtDay(d, { day: "numeric", month: "short" }) : "";
// When the firm's day starts, in India (00:00 server time)
const resetIst = (tz) => { const h = (24 + 5.5 - srvOffset(tz, Date.now())) % 24; return `${String(Math.floor(h)).padStart(2, "0")}:${h % 1 ? "30" : "00"}`; };
const pct = (x) => `${Math.round(x * 100)}%`;

/**
 * Prop's page (#84 4c): every prop account (or one firm's), top to bottom Status → Dashboard → Accounts → Live → Trades
 * → Money, then All insights. One account (/prop/<account>) is the same page for it alone, with its cockpit on top.
 * Every figure is one the app already worked out (lib/prop.js accountState, lib/capital.js propMoney); this page shows them.
 */
export function PropPage({ a }) {
  const { view, viewTrades, tview, settings, disp, hideMode, propStates, propActions, setAccount, go, openReview, openTrade, openAccounts, reviewSince, world,
    needs, offBar, onNeed, barShown, twins, foldLogged, deleteTrade, closeManualTrade, editTrade, settleKitePosition, setStop, setDelta, plans } = a;
  const wide = useIsWide();
  const [period, setPeriod] = usePersisted("nsf_book_period", "month");
  const p = BOOK_PERIODS.some(([k]) => k === period) ? period : "month";
  const [from, to] = bookRange(p);
  const pName = bookPeriodName(p);
  const trades = viewTrades;
  const ids = useMemo(() => view.accounts.map(x => x.id), [view]);
  const scope = useMemo(() => (t) => view.has(t), [view]);
  // an account you've never set up nor traded (the built-in FundingPips, FundedNext) isn't one to watch, as the rail's
  // summary never listed it
  const traded = useMemo(() => new Set(tview.map(platformOf)), [tview]);
  const mine = useMemo(() => propStates.filter(x => ids.includes(x.acct.id) && (x.acct.size > 0 || traded.has(x.acct.id) || view.accounts.length === 1)), [propStates, ids, traded, view]);
  const one = view.accounts.length === 1 ? view.accounts[0] : null;
  const oneSt = one ? mine.find(x => x.acct.id === one.id) || null : null;
  const dash = useMemo(() => dashOf(trades, from, to), [trades, from, to]);
  // $ amounts, R of 1% of the account size (all of the view's sizes together), as the prop dashboard always read them
  const money = (n, o) => amt(n, disp, o);
  const ofSize = dash.n && disp.cap > 0 && hideMode !== "hidden" && !disp.capHidden ? dash.net / disp.cap * 100 : null;
  const { rows, ended, nearest, nextPayout } = useMemo(() => propRowsOf(mine), [mine]);
  const [openId, setOpenId] = useState(null);
  const [paying, setPaying] = useState(null); // { id, day, n }: "Enter ₹" on a settled cycle (n: each press opens it again)
  const [showEnded, setShowEnded] = useState(false);

  // Money that reached your bank is rupees, whatever the amounts are shown as elsewhere (Hide still hides)
  const rs = { mode: hideMode === "hidden" ? "hidden" : "numbers", cur: "₹" };
  const r = (n, o) => amt(n, rs, { cur: "₹", ...o });
  const fy = useMemo(() => propMoney(settings, tview, { ids, from: fyRange().from }), [settings, tview, ids]);
  const pm = useMemo(() => propMoney(settings, tview, { ids, from, to }), [settings, tview, ids, from, to]);
  const rate = payoutRate(settings, ids);
  // your share as the cockpit works it out, else the ledger's (a funded account without its size), as the rail's was
  const allTime = useMemo(() => propMoney(settings, tview, { ids }), [settings, tview, ids]);
  const ledgerShare = new Map(allTime.accounts.map(x => [x.id, x.share]));
  const pending = rows.filter(x => x.acct.phase === "funded").reduce((s, x) => s + (x.st?.share ?? ledgerShare.get(x.acct.id) ?? 0), 0) * rate;
  const back = allTime.fees > 0 ? Math.max(0, allTime.payouts / allTime.fees) : null;
  const awaiting = mine.filter(x => x.st?.awaiting);
  // a settled cycle's "add the ₹" is the card above, with its Enter ₹: not twice
  const items = offBar(needs).filter(i => !(i.kind === "view" && awaiting.some(x => x.acct.id === i.account) && /cycle settled/.test(i.text)));

  // ── Live ──
  const open = trades.filter(isOpen);
  const openPlans = tview.filter(t => isPlan(t) && t.status === "Planned" && view.has(t));
  const notTaken = tview.filter(t => isPlan(t) && t.status === "Cancelled" && view.has(t)).sort((x, y) => (y.cancelledAt || 0) - (x.cancelledAt || 0));
  const stopsOf = (id) => dailyIfStopsHit(tview.filter(t => isOpen(t) && platformOf(t) === id), mine.find(x => x.acct.id === id)?.st);
  const nameOf = useMemo(() => { const m = new Map(accountsOf(settings).map(x => [x.id, x.name])); return (t) => m.get(platformOf(t)) || platformOf(t); }, [settings]);
  const mUsd = (acct) => (n, o) => amt(n, { ...disp, cur: "$", cap: acct.size }, { cur: "$", ...o });

  const nLine = nearest?.line;
  const nIf = nearest && nearest.binds === "daily" ? stopsOf(nearest.acct.id) : null;
  return (
    <div className="bk" data-book="Prop" data-prop-page={one ? one.id : view.id}>
      {(awaiting.length > 0 || items.length > 0) && (
        <div className="stack" style={{ gap: 10 }} data-do-now>
          {awaiting.map(({ acct, st }) => (
            <div key={acct.id} className="bk-card bk-alert" data-awaiting-payout={acct.id}>
              <span className="bk-ic gold" aria-hidden="true"><Icon name="check" size={17} /></span>
              <span className="f1"><span className="rt">{acct.name}: cycle settled {day(st.awaiting.day)}, your share ≈ {mUsd(acct)(st.awaiting.usd * st.split / 100)}</span><span className="rs">What reached the bank in ₹?</span></span>
              <Btn variant="primary" onClick={() => { setOpenId(acct.id); setPaying({ id: acct.id, day: st.awaiting.day, n: Date.now() }); setTimeout(() => document.getElementById(`cockpit-${acct.id}`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 50); }}>Enter ₹</Btn>
            </div>
          ))}
          {items.length > 0 && <NeedsYou items={items} onAction={onNeed} besideBar={barShown} />}
        </div>
      )}

      {one ? (
        oneSt?.st ? <Cockpit acct={oneSt.acct} st={oneSt.st} disp={disp} actions={propActions} stops={stopsOf(one.id)} startPaying={paying?.id === one.id ? paying.day : false} key={paying?.id === one.id ? `pay${paying.n}` : "c"} />
          : <p className="nsf-hint">{one.archived ? `${one.name} is ${one.status === "failed" ? "a failed" : one.status === "passed" ? "a passed" : "an archived"} account. Its trades and history stay here.` : <>Set {one.name}'s size to see its rules: <button type="button" className="link-btn" onClick={() => propActions.open(one.id)}>Edit account</button>.</>}</p>
      ) : (
        <section className="bk-card bk-status prop" aria-label="Status" data-book-status>
          <div className="bk-fig" data-prop-money>
            <span className="lb">Prop money</span><b className="tnum" style={{ color: fy.any ? tone(fy.net) : C.textD }}>{fy.any ? r(fy.net, { signed: true }) : "—"}</b><span className="lb mu">payouts − fees, FY</span>
          </div>
          <div className="bk-fig" data-prop-nearest>
            <span className="lb">Nearest</span><b className="tnum" style={{ color: nearest?.st?.breached ? C.red : undefined }}>{nLine ? mUsd(nearest.acct)(nLine.left) : "—"}</b><span className="lb mu">{nearest ? `left · ${nearest.acct.name}${nearest.dayUnknown ? " · today's level needed" : ""}` : "no active account"}</span>
          </div>
          <div className="bk-fig" data-prop-payout>
            <span className="lb">Next payout</span><b className="tnum">{nextPayout ? (nextPayout.payout <= today() ? "open now" : day(nextPayout.payout)) : "—"}</b><span className="lb mu">{nextPayout ? nextPayout.acct.name : "no funded account"}</span>
          </div>
          <div className="bk-fig" data-prop-pending>
            <span className="lb">Pending</span><b className="tnum">{pending > 0 ? `≈ ${r(pending)}` : "—"}</b><span className="lb mu">in funded, once paid</span>
          </div>
          {nLine && (
            <div className="bk-ceiling" data-prop-line>
              <div className="lb bk-line"><span>{nearest.acct.name} · {nearest.binds === "daily" ? "today's line" : "overall line"}</span><span><b className="tnum hi">{pct(nLine.used)}</b> used</span></div>
              <LimitBar used={nLine.used} ifHit={nIf?.share ?? null} label={`${nearest.acct.name}: ${nearest.binds === "daily" ? "today's" : "the overall"} line ${pct(nLine.used)} used${nIf?.share != null ? `, ${pct(nIf.share)} if its stops hit` : ""}`} style={{ marginTop: 9 }} />
              <div className="lb bk-line" style={{ marginTop: 10 }}>
                <span>{nIf?.share != null ? <><span className="tnum">{pct(nIf.share)}</span> if its stops hit</> : nearest.binds === "daily" ? `resets ${resetIst(nearest.st.tz)} IST` : `line at ${mUsd(nearest.acct)(nearest.st.maxFloor)}`}</span>
                <span><b className="tnum hi">{mUsd(nearest.acct)(nLine.left)}</b> left</span>
              </div>
            </div>
          )}
        </section>
      )}

      <DashBlock dash={dash} money={money} p={p} pName={pName} setPeriod={setPeriod} anyClosed={trades.some(isClosed)} lastDay={lastClosedOf(trades)} label="Net after commission and swap"
        sub={ofSize != null ? <span className="tnum hi" data-hero-return="capital">{ofSize >= 0 ? "+" : "−"}{Math.abs(ofSize).toFixed(2)}% of account size</span> : null} />

      {!one && (rows.length > 0 || ended.length > 0) && <>
        <div className="bk-sh"><h2>Accounts</h2><small className="tnum">{rows.length} · nearest to breach first</small></div>
        <div className="bk-card bk-accts" aria-label="Prop accounts" role="group">
          {rows.map(x => {
            const isOpenRow = openId === x.acct.id;
            const m = mUsd(x.acct);
            return (
              <div key={x.acct.id} className={cx("acct-row", isOpenRow && "open")} data-account={x.acct.id}>
                <button type="button" className="acct-head" onClick={() => setOpenId(isOpenRow ? null : x.acct.id)} aria-expanded={isOpenRow} aria-controls={isOpenRow ? `acct-${x.acct.id}` : undefined}>
                  <span className="acct-name"><span className="rt">{x.acct.name}</span>
                    <span className="rs">{phaseName(x.acct)}{x.st ? ` · resets ${resetIst(x.st.tz)} IST` : ""}{x.payout ? ` · payout ${x.payout <= today() ? "open" : day(x.payout)}` : ""}{x.st?.breached ? " · limit broken" : ""}{x.dayUnknown ? " · today's level needed" : ""}</span></span>
                  {x.st ? <>
                    <span className="acct-line lb">{x.binds === "daily" ? "Daily" : "Overall"}</span>
                    <span className="acct-bar"><LimitBar used={x.line.used ?? 0} label={`${x.acct.name}: ${x.binds === "daily" ? "today's" : "the overall"} line ${pct(x.line.used ?? 0)} used`} /></span>
                    <span className="acct-used tnum">{pct(x.line.used ?? 0)}</span>
                    <span className="acct-left tnum b" style={{ color: x.st.breached ? C.red : undefined }}>{m(x.line.left)}<span className="lb mu"> left</span></span>
                    <span className="acct-bal tnum dim">{m(x.st.balance)}</span>
                  </> : <span className="acct-unset lb">size not set</span>}
                  <Icon name={isOpenRow ? "chevD" : "chevR"} size={16} />
                </button>
                {isOpenRow && (
                  <div className="acct-body" id={`acct-${x.acct.id}`}>
                    {x.st ? <Cockpit acct={x.acct} st={x.st} disp={disp} actions={propActions} stops={stopsOf(x.acct.id)} startPaying={paying?.id === x.acct.id ? paying.day : false} key={paying?.id === x.acct.id ? `pay${paying.n}` : "c"} />
                      : <p className="nsf-hint">Set the account size to see its rules: <button type="button" className="link-btn" onClick={() => propActions.open(x.acct.id)}>Edit account</button>.</p>}
                    <Btn variant="ghost" icon="chevR" onClick={() => setAccount(x.acct.id)} data-open-account={x.acct.id} style={{ marginTop: 10 }}>Open {x.acct.name}</Btn>
                  </div>
                )}
              </div>
            );
          })}
          {ended.length > 0 && (
            <div className="acct-ended">
              <button type="button" className="bk-row bk-more" onClick={() => setShowEnded(v => !v)} aria-expanded={showEnded} data-ended>
                <span className="dim">{ended.length} ended (passed or failed)</span><Icon name={showEnded ? "chevD" : "chevR"} size={16} />
              </button>
              {showEnded && ended.map(({ acct }) => (
                <button key={acct.id} type="button" className="bk-row" onClick={() => setAccount(acct.id)} data-account={acct.id}>
                  <span className="f1"><span className="rt">{acct.name}</span><span className="rs">{phaseName(acct)} · {acct.status === "failed" ? "failed" : "passed"}</span></span><Icon name="chevR" size={16} />
                </button>
              ))}
            </div>
          )}
        </div>
      </>}

      {(open.length > 0 || openPlans.length > 0 || notTaken.length > 0) && <>
        <div className="bk-sh"><h2>Live</h2><small className="tnum">{open.length} position{open.length !== 1 ? "s" : ""}</small></div>
        <div className="stack" style={{ gap: 12 }}>
          {open.length > 0 && <OpenPositions ideas trades={trades} settings={settings} disp={disp} onCloseManual={closeManualTrade} onEditManual={editTrade} onSettle={settleKitePosition} onSetStop={setStop} kiteLive={null} early={earlyExitStats(trades.filter(isClosed))} twins={twins.filter(x => !x.sure)} onFoldLogged={(x) => foldLogged([x])} onDeleteTrade={deleteTrade} onUpload={() => go("import")} />}
          {open.length > 0 && <ExposureCard trades={trades} allTrades={tview} view={view} settings={settings} capital={a.capital} kiteLive={null} disp={disp} propStates={propStates} onSetStop={setStop} onSetDelta={setDelta} />}
          <PlansCard plans={openPlans} notTaken={notTaken} settings={settings} hidden={hideMode === "hidden"} onEdit={plans.edit} onEnter={plans.enter} onCancel={plans.cancel} onReopen={plans.reopen} onRemove={plans.remove} />
        </div>
      </>}

      <WeekTrades trades={trades} scope={scope} tview={tview} reviewSince={reviewSince} money={money} wide={wide} openReview={openReview} openTrade={openTrade} world={world} go={go} acctName={one ? null : nameOf} />

      <div className="bk-sh"><h2>Money</h2><small>{pName.charAt(0).toUpperCase() + pName.slice(1)}</small><button type="button" className="bk-sh-x gold" onClick={() => openAccounts("ledger")} data-book-ledger>Ledger<Icon name="chevR" size={16} /></button></div>
      <div className="bk-card bk-money" data-book-money>
        <div className="bk-row" data-prop-period>
          <span className="f1"><span className="rt">Payouts − fees</span><span className="rs">payouts <span className="tnum" style={{ color: C.green }}>{r(pm.payouts, { signed: pm.payouts > 0 })}</span> · fees <span className="tnum" style={{ color: pm.fees ? C.red : undefined }}>{r(-pm.fees)}</span></span></span>
          <span className="x tnum b" style={{ color: pm.payouts || pm.fees ? tone(pm.net) : C.textD }}>{pm.payouts || pm.fees ? r(pm.net, { signed: true }) : "—"}</span>
        </div>
        {dash.n > 0 && (
          <div className="bk-row" data-prop-costs>
            <span className="f1"><span className="rt">Commission &amp; swap</span><span className="rs">on {dash.n} trade{dash.n !== 1 ? "s" : ""} · in the net above</span></span>
            <span className="x tnum b" style={{ color: dash.charges > 0 ? C.red : undefined }}>{money(-dash.charges)}</span>
          </div>
        )}
        {back != null && (
          <div className="bk-row" data-prop-back>
            <span className="f1"><span className="rt">Fees earned back</span><span className="rs">payouts ÷ fees, all time</span></span>
            <span className="x tnum b" style={{ color: back >= 1 ? C.green : undefined }}>{back >= 1 ? "all ✓" : `${Math.floor(back * 100)}%`}</span>
          </div>
        )}
        {awaiting.map(({ acct, st }) => (
          <div key={acct.id} className="bk-row" data-waiting={acct.id}>
            <span className="f1"><span className="rt">Waiting for its ₹</span><span className="rs">{acct.name} · {mUsd(acct)(st.awaiting.usd * st.split / 100)} · settled {day(st.awaiting.day)}</span></span>
          </div>
        ))}
        {pending > 0 && (
          <div className="bk-row" data-prop-pending-row>
            <span className="f1"><span className="rt">Pending in funded</span><span className="rs">your share, at the rate past payouts came in · counts once paid</span></span>
            <span className="x tnum b">≈ {r(pending)}</span>
          </div>
        )}
      </div>
      {!one && <RunsCard accounts={accountsOf(settings).filter(x => x.kind === "prop" && (!view.firm || firmOfAccount(x) === view.firm))} ledger={ledgerOf(settings)} disp={disp} onView={setAccount} openAccounts={openAccounts} />}

      <button type="button" className="bk-card bk-link" onClick={() => go("insights")} data-book-insights>
        <span className="bk-ic gold" aria-hidden="true"><Icon name="bars" size={17} /></span>All insights on {one ? one.name : view.id === PROP ? "Prop" : view.label}<Icon name="chevR" size={18} />
      </button>
    </div>
  );
}
