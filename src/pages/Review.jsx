import { useEffect } from "react";
import { STUDENT } from "../lib/edition.js";
import { BiasCard } from "../components/BiasCard.jsx";
import { MonthReview, WeekReview } from "../components/Reviews.jsx";
import { ReviewQueue } from "../components/ReviewQueue.jsx";
import { accountsOf, PROP, worldOfTrade } from "../lib/accounts.js";
import { addDays, fmtDay, istDayOfMonth, istWeekday, mondayOfWeekId, shiftMonth, today, weekIdOf, weekStart } from "../lib/dates.js";
import { bookReturnsOf, weekCeilingOf } from "../lib/figures.js";
import { codeOf, labelOf } from "../lib/instruments.js";
import { amt } from "../lib/money.js";
import { monthBounds, monthNeeds, monthStatus } from "../lib/monthClose.js";
import { ledgerOf } from "../lib/capital.js";
import { kiteBookOf } from "../lib/kiteBook.js";
import { isPlan } from "../lib/plans.js";
import { GAP_LABEL, reviewGaps, reviewQueueOf } from "../lib/review.js";
import { CHECKS_V2, EXITS_V2, MOODS_V2, SETUPS_V2 } from "../lib/reviewV2.js";
import { closedDate, isClosed, isUsd, netOf, platformOf, rOf } from "../lib/trades.js";
import { store } from "../lib/storage.js";
import { Badge, Btn, Card, Chip, Empty, Icon, IconBtn, Segmented } from "../ui/kit.jsx";
import { C, cx, tone } from "../ui/theme.js";

// Review (#84 4f): reflection, in five tabs. Day: the review queue across your books (the same as Today's), the Bias
// card and what closed today. Week: each book's week, then the weekly review. Month: each book's close, then the
// monthly review. Insights: a book's All insights (its own address, /kite/insights…). Playbook: the setups and the
// checklist, as the app defines them. Status lives in the books; Review is for looking back.
const TABS = [["day", "Day"], ["week", "Week"], ["month", "Month"], ["insights", "Insights"], ["playbook", "Playbook"]];

/** Review's tabs, on Review and on a book's All insights (which is its Insights tab) */
export function ReviewTabs({ tab, onTab }) {
  return <Segmented label="Review" className="rv-tabs seg-auto" options={TABS} value={tab} onChange={onTab} />;
}

/**
 * Above a book's All insights (#84 4f): Review's tabs (it is Review's Insights) and the books to pick from: Kite,
 * Offline, Prop (every account), each prop account. The one in view is remembered for Review's Insights tab.
 */
export function InsightsHead({ a }) {
  const { settings, view, world, openScreen, openReviewTab, propOnly } = a;
  const here = { world, account: view.id };
  useEffect(() => { store.set("nsf_insights_book", here); }, [here.world, here.account]); // eslint-disable-line react-hooks/exhaustive-deps
  // the prop accounts in use (a size or trades), as Prop's page lists them
  const used = new Set(a.tview.map(t => t.platform));
  const accts = accountsOf(settings).filter(x => !x.archived && (x.kind !== "prop" || +x.size > 0 || used.has(x.id)));
  const books = [
    ...(propOnly ? [] : [["personal", "Kite", "Kite"], ...(accts.some(x => x.id === "Offline") ? [["personal", "Offline", "Offline"]] : [])]),
    ...(accts.some(x => x.kind === "prop") ? [["prop", PROP, "Prop"]] : []),
    ...accts.filter(x => x.kind === "prop").map(x => ["prop", x.id, x.name]),
  ];
  const on = (w, id) => w === world && view.id === id;
  return (
    <div className="stack" style={{ gap: 12, marginBottom: 16 }} data-insights-head>
      <ReviewTabs tab="insights" onTab={(t) => t !== "insights" && openReviewTab(t)} />
      <div className="row ins-books" role="group" aria-label="Book" style={{ gap: 6, flexWrap: "wrap" }}>
        {books.map(([w, id, name]) => <Chip key={`${w}|${id}`} on={on(w, id)} onClick={() => openScreen({ world: w, page: "insights", account: id })} data-insights-book={id}>{name}</Chip>)}
      </div>
    </div>
  );
}

// The week Review opens on: last week on a Monday (its review is due), else this one; the month: last month until the
// 10th, else this one
const defaultWeek = () => istWeekday() === 1 ? addDays(weekStart(), -7) : weekStart();
const defaultMonth = () => istDayOfMonth() <= 10 ? shiftMonth(today().slice(0, 7), -1) : today().slice(0, 7);
const monthName = (m, year = true) => new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString("en-GB", { month: "long", ...(year ? { year: "numeric" } : {}) });

// Each book's trades: Kite, Offline (your other ₹ book), Prop (every prop account, in $). acct: the account whose
// capital and return the row reads
const BOOKS = [
  { id: "kite", name: "Kite", acct: "Kite", has: (t) => !isUsd(t) && platformOf(t) === "Kite" },
  { id: "offline", name: "Offline", acct: "Offline", has: (t) => !isUsd(t) && platformOf(t) !== "Kite" },
  { id: "prop", name: "Prop", usd: true, has: (t) => isUsd(t) && worldOfTrade(t) === "prop" },
];

/**
 * A period's numbers for each book with trades in it: net, trades, won, average R; a ₹ book's return beside once it has
 * its own capital (as its page). Kite's net is its page's: the period's account charges from the funds statement come
 * off it. With your capital hidden the ₹ rows read in R (ST4), each on its book's capital for the period.
 */
function BookRows({ closed, settings, capital, from, to, pdisp, hideMode, extra = null }) {
  const returns = closed.some(t => !isUsd(t)) && capital.split ? bookReturnsOf({ trades: closed, settings, capital, from, to }) : [];
  const kiteCharges = kiteBookOf(ledgerOf(settings), from, to).charges || 0;
  const rows = BOOKS.map(b => {
    const list = closed.filter(b.has), charges = b.id === "kite" ? kiteCharges : 0;
    if (!list.length && !charges) return null;
    const net = list.reduce((s, t) => s + netOf(t), 0) - charges, won = list.filter(t => netOf(t) > 0).length;
    const rs = list.map(rOf).filter(r => r != null), avgR = rs.length ? rs.reduce((x, y) => x + y, 0) / rs.length : null;
    const ret = b.usd ? null : returns.find(x => x.id === b.acct) || null;
    return { ...b, n: list.length, net, won, avgR, ret, charges };
  }).filter(Boolean);
  const rDisp = (b) => ({ ...pdisp, cap: capital.of(b.acct).periodBase(from, to), ...(pdisp.capHidden && pdisp.mode === "numbers" ? { mode: "R" } : {}) });
  const money = (b) => b.usd ? amt(b.net, { mode: hideMode === "hidden" ? "hidden" : "numbers", cur: "$" }, { signed: true, cur: "$" }) : amt(b.net, rDisp(b), { signed: true });
  const showRet = hideMode !== "hidden" && !pdisp.capHidden;
  if (!rows.length) return <Empty icon="calendar" title="No closed trades">Nothing closed in any {STUDENT ? "account" : "book"} in this period.</Empty>;
  return (
    <div className="bk-card bk-money rv-books" data-review-books>
      {rows.map(b => (
        <div key={b.id} className="bk-row" data-review-book={b.id}>
          <span className="f1"><span className="rt">{b.name}</span>
            <span className="rs tnum">{b.n} trade{b.n !== 1 ? "s" : ""} · {b.won} won{b.avgR != null ? ` · avg ${b.avgR >= 0 ? "+" : "−"}${Math.abs(b.avgR).toFixed(2)}R` : ""}{b.charges ? ` · ${amt(Math.abs(b.charges), rDisp(b))} account ${b.charges > 0 ? "charges" : "refunds"}` : ""}{showRet && b.ret?.pct != null ? ` · return ${b.ret.pct >= 0 ? "+" : "−"}${Math.abs(b.ret.pct).toFixed(2)}%` : ""}</span></span>
          <span className="x tnum b" style={{ color: tone(b.net) }} data-review-net>{money(b)}</span>
        </div>
      ))}
      {extra}
    </div>
  );
}

// A row of the month's close: done or not, what it means, and where to do it
const CloseRow = ({ id, done, title, sub, action, onAction, na = false }) => (
  <div className="bk-row" data-close={id} data-done={na ? "na" : done ? "yes" : "no"}>
    <span className={cx("bk-ic", na ? null : done ? "up" : "gold")} aria-hidden="true"><Icon name={na ? "x" : done ? "check" : "clock"} size={15} /></span>
    <span className="f1"><span className="rt">{title}</span><span className="rs">{sub}</span></span>
    {action && !done && !na && <span className="x"><Btn size="sm" variant="ghost" onClick={onAction}>{action}</Btn></span>}
  </div>
);

function PlaybookTab() {
  return (
    <div className="stack" style={{ gap: 16 }} data-playbook>
      <p className="nsf-hint" style={{ margin: "0 4px" }}>The rules every review and every Strategy figure refers to, as the app defines them. Read-only: the same for you and in NSF² Learn.</p>
      <Card title="Setups" sub="Every trade gets one">
        {SETUPS_V2.map(([name, how]) => <div key={name} className="list-row" data-setup={name}><span className="row-title">{name}</span><span className="row-meta">{how}</span></div>)}
        <p className="nsf-hint" style={{ margin: "8px 0 0" }}>M · W · D: the monthly, weekly and daily bias, then the timeframe for context and the one for the entry.</p>
      </Card>
      <Card title="The checklist" sub="Seven lines, each aligned or not, in the order the trade unfolds. It starts blank: every line is a decision.">
        <div className="list-row" data-check="daily"><span className="row-title">Daily bias</span><span className="row-meta">The day's bias on the trade's market, shared by that day's trades there (Bias card); a market off the card keeps its own</span></div>
        {CHECKS_V2.map(([key, , , full]) => <div key={key} className="list-row" data-check={key}><span className="row-title">{full}</span></div>)}
      </Card>
      <Card title="The grade" sub="Worked out from the checklist, unless you pick one yourself">
        {[["A+", "All seven aligned, and the monthly and weekly with the trade too"], ["A", "All seven aligned, the monthly or weekly not"], ["B", "One of the seven not aligned"], ["C", "Two or more not aligned"]].map(([g, w]) => (
          <div key={g} className="list-row" data-grade={g}><Badge color={g === "A+" || g === "A" ? C.green : g === "B" ? C.amber : C.red}>{g}</Badge><span className="row-meta" style={{ flex: 1, marginLeft: 10 }}>{w}</span></div>
        ))}
        <p className="nsf-hint" style={{ margin: "8px 0 0" }}>A grade counts toward the Strategy figures only if its checklist was saved before the exit or within 24 hours of it.</p>
      </Card>
      <div className="g2" style={{ alignItems: "start" }}>
        <Card title="How you entered">{MOODS_V2.map(([m, w]) => <div key={m} className="list-row"><span className="row-title">{m}</span><span className="row-meta">{w}</span></div>)}</Card>
        <Card title="How it exited">{EXITS_V2.map(([v, , full]) => <div key={v} className="list-row"><span className="row-title">{full}</span></div>)}</Card>
      </div>
      <p className="nsf-hint" style={{ margin: "0 4px" }}>A review is done with the setup, the seven lines, the stop, how you entered and how it exited. Details and the key lesson are optional.</p>
    </div>
  );
}

export function ReviewPage({ a }) {
  const { tview, settings, setSettings, reviews, setReviews, reviewing, reviewSince, tradeDisp, pdisp, hideMode, capital, openReview, openReviewTab, openScreen, go, setModal, openAccounts, fills, ignored, notify, reviewAt, propOnly, propStates } = a;
  const tab = TABS.some(([t]) => t === reviewAt?.tab) ? reviewAt.tab : "day";
  const trades = tview.filter(t => !isPlan(t));
  const closed = trades.filter(isClosed);
  const onSave = (key, form) => { setReviews(r => ({ ...r, [key]: { ...form, completedAt: new Date().toISOString() } })); notify(key.startsWith("week_") ? "Week saved" : "Month saved"); };
  // Insights is a book's All insights: the one you last looked at
  const onTab = (t) => {
    if (t !== "insights") return openReviewTab(t);
    const last = store.get("nsf_insights_book", null) || (propOnly ? { world: "prop", account: PROP } : { world: "personal", account: "Kite" });
    openScreen({ world: last.world, page: "insights", account: last.account });
  };

  let body = null;
  if (tab === "day") {
    const queue = reviewQueueOf(trades, reviewing, reviewSince);
    const todays = closed.filter(t => closedDate(t) === today()).sort((x, y) => (y.exitTime || y.entryTime || "").localeCompare(x.exitTime || x.entryTime || ""));
    body = <>
      <div className="bk-sh"><h2>To review</h2><small className="tnum">{queue.length}</small>
        {queue.length > 0 && <Btn variant="primary" size="sm" className="bk-sh-x" icon="review" onClick={() => { if (!openReview("personal")) openReview("prop"); }} data-start-review>Review {queue.length}</Btn>}</div>
      {reviewing
        ? <ReviewQueue queue={queue} settings={settings} tradeDisp={tradeDisp} openReview={openReview} empty="Nothing left to review." />
        : <p className="nsf-hint" style={{ margin: "0 4px" }}>The daily review is off. Turn it on in <button type="button" className="link-btn" onClick={() => setModal("settings")}>Settings</button>: closed trades then queue here, one screen each.<span className="desk-only"> On a laptop, 1–4 grade, s sets the setup and y / n the draw on liquidity.</span></p>}
      <BiasCard settings={settings} setSettings={setSettings} />
      <div className="bk-sh"><h2>Closed today</h2><small className="tnum">{todays.length}</small></div>
      {todays.length > 0 ? (
        <div className="bk-card bk-money" data-review-today>
          {todays.map(t => {
            const gaps = reviewGaps(t), done = !t.direction || !gaps.length;
            return (
              <button key={t.id} type="button" className="bk-row" onClick={() => openReview(worldOfTrade(t), [t.id])} data-review-trade={t.id}>
                <span className="f1"><span className="rt">{labelOf(t)} {t.direction && <span className="dim">{t.direction}</span>}</span>
                  <span className="rs">{codeOf(t) ? `${codeOf(t)} · ` : ""}{done ? "Reviewed" : `To finish: ${gaps.map(g => GAP_LABEL[g]).join(" · ")}`}</span></span>
                <span className="x tnum b" style={{ color: tone(netOf(t)) }}>{amt(netOf(t), tradeDisp(t), { signed: true, cur: isUsd(t) ? "$" : "₹" })}</span>
              </button>
            );
          })}
        </div>
      ) : <p className="nsf-hint" style={{ margin: "0 4px" }}>Nothing closed today.</p>}
    </>;
  } else if (tab === "week") {
    const ws = mondayOfWeekId(reviewAt?.at) || defaultWeek(), we = addDays(ws, 6), thisWeek = weekStart();
    const inWeek = closed.filter(t => closedDate(t) >= ws && closedDate(t) <= we);
    const ceil = weekCeilingOf({ trades: closed, settings, capital, ws, we });
    // stepping keeps the focus on the period (Next turns off at this week)
    const step = (k) => { openReviewTab("week", weekIdOf(addDays(ws, 7 * k))); setTimeout(() => document.querySelector("[data-review-week]")?.focus({ preventScroll: true }), 60); };
    body = <>
      <div className="rv-period">
        <IconBtn icon="chevL" label="Previous week" onClick={() => step(-1)} />
        <span className="rv-p" aria-live="polite" tabIndex={-1} data-review-week={weekIdOf(ws)}>{fmtDay(ws)} – {fmtDay(we)}{ws === thisWeek ? " · this week" : ws === addDays(thisWeek, -7) ? " · last week" : ""}{reviews?.["week_" + ws] ? " · saved" : ""}</span>
        <IconBtn icon="chevR" label="Next week" onClick={() => step(1)} disabled={ws >= thisWeek} />
      </div>
      <BookRows closed={inWeek} settings={settings} capital={capital} from={ws} to={we} pdisp={pdisp} hideMode={hideMode}
        extra={ceil && inWeek.some(t => !isUsd(t)) && (
          <div className="bk-row" data-review-ceiling>
            <span className="f1"><span className="rt">Weekly ceiling</span><span className="rs">Your ₹ books together{ceil.net >= 0 ? ": a week in profit uses none of it" : ""}</span></span>
            <span className="x tnum b" style={{ color: ceil.used >= 1 ? C.red : ceil.used > 0.6 ? C.amber : C.textM }}>{Math.round(ceil.used * 100)}% used</span>
          </div>
        )} />
      <WeekReview key={ws} ws={ws} we={we} trades={trades} settings={settings} setSettings={setSettings} disp={pdisp} capital={capital} reviews={reviews} onSave={onSave} onOpenTrades={() => go("trades")} />
    </>;
  } else if (tab === "month") {
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(reviewAt?.at || "") ? reviewAt.at : defaultMonth(), [from, to] = monthBounds(month), thisMonth = today().slice(0, 7);
    const inMonth = closed.filter(t => closedDate(t) >= from && closedDate(t) <= to);
    const ended = month < thisMonth;
    // Each book's close (phase 6 adds Close month itself)
    const kiteTraded = !!monthNeeds({ month, fills, ignored, trades });
    const kiteChecked = !!monthStatus(settings, month, fills, ignored);
    const stmt = (settings?.kiteStatementThrough || "") >= to;
    // MTF in the month: a record in it, or one before it still borrowing (a record is kept only when the amounts change)
    const mtfLog = settings?.mtfLog || {}, mtfBefore = Object.keys(mtfLog).filter(d => d < from).sort().pop();
    const mtfDays = Object.keys(mtfLog).some(d => d >= from && d <= to) || (!!mtfBefore && Object.values(mtfLog[mtfBefore] || {}).some(v => +v > 0));
    // payouts on record without their ₹, and a cycle settled in the month still waiting for its ₹ (prop.js awaiting)
    const waiting = (propStates || []).filter(x => x.st?.awaiting && x.st.awaiting.day >= from && x.st.awaiting.day <= to).length;
    const payouts = ledgerOf(settings).filter(e => e.type === "payout" && e.date >= from && e.date <= to), unpaid = payouts.filter(e => !(+e.amount > 0)).length + waiting;
    const offline = accountsOf(settings).find(x => x.id === "Offline" && !x.archived);
    const offTraded = inMonth.some(t => platformOf(t) === "Offline");
    const offOk = !!settings?.offlineMonths?.[month];
    const step = (k) => { openReviewTab("month", shiftMonth(month, k)); setTimeout(() => document.querySelector("[data-review-month]")?.focus({ preventScroll: true }), 60); };
    body = <>
      <div className="rv-period">
        <IconBtn icon="chevL" label="Previous month" onClick={() => step(-1)} />
        <span className="rv-p" aria-live="polite" tabIndex={-1} data-review-month={month}>{monthName(month)}{reviews?.[month] ? " · saved" : ""}</span>
        <IconBtn icon="chevR" label="Next month" onClick={() => step(1)} disabled={month >= thisMonth} />
      </div>
      <BookRows closed={inMonth} settings={settings} capital={capital} from={from} to={to} pdisp={pdisp} hideMode={hideMode} />
      {<>
        <div className="bk-sh"><h2>{propOnly ? "Close the month" : "Close each book"}</h2></div>
        <div className="bk-card bk-money" data-month-close>
          {!propOnly && <>
          <CloseRow id="kite-tradebook" na={!kiteTraded} done={kiteChecked} title="Kite: tradebook" sub={!kiteTraded ? "No Kite trades this month" : kiteChecked ? "Checked against the month's tradebook" : ended ? "Upload the month's tradebook to check it" : "Once the month ends"} action={ended ? "Upload" : null} onAction={() => go("import")} />
          <CloseRow id="kite-statement" done={stmt} title="Kite: funds statement" sub={stmt ? "The month's charges and money in and out, from the statement" : ended ? "Upload the funds statement through the month's end" : "Once the month ends"} action={ended ? "Upload" : null} onAction={() => go("import")} />
          <CloseRow id="invest-interest" na={!mtfDays} done={stmt} title="Invest: actual MTF interest" sub={!mtfDays ? "No MTF this month" : stmt ? "From the funds statement" : "Estimated until the funds statement is in"} action={ended ? "Upload" : null} onAction={() => go("import")} />
          </>}
          <CloseRow id="prop-payouts" na={!payouts.length && !waiting} done={!unpaid} title={propOnly ? "Payouts received in ₹" : "Prop: payouts received in ₹"} sub={unpaid ? `${unpaid} payout${unpaid !== 1 ? "s" : ""} without the ₹ that reached the bank` : payouts.length ? "Every payout this month has its ₹" : "No payouts this month"} action="Add ₹" onAction={() => openAccounts("ledger")} />
          {offline && !propOnly && <CloseRow id="offline" na={!offTraded} done={offOk} title="Offline: confirmed" sub={!offTraded ? "No Offline trades this month" : offOk ? "You confirmed its trades" : "Check its trades are all in, then confirm"} action={ended ? "Confirm" : null}
            onAction={() => setSettings(s => ({ ...s, offlineMonths: { ...(s.offlineMonths || {}), [month]: Date.now() } }))} />}
        </div>
        {!propOnly && <p className="nsf-hint" style={{ margin: "0 4px" }}>Close month, which locks the month once each book is closed, comes in a later update.</p>}
      </>}
      <div className="bk-sh"><h2>The month's review</h2></div>
      <MonthReview key={month} month={month} trades={trades} reviews={reviews} onSave={onSave} />
    </>;
  } else if (tab === "playbook") body = <PlaybookTab />;

  return (
    <div className="stack rv" style={{ gap: 16 }} data-review-page data-review-tab={tab}>
      <ReviewTabs tab={tab} onTab={onTab} />
      {body}
    </div>
  );
}
