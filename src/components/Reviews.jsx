import { useState, useId } from "react";
import { BIASES, biasFor, biasInstruments, biasWeekToSet, copyLastWeek, entryOf, withBias } from "../lib/bias.js";
import { useDraft } from "../ui/hooks.js";
import { today, addDays, weekStart, shiftMonth, fmtDay, istDayOfMonth, istWeekday } from "../lib/dates.js";
import { overDefault, riskLimits, tradeCapital } from "../lib/capital.js";
import { amt, fmt, pct } from "../lib/money.js";
import { curOf, fmtR, isOwnUsdTrade, isUsd, netInr, netOf, riskPctOf, rOf, closedDate, isClosed, activeFlagsOf, flagLabel } from "../lib/trades.js";
import { isPremium, pendingFlags, reviewGaps } from "../lib/review.js";
import { mistakesOf } from "../lib/reviewFields.js";

import { Icon, Btn, CloseButton, Segmented, Stat, Alert, Empty, Textarea, Modal, Toggle, Input } from "../ui/kit.jsx";
import { C, tone } from "../ui/theme.js";
import { instrumentName, keyOfName, labelOf } from "../lib/instruments.js";

// Money is your own (every ₹ account; prop P&L shown on its own, in $). Discipline counts every trade.
const periodStats = (closed, capital, from, to) => {
  const own = closed.filter(t => !isUsd(t)), prop = closed.filter(t => isUsd(t) && !isOwnUsdTrade(t)); // Exness ($, yours) in neither
  const net = own.reduce((a, t) => a + netOf(t), 0);
  const propNet = prop.reduce((a, t) => a + netOf(t), 0);
  const wins = closed.filter(t => netOf(t) > 0).length;
  const rs = closed.map(rOf).filter(r => r != null); // your R: 1% of the capital behind each trade
  const clean = closed.filter(t => activeFlagsOf(t).length === 0).length;
  const cap = capital.periodBase(from, to);
  return {
    net, propNet, propN: prop.length, n: closed.length,
    winRate: closed.length ? wins / closed.length * 100 : null,
    avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
    adherence: closed.length ? clean / closed.length * 100 : null,
    returnPct: cap > 0 && own.length ? net / cap * 100 : null,
  };
};
const ReviewStats = ({ st, disp, period }) => (
  <div className="g4" style={{ gap: 8, marginBottom: 16 }}>
    <div className="inset"><Stat size="sm" label="Net P&L · your money" value={amt(st.net, disp, { signed: true })} color={tone(st.net)}
      sub={<>{st.returnPct != null && disp.mode !== "hidden" && !disp.capHidden ? `${st.returnPct >= 0 ? "+" : "−"}${Math.abs(st.returnPct).toFixed(2)}% of capital` : null}{st.propN ? <>{st.returnPct != null && disp.mode !== "hidden" && !disp.capHidden ? " · " : ""}prop {disp.mode === "hidden" ? "•••" : `${st.propNet >= 0 ? "+" : "−"}${fmt(Math.abs(st.propNet), "$")}`}</> : null}</>} /></div>
    <div className="inset"><Stat size="sm" label="Trades · win rate" value={`${st.n} · ${pct(st.winRate)}`} /></div>
    <div className="inset"><Stat size="sm" label="Avg result" value={st.avgR == null ? "—" : `${st.avgR >= 0 ? "+" : "−"}${Math.abs(st.avgR).toFixed(2)}R`} color={st.avgR == null ? C.textD : tone(st.avgR)} sub={st.avgR == null ? "Set your capital to see R" : "a trade, 1R = 1% of capital"} /></div>
    <div className="inset"><Stat size="sm" label={`Adherence · ${period}`} value={pct(st.adherence)} color={st.adherence == null ? C.textD : st.adherence >= 80 ? C.green : C.amber} /></div>
  </div>
);
const ReviewForm = ({ id, questions, form, onField, onSubmit }) => (
  <form id={id} className="stack" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
    {questions.map(q => <Textarea key={q.key} label={q.label} value={form[q.key]} onChange={e => onField(q.key, e.target.value)} placeholder={q.placeholder} rows={2} />)}
  </form>
);
// Answers typed for each week or month, kept while you switch between them: saving saves the one on screen and any
// other you typed in; closing (Later, Escape, the x) with answers typed asks first (ST1)
function useReviewDrafts(questions, reviews, key, onSave, onClose) {
  const [drafts, setDrafts] = useState({});
  const saved = (k) => Object.fromEntries(questions.map(q => [q.key, reviews[k]?.[q.key] || ""]));
  const form = drafts[key] ?? saved(key);
  const typed = () => Object.keys(drafts).filter(k => JSON.stringify(drafts[k]) !== JSON.stringify(saved(k)));
  const onField = (field, v) => setDrafts(d => ({ ...d, [key]: { ...(d[key] ?? saved(key)), [field]: v } }));
  const saveTyped = () => { typed().forEach(k => onSave(k, drafts[k])); return true; };
  const submit = () => { typed().filter(k => k !== key).forEach(k => onSave(k, drafts[k])); onSave(key, form); onClose(); };
  return { form, onField, submit, unsaved: { dirty: () => typed().length > 0, save: saveTyped } };
}
const reviewFooter = (formId, label) => <>
  <CloseButton variant="ghost" size="lg" style={{ flex: 1 }}>Later</CloseButton>
  <Btn variant="primary" size="lg" type="submit" form={formId} style={{ flex: 2 }}>{label}</Btn>
</>;

export function MonthlyReviewModal({ trades, disp, capital, reviews, onSave, onClose }) {
  const formId = useId();
  const thisMonth = today().slice(0, 7);
  const [month, setMonth] = useState(istDayOfMonth() <= 10 ? shiftMonth(thisMonth, -1) : thisMonth);
  const monthName = (m) => new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const closed = trades.filter(t => isClosed(t) && closedDate(t).startsWith(month));
  const st = periodStats(closed, capital, month + "-01", `${month}-${String(new Date(+month.slice(0, 4), +month.slice(5), 0).getDate()).padStart(2, "0")}`);
  const mistakeCounts = {};
  closed.forEach(t => { for (const m of mistakesOf(t)) mistakeCounts[m] = (mistakeCounts[m] || 0) + 1; }); // every mistake on a trade
  const topMistake = Object.entries(mistakeCounts).sort((a, b) => b[1] - a[1])[0];
  const QUESTIONS = [
    { key: "commonMistake", label: "Most common mistake this month", placeholder: topMistake ? `Tagged most: "${topMistake[0]}" (${topMistake[1]}×)` : "What kept showing up?" },
    { key: "ruleBroke", label: "One rule I broke", placeholder: "Be specific — which trade, which rule" },
    { key: "ruleFollowed", label: "One rule I followed well", placeholder: "What discipline showed up consistently?" },
    { key: "improvement", label: "One thing to improve next month", placeholder: "One concrete change, not a list" },
    { key: "notes", label: "Anything else", placeholder: "Anything worth capturing" },
  ];
  const d = useReviewDrafts(QUESTIONS, reviews, month, onSave, onClose);
  return (
    <Modal title={monthName(month)} eyebrow={reviews[month] ? "Monthly review · saved" : "Monthly review"} onClose={onClose} width={620} unsaved={d.unsaved} footer={reviewFooter(formId, "Save monthly review")}>
      <Segmented label="Month" options={[[shiftMonth(thisMonth, -1), "Last month"], [thisMonth, "This month"]]} value={month} onChange={setMonth} className="inline" />
      <div style={{ height: 16 }} />
      <ReviewStats st={st} disp={disp} period={month === thisMonth ? "this month" : "last month"} />
      <ReviewForm id={formId} questions={QUESTIONS} form={d.form} onField={d.onField} onSubmit={d.submit} />
    </Modal>
  );
}

// Your bias for the week ahead, per instrument: macro (the bigger story, carried forward until you change it) and
// weekly. Every trade on it that week shows them in its review. Saved as you pick, apart from the review's answers.
const BIAS_OPTS = BIASES.map(([v, l]) => [v, v === "Bullish" ? "green" : v === "Bearish" ? "red" : "textM", l]);
// carried: a macro set in an earlier week and still standing (it shows, greyed, until you change or restate it)
function BiasField({ label, value, carried, note, onPick, onNote, placeholder }) {
  const d = useDraft(note, v => onNote(v.trim()));
  return (
    <div className="bias-field" data-carried={carried ? carried.macroWeek : undefined}>
      <span className="bias-label">{label}</span>
      <Toggle label={label} value={value} options={BIAS_OPTS} onChange={onPick} />
      <input className="nsf-input text bias-input" type="text" aria-label={`${label} in one line`} placeholder={carried ? `${carried.macroNote ? carried.macroNote + " · " : ""}from ${fmtDay(carried.macroWeek)}` : placeholder} {...d} />
    </div>
  );
}
function BiasWeek({ settings, setSettings, trades, wk }) {
  const [extra, setExtra] = useState([]);
  const [adding, setAdding] = useState("");
  const syms = [...new Set([...biasInstruments(settings, trades, wk), ...extra])];
  const set = (sym, patch) => setSettings(s => withBias(s, wk, sym, patch));
  const hasLast = Object.keys(settings?.bias?.[addDays(wk, -7)] || {}).length > 0;
  const done = syms.filter(s => { const b = biasFor(settings, s, wk); return b?.macro && b?.weekly; }).length;
  const add = (e) => { e.preventDefault(); const s = keyOfName(adding); if (s) setExtra(x => [...x, s]); setAdding(""); }; // "Gold Mini" is GOLDM
  return (
    <section className="inset bias-week" aria-label="Bias for the week" data-bias-week={wk} style={{ marginBottom: 16, padding: "14px 16px" }}>
      <div className="between" style={{ gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
        <div><div className="nsf-card-title">Bias for the week of {fmtDay(wk)}</div><div className="nsf-hint">Set once. Every trade on these shows it in its review.</div></div>
        <div className="row" style={{ gap: 10 }}>
          <span className="tnum muted" style={{ fontSize: 13 }}>{done}/{syms.length} set</span>
          {hasLast && <Btn size="sm" variant="ghost" onClick={() => setSettings(s => copyLastWeek(s, wk))}>Same as last week</Btn>}
        </div>
      </div>
      {syms.length === 0 && <p className="nsf-hint" style={{ margin: "4px 0 10px" }}>Instruments you trade show here. Add one to start.</p>}
      {syms.map(sym => {
        const b = biasFor(settings, sym, wk), own = entryOf(settings?.bias?.[wk], sym) || {}; // set this week, under its key or an older name
        return (
          <div key={sym} className="bias-sym" data-bias-sym={sym}>
            <div className="bias-sym-name">{instrumentName(sym)}{instrumentName(sym) !== sym && <span className="faint bias-sym-key">{sym}</span>}</div>
            <div className="stack" style={{ gap: 8, minWidth: 0, flex: 1 }}>
              <BiasField label="Macro" value={b?.macro} carried={!own.macro && b?.macro ? b : null} note={own.macro ? own.macroNote || "" : ""} onPick={v => set(sym, { macro: v })}
                onNote={v => set(sym, own.macro || !b?.macro ? { macroNote: v } : { macro: b.macro, macroNote: v })} placeholder="The bigger story, in one line" />
              <BiasField label="Weekly" value={b?.weekly} note={own.weeklyNote || ""} onPick={v => set(sym, { weekly: v })} onNote={v => set(sym, { weeklyNote: v })} placeholder="Where the week is drawing to" />
            </div>
          </div>
        );
      })}
      <form className="row" style={{ gap: 8, marginTop: 10 }} onSubmit={add}>
        <Input value={adding} onChange={e => setAdding(e.target.value)} placeholder="Add an instrument, e.g. XAUUSD" aria-label="Add an instrument" wrapStyle={{ flex: 1 }} className="text" />
        <Btn type="submit" size="sm" variant="ghost" disabled={!adding.trim()}>Add</Btn>
      </form>
    </section>
  );
}

export function WeeklyReviewModal({ trades, settings, setSettings, disp, capital, reviews, onSave, onClose, onOpenTrades }) {
  const formId = useId();
  const thisWeek = weekStart();
  const [ws, setWs] = useState(istWeekday() === 1 ? addDays(thisWeek, -7) : thisWeek);
  const we = addDays(ws, 6);
  const key = "week_" + ws;
  const closed = trades.filter(t => isClosed(t) && closedDate(t) >= ws && closedDate(t) <= we);
  const st = periodStats(closed, capital, ws, we);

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
    ["Graded", closed.filter(t => t.grade).length],
    ["Setup tagged", closed.filter(t => t.setupTag).length],
    ["Flags answered", closed.filter(t => !pendingFlags(t).length).length],
    ["Mood tagged", closed.filter(t => t.mood).length],
  ];
  const allDone = progress.slice(0, 2).every(([, n]) => n >= closed.length);
  const QUESTIONS = [
    { key: "best", label: "Best trade — why did it work?", placeholder: bestT ? `e.g. ${tName(bestT)}` : "What went right?" },
    { key: "worst", label: "Worst trade — what went wrong?", placeholder: worstT ? `e.g. ${tName(worstT)}` : "What hurt the most?" },
    { key: "mistake", label: "Biggest repeated mistake", placeholder: topFlags[0] ? `Detected: "${topFlags[0][0]}" ${topFlags[0][1]}×` : "What pattern showed up?" },
    { key: "enforce", label: "One rule to enforce next week", placeholder: "One concrete change, not a list" },
    { key: "notes", label: "Anything else", placeholder: "Other observations" },
  ];
  const d = useReviewDrafts(QUESTIONS, reviews, key, onSave, onClose);
  return (
    <Modal title={`${fmtDay(ws)} – ${fmtDay(we)}`} eyebrow={reviews[key] ? "Weekly review · saved" : "Weekly review"} onClose={onClose} width={640} unsaved={d.unsaved} footer={reviewFooter(formId, "Save weekly review")}>
      <Segmented label="Week" options={[[addDays(thisWeek, -7), "Last week"], [thisWeek, "This week"]]} value={ws} onChange={setWs} className="inline" />
      <div style={{ height: 16 }} />
      {closed.length === 0 ? (
        <Empty icon="calendar" title="No closed trades this week">Import your Kite tradebook or add trades, then come back to review.</Empty>
      ) : (
        <>
          <ReviewStats st={st} disp={disp} period={ws === thisWeek ? "this week" : "last week"} />
          <div className="inset" style={{ marginBottom: 16, padding: "14px 16px" }}>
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
              <span className="muted">Missed setups logged (all time)</span><span className="tnum muted">{+settings.missedSetups || 0}</span>
            </div>
          </div>
          <div className="g2-fixed" style={{ gap: 8, marginBottom: 16 }}>
            <div className="inset" style={{ borderLeft: `3px solid ${C.green}` }}><div className="nsf-stat-label">Best trade</div><div className="tnum" style={{ fontSize: 14, fontWeight: 600, marginTop: 4 }}>{tName(bestT)}</div></div>
            <div className="inset" style={{ borderLeft: `3px solid ${C.red}` }}><div className="nsf-stat-label">Worst trade</div><div className="tnum" style={{ fontSize: 14, fontWeight: 600, marginTop: 4 }}>{tName(worstT)}</div></div>
          </div>
          {topFlags.length > 0 && (
            <Alert style={{ marginBottom: 18 }}>
              <div style={{ fontWeight: 650, color: C.amber, marginBottom: 4 }}>Patterns this week</div>
              {topFlags.map(([f, n]) => <div key={f} className="between" style={{ padding: "2px 0" }}><span>{f}</span><span className="tnum" style={{ color: C.amber, fontWeight: 700 }}>{n}×</span></div>)}
            </Alert>
          )}
        </>
      )}
      {setSettings && <BiasWeek settings={settings} setSettings={setSettings} trades={trades} wk={biasWeekToSet(today(), istWeekday())} />}
      <ReviewForm id={formId} questions={QUESTIONS} form={d.form} onField={d.onField} onSubmit={d.submit} />
    </Modal>
  );
}
