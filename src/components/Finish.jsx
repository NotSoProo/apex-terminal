import { useState } from "react";
import { isV2 } from "../lib/reviewV2.js";
import { ReviewV2 } from "./ReviewV2.jsx";
import { AFTER_EXIT, EARLY_FLAGS, flagAnswer, flagWhy, GAP_LABEL, GRADES } from "../lib/review.js";
import { BIAS_MARKET_NAMES, BIAS_OPTS, BIASES, biasArrow, leanSides, tradeBias, withBias } from "../lib/bias.js";
import { CHECKS, SETUP_TAGS } from "../lib/constants.js";
import { fmtDay } from "../lib/dates.js";
import { exitAsStop, fmtR, flagLabel, flagText, presetsOf, stopForRisk } from "../lib/trades.js";
import { Icon, Btn, Badge, Chip, Input, Group, Toggle } from "../ui/kit.jsx";
import { useDraft } from "../ui/hooks.js";
import { C, GRADE_COLORS, cx } from "../ui/theme.js";

// A label with an amber dot while it's still needed to finish the review
const Need = ({ on, children }) => <>{children}{on && <><span className="review-need" aria-hidden="true" /><span className="sr-only"> (needed)</span></>}</>;



// What closes a trade's review, together at the top of the open trade (JR2): grade, setup, a clear draw on liquidity
// and every flag answered, with the stop asked for alongside (it's what you risked, but never holds a review open).
// Once the last answer is in, Next is right there, and pinned to the bottom of a phone's screen (JR4).
export function FinishBlock({ t, gaps, pending, allFlags, update, updateAndReflag, stopDraft, setStop, settings, setSettings, riskPct, yourRisk, share, cap = 0, onNext, compact = false, docked = false }) {
  // a stop set in one tap goes the way a typed one does (a planned trade logs it); "No" answered before any stop is
  // set shows as answered, and points at the buttons
  const [saidNo, setSaidNo] = useState(false);
  // from 16 Nov 2026: the new review (reviewV2.js)
  if (isV2(t, settings)) return <ReviewV2 t={t} update={update} updateAndReflag={updateAndReflag} settings={settings} setSettings={setSettings} stopDraft={stopDraft} yourRisk={yourRisk} onNext={onNext} docked={docked} />;
  const putStop = setStop || ((v) => updateAndReflag(t.id, { stopLoss: v }));
  const left = gaps.map(g => g === "flags" ? `${pending} flag${pending !== 1 ? "s" : ""} to answer` : GAP_LABEL[g]).join(" · ");
  const liquidity = CHECKS.find(q => q.key === "liquidity");
  const entry = +t.entry || 0;
  // One-tap stops (ST: no typing in a review). A loser: was the exit your original stop? Any trade: the stop that
  // risked 0.25 / 0.5 / 1 / 2% of the capital behind it (the account's size on a prop account), worked out from its size.
  const presets = presetsOf(settings).map(p => [p, stopForRisk(t, p, cap)]).filter(([, s]) => s != null);
  const atExit = exitAsStop(t), same = (a, b) => Math.abs(+a - +b) <= Math.abs(+b) * 1e-7;
  const wasStop = atExit == null ? null : +t.stopLoss > 0 ? (same(t.stopLoss, atExit) ? "Yes" : "No") : saidNo ? "No" : null;
  const curPct = entry && +stopDraft.value > 0 ? Math.abs(entry - +stopDraft.value) / entry * 100 : null;
  const done = !gaps.length;
  return (
    <section className={cx("finish", done && "is-done")} aria-label="Finish the review" data-finish>
      <div className="between finish-head">
        <h3 className="sub-head" style={{ margin: 0 }}>Finish</h3>
        {done ? <span className="review-status done" data-review="done"><Icon name="check" size={15} />Reviewed</span>
          : t.reviewSkipped ? <span className="review-status" data-review="skipped">Skipped · still open: {left} · <button type="button" className="link-btn" onClick={() => update(t.id, { reviewSkipped: undefined })}>Back in the review</button></span>
            : <span className="review-status" data-review="todo">To finish: {left}</span>}
      </div>
      <div className="finish-grid">
        <Group label={<Need on={gaps.includes("grade")}>Grade</Need>}>
          <div className="row" style={{ gap: 6 }} data-finish-grade>
            {GRADES.map(g => <button key={g} type="button" className="grade-btn" style={{ "--c": GRADE_COLORS[g], flex: 1, height: 44 }} aria-pressed={t.grade === g} onClick={() => update(t.id, { grade: t.grade === g ? null : g })}>{g}</button>)}
          </div>
        </Group>
        <Group label={<Need on={gaps.includes("setup")}>Setup</Need>}>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }} data-finish-setup>
            {SETUP_TAGS.map(x => <Chip key={x} className="square fill" on={t.setupTag === x} color={C.blue} onClick={() => update(t.id, { setupTag: t.setupTag === x ? "" : x })}>{x}</Chip>)}
          </div>
        </Group>
        {liquidity && (
          <div className="check-row finish-liq" data-check="liquidity">
            <span className="check-q"><Need on={gaps.includes("liquidity")}>{liquidity.label}</Need></span>
            <Toggle label={liquidity.label} value={t.liquidity} options={liquidity.options} onChange={v => update(t.id, { liquidity: v })} />
          </div>
        )}
        {setSettings && <DailyBias t={t} settings={settings} setSettings={setSettings} need={gaps.includes("daily bias")} />}
      </div>
      {allFlags.length > 0 && (
        <div className="stack" style={{ gap: 10, marginTop: 14 }} data-finish-flags>
          <div className="nsf-label" style={{ margin: 0 }}><Need on={gaps.includes("flags") || gaps.includes("after exit")}>Flags · was it a mistake?</Need></div>
          {allFlags.map(f => <FlagQuestion key={f} t={t} f={f} update={update} />)}
          <p className="nsf-hint" style={{ margin: 0 }}>A flag counts against your adherence until you say you had a reason.</p>
        </div>
      )}
      {!compact && entry > 0 && (
        <div className="finish-stop" data-finish-stop>
          {atExit != null && (
            <div className="check-row" style={{ flex: "1 1 100%" }} data-stop-at-exit>
              <span className="check-q">Was the exit your original stop?</span>
              <Toggle label="Was the exit your original stop?" value={wasStop} options={[["Yes", "green"], ["No", "amber"]]}
                onChange={v => { setSaidNo(v === "No"); if (v === "Yes") putStop(String(atExit)); else if (wasStop === "Yes") putStop(""); }} />
            </div>
          )}
          {wasStop === "No" && !(+t.stopLoss > 0) && <p className="nsf-hint" style={{ margin: 0, flex: "1 1 100%" }} data-stop-no>Then tap what you risked, or type the stop.</p>}
          <Input label={<>Stop loss <span className="opt">· {+t.stopLoss > 0 ? "shows what you risked" : "not needed to finish, shows what you risked"}</span></>} type="number" {...stopDraft} placeholder="Your stop"
            hint={curPct != null ? `${curPct.toFixed(2)}% from entry${riskPct != null ? ` · risked ${fmtR(yourRisk, false)} (${share < 1 ? `your ${Math.round(share * 100)}%; the position ${riskPct.toFixed(2)}% of capital` : `${riskPct.toFixed(2)}% of capital`})` : ""}` : "In R once it's in"} wrapStyle={{ flex: "1 1 200px" }} />
          <div className="row" style={{ flexWrap: "wrap", gap: 6, alignSelf: "flex-end", alignItems: "center" }} role="group" aria-label="Risked, of capital">
            {presets.length > 0 && <span className="nsf-hint" style={{ margin: 0 }}>Risked</span>}
            {presets.map(([p, s]) => <Chip key={p} className="square" on={+t.stopLoss > 0 && same(t.stopLoss, s)} onClick={() => putStop(String(s))} aria-label={`Risked ${p}% of capital`}><span className="tnum">{p}%</span></Chip>)}
            {t.stopLoss && <Btn size="sm" variant="quiet" onClick={() => putStop("")}>Clear stop</Btn>}
          </div>
        </div>
      )}
      {done && onNext && !docked && (
        <div className="next-dock" data-next-dock>
          <span className="review-status done" style={{ margin: 0 }}><Icon name="check" size={15} />Done</span>
          <Btn variant="accent" onClick={onNext} data-next-review>Next to review<Icon name="chevR" size={15} /></Btn>
        </div>
      )}
    </section>
  );
}

// One behaviour flag, asked: was it a mistake, or did you have a reason? Early exits also ask what price did next.
function FlagQuestion({ t, f, update }) {
  const label = flagLabel(f), a = flagAnswer(t, f), early = EARLY_FLAGS.has(label);
  const save = (patch) => {
    const answers = { ...(t.flagAnswers || {}) };
    const next = { ...(a ? { a } : {}), ...(answers[label] || {}), ...patch };
    if (next.a) answers[label] = next; else delete answers[label];
    const fields = { flagAnswers: answers };
    // An old "Not a mistake" (or tilt verdict) becomes this answer
    if ((t.dismissedFlags || []).some(x => flagLabel(x) === label)) fields.dismissedFlags = t.dismissedFlags.filter(x => flagLabel(x) !== label);
    if (label === "Tilt re-entry" && "a" in patch) fields.reentryVerdict = patch.a === "yes" ? "tilt" : patch.a === "no" ? "genuine" : undefined;
    update(t.id, fields);
  };
  const why = useDraft(t.flagAnswers?.[label]?.why, v => save({ why: v.trim() }));
  return (
    <div className={cx("flag-q", a)} data-flag={label}>
      <div className="between" style={{ gap: 8, alignItems: "flex-start" }}>
        <div style={{ minWidth: 0 }}>
          <div className="flag-q-title">{flagText(t, f)}</div>
          <div className="nsf-hint" style={{ marginTop: 2 }}>{flagWhy(f)}{a ? "" : " Was it a mistake?"}</div>
        </div>
        {!a && <Badge color={C.amber}>To answer</Badge>}
      </div>
      <div className="row" role="group" aria-label={`${label}: was it a mistake?`} style={{ gap: 6, marginTop: 10, flexWrap: "wrap" }}>
        <Chip className="square" on={a === "yes"} color={C.red} onClick={() => save({ a: a === "yes" ? null : "yes" })}>Yes, it was</Chip>
        <Chip className="square" on={a === "no"} color={C.green} onClick={() => save({ a: a === "no" ? null : "no" })}>No, I had a reason</Chip>
      </div>
      {a === "no" && <Input label="The reason" className="text" {...why} placeholder="What made it the right call?" wrapStyle={{ marginTop: 10 }} />}
      {a && early && (
        <Group label={`After you got out, price…${a === "no" ? " (optional)" : ""}`} style={{ marginTop: 12 }}>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {AFTER_EXIT.map(([k, l]) => <Chip key={k} className="square" on={t.afterExit === k} onClick={() => update(t.id, { afterExit: t.afterExit === k ? undefined : k })}>{l}</Chip>)}
          </div>
        </Group>
      )}
    </div>
  );
}


const biasColor = (v) => v === "Bullish" ? C.green : v === "Bearish" ? C.red : C.textM;
const word = (v) => BIASES.find(([b]) => b === v)?.[1] || v;
/**
 * The day's bias on the trade's market (#51), beside the monthly and weekly as they stood that day: M ↓ W ↓ D [..].
 * One per market and day, so the other trades on it that day share it. Needed to finish a prop trade's review.
 * When the daily goes against the weekly, it asks whether the weekly has changed: one tap moves it from this day.
 */
function DailyBias({ t, settings, setSettings, need }) {
  const b = tradeBias(settings, t);
  if (!b) return null;
  const name = BIAS_MARKET_NAMES[b.market] || b.market;
  const set = (patch) => setSettings(s => withBias(s, t.date, b.market, patch));
  const against = leanSides(b.daily, b.sign) === false;
  const ask = b.daily && b.weekly && b.daily !== "Neutral" && b.weekly !== "Neutral" && b.daily !== b.weekly && !b.keepWeekly;
  return (
    <div className="finish-bias" data-finish-bias={b.market}>
      <div className="check-row">
        <span className="check-q" style={{ flexWrap: "wrap" }}>
          <Need on={need}>Daily bias · {name}</Need>
          <span className="bias-mw tnum" aria-label={`Monthly ${b.macro || "not set"}, weekly ${b.weekly || "not set"}`}>
            <span style={{ color: biasColor(b.macro) }}>M {biasArrow(b.macro)}</span> <span style={{ color: biasColor(b.weekly) }}>W {biasArrow(b.weekly)}</span> D
          </span>
        </span>
        <Toggle label={`${name} daily bias`} value={b.daily} options={BIAS_OPTS} onChange={v => set({ daily: v })} />
      </div>
      {against && <p className="nsf-hint" style={{ margin: "0 0 6px", color: C.amber }} data-against-daily>This trade went against your daily bias on {name}.</p>}
      {ask && (
        <div className="bias-ask" role="group" aria-label="Has your weekly bias changed?" data-bias-ask>
          <span>Your weekly {name} is {word(b.weekly)}. Has it changed?</span>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <Btn size="sm" variant="ghost" onClick={() => set({ weekly: b.daily })}>Yes: {word(b.daily)} from {fmtDay(t.date)}</Btn>
            <Btn size="sm" variant="ghost" onClick={() => set({ keepWeekly: true })}>No, just today</Btn>
          </div>
        </div>
      )}
    </div>
  );
}
