import { BIAS_MARKETS, biasFor } from "../lib/bias.js";
import { addDays, fmtDay, istDayOfMonth, istWeekday, shiftMonth, today, weekStart } from "../lib/dates.js";
import { codeOf, labelOf } from "../lib/instruments.js";
import { amt } from "../lib/money.js";
import { GAP_LABEL, needsReview, reviewGaps, toReview } from "../lib/review.js";
import { closedDate, curOf, isClosed, netOf } from "../lib/trades.js";
import { Badge, Btn, Card, Empty, Icon } from "../ui/kit.jsx";
import { C, tone } from "../ui/theme.js";

// Review, in one place (PH2): today's trades and the daily review, the weekly review with its bias, the monthly one.
// trades: the world's trades (no plans). The phone's tab bar has it where Import was.
export function ReviewPage({ world, trades, settings, reviews, reviewing, reviewSince, dispOf, onStart, onWeekly, onMonthly, onOpenTrades, openSettings }) {
  const closed = trades.filter(isClosed);
  const due = reviewing ? toReview(closed, reviewSince) : closed.filter(needsReview);
  const todays = closed.filter(t => closedDate(t) === today()).sort((a, b) => (b.exitTime || b.entryTime || "").localeCompare(a.exitTime || a.entryTime || ""));
  const money = (t) => amt(netOf(t), dispOf(t), { signed: true, cur: curOf(t) }); // as the journal shows it
  const wk = istWeekday() === 1 ? addDays(weekStart(), -7) : weekStart(); // Monday reviews last week
  const weekSaved = !!reviews?.["week_" + wk];
  // the four bias markets (#51), as they stand today
  const syms = BIAS_MARKETS.map(([m]) => m);
  const biasSet = syms.filter(s => { const b = biasFor(settings, s, today()); return b?.macro && b?.weekly; }).length;
  const month = istDayOfMonth() <= 10 ? shiftMonth(today().slice(0, 7), -1) : today().slice(0, 7);
  const monthName = new Date(+month.slice(0, 4), +month.slice(5) - 1, 1).toLocaleDateString("en-GB", { month: "long" });
  return (
    <div className="stack" style={{ gap: 16 }} data-review-page>
      <Card title="Daily review" sub={reviewing ? `Trades closed since ${fmtDay(reviewSince)}: grade, setup, draw on liquidity and flags` : "The daily review is off: these are every trade still open to review"}
        aside={due.length > 0 && <Btn variant="primary" icon="review" onClick={() => onStart(due.map(t => t.id))} data-start-review>Review {due.length}</Btn>}>
        {due.length === 0
          ? <div className="row" style={{ color: C.green, fontSize: 14, gap: 8 }}><Icon name="check" />Nothing left to review.</div>
          : <p className="nsf-hint" style={{ margin: 0 }}>{due.length} trade{due.length !== 1 ? "s" : ""} to finish, one per screen.<span className="desk-only"> On a laptop, 1–4 grade, s sets the setup and y / n the draw on liquidity.</span></p>}
        {!reviewing && <p className="nsf-hint" style={{ margin: "8px 0 0" }}>Turn the daily review on in <button type="button" className="link-btn" onClick={openSettings}>Settings</button> for a bar that keeps count.</p>}
      </Card>

      <Card title="Today" sub={todays.length ? `${todays.length} closed` : "No trades closed today"}>
        {todays.length > 0 ? (
          <div data-review-today>
            {todays.map(t => {
              const gaps = reviewGaps(t), done = !t.direction || !gaps.length;
              return (
                <div key={t.id} className="list-row">
                  <div style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}><span className="row-title">{labelOf(t)}</span>{t.direction && <Badge color={t.direction === "Long" ? C.green : C.red}>{t.direction}</Badge>}</div>
                    <div className="row-meta">{codeOf(t) ? `${codeOf(t)} · ` : ""}{done ? "Reviewed" : `To finish: ${gaps.map(g => GAP_LABEL[g]).join(" · ")}`}</div>
                  </div>
                  <span className="tnum" style={{ fontWeight: 650, color: tone(netOf(t)), whiteSpace: "nowrap" }}>{money(t)}</span>
                </div>
              );
            })}
          </div>
        ) : <Empty icon="list" title="Nothing closed today" action={<Btn onClick={onOpenTrades}>Open trades</Btn>}>Closed trades land here for the day's review.</Empty>}
      </Card>

      {world !== "prop" && (
        <Card title="Weekly review" sub={`${fmtDay(wk)} – ${fmtDay(addDays(wk, 6))}${weekSaved ? " · saved" : ""}`} toneColor={weekSaved ? undefined : C.accent}
          aside={<Btn variant={weekSaved ? "ghost" : "primary"} onClick={onWeekly} data-open-weekly>{weekSaved ? "Open" : "Start"}</Btn>}>
          <p className="nsf-hint" style={{ margin: 0 }}>{syms.length ? `Bias for this week: ${biasSet} of ${syms.length} markets set. ` : ""}What worked, what didn't, and one rule to enforce next week.</p>
        </Card>
      )}
      <Card title="Monthly review" sub={`${monthName}${reviews?.[month] ? " · saved" : ""}`}
        aside={<Btn variant={reviews?.[month] ? "ghost" : "primary"} onClick={onMonthly} data-open-monthly>{reviews?.[month] ? "Open" : "Start"}</Btn>}>
        <p className="nsf-hint" style={{ margin: 0 }}>The month's most common mistake, a rule you broke, one you kept, and what to improve.</p>
      </Card>
    </div>
  );
}
