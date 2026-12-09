import { useEffect, useRef, useState } from "react";
import { BiasCard } from "./BiasCard.jsx";
import { overDefault, riskLimits, tradeCapital } from "../lib/capital.js";
import { amt } from "../lib/money.js";
import { store } from "../lib/storage.js";
import { curOf, fmtR, netInr, netOf, riskPctOf, rOf, closedDate, isClosed, activeFlagsOf, flagLabel } from "../lib/trades.js";
import { isPremium, pendingFlags, reviewGaps } from "../lib/review.js";
import { gradeOf } from "../lib/reviewV2.js";
import { mistakesOf } from "../lib/reviewFields.js";
import { Icon, Btn, Alert, Empty, Textarea } from "../ui/kit.jsx";
import { C } from "../ui/theme.js";
import { labelOf } from "../lib/instruments.js";

// The weekly and monthly reviews (#84 4f): Review's Week and Month tabs, on the page rather than in a sheet. What you
// type is kept on this device as you type (a draft per week or month), so leaving the tab loses nothing; Save keeps it
// with your reviews (synced) and stamps it.
function useReviewForm(questions, reviews, key, onSave) {
  const saved = () => Object.fromEntries(questions.map(q => [q.key, reviews?.[key]?.[q.key] || ""]));
  const draftKey = `nsf_review_draft_${key}`;
  // a draft from before the review was saved (here or on another device) gives way to the saved one
  const [start] = useState(() => {
    const d = store.get(draftKey, null), at = Date.parse(reviews?.[key]?.completedAt || "") || 0;
    if (!d || (at && !(d._at > at))) { if (d) store.set(draftKey, null); return { form: saved(), draft: false }; }
    const { _at, ...draft } = d; // eslint-disable-line no-unused-vars
    return { form: { ...saved(), ...draft }, draft: true };
  });
  const [form, setForm] = useState(start.form);
  const dirty = questions.some(q => (form[q.key] || "") !== (reviews?.[key]?.[q.key] || ""));
  // a review saved elsewhere arriving while this is open: shown, unless there's typing of yours here not saved yet
  const typed = useRef(start.draft), savedAt = reviews?.[key]?.completedAt, seen = useRef(savedAt);
  useEffect(() => {
    if (savedAt === seen.current) return; // the one it opened with: the draft check above decided
    seen.current = savedAt;
    if (savedAt && !typed.current) { setForm(saved()); store.set(draftKey, null); }
  }, [savedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const onField = (field, v) => { typed.current = true; setForm(f => { const next = { ...f, [field]: v }; store.set(draftKey, { ...next, _at: Date.now() }); return next; }); };
  const save = () => { onSave(key, form); store.set(draftKey, null); typed.current = false; };
  return { form, onField, save, dirty };
}
const ReviewForm = ({ questions, form, onField, onSave, saved, dirty, label }) => (
  <form className="stack" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); onSave(); }} data-review-form>
    {questions.map(q => <Textarea key={q.key} label={q.label} value={form[q.key]} onChange={e => onField(q.key, e.target.value)} placeholder={q.placeholder} rows={2} />)}
    <div className="row" style={{ gap: 10, alignItems: "center" }}>
      <Btn variant={saved && !dirty ? "ghost" : "primary"} size="lg" type="submit" data-review-save>{saved ? (dirty ? `Save changes` : "Saved") : label}</Btn>
      {saved && <span className="nsf-hint">Saved {new Date(saved).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}{dirty ? " · edited since" : ""}</span>}
    </div>
  </form>
);

/** The week's review: how far the review got, the week's patterns, best and worst, the Bias card, then the questions */
export function WeekReview({ ws, we, trades, settings, setSettings, disp, capital, reviews, onSave, onOpenTrades }) {
  const key = "week_" + ws;
  const closed = trades.filter(t => isClosed(t) && closedDate(t) >= ws && closedDate(t) <= we);
  const flagCounts = {};
  closed.forEach(t => activeFlagsOf(t).forEach(f => { const b = flagLabel(f); flagCounts[b] = (flagCounts[b] || 0) + 1; }));
  const limitsOf = riskLimits(settings);
  const capOf = tradeCapital(settings, capital);
  const overRisk = closed.filter(t => { const r = riskPctOf(t, capOf); return overDefault(r, limitsOf(t)) && !isPremium(t); }).length;
  if (overRisk > 0) flagCounts["Over default risk (not an A+ setup)"] = overRisk;
  const topFlags = Object.entries(flagCounts).sort((a, b) => b[1] - a[1]).slice(0, 4);
  // ranked in R where every trade has one (₹, Exness and prop trades each against their own capital), else at ₹
  const inR = closed.every(t => rOf(t) != null), score = (t) => inR ? rOf(t) : netInr(t);
  const sorted = [...closed].sort((a, b) => score(b) - score(a));
  const bestT = sorted[0], worstT = sorted.length > 1 ? sorted[sorted.length - 1] : null;
  const tName = (t) => t ? `${labelOf(t)} ${disp.mode === "R" && rOf(t) != null ? fmtR(rOf(t)) : amt(netOf(t), disp, { signed: true, cur: curOf(t) })}` : "—";
  const gapsOf = new Map(closed.map(t => [t.id, reviewGaps(t)]));
  // Skipping in the daily review lets a trade go quiet, never disappear: the week still counts it as open
  const skipped = closed.filter(t => t.reviewSkipped && gapsOf.get(t.id).length).length;
  const progress = [
    ["Fully reviewed", closed.filter(t => !gapsOf.get(t.id).length).length],
    ["Stops set (unlocks R)", closed.filter(t => +t.stopLoss > 0).length],
    ["Graded", closed.filter(t => gradeOf(t)).length],
    ["Setup tagged", closed.filter(t => t.setupTag).length],
    ["Flags answered", closed.filter(t => !pendingFlags(t).length).length],
    ["Mood tagged", closed.filter(t => t.mood).length],
  ];
  const allDone = progress.slice(0, 2).every(([, n]) => n >= closed.length);
  const clean = closed.filter(t => activeFlagsOf(t).length === 0).length;
  const QUESTIONS = [
    { key: "best", label: "Best trade: why did it work?", placeholder: bestT ? `e.g. ${tName(bestT)}` : "What went right?" },
    { key: "worst", label: "Worst trade: what went wrong?", placeholder: worstT ? `e.g. ${tName(worstT)}` : "What hurt the most?" },
    { key: "mistake", label: "Biggest repeated mistake", placeholder: topFlags[0] ? `Detected: "${topFlags[0][0]}" ${topFlags[0][1]}×` : "What pattern showed up?" },
    { key: "enforce", label: "One rule to enforce next week", placeholder: "One concrete change, not a list" },
    { key: "notes", label: "Anything else", placeholder: "Other observations" },
  ];
  const f = useReviewForm(QUESTIONS, reviews, key, onSave);
  return (
    <div className="stack" style={{ gap: 16 }} data-week-review={ws}>
      {closed.length === 0 ? (
        <Empty icon="calendar" title="No closed trades this week">Import your Kite tradebook or add trades, then come back to review.</Empty>
      ) : (
        <>
          <div className="inset" style={{ padding: "14px 16px" }}>
            <div className="between" style={{ marginBottom: 6 }}>
              <div className="nsf-card-title">Review progress</div>
              {!allDone && <Btn size="sm" variant="accent" onClick={onOpenTrades}>Open trades</Btn>}
            </div>
            {progress.map(([label, done]) => {
              const ok = done >= closed.length;
              return (
                <div key={label} className="between" style={{ padding: "6px 0", fontSize: 13 }}>
                  <span className="row" style={{ gap: 8 }}><span style={{ color: ok ? C.green : C.textD, display: "flex" }}><Icon name={ok ? "check" : "clock"} size={15} /></span>{label}</span>
                  <span className="tnum" style={{ color: ok ? C.green : C.textM }}>{done}/{closed.length}</span>
                </div>
              );
            })}
            {skipped > 0 && <p className="nsf-hint" data-skipped={skipped} style={{ margin: "4px 0 6px" }}>{skipped} skipped in the daily review: still open, not forgotten.</p>}
            <div className="between" style={{ padding: "8px 0 0", marginTop: 4, borderTop: `1px solid ${C.border}`, fontSize: 13 }}>
              <span className="muted">Clean trades (no active flag)</span><span className="tnum muted" data-week-clean>{clean}/{closed.length}</span>
            </div>
          </div>
          <div className="g2-fixed" style={{ gap: 8 }}>
            <div className="inset" style={{ borderLeft: `3px solid ${C.green}` }}><div className="nsf-stat-label">Best trade</div><div className="tnum" style={{ fontSize: 14, fontWeight: 600, marginTop: 4 }}>{tName(bestT)}</div></div>
            <div className="inset" style={{ borderLeft: `3px solid ${C.red}` }}><div className="nsf-stat-label">Worst trade</div><div className="tnum" style={{ fontSize: 14, fontWeight: 600, marginTop: 4 }}>{tName(worstT)}</div></div>
          </div>
          {topFlags.length > 0 && (
            <Alert>
              <div style={{ fontWeight: 650, color: C.amber, marginBottom: 4 }}>Patterns this week</div>
              {topFlags.map(([fl, n]) => <div key={fl} className="between" style={{ padding: "2px 0" }}><span>{fl}</span><span className="tnum" style={{ color: C.amber, fontWeight: 700 }}>{n}×</span></div>)}
            </Alert>
          )}
        </>
      )}
      {/* the same Bias card as Day's (#75): one place to set it, here too for Sunday's review */}
      {setSettings && <BiasCard settings={settings} setSettings={setSettings} inset />}
      <ReviewForm questions={QUESTIONS} form={f.form} onField={f.onField} onSave={f.save} dirty={f.dirty} saved={reviews?.[key]?.completedAt} label="Save the week" />
    </div>
  );
}

/** The month's review: its most tagged mistake as a prompt, then the questions */
export function MonthReview({ month, trades, reviews, onSave }) {
  const closed = trades.filter(t => isClosed(t) && closedDate(t).startsWith(month));
  const mistakeCounts = {};
  closed.forEach(t => { for (const m of mistakesOf(t)) mistakeCounts[m] = (mistakeCounts[m] || 0) + 1; }); // every mistake on a trade
  const topMistake = Object.entries(mistakeCounts).sort((a, b) => b[1] - a[1])[0];
  const QUESTIONS = [
    { key: "commonMistake", label: "Most common mistake this month", placeholder: topMistake ? `Tagged most: "${topMistake[0]}" (${topMistake[1]}×)` : "What kept showing up?" },
    { key: "ruleBroke", label: "One rule I broke", placeholder: "Be specific: which trade, which rule" },
    { key: "ruleFollowed", label: "One rule I followed well", placeholder: "What discipline showed up consistently?" },
    { key: "improvement", label: "One thing to improve next month", placeholder: "One concrete change, not a list" },
    { key: "notes", label: "Anything else", placeholder: "Anything worth capturing" },
  ];
  const f = useReviewForm(QUESTIONS, reviews, month, onSave);
  return <div data-month-review={month}><ReviewForm questions={QUESTIONS} form={f.form} onField={f.onField} onSave={f.save} dirty={f.dirty} saved={reviews?.[month]?.completedAt} label="Save the month" /></div>;
}
