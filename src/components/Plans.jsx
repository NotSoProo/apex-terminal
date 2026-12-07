import { useState } from "react";
import { accountName } from "../lib/accounts.js";
import { amt, px } from "../lib/money.js";
import { CANCEL_REASONS, PLAN_FIELDS, fmtStamp, planVsActual } from "../lib/plans.js";
import { curOf, fmtR, isUsd, netOf, platformOf, rOf } from "../lib/trades.js";
import { Badge, Btn, Card, Chip, Group, IconBtn, Input, Modal, Select, Stat } from "../ui/kit.jsx";
import { C, tone } from "../ui/theme.js";
import { labelOf } from "../lib/instruments.js";

const FIELD_NAMES = { entry: "Entry", stopLoss: "Stop", target: "Target", qty: "Qty", confidence: "Confidence" };
const CONF_COLORS = ["", C.red, C.amber, C.textM, C.green, C.green];
export const ConfidenceBadge = ({ n }) => +n >= 1 ? <Badge color={CONF_COLORS[+n] || C.textM} title={`Confidence ${n} of 5`}>Conf {n}/5</Badge> : null;
// An option planned for a futures setup keeps the futures levels it came from
const UnderLine = ({ p }) => p.under ? <div className="row-meta tnum">Future {p.under.dir === "Short" ? "short" : "long"}: entry {px(p.under.entry)} · SL {px(p.under.sl)} · T {px(p.under.target)}{p.under.speedDays ? ` in ${p.under.speedDays < 1 ? Math.round(p.under.speedDays * 24) + "h" : p.under.speedDays + "d"}` : ""}</div> : null;
const unitsOf = (p) => (+p.qty || 0) * (+p.multiplier || 1);
const riskAt = (p) => +p.entry && +p.stopLoss ? Math.abs(+p.entry - +p.stopLoss) * unitsOf(p) : null;
const rrOf = (p) => +p.entry && +p.stopLoss && +p.target ? Math.abs(+p.target - +p.entry) / Math.abs(+p.entry - +p.stopLoss) : null;

/** One-line summary of what changed between two history entries */
const diffLine = (prev, h, usd) => PLAN_FIELDS.filter(k => String(prev?.[k] ?? "") !== String(h[k] ?? ""))
  .map(k => `${FIELD_NAMES[k]} ${prev?.[k] !== "" && prev?.[k] != null ? (k === "qty" || k === "confidence" ? prev[k] : px(prev[k], usd)) + " → " : ""}${h[k] === "" || h[k] == null ? "cleared" : k === "qty" || k === "confidence" ? h[k] : px(h[k], usd)}`).join(" · ");
export function PlanHistory({ plan, entryMs }) {
  const hist = plan.history || [];
  if (hist.length < 2) return <p className="nsf-hint">Locked {fmtStamp(plan.plannedAt)}. Not changed since.</p>;
  return (
    <ol className="plan-history">
      {hist.map((h, i) => (
        <li key={i} className={entryMs != null && h.at > entryMs ? "after" : undefined}>
          <span className="tnum faint">{fmtStamp(h.at)}</span>
          <span>{i === 0 ? "Locked" : diffLine(hist[i - 1], h, isUsd(plan))}{entryMs != null && h.at > entryMs ? " · after the entry" : ""}</span>
        </li>
      ))}
    </ol>
  );
}

// Edit a plan's numbers. Nothing is frozen: every save is added to the plan's history with its time.
export function PlanEditor({ plan, account, onSave, onClose }) {
  const [f, setF] = useState(() => Object.fromEntries(PLAN_FIELDS.map(k => [k, String(plan[k] ?? "")])));
  const usd = isUsd(plan);
  const long = plan.direction !== "Short";
  const stopWrong = +f.stopLoss > 0 && +f.entry > 0 && (long ? +f.stopLoss >= +f.entry : +f.stopLoss <= +f.entry);
  const up = (k) => (e) => setF(prev => ({ ...prev, [k]: e.target.value }));
  const r = riskAt({ ...plan, ...f });
  const [init] = useState(f);
  const valid = +f.entry > 0 && !stopWrong;
  const unsaved = { dirty: () => JSON.stringify(f) !== JSON.stringify(init), canSave: () => valid, save: () => { if (!valid) return false; onSave(f); return true; } };
  return (
    <Modal title={`Plan · ${labelOf(plan)} ${plan.direction.toLowerCase()}`} eyebrow={account?.name || plan.platform} onClose={onClose} unsaved={unsaved} footer={<>
      <Btn variant="ghost" size="lg" onClick={onClose} style={{ flex: 1 }}>Cancel</Btn>
      <Btn variant="primary" size="lg" type="submit" form="plan-edit" disabled={!(+f.entry > 0) || stopWrong} style={{ flex: 2 }}>Save plan</Btn>
    </>}>
      <form id="plan-edit" className="stack" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); if (+f.entry > 0 && !stopWrong) onSave(f); }}>
        <div className="g2-fixed" style={{ gap: 12 }}>
          <Input label="Entry" type="number" value={f.entry} onChange={up("entry")} />
          <Input label="Stop loss" type="number" value={f.stopLoss} onChange={up("stopLoss")} aria-invalid={stopWrong} hint={stopWrong ? `Should be ${long ? "below" : "above"} entry` : null} />
          <Input label="Target" type="number" value={f.target} onChange={up("target")} />
          <Input label="Quantity (lots)" type="number" value={f.qty} onChange={up("qty")} hint={r != null ? `Risk at stop ${usd ? "$" : "₹"}${Math.round(r).toLocaleString(usd ? "en-US" : "en-IN")}` : null} />
        </div>
        <Group label="Confidence">
          <div className="row" style={{ gap: 6 }}>
            {[1, 2, 3, 4, 5].map(n => <Chip key={n} className="square" on={+f.confidence === n} color={CONF_COLORS[n]} onClick={() => setF(prev => ({ ...prev, confidence: +prev.confidence === n ? "" : String(n) }))}><span className="tnum">{n}</span></Chip>)}
          </div>
        </Group>
        <p className="nsf-hint">Changes are saved with their time, never overwritten, so the journal can show what the plan said before you got in.</p>
        <h3 className="sub-head" style={{ marginTop: 0 }}>History</h3>
        <PlanHistory plan={plan} />
      </form>
    </Modal>
  );
}

// Open plans on the dashboard: waiting for an entry until you enter them or say they weren't taken
// hidden: amounts hidden (Hide mode), so a plan's risk shows as •••
export function PlansCard({ plans, notTaken, settings, hidden = false, onEdit, onEnter, onCancel, onReopen, onRemove }) {
  const [cancelling, setCancelling] = useState(null);
  const [showOld, setShowOld] = useState(false);
  if (!plans.length && !notTaken.length) return null;
  return (
    <Card title={`Plans · ${plans.length} open`} sub={plans.length ? "Kite trades link to their plan by themselves when the fill syncs." : "No open plans. Lock one from the calculator before your next entry."}>
      <div>
        {plans.map(p => {
          const usd = isUsd(p), r = riskAt(p), rr = rrOf(p), kite = platformOf(p) === "Kite";
          return (
            <div key={p.id} className="list-row" style={{ flexWrap: "wrap" }} data-plan={p.id}>
              <div style={{ minWidth: 0, flex: "1 1 220px" }}>
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  <span className="row-title">{labelOf(p)}</span>
                  <Badge color={p.direction === "Long" ? C.green : C.red}>{p.direction}</Badge>
                  <ConfidenceBadge n={p.confidence} />
                </div>
                <div className="row-meta tnum">{accountName(settings, p.platform)} · {p.qty || "—"} @ {px(p.entry, usd)}{+p.stopLoss ? ` · SL ${px(p.stopLoss, usd)}` : ""}{+p.target ? ` · T ${px(p.target, usd)}` : ""}{rr ? ` · 1:${+rr.toFixed(1)}` : ""}</div>
                <UnderLine p={p} />
                <div className="row-meta">Locked {fmtStamp(p.plannedAt)}{(p.history || []).length > 1 ? ` · changed ${(p.history.length - 1)}×` : ""}{r != null ? ` · risk ${hidden ? "•••" : `${usd ? "$" : "₹"}${Math.round(r).toLocaleString(usd ? "en-US" : "en-IN")}`}` : ""}</div>
              </div>
              <div className="row" style={{ gap: 6, marginLeft: "auto" }}>
                <IconBtn icon="edit" className="sm" label={`Edit plan ${labelOf(p)}`} onClick={() => onEdit(p.id)} />
                {!kite && <Btn size="sm" variant="accent" onClick={() => onEnter(p)}>Entered</Btn>}
                {cancelling !== p.id && <Btn size="sm" variant="quiet" onClick={() => setCancelling(p.id)}>Not taken</Btn>}
              </div>
              {cancelling === p.id && (
                <div className="stack" style={{ flexBasis: "100%", gap: 8, marginTop: 6 }}>
                  <div className="nsf-hint">Why didn't you take it? It stays in your history either way.</div>
                  <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    {CANCEL_REASONS.map(rsn => <Btn key={rsn} size="sm" variant={rsn === "Hesitated" ? "danger" : "ghost"} onClick={() => { onCancel(p.id, rsn); setCancelling(null); }}>{rsn}</Btn>)}
                    <Btn size="sm" variant="quiet" onClick={() => setCancelling(null)}>Keep it open</Btn>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {notTaken.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <Btn size="sm" variant="quiet" icon={showOld ? "chevD" : "chevR"} onClick={() => setShowOld(!showOld)} aria-expanded={showOld}>Not taken · {notTaken.length}</Btn>
          {showOld && notTaken.slice(0, 20).map(p => (
            <div key={p.id} className="list-row">
              <div style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 6 }}><span className="row-title" style={{ color: C.textM }}>{labelOf(p)}</span><Badge color={p.cancelReason === "Hesitated" ? C.red : C.textD}>{p.cancelReason || "Not taken"}</Badge></div>
                <div className="row-meta">Locked {fmtStamp(p.plannedAt)}{p.cancelledAt ? ` · dropped ${fmtStamp(p.cancelledAt)}` : ""}</div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <Btn size="sm" variant="ghost" onClick={() => onReopen(p.id)}>Reopen</Btn>
                <IconBtn icon="trash" className="sm" label={`Delete plan ${labelOf(p)}`} onClick={() => onRemove(p.id)} />
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

const EXIT_TEXT = { target: ["Exited at the target", C.green], beyond: ["Ran past the target", C.green], stop: ["Stopped at the planned stop", C.textM], "past stop": ["Lost beyond the planned stop", C.red], early: ["Closed before target or stop", C.amber] };
// On a trade: the plan it was linked to, and how the trade compared. Or a way to link one.
export function TradePlan({ t, plan, candidates, disp, onLink, onUnlink, onEditPlan }) {
  const usd = isUsd(t), cur = curOf(t);
  if (!plan) {
    if (!candidates.length) return null;
    return (
      <>
        <h3 className="sub-head">Plan</h3>
        <Select label="Link this trade to an open plan" value="" onChange={e => e.target.value && onLink(e.target.value, t.id)}
          options={[{ value: "", label: "Pick a plan" }, ...candidates.map(p => ({ value: p.id, label: `${labelOf(p)} ${p.direction} · entry ${px(p.entry, usd)} · ${fmtStamp(p.plannedAt)}` }))]} />
      </>
    );
  }
  const v = planVsActual(plan, t);
  const m = (n, o) => amt(n, disp, { cur, ...o });
  const entryMs = Date.parse(`${t.date}T${t.entryTime && t.entryTime !== "00:00" ? t.entryTime.slice(0, 5) : "00:00"}:00+05:30`);
  const r = rOf(t); // the trade's own R: 1% of the capital behind it (prop: the risk planned at entry, #84 3e)
  return (
    <>
      <h3 className="sub-head">Plan vs what happened</h3>
      <div className="row" style={{ gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
        {v.before === true && <Badge color={C.green}>Planned before entry</Badge>}
        {v.before === false && <Badge color={C.amber}>Plan written after entry</Badge>}
        {v.before === null && <Badge color={C.textM}>Planned the same day</Badge>}
        <ConfidenceBadge n={v.plan.confidence} />
        {v.slMove && <Badge color={v.slMove === "wider" ? C.red : C.green}>Stop moved {v.slMove}</Badge>}
        {v.exit && <Badge color={EXIT_TEXT[v.exit][1]}>{EXIT_TEXT[v.exit][0]}</Badge>}
        <span className="row-meta">Locked {fmtStamp(plan.plannedAt)}</span>
      </div>
      {plan.under && <div style={{ margin: "-4px 0 10px" }}><UnderLine p={plan} /></div>}
      <div className="g4" style={{ gap: 8 }}>
        <div className="inset"><Stat size="sm" label="Entry" value={`${px(v.plan.entry, usd)} → ${px(t.entry, usd)}`}
          sub={v.slip == null ? null : Math.abs(v.slipMoney) < 0.5 ? "as planned" : `${v.slip > 0 ? "worse" : "better"} by ${m(Math.abs(v.slipMoney))}`} color={v.slip > 0 ? C.amber : undefined} /></div>
        <div className="inset"><Stat size="sm" label="Stop" value={`${+v.plan.stopLoss ? px(v.plan.stopLoss, usd) : "—"} → ${+t.stopLoss ? px(t.stopLoss, usd) : "—"}`}
          sub={v.slMove ? `moved ${v.slMove}` : "kept"} color={v.slMove === "wider" ? C.red : undefined} /></div>
        <div className="inset"><Stat size="sm" label="Target → exit" value={`${+v.plan.target ? px(v.plan.target, usd) : "—"} → ${t.exitPrice ? px(t.exitPrice, usd) : "open"}`}
          sub={v.leftBeforeTarget > 0 ? `${m(v.leftBeforeTarget)} left before target` : v.pastStopCost > 0 ? `${m(v.pastStopCost)} beyond the stop` : r != null ? fmtR(r) : null} /></div>
        <div className="inset"><Stat size="sm" label="Risk planned → taken" value={v.riskPlanned != null ? `${m(v.riskPlanned)} → ${v.riskTaken != null ? m(v.riskTaken) : "—"}` : "—"}
          sub={v.size == null ? null : Math.abs(v.size - 1) < 0.01 ? "size as planned" : `size ${v.size > 1 ? "bigger" : "smaller"} by ${Math.round(Math.abs(v.size - 1) * 100)}%`} color={v.size > 1.01 ? C.red : undefined} /></div>
      </div>
      <div style={{ marginTop: 10 }}><PlanHistory plan={plan} entryMs={entryMs} /></div>
      <div className="row" style={{ gap: 8, marginTop: 8 }}>
        <Btn size="sm" variant="quiet" icon="edit" onClick={() => onEditPlan(plan.id)}>Plan history</Btn>
        <Btn size="sm" variant="quiet" icon="x" onClick={() => onUnlink(t.id)}>Unlink plan</Btn>
      </div>
    </>
  );
}

// Discipline tab: did planning pay, and did you stick to your plans?
export function PlanningCard({ closed, plansById, notTaken, disp, cur }) {
  const linked = closed.map(t => [t, plansById.get(t.planId)]).filter(([, p]) => p).map(([t, p]) => [t, p, planVsActual(p, t)]);
  const before = linked.filter(([, , v]) => v.before === true);
  const unplanned = closed.filter(t => !plansById.get(t.planId));
  const grp = (list) => {
    const n = list.length, net = list.reduce((s, t) => s + netOf(t), 0);
    const rs = list.map(rOf).filter(r => r != null);
    return { n, net, win: n ? list.filter(t => netOf(t) > 0).length / n * 100 : null, avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null };
  };
  const planned = grp(linked.map(([t]) => t)), free = grp(unplanned);
  const conf = [1, 2, 3, 4, 5].map(c => ({ c, ...grp(linked.filter(([, , v]) => +v.plan.confidence === c).map(([t]) => t)) })).filter(x => x.n);
  let widened = 0, kept = 0, beyond = 0, left = 0;
  for (const [, , v] of linked) {
    if (+v.plan.stopLoss) { if (v.slMove === "wider") widened++; else kept++; }
    beyond += v.pastStopCost; left += v.leftBeforeTarget;
  }
  const m = (n, o) => amt(n, disp, { cur, ...o });
  const hes = notTaken.filter(p => p.cancelReason === "Hesitated").length;
  const row = (label, g) => (
    <div className="list-row">
      <div><div style={{ fontSize: 14, fontWeight: 600 }}>{label}</div><div className="row-meta">{g.n} trade{g.n !== 1 ? "s" : ""}{g.win != null ? ` · ${Math.round(g.win)}% win` : ""}{g.avgR != null ? ` · avg ${g.avgR >= 0 ? "+" : "−"}${Math.abs(g.avgR).toFixed(2)}R` : ""}</div></div>
      <span className="tnum" style={{ fontWeight: 650, color: tone(g.net) }}>{g.n ? m(g.net, { signed: true }) : "—"}</span>
    </div>
  );
  return (
    <Card title="Planning" sub={closed.length ? `${before.length} of ${closed.length} trades planned before the entry` : "No closed trades in this period"}>
      {!linked.length ? (
        <p className="nsf-hint">Lock a plan in the calculator before your next entry. Once a few planned trades close, this shows whether planning, and your confidence, pay.</p>
      ) : (
        <>
          {row("Planned", planned)}
          {row("Not planned", free)}
          {conf.length > 0 && (
            <>
              <div className="nsf-stat-label" style={{ margin: "14px 0 4px" }}>By confidence</div>
              {conf.map(x => row(`Confidence ${x.c}/5`, x))}
            </>
          )}
          <div className="g2-fixed" style={{ gap: 8, marginTop: 14 }}>
            <div className="inset"><Stat size="sm" label="Stops kept" value={kept + widened ? `${kept} of ${kept + widened}` : "—"} color={widened ? C.amber : C.green} sub={widened ? `${widened} moved wider` : "none moved wider"} /></div>
            <div className="inset"><Stat size="sm" label="Cost of deviations" value={beyond + left > 0 ? m(-(beyond + left)) : "—"} color={beyond + left > 0 ? C.red : C.textD}
              sub={beyond + left > 0 ? `${beyond > 0 ? `${m(beyond)} beyond stops` : ""}${beyond > 0 && left > 0 ? " · " : ""}${left > 0 ? `${m(left)} before targets` : ""}` : "none"} /></div>
          </div>
        </>
      )}
      {notTaken.length > 0 && <p className="nsf-hint" style={{ marginTop: 10 }}>{notTaken.length} plan{notTaken.length !== 1 ? "s" : ""} not taken in this period{hes ? `, ${hes} because you hesitated` : ""}.</p>}
    </Card>
  );
}
