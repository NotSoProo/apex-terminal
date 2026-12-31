import { useState } from "react";
import { accountsOf, worldOfTrade } from "../lib/accounts.js";
import { fmtDay, today } from "../lib/dates.js";
import { STUDENT } from "../lib/edition.js";
import { labelOf } from "../lib/instruments.js";
import { amt } from "../lib/money.js";
import { closedDate, isUsd, netOf, platformOf } from "../lib/trades.js";
import { Icon } from "../ui/kit.jsx";
import { cx, tone } from "../ui/theme.js";

/** The queue's rows, each opening its trade in review mode (Today's To review, Review's Day). byDay: under each day's
 *  heading, newest first, the first `limit` with Show all (Review's Day: a long queue reads by day, not as one column) */
export function ReviewQueue({ queue, settings, tradeDisp, openReview, limit = Infinity, empty, byDay = false }) {
  const [all, setAll] = useState(false);
  const names = new Map(accountsOf(settings).map(x => [x.id, x.name])), nameOf = (id) => names.get(id) || id;
  // NSF² Learn is all prop: the account is enough
  const bookOf = (t) => worldOfTrade(t) === "prop" && !STUDENT ? `Prop · ${nameOf(platformOf(t))}` : nameOf(platformOf(t));
  const shown = all ? queue : queue.slice(0, limit);
  const row = (t) => (
    <button key={t.id} type="button" className="bk-row" onClick={() => openReview(worldOfTrade(t), [t.id])} data-review-trade={t.id}>
      <span className={cx("bk-ic", netOf(t) > 0 ? "up" : netOf(t) < 0 ? "dn" : null)} aria-hidden="true"><Icon name={t.direction === "Short" ? "downRight" : "upRight"} size={15} strokeWidth={2.2} /></span>
      <span className="f1"><span className="rt">{labelOf(t)} <span className="dim">{t.direction}</span></span><span className="rs">{bookOf(t)}{t.setupTag ? <> · <span className="tag">{t.setupTag}</span></> : " · no setup"}</span></span>
      <span className="x tnum b" style={{ color: tone(netOf(t)) }}>{amt(netOf(t), tradeDisp(t), { signed: true, cur: isUsd(t) ? "$" : "₹" })}</span>
    </button>
  );
  const days = [];
  if (byDay) for (const t of shown) { const d = closedDate(t); const last = days[days.length - 1]; if (last && last.d === d) last.ts.push(t); else days.push({ d, ts: [t] }); }
  return (
    <div className="bk-card bk-money" data-review-queue>
      {!queue.length && <p className="nsf-hint" style={{ padding: "14px 18px", margin: 0 }}>{empty}</p>}
      {byDay ? days.map(({ d, ts }) => (
        <div key={d} className="rq-day" data-review-day={d}>
          <p className="rq-day-h">{d === today() ? "Today" : `${fmtDay(d, { weekday: "short" })} ${fmtDay(d)}`}<span className="tnum">{ts.length}</span></p>
          {ts.map(row)}
        </div>
      )) : shown.map(row)}
      {queue.length > limit && !all && (byDay
        ? <button type="button" className="rq-more" onClick={() => setAll(true)} data-review-show-all>Show all {queue.length}</button>
        : <p className="lb" style={{ padding: "10px 18px 14px" }}>and {queue.length - limit} more</p>)}
    </div>
  );
}
