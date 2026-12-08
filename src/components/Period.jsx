import { addDays, today } from "../lib/dates.js";
import { fyRange, PERIODS, periodName } from "../lib/periods.js";
import { Chip, Input, Segmented } from "../ui/kit.jsx";

// One period control for the dashboard and the journal: the same choices in the same order (JR7). Each page keeps
// its own choice.
export function PeriodTabs({ value, onChange, label = "Period", options = PERIODS }) {
  return <Segmented label={label} options={options} value={value} onChange={onChange} className="seg-auto period-tabs" />;
}

// The dates of a Custom period, with the ranges people pick most a tap away
export function RangeBar({ range, setRange }) {
  const quick = [
    ["Yesterday", { from: addDays(today(), -1), to: addDays(today(), -1) }],
    ["Last 7 days", { from: addDays(today(), -6), to: today() }],
    ["Last 30 days", { from: addDays(today(), -29), to: today() }],
    ["This FY", fyRange(0)],
    ["Last FY", fyRange(1)],
  ];
  return (
    <div className="range-bar" role="group" aria-label="Custom date range">
      <Input type="date" label="From" value={range.from} max={range.to || undefined} onChange={e => setRange(r => ({ ...r, from: e.target.value }))} wrapClass="range-field" />
      <Input type="date" label="To" value={range.to} min={range.from || undefined} onChange={e => setRange(r => ({ ...r, to: e.target.value }))} wrapClass="range-field" />
      <div className="range-quick">
        {quick.map(([l, v]) => <Chip key={l} on={range.from === v.from && range.to === v.to} onClick={() => setRange(v)}>{l}</Chip>)}
      </div>
      <span className="nsf-hint" style={{ alignSelf: "center", flexBasis: "100%" }} aria-live="polite">Showing {periodName("custom", range)}</span>
    </div>
  );
}
