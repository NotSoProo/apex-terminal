import { amt, fmt } from "../lib/money.js";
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

// Capital hidden (behind the eye): risk shows as a % and nothing pairs rupees with a % of capital, since either gives
// your capital back in one step (ST4). The base of 1R is always said: the account's capital at the open (ST3).
const baseOf = (risk) => `${risk.name} at the open`;

/** Sidebar card (desktop) */
export function RiskSummary({ risk, capital, allTime, shown, setShown, hideMode }) {
  const hidden = hideMode === "hidden", cur = risk.cur || "₹"; // Exness: its own $
  const capHid = !shown || hidden;
  const money = (n) => hidden ? "•••" : fmt(n, cur);
  return (
    <div data-risk="summary">
      <div className="nsf-stat-label">Risk per trade{risk.account ? ` · ${risk.account}` : ""}{risk.drawdown ? " · drawdown mode" : ""}</div>
      <div className="tnum" data-risk-value title={risk.drawdown ? `${pctText(risk.pct)} until the month recovers (your ${pctText(risk.base)}, cut in drawdown)` : `${pctText(risk.pct)} of ${baseOf(risk)}`} style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: risk.drawdown ? C.amber : C.text }}>
        {hidden ? "•••" : capHid ? pctText(risk.pct) : fmt(risk.amount, cur)}
      </div>
      {!hidden && <div className="nsf-hint" style={{ marginTop: 2 }} data-one-r>{capHid ? `1R = 1% of ${baseOf(risk)}` : <>1R today <span className="tnum" style={{ color: C.text }}>{fmt(risk.oneR, cur)}</span> · {baseOf(risk)}</>}</div>}
      {risk.add > 0 && <div className="nsf-hint" style={{ marginTop: 2 }}>Adding to a winner: <span className="tnum" style={{ color: C.text }}>{capHid ? `+${pctText(risk.add)}` : `+${money(risk.addAmount)}`}</span>{capHid ? "" : ` (${pctText(risk.add)})`}</div>}
      {(risk.others || []).map(o => <div key={o.id} className="nsf-hint" style={{ marginTop: 2 }} data-risk-line={o.id}>{o.name}: <span className="tnum" style={{ color: C.text }}>{capHid ? pctText(o.pct) : money(o.amount)}</span>{capHid ? "" : ` (${pctText(o.pct)})`}</div>)}
      {risk.pledged > 0 && !capHid && <div className="nsf-hint" style={{ marginTop: 2 }}>Includes <span className="tnum" style={{ color: C.text }}>{fmt(risk.pledged)}</span> pledged margin</div>}
      <CapitalToggle capital={capital} allTime={allTime} shown={shown} setShown={setShown} hidden={hidden} cur={cur} />
    </div>
  );
}

/**
 * One line under the header (phone): today, the room left before your daily limit, and your risk per trade, with your
 * capital behind the eye (PH1). Tap the day to open today on the dashboard. With your capital hidden (or amounts as R)
 * the money that follows from it reads in R, so the line never gives your capital away (ST4). Today and the room are
 * your own money together, so their R is of the same base the header and R mode use (rCap); risk per trade is the
 * sidebar's, as a %.
 */
export function RiskStrip({ risk, capital, shown, setShown, hideMode, today, room, rCap, onOpenDay, atRisk = null }) {
  const hidden = hideMode === "hidden", cur = risk.cur || "₹";
  const inR = !shown || hideMode !== "numbers";
  const sd = { mode: hidden ? "hidden" : inR ? "R" : "numbers", cur, cap: rCap || risk.oneR * 100 };
  // At risk follows the ₹ / R switch alone: ₹ when ₹ is picked, R when R is picked or amounts are hidden
  const riskSd = { mode: hideMode === "numbers" ? "numbers" : "R", cur, cap: sd.cap };
  const roomCol = room == null ? C.textD : room <= 0 ? C.red : risk.oneR > 0 && room < risk.oneR * 1.5 ? C.amber : C.text;
  const dayText = `Today ${today.count ? amt(today.net, sd, { signed: true }) : "no closed trades"}${room != null ? `, ${room <= 0 ? "daily limit hit" : `${amt(room, sd)} room before your daily limit`}` : ""}`;
  return (
    <div className="risk-strip" data-risk="strip">
      <button type="button" className="strip-day" onClick={onOpenDay} aria-label={`${dayText}. Open today.`} data-strip-day>
        <span><span className="faint">Today </span><b className="tnum" style={{ color: today.count ? tone(today.net) : C.textD }}>{today.count ? amt(today.net, sd, { signed: true }) : "—"}</b></span>
        {room != null && <span data-strip-room><span className="faint">Room </span><b className="tnum" style={{ color: roomCol }}>{room <= 0 ? "limit hit" : amt(room, sd)}</b></span>}
      </button>
      {/* At risk: every open trade at its stop, your share; breakeven stops out (the per-trade risk is in settings and the sidebar) */}
      <span data-strip-risk title={atRisk?.noStop ? `${atRisk.noStop} open without a stop, not counted` : undefined}><span className="faint">At risk </span><b className="tnum" style={{ color: atRisk?.amount > 0 ? C.text : C.textD }}>{!atRisk || !atRisk.n ? "—" : amt(atRisk.amount, riskSd)}</b>{atRisk?.noStop > 0 && <span className="strip-nostop"> +{atRisk.noStop} no stop</span>}</span>
      <CapitalToggle capital={capital} shown={shown} setShown={setShown} hidden={hidden} compact cur={cur} />
    </div>
  );
}
