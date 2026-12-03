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

/** Sidebar card (desktop). Your capital is on the strip under the header (#77); `shown` still decides whether rupees
 *  of risk are shown beside it */
export function RiskSummary({ risk, shown, hideMode }) {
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
    </div>
  );
}

/**
 * One line under the header, phone and desktop (#77): Capital · Room · At risk · Today, in that order. Tap Capital to
 * show or hide it (remembered on this device); tap Today to open today on the dashboard. On a phone it's
 * set in four equal cells, a small label over each figure, so it stays one row at 390px, never wrapping or scrolling sideways. The amounts follow the ₹ / R switch:
 * ₹ when it's on ₹, R when it's on R or amounts are hidden (Capital itself only in money, and never in Hide mode).
 * Today and the room are your own money together, so their R is of the same base the header and R mode use (rCap).
 * Room (#84 3d) is the smaller of today's room and the week's, open trading positions counted; it says when the week's
 * binds, shows "—" while an open trade has no stop, and greys out with its time when Kite's sync has gone stale.
 */
export function RiskStrip({ risk, capital, shown, setShown, hideMode, today, room, rCap, onOpenDay, atRisk = null, fresh = null }) {
  const hidden = hideMode === "hidden", cur = risk.cur || "₹";
  // The whole line follows the ₹ / R switch alone: ₹ when ₹ is picked, R when R is picked or amounts are hidden
  const sd = { mode: hideMode === "numbers" ? "numbers" : "R", cur, cap: rCap || risk.oneR * 100 };
  // No capital to make R of: in Hide mode nothing is shown rather than rupees
  const show = (n, o) => hidden && !(sd.cap > 0) ? "•••" : amt(n, sd, o);
  const stale = !!fresh?.stale, amt0 = room?.amount, per = risk.amount || risk.oneR;
  const roomCol = room == null || stale ? C.textD : amt0 <= 0 ? C.red : per > 0 && amt0 < per * 1.5 ? C.amber : C.text;
  const roomText = room == null ? null : room.noStop > 0 ? "—" : amt0 <= 0 ? "limit hit" : show(amt0);
  const roomTip = room == null ? undefined : [room.noStop > 0 ? `${room.noStop} open without a stop: room can't be worked out` : null,
    room.binds === "week" ? "The week's ceiling binds" : "Today's limit binds", room.losses != null ? `${room.losses.toFixed(1)} full-size losses` : null,
    stale ? `Kite last synced ${fresh.minutes} min ago` : null].filter(Boolean).join(" · ");
  const open = shown && !hidden;
  const L = (label) => <span className="faint strip-lbl">{label}</span>;
  return (
    <div className="risk-strip" data-risk="strip">
      <button type="button" className="strip-cap" onClick={() => !hidden && setShown(!shown)} disabled={hidden} data-strip-capital data-shown={open ? "yes" : "no"}
        aria-label={hidden ? "Capital hidden (Hide mode)" : open ? `Capital ${fmt(capital, cur)}. Tap to hide.` : "Show capital"}>
        {L("Capital")}<b className="tnum">{open ? fmt(capital, cur) : `${cur}•••••`}</b>
      </button>
      {room != null && <span data-strip-room data-binds={room.binds} data-stale={stale ? "yes" : "no"} title={roomTip}>{L(room.binds === "week" ? "Room · week" : "Room")}<b className="tnum" style={{ color: roomCol }}>{roomText}</b></span>}
      {/* At risk: every open trade at its stop, your share; breakeven stops out (the per-trade risk is in settings and the sidebar) */}
      <span data-strip-risk title={atRisk?.noStop ? `${atRisk.noStop} open without a stop, not counted` : undefined}>{L("At risk")}<span className="strip-val"><b className="tnum" style={{ color: atRisk?.amount > 0 ? C.text : C.textD }}>{!atRisk || !atRisk.n ? "—" : show(atRisk.amount)}</b>{atRisk?.noStop > 0 && <span className="strip-nostop"> +{atRisk.noStop}<span className="lbl-full"> no stop</span></span>}</span></span>
      <button type="button" className="strip-day" onClick={onOpenDay} data-strip-day
        aria-label={`Today ${today.count ? show(today.net, { signed: true }) : "no closed trades"}. Open today.`}>
        {L("Today")}<b className="tnum" style={{ color: today.count ? tone(today.net) : C.textD }}>{today.count ? show(today.net, { signed: true }) : "—"}</b>
      </button>
    </div>
  );
}
