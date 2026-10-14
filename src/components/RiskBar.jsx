import { fmt } from "../lib/money.js";
import { Icon } from "../ui/kit.jsx";
import { C, tone } from "../ui/theme.js";

// Personal world: what one trade may risk, always in sight, and your capital behind a tap.
// risk: { pct, base, add, amount, addAmount, drawdown } from riskNow() in App; capital is only shown while `shown`
// (and never in Hide mode).
const pctText = (n) => `${+n.toFixed(2)}%`;

export function CapitalToggle({ capital, allTime, shown, setShown, hidden, compact }) {
  const open = shown && !hidden;
  return (
    <button type="button" className={compact ? "cap-toggle compact" : "cap-toggle"} onClick={() => !hidden && setShown(!shown)} aria-pressed={open} disabled={hidden}
      aria-label={hidden ? "Capital hidden (Hide mode)" : open ? `Capital ${fmt(capital)}. Tap to hide.` : "Show capital"}>
      {!compact && <span className="faint">Capital</span>}
      {compact && !hidden && <Icon name={open ? "eyeOff" : "eye"} size={15} />}
      <span className="tnum">{open ? fmt(capital) : compact ? "₹ •••••" : "••••••"}</span>
      {open && !compact && allTime != null && <span className="tnum" style={{ fontSize: 12, color: tone(allTime) }}>{allTime >= 0 ? "+" : "−"}{fmt(Math.abs(allTime))} all time</span>}
      {!hidden && !compact && <Icon name={open ? "eyeOff" : "eye"} size={15} />}
    </button>
  );
}

/** Sidebar card (desktop) */
export function RiskSummary({ risk, capital, allTime, shown, setShown, hideMode }) {
  const hidden = hideMode === "hidden";
  return (
    <div data-risk="summary">
      <div className="nsf-stat-label">Risk per trade{risk.drawdown ? " · drawdown mode" : ""}</div>
      <div className="tnum" style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: risk.drawdown ? C.amber : C.text }}>{hidden ? "•••" : fmt(risk.amount)}</div>
      <div className="nsf-hint" style={{ marginTop: 2 }}>
        <span className="tnum">{pctText(risk.pct)}</span> of your capital{risk.drawdown ? ` (half of your ${pctText(risk.base)} until the month recovers)` : ""}
      </div>
      {risk.add > 0 && <div className="nsf-hint" style={{ marginTop: 2 }}>Adding to a winner: <span className="tnum" style={{ color: C.text }}>{hidden ? "•••" : `+${fmt(risk.addAmount)}`}</span> ({pctText(risk.add)})</div>}
      <CapitalToggle capital={capital} allTime={allTime} shown={shown} setShown={setShown} hidden={hidden} />
    </div>
  );
}

/** One line under the header (phone) */
export function RiskStrip({ risk, capital, shown, setShown, hideMode }) {
  const hidden = hideMode === "hidden";
  return (
    <div className="risk-strip" data-risk="strip">
      <span><span className="faint">Risk </span><b className="tnum" style={{ color: risk.drawdown ? C.amber : C.text }}>{hidden ? "•••" : fmt(risk.amount)}</b> <span className="faint tnum">{pctText(risk.pct)}</span></span>
      {risk.add > 0 && <span className="hide-xs"><span className="faint">Add </span><b className="tnum">{hidden ? "•••" : `+${fmt(risk.addAmount)}`}</b></span>}
      <CapitalToggle capital={capital} shown={shown} setShown={setShown} hidden={hidden} compact />
    </div>
  );
}
