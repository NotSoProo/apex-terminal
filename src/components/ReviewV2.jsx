import { useId, useState } from "react";
import { biasArrow, BIAS_MARKET_NAMES, withBias } from "../lib/bias.js";
import { fmtDay } from "../lib/dates.js";
import { CHECKS_V2, checklistV2, dailyV2, EXITS_V2, gapsV2, mwV2, MOODS_V2, pickGrade, SETUPS_V2, systemGrade, checklistStamp, withCheck } from "../lib/reviewV2.js";
import { fmtR, isPropTrade } from "../lib/trades.js";
import { plannedROf } from "../lib/reviewExtras.js";
import { needsTarget } from "../lib/reviewV2.js";
import { TradeMistakes } from "./ReviewExtras.jsx";
import { useReviewExtras } from "../app/reviewExtrasContext.js";
import { mistakesOfTrade } from "../lib/reviewExtras.js";
import { useDraft } from "../ui/hooks.js";
import { Icon } from "../ui/kit.jsx";
import { cx } from "../ui/theme.js";

// The review from 16 Nov 2026 (reviewV2.js), as one quiet screen: the grade (a ring that fills as you answer), the
// setup, the seven-row checklist, how you entered, the exit, the stop and target, its mistakes, notes behind a tap, and Done. On a phone it fits
// one screen; wider, it sits in two columns. Picks tap off again; the checklist starts blank.
const GRADES = ["A+", "A", "B", "C"];
const TITLE = { "A+": "Everything aligned", A: "Monthly or weekly off", B: "One thing off", C: "Two or more off" };
const RING = 2 * Math.PI * 24;
const DAILY = [["Bullish", "↑", "Bull"], ["Bearish", "↓", "Bear"], ["Neutral", "→", "Neutral"]];

function YesNo({ label, value, onChange }) {
  return (
    <div className="rv2-tog" role="group" aria-label={label}>
      <button type="button" aria-pressed={value === true} aria-label="Aligned" className="rv2-yes" onClick={() => onChange(value === true ? null : true)}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
      </button>
      <button type="button" aria-pressed={value === false} aria-label="Not aligned" className="rv2-no" onClick={() => onChange(value === false ? null : false)}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>
      </button>
    </div>
  );
}

export function ReviewV2({ t, update, updateAndReflag, settings, setSettings, stopDraft, yourRisk, onNext, docked = false }) {
  const [notes, setNotes] = useState(() => !!(t.details || t.whatLearned));
  const notesId = useId();
  const details = useDraft(t.details, v => update(t.id, { details: v }));
  const lesson = useDraft(t.whatLearned, v => update(t.id, { whatLearned: v }));
  // the target (asked from 15 Dec 2026): it can change the "closed early" flag, so it goes the way the stop does
  const target = useDraft(t.target ?? "", v => (updateAndReflag || update)(t.id, { target: v }));
  const planned = plannedROf(t), wantTarget = needsTarget(t);
  // the trade's mistakes: a count on the button; their list opens below it, so the review stays one phone screen
  const extras = useReviewExtras();
  const mistakes = extras ? mistakesOfTrade(extras.reviews, t.id) : [];
  const [mkWant, setMkOpen] = useState(false);
  const mkOpen = mkWant && mistakes.length > 0, mkId = `${notesId}-mk`;
  const sys = systemGrade(t, settings), rows = checklistV2(t, settings);
  const daily = dailyV2(t, settings), mw = mwV2(t, settings);
  const shown = t.gradeMine ? t.grade : sys.grade;
  const gaps = gapsV2(t, settings), done = gaps.length === 0;
  const tone = shown ? `g-${shown === "A+" ? "ap" : shown.toLowerCase()}` : "g-none";
  const title = t.gradeMine && t.grade !== sys.grade ? `Yours: ${t.grade}${sys.grade ? ` · checklist ${sys.grade}` : ""}` : sys.grade ? TITLE[sys.grade] : `${sys.answered} of ${sys.of} checked`;
  const missLine = !sys.grade ? "The grade fills in as you answer" : sys.missed.length ? `Missed: ${sys.missed.map(r => r.short).join(", ")}` : mw.aligned ? "Monthly and weekly with it too" : "Monthly or weekly against it";
  const setChecks = (k, v) => update(t.id, withCheck(t, k, v));
  const setDaily = (v) => {
    if (daily.market) { setSettings?.(s => withBias(s, t.date, daily.market, { daily: daily.bias === v ? null : v })); if (!t.checklistAt) update(t.id, checklistStamp(t)); }
    else update(t.id, { dailyBias: t.dailyBias === v ? null : v, ...checklistStamp(t) }); // its own daily: a checklist row
  };
  // The daily against the weekly (both a side): has the weekly changed? (#51's question, kept)
  const b = daily.market ? (settings?.bias?.[t.date]?.[daily.market] || {}) : {};
  const askWeekly = daily.market && daily.bias && mw.weekly && daily.bias !== "Neutral" && mw.weekly !== "Neutral" && daily.bias !== mw.weekly && !b.keepWeekly;
  const setBias = (patch) => setSettings?.(s => withBias(s, t.date, daily.market, patch));
  const pick = (k, v) => update(t.id, { [k]: t[k] === v ? null : v });
  return (
    <section className={cx("rv2", done && "is-done")} aria-label="Review" data-review-v2 data-review={done ? "done" : "todo"}>
      <div className="rv2-col">
        <div className={cx("rv2-grade", tone)} data-rv2-grade={shown || ""}>
          <div className="rv2-ring" aria-hidden="true">
            <svg width="54" height="54" viewBox="0 0 54 54">
              <circle cx="27" cy="27" r="24" className="rv2-ring-bg" />
              <circle cx="27" cy="27" r="24" className="rv2-ring-fg" strokeDasharray={`${(RING * sys.answered / sys.of).toFixed(1)} ${RING.toFixed(1)}`} transform="rotate(-90 27 27)" />
            </svg>
            <span>{shown || "·"}</span>
          </div>
          <div className="rv2-grade-text" role="status">
            <span className="rv2-grade-title">{title}</span>
            <span className="rv2-grade-sub">{missLine}</span>
          </div>
          <div className="rv2-grade-pick" role="group" aria-label="Your grade">
            {GRADES.map(g => <button key={g} type="button" aria-pressed={shown === g} onClick={() => update(t.id, pickGrade(t, g, settings))}>{g}</button>)}
          </div>
        </div>

        <div className="rv2-seg" role="group" aria-label="Setup" data-rv2-setup>
          {SETUPS_V2.map(([s, hint]) => <button key={s} type="button" title={hint} aria-pressed={t.setupTag === s} onClick={() => pick("setupTag", s)}>{s}</button>)}
        </div>

        <div className="rv2-card rv2-list" data-rv2-checklist>
          <div className="rv2-row" data-rv2-row="daily">
            <span className="rv2-label">Daily bias{daily.market ? <span className="rv2-faint"> · {BIAS_MARKET_NAMES[daily.market]}</span> : null}</span>
            {daily.market && <span className="rv2-mw tnum" title="Monthly and weekly, from your Bias card">M {biasArrow(mw.macro)}  W {biasArrow(mw.weekly)}</span>}
            <div className="rv2-tog" role="group" aria-label={`${daily.market ? BIAS_MARKET_NAMES[daily.market] : "Daily"} bias`}>
              {DAILY.map(([v, a, name]) => <button key={v} type="button" aria-label={name} aria-pressed={daily.bias === v} className={v === "Bullish" ? "rv2-yes" : v === "Bearish" ? "rv2-no" : "rv2-neu"} data-side={v} onClick={() => setDaily(v)}>{a}</button>)}
            </div>
          </div>
          {askWeekly && (
            <div className="rv2-ask" data-bias-ask role="group" aria-label="Has your weekly bias changed?">
              <span>Weekly says {mw.weekly === "Bullish" ? "up" : "down"}. Changed?</span>
              <button type="button" className="link-btn" onClick={() => setBias({ weekly: daily.bias })}>Yes, from {fmtDay(t.date)}</button>
              <button type="button" className="link-btn" onClick={() => setBias({ keepWeekly: true })}>Just today</button>
            </div>
          )}
          {CHECKS_V2.map(([k, label, , full]) => {
            const v = rows.find(r => r.key === k).value;
            return (
              <div key={k} className={cx("rv2-row", v === false && "is-off")} data-rv2-row={k}>
                <span className="rv2-label" title={full}>{label}</span>
                <YesNo label={label} value={v} onChange={(nv) => setChecks(k, nv)} />
              </div>
            );
          })}
        </div>
      </div>

      <div className="rv2-col">
        <div className="rv2-group">
          <span className="rv2-cap" id={`${notesId}-m`}>How I entered</span>
          <div className="rv2-chips c4" role="group" aria-labelledby={`${notesId}-m`} data-rv2-mood>
            {MOODS_V2.map(([m, hint]) => <button key={m} type="button" title={hint} aria-pressed={t.mood === m} onClick={() => pick("mood", m)}>{m}</button>)}
          </div>
        </div>
        <div className="rv2-group">
          <span className="rv2-cap" id={`${notesId}-x`}>Exit</span>
          <div className="rv2-chips c3" role="group" aria-labelledby={`${notesId}-x`} data-rv2-exit>
            {EXITS_V2.map(([x, short, long]) => <button key={x} type="button" title={x} aria-label={x} aria-pressed={t.exitType === x} onClick={() => pick("exitType", x)}><span className="rv2-short">{short}</span><span className="rv2-long">{long}</span></button>)}
          </div>
        </div>
        <div className="rv2-pair">
          <label className="rv2-card rv2-stop">
            <span>Stop</span>
            <input className="tnum" type="number" inputMode="decimal" step="any" aria-label="Stop loss" placeholder="—" {...stopDraft} />
            {yourRisk != null && <span className="rv2-faint tnum">{isPropTrade(t) ? `${+yourRisk.toFixed(2)}%` : fmtR(yourRisk, false)}</span>}
          </label>
          <label className={cx("rv2-card rv2-stop", wantTarget && "is-need")} data-rv2-target>
            <span>Target</span>
            <input className="tnum" type="number" inputMode="decimal" step="any" aria-label="Target" placeholder="—" {...target} />
            {planned != null && <span className="rv2-faint tnum" data-rv2-planned>{`${+planned.toFixed(1)}R planned`}</span>}
          </label>
        </div>
        <div className="rv2-pair">
          {extras && (mistakes.length
            ? <button type="button" className="rv2-card rv2-notes-btn rv2-mk-add" aria-expanded={mkOpen} aria-controls={mkId} onClick={() => setMkOpen(!mkOpen)} data-trade-mistakes-btn>Mistakes · {mistakes.length} <Icon name="chevD" size={14} style={{ transform: mkOpen ? "rotate(180deg)" : undefined }} /></button>
            : <button type="button" className="rv2-card rv2-notes-btn rv2-mk-add" onClick={() => extras.openMistake({ tradeId: t.id, day: t.exitDate || t.date })} data-log-mistake>+ Mistake</button>)}
          <button type="button" className="rv2-card rv2-notes-btn" aria-expanded={notes} aria-controls={notesId} onClick={() => setNotes(n => !n)}>
            Notes <span className="rv2-faint">optional <Icon name="chevD" size={14} style={{ transform: notes ? "rotate(180deg)" : undefined }} /></span>
          </button>
        </div>
        {mkOpen && <div id={mkId}><TradeMistakes t={t} list={mistakes} /></div>}
        {notes && (
          <div id={notesId} className="rv2-notes">
            <label><span className="rv2-cap">Details</span><textarea rows={3} placeholder="What you saw, what you did" {...details} /></label>
            <label><span className="rv2-cap">Key lesson</span><input type="text" placeholder="One thing to keep or change" {...lesson} /></label>
          </div>
        )}
        {onNext && !docked && (
          <button type="button" className={cx("rv2-done", done && "on")} onClick={onNext} data-next-review>{done ? "Done · next trade" : "Next trade"}</button>
        )}
        {!done && <p className="rv2-left" data-rv2-left>Still to do: {gaps.map(g => ({ setup: "setup", "daily bias": "daily bias", checklist: "checklist", stop: "stop", target: "target", entered: "how you entered", exit: "exit" }[g])).join(" · ")}</p>}
      </div>
    </section>
  );
}
