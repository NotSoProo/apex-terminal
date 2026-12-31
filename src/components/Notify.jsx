import { useState } from "react";
import { reviewDaysText } from "../lib/needs.js";
import { fmtDay, today } from "../lib/dates.js";
import { Btn, Empty, Icon, Modal } from "../ui/kit.jsx";
import { C } from "../ui/theme.js";

const WORLD_NAME = { personal: "Personal", prop: "Prop" };
const plural = (n, w) => `${n} ${w}${n !== 1 ? "s" : ""}`;

/**
 * The daily review, on every screen until each trade closed since it started is reviewed. Leftovers from earlier
 * days stay in it. Skip lets them go (counted as skipped, never silently), and the reminder itself can be turned off.
 * here: this world's review item ({ count, days }) · other: how many wait in the other world
 */
export function ReviewBar({ here, other, world, onReview, onSkip, onTurnOff, compact = false }) {
  const [asking, setAsking] = useState(false);
  if (!here && !other) return null;
  const otherWorld = world === "prop" ? "personal" : "prop";
  const old = here && here.days.some(([d]) => d < today());
  return (
    <section className={compact ? "review-bar in-donow" : "review-bar"} aria-label="Daily review" data-review-bar={here ? here.count : 0} style={{ "--c": old ? C.amber : C.accent }}>
      <div className="review-bar-main">
        <span className="review-bar-icon" aria-hidden="true"><Icon name="review" size={18} /></span>
        <div className="review-bar-text">
          {here ? (
            <>
              <b>Review {plural(here.count, "trade")}</b>
              <span className="faint"> · {reviewDaysText(here.days)}</span>
              {other > 0 && <> · <button type="button" className="link-btn" onClick={() => onReview(otherWorld)}>{other} in {WORLD_NAME[otherWorld]}</button></>}
            </>
          ) : <b>{plural(other, `${WORLD_NAME[otherWorld].toLowerCase()} trade`)} to review</b>}
        </div>
        <div className="row" style={{ gap: 6, flexShrink: 0 }}>
          <Btn size="sm" variant="primary" onClick={() => onReview(here ? world : otherWorld)}>{here ? "Review" : `Open ${WORLD_NAME[otherWorld]}`}</Btn>
          {here && !asking && <Btn size="sm" variant="quiet" onClick={() => setAsking(true)}>Skip</Btn>}
        </div>
      </div>
      {asking && (
        <div className="review-bar-ask" role="group" aria-label="Skip the review">
          <p style={{ margin: "0 0 10px" }}>Skip {here.count === 1 ? "this trade" : `these ${here.count}`}? {here.count === 1 ? "It won't" : "They won't"} be asked again, and your weekly review counts {here.count === 1 ? "it" : "them"} as skipped. Or turn the daily review off altogether (Settings turns it back on).</p>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <Btn size="sm" variant="danger" onClick={() => { setAsking(false); onSkip(world); }}>Skip {here.count === 1 ? "it" : here.count}</Btn>
            <Btn size="sm" variant="ghost" onClick={() => { setAsking(false); onTurnOff(); }}>Turn the daily review off</Btn>
            <Btn size="sm" variant="quiet" onClick={() => setAsking(false)}>Keep reviewing</Btn>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * The bias reminder (#75), slim, on the Dashboard in both worlds: which of the seven markets still need this week's
 * weekly (from Sunday: next week's) or this month's monthly. Stays until all seven have both; no pop-up.
 */
const listOf = (names) => names.length === 7 ? "all 7 markets" : names.join(", ");
export function BiasReminder({ due, onOpen, compact = false }) {
  if (!due) return null;
  return (
    <section className={compact ? "review-bar bias-reminder in-donow" : "review-bar bias-reminder"} aria-label="Bias reminder" data-bias-reminder style={{ "--c": C.amber }}>
      <div className="review-bar-main">
        <span className="review-bar-icon" aria-hidden="true"><Icon name="target" size={18} /></span>
        {/* one line: weekly · monthly (on a phone it's cut at the edge; the full list is its title) */}
        <div className="review-bar-text" title={[due.weekly.length ? `Weekly: ${listOf(due.weekly)}` : "", due.monthly.length ? `Monthly: ${listOf(due.monthly)}` : ""].filter(Boolean).join(" · ")}>
          {due.weekly.length > 0 && <span data-bias-due="weekly"><b>Weekly bias</b> not set: {listOf(due.weekly)}</span>}
          {due.weekly.length > 0 && due.monthly.length > 0 && <span className="faint"> · </span>}
          {due.monthly.length > 0 && <span data-bias-due="monthly"><b>{fmtDay(due.month, { month: "long" })} monthly</b> not set: {listOf(due.monthly)}</span>}
        </div>
        <Btn size="sm" variant="primary" onClick={onOpen} data-bias-open>Set bias</Btn>
      </div>
    </section>
  );
}

/** 🔔 with how many things need you */
export function Bell({ count, onOpen }) {
  return (
    <button type="button" className="nsf-icon-btn bell" onClick={onOpen} aria-label={count ? `Notifications, ${count}` : "Notifications"} title="Notifications" data-bell={count}>
      <Icon name="bell" />
      {count > 0 && <span className="bell-count tnum" aria-hidden="true">{count > 9 ? "9+" : count}</span>}
    </button>
  );
}

/** Everything that needs you, in one place: tap one to go straight to it */
export function NotificationsModal({ items, onAction, onClose, onOpen }) {
  return (
    <Modal title="Notifications" eyebrow="Needs you" onClose={onClose} width={480} footer={<>
      <Btn variant="ghost" icon="review" onClick={() => onOpen("weekly")} style={{ flex: 1 }}>Weekly review</Btn>
      <Btn variant="ghost" icon="calendar" onClick={() => onOpen("monthly")} style={{ flex: 1 }}>Monthly review</Btn>
    </>}>
      {items.length ? (
        <div data-notifications={items.length}>
          {items.map(it => {
            const row = (
              <button key={it.kind + (it.world || "") + (it.account || "") + it.text} type="button" className="need-row" onClick={() => { onClose(); onAction(it); }}>
                <span className="row" style={{ gap: 10, minWidth: 0 }}><span className="need-dot" style={{ background: C[it.level] || C.accent }} aria-hidden="true" /><span>{it.text}</span></span>
                <span className="need-action">{it.action}<Icon name="chevR" size={15} /></span>
              </button>
            );
            // a second action beside the row (the tripwire's Re-close, #84 6): its own button, never inside the row's
            return !it.alt ? row : (
              <div key={it.kind + it.text} className="need-split" data-need={it.kind}>
                {row}
                <Btn size="sm" variant="ghost" className="need-alt" onClick={() => onAction({ ...it, kind: it.alt.kind })} aria-label={it.alt.aria || undefined} data-need-alt={it.alt.kind}>{it.alt.label}</Btn>
              </div>
            );
          })}
        </div>
      ) : <Empty icon="check" title="All caught up">Nothing needs you right now.</Empty>}
    </Modal>
  );
}
