import { accountsOf, worldOfTrade } from "../lib/accounts.js";
import { STUDENT } from "../lib/edition.js";
import { labelOf } from "../lib/instruments.js";
import { amt } from "../lib/money.js";
import { isUsd, netOf, platformOf } from "../lib/trades.js";
import { Icon } from "../ui/kit.jsx";
import { cx, tone } from "../ui/theme.js";

/** The queue's rows, each opening its trade in review mode (Today's To review, Review's Day) */
export function ReviewQueue({ queue, settings, tradeDisp, openReview, limit = Infinity, empty }) {
  const names = new Map(accountsOf(settings).map(x => [x.id, x.name])), nameOf = (id) => names.get(id) || id;
  // NSF² Learn is all prop: the account is enough
  const bookOf = (t) => worldOfTrade(t) === "prop" && !STUDENT ? `Prop · ${nameOf(platformOf(t))}` : nameOf(platformOf(t));
  return (
    <div className="bk-card bk-money" data-review-queue>
      {!queue.length && <p className="nsf-hint" style={{ padding: "14px 18px", margin: 0 }}>{empty}</p>}
      {queue.slice(0, limit).map(t => (
        <button key={t.id} type="button" className="bk-row" onClick={() => openReview(worldOfTrade(t), [t.id])} data-review-trade={t.id}>
          <span className={cx("bk-ic", netOf(t) > 0 ? "up" : netOf(t) < 0 ? "dn" : null)} aria-hidden="true"><Icon name={t.direction === "Short" ? "downRight" : "upRight"} size={15} strokeWidth={2.2} /></span>
          <span className="f1"><span className="rt">{labelOf(t)} <span className="dim">{t.direction}</span></span><span className="rs">{bookOf(t)}{t.setupTag ? <> · <span className="tag">{t.setupTag}</span></> : " · no setup"}</span></span>
          <span className="x tnum b" style={{ color: tone(netOf(t)) }}>{amt(netOf(t), tradeDisp(t), { signed: true, cur: isUsd(t) ? "$" : "₹" })}</span>
        </button>
      ))}
      {queue.length > limit && <p className="lb" style={{ padding: "10px 18px 14px" }}>and {queue.length - limit} more</p>}
    </div>
  );
}
