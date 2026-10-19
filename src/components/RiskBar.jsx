import { fmt } from "../lib/money.js";
import { Icon } from "../ui/kit.jsx";
import { C, cx, tone } from "../ui/theme.js";

// Personal world: what one trade may risk, always in sight, and your capital behind a tap.
// risk: { pct, base, add, amount, addAmount, drawdown, others } from App (each account's own risk %, lib/risk.js); capital
// is only shown while `shown` (and never in Hide mode). others: accounts whose risk differs from the one shown.
const pctText = (n) => `${+n.toFixed(2)}%`;

export function CapitalToggle({ capital, allTime, shown, setShown, hidden, compact, cur = "₹" }) {
  const open = shown && !hidden;
  return (
    <button type="button" className={cx("cap-toggle", compact && "compact", open && "open")} onClick={() => !hidden && setShown(!shown)} aria-pressed={open} disabled={hidden}
      aria-label={hidden ? "Capital hidden (Hide mode)" : open ? `Capital ${fmt(capital, cur)}. Tap to hide.` : "Show capital"}>
      {!compact && <span className="faint">Capital</span>}
      {compact && !hidden && <Icon name={open ? "eyeOff" : "eye"} size={15} />}
      {!open && <span className="tnum">{compact ? `${cur} •••••` : "••••••"}</span>}
      {!hidden && !compact && <Icon name={open ? "eyeOff" : "eye"} size={15} />}
      {open && <span className="tnum cap-value">{fmt(capital, cur)}</span>}
      {open && !compact && allTime != null && <span className="tnum cap-all" style={{ color: tone(allTime) }}>{allTime >= 0 ? "+" : "−"}{fmt(Math.abs(allTime), cur)} all time</span>}
    </button>
  );
}

/** Sidebar card (desktop) */
export function RiskSummary({ risk, capital, allTime, shown, setShown, hideMode }) {
  const hidden = hideMode === "hidden", cur = risk.cur || "₹"; // Exness: its own $
  return (
    <div data-risk="summary">
      <div className="nsf-stat-label">Risk per trade{risk.account ? ` · ${risk.account}` : ""}{risk.drawdown ? " · drawdown mode" : ""}</div>
      <div className="tnum" title={risk.drawdown ? `${pctText(risk.pct)} until the month recovers (your ${pctText(risk.base)}, cut in drawdown)` : `${pctText(risk.pct)} of your capital`} style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: risk.drawdown ? C.amber : C.text }}>{hidden ? "•••" : fmt(risk.amount, cur)}</div>
      {risk.add > 0 && <div className="nsf-hint" style={{ marginTop: 2 }}>Adding to a winner: <span className="tnum" style={{ color: C.text }}>{hidden ? "•••" : `+${fmt(risk.addAmount, cur)}`}</span> ({pctText(risk.add)})</div>}
      {(risk.others || []).map(o => <div key={o.id} className="nsf-hint" style={{ marginTop: 2 }} data-risk-line={o.id}>{o.name}: <span className="tnum" style={{ color: C.text }}>{hidden ? "•••" : fmt(o.amount)}</span> ({pctText(o.pct)})</div>)}
      {risk.pledged > 0 && <div className="nsf-hint" style={{ marginTop: 2 }}>Includes <span className="tnum" style={{ color: C.text }}>{hidden ? "•••" : fmt(risk.pledged)}</span> pledged margin</div>}
      <CapitalToggle capital={capital} allTime={allTime} shown={shown} setShown={setShown} hidden={hidden} cur={cur} />
    </div>
  );
}

/** One line under the header (phone) */
export function RiskStrip({ risk, capital, shown, setShown, hideMode }) {
  const hidden = hideMode === "hidden", cur = risk.cur || "₹";
  return (
    <div className="risk-strip" data-risk="strip">
      <span><span className="faint">Risk </span><b className="tnum" style={{ color: risk.drawdown ? C.amber : C.text }}>{hidden ? "•••" : fmt(risk.amount, cur)}</b> <span className="faint tnum">{pctText(risk.pct)}</span></span>
      {risk.add > 0 && <span className="hide-xs"><span className="faint">Add </span><b className="tnum">{hidden ? "•••" : `+${fmt(risk.addAmount, cur)}`}</b></span>}
      <CapitalToggle capital={capital} shown={shown} setShown={setShown} hidden={hidden} compact cur={cur} />
    </div>
  );
}
