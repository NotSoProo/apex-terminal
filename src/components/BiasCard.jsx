import { useId, useState } from "react";
import { biasCard, biasCardDay, copyLastWeek, keepLastMonth, noteOnCard, pickOnCard } from "../lib/bias.js";
import { addDays, fmtDay, istWeekday, today } from "../lib/dates.js";
import { useDraft } from "../ui/hooks.js";
import { Btn, Select } from "../ui/kit.jsx";
import { C, cx } from "../ui/theme.js";

// The Bias card (#75): monthly and weekly for the seven markets every trade reads its bias from, in one place: the top
// of Review in both worlds, and the weekly review shows the same card. Sunday's is for next week. A first pick covers
// the whole week (from Monday) or month (from the 1st), so setting it late still reaches the trades before; a change to
// one already set counts from the day picked below it. Last month's monthly carries over faint until kept or changed.
// Saved as you pick (bias.js pickOnCard).
const ARROWS = [["Bullish", "↑", "Bull", C.green], ["Neutral", "→", "Neutral", C.textM], ["Bearish", "↓", "Bear", C.red]];

function Arrows({ label, value, carried, onPick }) {
  return (
    <div className="bc-arrows" role="group" aria-label={label}>
      {ARROWS.map(([v, arrow, name, col]) => {
        const faint = !value && carried === v;
        return (
          <button key={v} type="button" aria-label={faint ? `${name} (last month's, tap to keep)` : name} title={faint ? "Last month's: tap to keep it" : name}
            aria-pressed={value === v} className={cx(faint && "carried")} style={{ "--c": col }} data-v={v}
            onClick={() => onPick(v)}>{arrow}</button>
        );
      })}
    </div>
  );
}

function Note({ name, note, onNote }) {
  const d = useDraft(note, v => onNote(v.trim()));
  return <input className="nsf-input text bc-note" type="text" aria-label={`${name} note`} placeholder="One line" {...d} />;
}

/** inset: drawn inside another panel (the weekly review) rather than as a card of its own */
export function BiasCard({ settings, setSettings, inset = false }) {
  const titleId = useId();
  const now = today();
  const day = biasCardDay(now, istWeekday());
  const c = biasCard(settings, day);
  // a change counts from a day you pick, today back to Monday (Sunday's card: next week, from its Monday)
  const days = c.week <= now ? [0, 1, 2, 3, 4, 5, 6].map(i => addDays(c.week, i)).filter(d => d <= now) : [c.week];
  const [pickFrom, setFrom] = useState(null);
  const from = pickFrom && days.includes(pickFrom) ? pickFrom : days[days.length - 1];
  // A first pick made here and corrected before leaving the card replaces itself (from Monday, or the 1st), rather
  // than splitting the week at today; tapping it again takes it back.
  const [fresh, setFresh] = useState(() => new Set());
  const pick = (r, field, v) => {
    const key = `${c.week}|${r.market}|${field}`, first = field === "weekly" ? !r.weekly : !r.macroSet;
    if (first) setFresh(f => new Set(f).add(key));
    setSettings(s => pickOnCard(s, day, r.market, field, v, !first && fresh.has(key) ? (field === "weekly" ? c.week : c.month) : from));
  };
  const lastWeekly = c.weeklyMissing.length > 0 && biasCard(settings, addDays(c.week, -1)).rows.some(r => r.weekly && r.weeklyFrom >= addDays(c.week, -7));
  const carried = c.rows.filter(r => r.macro && !r.macroSet).length;
  const newMonth = c.monthlyMissing.length > 0;
  const Box = inset ? "div" : "section"; // inside the weekly review it's part of that dialog, not a region of its own
  return (
    <Box className={cx(inset ? "inset" : "nsf-card", "bias-card")} id={inset ? undefined : "bias-card"} aria-labelledby={titleId} data-bias-card={c.week}>
      <div className="bc-head">
        <div style={{ minWidth: 0 }}>
          <h2 className="nsf-card-title" id={titleId}>Bias · week of {fmtDay(c.week)}</h2>
          {newMonth && <p className="nsf-card-sub" data-bias-new-month style={{ color: C.accent }}>{carried ? `${fmtDay(c.month, { month: "long" })}'s monthly: tap last month's (faint) to keep it, or pick again.` : `Pick the monthly for ${fmtDay(c.month, { month: "long" })}.`}</p>}
        </div>
        <span className="tnum bc-count" data-bias-count={c.set} style={{ color: c.set === c.rows.length ? C.green : C.textM }}>{c.set} of {c.rows.length} set</span>
      </div>
      {(lastWeekly || carried > 0) && (
        <div className="row" style={{ gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
          {lastWeekly && <Btn size="sm" variant="ghost" onClick={() => setSettings(s => copyLastWeek(s, c.week))} data-bias-copy-week>Same weekly as last week</Btn>}
          {carried > 0 && <Btn size="sm" variant="ghost" onClick={() => setSettings(s => keepLastMonth(s, day))} data-bias-keep-month>Keep last month's monthly</Btn>}
        </div>
      )}
      <div className="bc-grid" role="table" aria-label={`Bias for the week of ${fmtDay(c.week)}`}>
        <div className="bc-row bc-cols" role="row">
          <span role="columnheader">Market</span><span role="columnheader">Monthly</span><span role="columnheader">Weekly</span><span role="columnheader" className="bc-note-h">Note</span>
        </div>
        {c.rows.map(r => {
          const done = r.macroSet && r.weekly;
          return (
            <div key={r.market} className="bc-row" role="row" data-bias-sym={r.market} data-set={done ? "yes" : "no"}>
              <span className="bc-name" role="rowheader" title={r.follows}>
                {!done && <i className="bc-dot" role="img" aria-label="not set yet" />}{r.name}
                <span className="bc-follows">{r.follows}</span>
              </span>
              <span role="cell"><Arrows label={`${r.name} monthly`} value={r.macroSet ? r.macro : null} carried={r.macroSet ? null : r.macro} onPick={v => pick(r, "macro", v)} /></span>
              <span role="cell"><Arrows label={`${r.name} weekly`} value={r.weekly} onPick={v => pick(r, "weekly", v)} /></span>
              <span role="cell" className="bc-note-cell"><Note name={r.name} note={r.note} onNote={v => setSettings(s => noteOnCard(s, day, r.market, v))} /></span>
            </div>
          );
        })}
      </div>
      <div className="row bc-foot" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }} data-bias-from>
        {days.length > 1 ? <>
          <span className="nsf-hint" style={{ margin: 0 }}>A change counts from</span>
          <Select aria-label="A change counts from" value={from} onChange={e => setFrom(e.target.value)} options={days.map(d => ({ value: d, label: d === now ? `today, ${fmtDay(d)}` : fmtDay(d) }))} className="compact" />
          <span className="nsf-hint" style={{ margin: 0 }}>Trades before it keep theirs. A first pick covers the whole week (monthly: the month).</span>
        </> : <span className="nsf-hint" style={{ margin: 0 }}>{day > now ? `For next week, from Monday ${fmtDay(c.week)}.` : "A first pick covers the whole week (monthly: the month); a change counts from today."}</span>}
      </div>
    </Box>
  );
}
