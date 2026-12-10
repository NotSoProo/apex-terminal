import { useState } from "react";
import { STUDENT } from "../lib/edition.js";
import { payoutRate, propMoney } from "../lib/capital.js";
import { fmtDay, today } from "../lib/dates.js";
import { amt, fmt } from "../lib/money.js";
import { nextPhase, phaseName, PHASE_LABEL, programOf, runsOf, srvOffset } from "../lib/prop.js";
import { Alert, Badge, Btn, Card, Input, Meter } from "../ui/kit.jsx";
import { platformOf } from "../lib/trades.js";
import { C, cx, tone } from "../ui/theme.js";

// Progress to the target as what you've made of it: "13.4% made of 8%" reads as a gain of 13.4%, not 168% (DB11)
const madeOf = (st) => { const m = st.progress * st.rules.target; return `${Math.abs(m) < 0.05 ? "0.0" : Math.abs(m).toFixed(1)}% ${m < -0.05 ? "down" : "made"}`; };


// Where a prop account stands against its firm's rules (lib/prop.js accountState). Closed trades only.

const day = (d) => d ? fmtDay(d, { day: "numeric", month: "short" }) : "";
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : w.endsWith("s") ? "es" : "s"}`;
// When the firm's day starts, in India: 00:00 server time
const resetIst = (tz) => { const h = (24 + 5.5 - srvOffset(tz, Date.now())) % 24; return `${Math.floor(h) % 12 || 12}:${h % 1 ? "30" : "00"} ${h < 12 ? "AM" : "PM"}`; };
const statusOf = (acct, st) => {
  if (!acct.size) return { label: "Not set up", color: C.textD };
  if (acct.status === "failed") return { label: "Failed", color: C.red };
  if (acct.status === "passed") return { label: "Passed", color: C.green };
  if (st?.breached) return { label: "Limit broken", color: C.red };
  if (st?.ready) return { label: "Ready to pass", color: C.green };
  if (acct.phase === "funded") return { label: "Funded", color: C.green };
  return { label: PHASE_LABEL[acct.phase] || "Challenge", color: C.amber };
};
const nextName = (acct) => {
  const ph = nextPhase(acct);
  if (!ph) return null;
  const k = acct.size >= 1000 ? `${Math.round(acct.size / 1000)}K` : "";
  return { phase: ph, name: `${acct.firm || acct.name.split(" ")[0]} ${k} ${PHASE_LABEL[ph] === "Funded" ? "Funded" : PHASE_LABEL[ph].replace("Phase ", "P")}`.replace(/\s+/g, " ").trim() };
};

// A bar from 0 to the firm's limit: how much of it today's losses used, and where your own stop sits
function LimitBar({ used, limit, mine, label }) {
  const pct = limit > 0 ? Math.max(0, Math.min(1, used / limit)) : 0;
  const col = pct >= 1 ? C.red : mine && used >= mine ? C.amber : pct >= 0.7 ? C.amber : C.green;
  return (
    <div className="meter-2" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct * 100)}>
      <span style={{ width: `${pct * 100}%`, background: col }} />
      {mine > 0 && mine < limit && <i style={{ left: `calc(${mine / limit * 100}% - 1px)` }} title="Your own daily stop" />}
    </div>
  );
}

// Today against the firm's daily limit, in one bar: lost on closed trades (solid), lost on what's open now (shaded),
// and where every open stop would take it (outline). Red when that crosses the limit or one more loss at your size would.
function TodayBar({ st, stops, red }) {
  // the bar's 100%: what the day's line leaves below the day's starting balance (a typed level can sit closer, #84 3e)
  const lim = st.dayLine != null && st.dayStart != null && st.dayStart - st.dayLine > 0 ? st.dayStart - st.dayLine : st.dailyAmt, pc = (x) => `${Math.max(0, Math.min(1, x / lim)) * 100}%`;
  const closed = Math.max(0, -st.todayPnl), now = Math.max(0, lim - st.roomNow), open = Math.max(0, now - closed);
  const toStops = stops ? Math.max(now, stops.used) : now;
  const col = red ? C.red : now / lim >= 0.7 ? C.amber : C.green;
  return (
    <div className="today-bar" role="progressbar" aria-label="Firm's daily limit used today" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(1, now / lim) * 100)} style={{ "--c": col }} data-red={red || undefined}>
      {toStops > now && <span className="tb-stops" style={{ width: pc(toStops) }} data-stops />}
      <span className="tb-closed" style={{ width: pc(closed) }} />
      {open > 0 && <span className="tb-open" style={{ left: pc(closed), width: pc(open) }} data-open />}
      {st.myAmt > 0 && st.myAmt < lim && <i style={{ left: `calc(${st.myAmt / lim * 100}% - 1px)` }} title="Your own daily stop" />}
    </div>
  );
}
const istTime = (ms) => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

// The room's number is a button: tap it to give what's open now (MT5's Profit at the bottom of the Trade tab)
function RoomNow({ acct, st, m, onSet }) {
  const [edit, setEdit] = useState(null);
  const f = st.floating;
  const save = () => { const v = String(edit).trim(); onSet?.(acct.id, v === "" ? null : Math.round(+v * 100) / 100); setEdit(null); };
  if (edit != null) return (
    <form className="room-edit" onSubmit={e => { e.preventDefault(); if (String(edit).trim() === "" || Number.isFinite(+edit)) save(); }}>
      <input className="nsf-input tnum" type="number" inputMode="decimal" step="any" autoFocus aria-label="Open P&L now ($)" placeholder="Open P&L, e.g. -420" value={edit} onChange={e => setEdit(e.target.value)} onKeyDown={e => { if (e.key === "Escape") setEdit(null); }} />
      <Btn size="sm" variant="accent" type="submit">Save</Btn>
      {f && <Btn size="sm" variant="quiet" type="button" onClick={() => { onSet?.(acct.id, null); setEdit(null); }}>Clear</Btn>}
    </form>
  );
  return (
    <span className="v room-v">
      <button type="button" className="room-btn tnum" onClick={() => onSet && setEdit(f ? String(f.v) : "")} disabled={!onSet} aria-label={`Room today ${st.roomNow == null ? "not known yet" : m(Math.max(0, st.roomNow))}: tap to add what's open now`} data-room>
        {st.roomNow == null ? "—" : m(Math.max(0, st.roomNow))} <span className="faint" style={{ fontSize: 12, fontWeight: 500 }}>room</span>
      </button>
      {!f && st.floatingStale && <span className="room-note" data-floating-stale>a trade closed since your open figure: tap to update</span>}
      {f && <span className="room-note" data-floating>{f.v < 0 ? <>incl. <span className="tnum">{m(f.v, { signed: true })}</span> open</> : <>open <span className="tnum">{m(f.v, { signed: true })}</span>, counts once closed</>} · {istTime(f.at)}</span>}
    </span>
  );
}

// The day's loss level (#84 3e): a position open over the reset moves FundingPips' and BrightFunded's line (the higher
// of balance and equity then) by an amount MT5's report doesn't keep, so on such a day you type the level the firm's
// dashboard shows. Until then the day's room is —. A typed level counts for the firm's day it was typed on.
function DayLevel({ acct, st, m, onSet }) {
  const [edit, setEdit] = useState(null);
  const e = st.dayLevel;
  const save = () => { const v = String(edit).trim(); onSet?.(acct.id, v === "" ? null : Math.round(+v * 100) / 100); setEdit(null); };
  if (edit != null) return (
    <form className="room-edit" onSubmit={ev => { ev.preventDefault(); if (String(edit).trim() === "" || +edit > 0) save(); }} data-day-level-edit>
      <input className="nsf-input tnum" type="number" inputMode="decimal" step="any" autoFocus aria-label={`Today's daily loss level from ${acct.firm || "the firm"}'s dashboard ($)`} placeholder="Daily loss level" value={edit} onChange={ev => setEdit(ev.target.value)} onKeyDown={ev => { if (ev.key === "Escape") setEdit(null); }} />
      <Btn size="sm" variant="accent" type="submit">Save</Btn>
      {e && <Btn size="sm" variant="quiet" type="button" onClick={() => { onSet?.(acct.id, null); setEdit(null); }}>Clear</Btn>}
    </form>
  );
  return (
    <span className="s" data-day-level style={{ color: e ? C.textM : C.amber }}>
      {e ? <>Today's line <span className="tnum">{m(e.v)}</span>, from {acct.firm || "the firm"}'s dashboard · </> : <>A position was open over the reset, so today's line isn't known: add the daily loss level {acct.firm || "the firm"}'s dashboard shows · </>}
      <button type="button" className="link-btn" onClick={() => onSet && setEdit(e ? String(e.v) : "")} disabled={!onSet}>{e ? "change" : "Add the level"}</button>
    </span>
  );
}

// "Payout received" (#78): the ₹ that reached your bank, the $ optional. On a cycle account the $ is what the firm paid
// you (the settlement already moved the balance); elsewhere it's what left the account.
function PayoutForm({ acct, cycle, settles = null, onSave, onCancel }) {
  const [f, setF] = useState({ date: today(), amount: "", usd: "" });
  const [err, setErr] = useState("");
  const save = (e) => {
    e.preventDefault();
    if (!(+f.amount > 0)) { setErr("Enter the rupees that reached your bank."); return; }
    onSave(acct, { ...f, ...(settles ? { settles } : {}) });
  };
  return (
    <form className="inset stack" style={{ gap: 10, marginTop: 12 }} onSubmit={save} aria-label={`Payout received on ${acct.name}`} noValidate data-payout-form>
      <div className="g2" style={{ gap: 10 }}>
        <Input label="Received (₹)" type="number" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} placeholder="0" autoFocus aria-invalid={!!err || undefined} />
        <Input label="Date" type="date" value={f.date} max={today()} onChange={e => setF({ ...f, date: e.target.value })} />
        <Input label={<>{cycle ? "Your share ($, after the split)" : "Taken out of the account ($)"} <span className="opt">· optional</span></>} type="number" value={f.usd} onChange={e => setF({ ...f, usd: e.target.value })} placeholder="e.g. 2400"
          hint={cycle ? "The cycle's settlement already reset the account: this never moves it." : "The gross profit withdrawn, before the split."} />
      {settles && <p className="nsf-hint" style={{ margin: 0 }}>For the cycle settled on {day(settles)}.</p>}
      </div>
      {err && <Alert color={C.red} role="alert">{err}</Alert>}
      <div className="row" style={{ gap: 8 }}>
        <Btn size="sm" type="submit" variant="accent" data-payout-save>Save</Btn>
        <Btn size="sm" type="button" variant="quiet" onClick={onCancel}>Cancel</Btn>
      </div>
    </form>
  );
}

export function Cockpit({ acct, st, disp, actions, stops = null, startPaying = false }) {
  // false, true, or the settlement's day it's for (from the prompt, or Prop's "Enter ₹", #84 4c)
  const [paying, setPaying] = useState(startPaying);
  const program = programOf(acct);
  const r = st?.rules;
  const d = { ...disp, cur: "$", cap: acct.size };
  const m = (n, o) => amt(n, d, { cur: "$", ...o });
  const status = statusOf(acct, st);
  const next = nextName(acct);
  // Hide mode hides the size too (it says what the account is worth)
  const head = `${acct.firm ? acct.firm + " " : ""}${program.name} · ${phaseName(acct)}${acct.size && disp?.mode !== "hidden" ? ` · ${fmt(acct.size, "$")}` : ""}${acct.login ? ` · #${acct.login}` : ""}`;
  if (!st) {
    return (
      <Card title={acct.name} sub={head} aside={<Badge color={status.color}>{status.label}</Badge>}>
        <p className="nsf-hint">Set the account size to see its rules: <button type="button" className="link-btn" onClick={() => actions.open(acct.id)}>Edit account</button>. Importing its MT5 report sets it for you.</p>
      </Card>
    );
  }
  const todayRed = st.dailyAmt != null && ((st.roomNow != null && st.roomNow < st.riskAmt) || (stops && stops.share >= 1));
  const tone2 = st.breached ? C.red : st.ready ? C.green : st.myRoomNow != null && st.myRoomNow <= 0 ? C.amber : undefined;
  return (
    <div id={`cockpit-${acct.id}`}>
    <Card title={acct.name} sub={head} toneColor={tone2} aside={<Badge color={status.color}>{status.label}</Badge>} className="cockpit">
      <div className="stack" style={{ gap: 10, marginBottom: 6 }}>
        {st.maxBreach && <Alert color={C.red} role="alert"><b>Closed trades alone took this account below its max-loss line</b> ({m(st.maxFloor)}) on {day(st.maxBreach.day)}. If {acct.firm || "the firm"} hasn't failed it, check the rules below match your account.</Alert>}
        {!st.maxBreach && st.dailyBreach && <Alert color={C.red} role="alert"><b>Closed trades broke the daily limit on {day(st.dailyBreach.day)}</b> (down {m(-st.dailyBreach.low)} at its lowest, against {m(st.dailyBreach.amt)}). If the account is still live, check the rules below match it.</Alert>}
        {!st.breached && st.myRoomNow != null && st.myRoomNow <= 0 && <Alert color={C.amber}><b>Your daily stop is hit</b> ({m(st.todayPnl + Math.min(0, st.floating?.v || 0), { signed: true })} today{st.floating?.v < 0 ? ", with what's open" : ""}). Done for today{st.roomNow != null ? <>; the firm's limit is {m(Math.max(0, st.roomNow))} away</> : ""}.</Alert>}
        {st.awaiting && !paying && (
          <Alert color={C.green} icon="check"><b>Cycle settled on {day(st.awaiting.day)}</b>: {m(st.awaiting.usd)} profit (your {st.split}% ≈ {m(st.awaiting.usd * st.split / 100)}), and the account is back at {m(st.size)}. Add the ₹ when it reaches your bank.{" "}
            {actions.payout && <button type="button" className="link-btn" onClick={() => setPaying(st.awaiting.day)} data-awaiting>Payout received</button>}</Alert>
        )}
        {st.ready && <Alert color={C.green} icon="check"><b>Target reached{r.minDays ? ` and ${r.minDays} trading days done` : ""}.</b> {next ? `Mark it passed to start ${PHASE_LABEL[next.phase]}.` : "Mark it passed."}</Alert>}
      </div>

      {st.tgtAmt != null && (
        <div className="cockpit-row" data-row="target">
          <span className="k">Target · {r.target}%</span>
          <span className="v" data-made style={{ color: st.progress >= 1 ? C.green : C.text }}>{madeOf(st)} <span className="faint" style={{ fontSize: 12, fontWeight: 500 }}>of {r.target}% ({Math.max(0, Math.round(st.progress * 100))}%)</span></span>
          <Meter value={Math.max(0, st.progress * 100)} color={st.progress >= 1 ? C.green : "var(--accent)"} label={`Profit target ${Math.round(st.progress * 100)}% reached`} />
          <span className="s">Balance <span className="tnum">{m(st.balance)}</span> · {st.progress >= 1 ? "target reached" : <><span className="tnum">{m(st.size + st.tgtAmt - st.balance)}</span> to go</>}</span>
        </div>
      )}

      {st.dailyAmt != null && (
        <div className="cockpit-row" data-row="today" style={{ "--room": todayRed ? C.red : C.text }}>
          <span className="k">Today · resets {resetIst(st.tz)} IST</span>
          <RoomNow acct={acct} st={st} m={m} onSet={actions.floating} />
          {(st.dayLevelNeeded || st.dayLevel) && <DayLevel acct={acct} st={st} m={m} onSet={actions.dayLevel} />}
          {st.roomNow != null && <TodayBar st={st} stops={stops} red={todayRed} />}
          {todayRed && !st.breached && <span className="s today-why" role="status" data-today-why>{stops && stops.share >= 1 ? <>If every open stop hits: <b className="tnum">{m(stops.used - stops.of)}</b> past the limit</> : <>One more loss at your size breaks the limit</>}</span>}
          <span className="s">
            <b style={{ color: st.lossesToday === 0 ? C.red : C.text }}>{st.lossesToday == null ? "—" : plural(st.lossesToday, "loss")}</b> at your {st.riskPct}% before the firm's {r.daily}% limit
            {st.myAmt != null && <> · your stop ({+st.myPct.toFixed(2)}%): <b className="tnum" style={{ color: st.lossesMine === 0 ? C.amber : C.text }}>{m(Math.max(0, st.myRoomNow))} left</b></>}
            {st.todayCount ? <> · today <span className="tnum" style={{ color: tone(st.todayPnl) }}>{m(st.todayPnl, { signed: true })}</span></> : null}
          </span>
        </div>
      )}

      <div className="cockpit-row" data-row="max">
        <span className="k">Max loss · {r.max}%{r.trailing ? " trailing" : ""}</span>
        <span className="v" style={{ color: st.roomMax < st.riskAmt * 3 ? C.red : C.text }}>{m(Math.max(0, st.roomMax))} <span className="faint" style={{ fontSize: 12, fontWeight: 500 }}>room</span></span>
        <LimitBar used={Math.max(0, st.size * r.max / 100 - st.roomMax)} limit={st.size * r.max / 100} label="Max loss used" />
        <span className="s"><b style={{ color: st.lossesMax < 3 ? C.red : C.text }}>{plural(st.lossesMax, "loss")}</b> at your {st.riskPct}% before the line at <span className="tnum">{m(st.maxFloor)}</span></span>
      </div>

      {r.minDays > 0 && (
        <div className="cockpit-row" data-row="days">
          <span className="k">Trading days</span>
          <span className="v" style={{ color: st.daysLeft ? C.text : C.green }}>{st.tradingDays} of {r.minDays}{st.daysLeft ? "" : " ✓"}</span>
        </div>
      )}

      {st.funded && st.cycle && (
        <div className="cockpit-row" data-row="payout" data-cycle-end={st.cycle.end}>
          <span className="k">Profit this cycle</span>
          <span className="v" style={{ color: st.unpaid > 0 ? C.green : C.textD }}>{m(st.unpaid)}</span>
          <span className="s">
            Your {st.split}% ≈ {m(st.share)} · cycle ends {day(st.cycle.end)}{st.cycle.extended ? ` (extended: not in profit when it was due)` : ""}, then {st.unpaid > 0 ? `${acct.firm || "the firm"} pays the profit and resets the account to ${m(st.size)}` : `if it's still not in profit, it runs on another ${st.cycle.len} ${st.cycle.biz ? "business " : ""}days`}
            {st.lastPayout && !st.awaiting ? ` · last settled ${day(st.lastPayout)}` : ""}
            {st.consistency?.score != null ? ` · best day is ${Math.round(st.consistency.score)}% of this cycle's profit (${st.consistency.score <= st.consistency.limit ? "within" : "over"} the ${st.consistency.limit}% rule)` : ""}
          </span>
        </div>
      )}
      {st.funded && !st.cycle && (
        <div className="cockpit-row" data-row="payout">
          <span className="k">Profit waiting for a payout</span>
          <span className="v" style={{ color: st.unpaid > 0 ? C.green : C.textD }}>{m(st.unpaid)}</span>
          <span className="s">
            {st.cushion > 0 ? <>{m(Math.min(st.unpaid, st.cushion))} of it stays as the firm's {r.cushion}% safety cushion · </> : null}
            Your {st.split}% ≈ {m(st.share)}
            {st.onDemand ? ` · on demand${st.onDemandAmt ? `, once ${m(st.onDemandAmt)} is up` : ""}`
              : st.nextPayout ? ` · next payout from ${day(st.nextPayout)}`
              : r.payoutDays && !st.firstTrade ? ` · the first payout opens ${r.payoutFirst || r.payoutDays} ${r.payoutBiz ? "business " : ""}days after your first trade` : ""}
            {st.consistency?.score != null ? ` · best day is ${Math.round(st.consistency.score)}% of this cycle's profit (${st.consistency.score <= st.consistency.limit ? "within" : "over"} the ${st.consistency.limit}% rule)` : ""}
            {st.profitDays ? <> · <span data-profit-days style={{ color: st.profitDays.got >= st.profitDays.need ? C.green : C.text }}>{st.profitDays.got} of {st.profitDays.need} profitable days</span> (each {st.profitDays.minPct}% of the {st.profitDays.of === "size" ? "size" : "day's balance"}, by {day(st.profitDays.until)})</> : null}
            {st.lossWin && !st.lossWin.ok ? <> · <span style={{ color: C.red }}>your biggest loss ({m(st.lossWin.loss)}) is bigger than your biggest win ({m(st.lossWin.win)})</span>: a payout needs it the other way</> : null}
          </span>
        </div>
      )}
      {st.lineAfterPayout && (
        <p className="nsf-hint" data-line-after-payout style={{ margin: "0 0 10px" }}>After a payout the max-loss line stays at {m(st.maxFloor)}: {acct.firm || "the firm"} doesn't reset it, so the room is {m(Math.max(0, st.roomMax))}.</p>
      )}

      {(st.closest || st.worstDay) && (
        <p className="nsf-hint" style={{ paddingTop: 10, borderTop: `1px solid ${C.border}` }}>
          {st.closest && st.closest.room >= 0 && <>Closest call: <b className="tnum" style={{ color: st.closest.room < st.riskAmt * 2 ? C.red : C.text }}>{m(st.closest.room)}</b> above the max-loss line on {day(st.closest.day)}. </>}
          {st.worstDay && <>Worst day: down to <span className="tnum" style={{ color: C.red }}>{m(st.worstDay.pnl, { signed: true })}</span> on {day(st.worstDay.day)} ({Math.round(st.worstDay.used * 100)}% of that day's limit).</>}
        </p>
      )}
      {(st.weekendHolds.length > 0 || st.quick > 0 || st.busiest >= 150) && (
        <div className="stack" style={{ gap: 6, marginTop: 10 }}>
          {st.weekendHolds.length > 0 && <Alert color={C.amber}>{plural(st.weekendHolds.length, "trade")} held over a weekend. {program.firm === "FundingPips" ? "FundingPips doesn't allow that on funded accounts." : "This program doesn't allow it."}</Alert>}
          {st.quick > 0 && <Alert color={C.amber}>{plural(st.quick, "position")} closed within 30 seconds. FundedNext treats those as Quick Strike trades.</Alert>}
          {st.busiest >= 150 && <Alert color={C.amber}>{st.busiest} positions in one day. FundedNext flags 200 or more as hyperactivity.</Alert>}
        </div>
      )}

      <div className="row" style={{ gap: 8, flexWrap: "wrap", marginTop: 14 }}>
        {acct.status === "active" && acct.phase !== "funded" && <Btn size="sm" variant={st.ready ? "accent" : "ghost"} icon="check" onClick={() => actions.pass(acct, next)}>{next ? `Passed → ${PHASE_LABEL[next.phase]}` : "Mark passed"}</Btn>}
        {st.funded && actions.payout && <Btn size="sm" variant="ghost" icon="plus" onClick={() => setPaying(v => !v)} aria-expanded={paying} data-payout-received>Payout received</Btn>}
        <Btn size="sm" variant="ghost" icon="sliders" onClick={() => actions.open(acct.id)}>Rules &amp; limits</Btn>
        {acct.status === "active" && <Btn size="sm" variant="quiet" onClick={() => actions.fail(acct)}>Failed</Btn>}
      </div>
      {paying && actions.payout && <PayoutForm acct={acct} cycle={!!st.cycle} settles={typeof paying === "string" ? paying : null} onSave={(a, f) => { actions.payout(a, f); setPaying(false); }} onCancel={() => setPaying(false)} />}
      {st.dailyAmt != null && !st.floating && !st.floatingStale && <p className="nsf-hint" style={{ marginTop: 10 }}>{acct.firm || "The firm"} counts open trades too: tap the room to add what's open now (MT5's Profit). Today's MT5 report adds it for you.</p>}
    </Card>
    </div>
  );
}

// One line per account on the prop overview; tap to open it
export function CockpitMini({ acct, st, disp, onOpen }) {
  const status = statusOf(acct, st);
  const d = { ...disp, cur: "$", cap: acct.size };
  const m = (n) => amt(n, d, { cur: "$" });
  return (
    <button type="button" className="cockpit-mini" onClick={() => onOpen(acct.id)} aria-label={`${acct.name}: open its cockpit`}>
      <div className="between" style={{ gap: 8 }}><span className="row-title">{acct.name}</span><Badge color={status.color}>{status.label}</Badge></div>
      {!st ? <span className="nsf-hint">Account size not set</span> : <>
        {st.tgtAmt != null && <div><div className="between nsf-hint"><span>Target {st.rules.target}%</span><span className="tnum">{madeOf(st)} ({Math.max(0, Math.round(st.progress * 100))}%)</span></div><Meter value={Math.max(0, st.progress * 100)} color={st.progress >= 1 ? C.green : "var(--accent)"} label="Target reached" /></div>}
        <div className="between" style={{ fontSize: 13 }}>
          <span><span className="faint">Today</span> <b className="tnum" style={{ color: st.lossesToday === 0 ? C.red : C.text }}>{st.roomNow == null ? "—" : m(Math.max(0, st.roomNow))}</b></span>
          <span><span className="faint">Max</span> <b className="tnum" style={{ color: st.lossesMax < 3 ? C.red : C.text }}>{m(Math.max(0, st.roomMax))}</b></span>
        </div>
        <span className="nsf-hint">{st.lossesToday == null ? "" : `${plural(st.lossesToday, "loss")} left today · `}{plural(st.lossesMax, "loss")} to the max line</span>
      </>}
    </button>
  );
}

// Every challenge you've bought: what it cost, how far it got, what it paid
// Failed runs fold away (their cost still counts in the numbers at the top).
export function RunsCard({ accounts, ledger, disp, onView, openAccounts }) {
  const [showFailed, setShowFailed] = useState(false);
  const r = runsOf(accounts, ledger);
  if (!r.runs.length) return null;
  const failedN = r.runs.filter(x => x.status === "failed").length;
  const shown = showFailed ? r.runs : r.runs.filter(x => x.status !== "failed");
  const rs = { ...disp, cur: "₹" };
  const m = (n, o) => amt(n, rs, { cur: "₹", ...o });
  const net = r.payouts - r.fees;
  return (
    <Card title="Challenges" sub={`${plural(r.runs.length, "run")}${r.passRate != null ? ` · ${Math.round(r.passRate)}% reached funded` : ""}${r.costPerFunded != null ? ` · ${m(r.costPerFunded)} per funded account` : ""}`}
      aside={(r.fees || r.payouts) ? <div className="tnum" style={{ fontSize: 15, fontWeight: 700, color: tone(net) }}>{m(net, { signed: true })}</div> : null}>
      {shown.map(run => (
        <div key={run.id} className="run-row">
          <div style={{ minWidth: 0 }}>
            <div className="row-title">{run.firm || run.last.name} {run.program.name}{run.size && disp?.mode !== "hidden" ? ` · ${fmt(run.size, "$")}` : ""}</div>
            <div className="row-meta">{run.start ? `Started ${day(run.start)}` : "Start date not set"}{run.fees ? ` · fee ${m(run.fees)}` : ""}{run.payouts ? ` · paid ${m(run.payouts)}` : run.payoutsUsd ? ` · ${disp?.mode === "hidden" ? "•••" : `$${run.payoutsUsd.toLocaleString("en-US")}`} paid out` : ""}</div>
          </div>
          <Badge color={run.status === "failed" ? C.red : run.status === "funded" ? C.green : C.amber}>{run.status === "failed" ? "Failed" : run.status === "funded" ? "Funded" : run.status === "passed" ? "Passed" : "In progress"}</Badge>
          <div className="run-phases">
            {run.accounts.map(a => <button key={a.id} type="button" className="nsf-chip" aria-pressed={false} style={{ "--c": a.status === "failed" ? C.red : a.status === "passed" || a.phase === "funded" ? C.green : C.amber }} onClick={() => onView(a.id)}>{PHASE_LABEL[a.phase]}{a.status === "passed" ? " ✓" : a.status === "failed" ? " ✗" : ""}</button>)}
          </div>
        </div>
      ))}
      {failedN > 0 && <Btn size="sm" variant="quiet" style={{ marginTop: 8 }} onClick={() => setShowFailed(v => !v)} aria-expanded={showFailed}>{showFailed ? "Hide failed" : `Show ${failedN} failed`}</Btn>}
      {!r.fees && <p className="nsf-hint" style={{ marginTop: 10 }}>Add each challenge's fee in <button type="button" className="link-btn" onClick={() => openAccounts()}>{STUDENT ? "Accounts" : "Accounts & capital"}</button> to see what prop trading really costs and pays.</p>}
    </Card>
  );
}

// The Prop world's sidebar card. Real money first: what the firms paid you less what the challenges cost, in ₹ (a
// challenge's P&L isn't money until it's paid out, so it isn't here). Then your active accounts only (passed and
// failed phases stay in Trades and the Challenges card): how far each is from its target and from its max-loss line,
// or, funded, your share of the profit waiting to be paid out (pending, at the rate past payouts came in, else ₹95)
// and when the next payout opens.
// Then how clean the trading was. One account open: that account's money and line, whatever its status.
const SHORT = { "Phase 1": "P1", "Phase 2": "P2" };
export function PropSide({ settings, trades, view, propStates, disp, onView, adherence, streak }) {
  const used = new Set(trades.map(platformOf));
  const mine = view.accounts.filter(a => a.kind === "prop");
  const pm = propMoney(settings, trades, { ids: mine.map(a => a.id) });
  const byId = new Map(pm.accounts.map(a => [a.id, a]));
  const stOf = (id) => propStates.find(x => x.acct.id === id)?.st || null;
  const one = mine.length === 1 ? mine[0] : null;
  const active = one ? [one] : mine.filter(a => !a.archived && a.status === "active" && (a.size > 0 || used.has(a.id)));
  // Money that reached your bank is rupees, whatever the amounts are shown as elsewhere (hidden stays hidden)
  const rs = { ...disp, mode: disp.mode === "hidden" ? "hidden" : "numbers", cur: "₹" };
  const r = (n, o) => amt(n, rs, { cur: "₹", ...o });
  // Your share as the cockpit works it out (a cushion the firm keeps back, payouts without their $), else the ledger's
  const shareOf = (a) => a.phase === "funded" ? stOf(a.id)?.share ?? byId.get(a.id)?.share ?? 0 : 0;
  // Dollars reach your bank at the rate your past payouts came in at, else about ₹95 a dollar (late 2026)
  const rate = payoutRate(settings, mine.map(a => a.id));
  const pending = active.reduce((s, a) => s + shareOf(a), 0) * rate;
  const back = pm.fees > 0 ? Math.max(0, pm.payouts / pm.fees) : null;
  const line = (a) => {
    const st = stOf(a.id), d = { ...disp, cur: "$", cap: a.size };
    const m = (n) => amt(n, d, { cur: "$" });
    if (a.status === "failed") return { left: "Failed", right: "", bar: null };
    if (a.status === "passed") return { left: "Passed", right: "", bar: null };
    if (!a.size || !st) return { left: "Account size not set", right: "", bar: null };
    if (a.phase === "funded") {
      const share = shareOf(a);
      const when = st.cycle ? `cycle ends ${day(st.cycle.end)}` : st.nextPayout ? (st.nextPayout <= st.today ? "payout open now" : `payout from ${day(st.nextPayout)}`) : "";
      return { left: share > 0 ? `≈ ${r(share * rate)} pending` : "Nothing to pay out yet", right: when, bar: null };
    }
    const p = st.tgtAmt ? Math.max(0, st.progress) : null;
    return { left: p != null ? `${madeOf(st)} of ${st.rules.target}%` : "", right: `${m(Math.max(0, st.roomMax))} to max loss`, bar: p };
  };
  return (
    <div data-prop="side">
      <div className="nsf-stat-label" title="Payouts less challenge fees, in rupees: what reached your bank">{one ? `${one.name} · ` : ""}Prop money · all time</div>
      <div className="tnum" style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: pm.any ? tone(pm.net) : C.textD }}>{pm.any ? r(pm.net, { signed: true }) : "—"}</div>
      <div className="nsf-hint" style={{ marginTop: 2 }}>{pm.any ? `${r(pm.payouts)} paid out · ${r(pm.fees)} in fees` : "Payouts less fees, once you record them"}</div>
      {back != null && (
        <div style={{ marginTop: 8 }} data-prop="back">
          <Meter value={Math.min(100, back * 100)} color={back >= 1 ? C.green : "var(--accent)"} label="Fees earned back" />
          <div className="nsf-hint" style={{ marginTop: 4 }}>{back >= 1 ? "Fees earned back ✓" : `${Math.floor(back * 100)}% of fees earned back`}</div>
        </div>
      )}
      {pending > 0 && <div className="nsf-hint" style={{ marginTop: 6 }} data-prop="pending">Pending in funded <b className="tnum" style={{ color: C.text }}>{r(pending)}</b> · counts once paid</div>}

      <div className="nsf-stat-label" style={{ marginTop: 14 }}>{one ? "This account" : "Active accounts"}</div>
      {active.length ? (
        <div className="prop-rows" role="group" aria-label="Active prop accounts">
          {active.map(a => {
            const st = stOf(a.id), s = statusOf(a, st), l = line(a);
            return (
              <button key={a.id} type="button" className={cx("prop-row", a.id === view.id && "on")} onClick={() => onView(a.id)} aria-label={`${a.name}: ${s.label}${l.left ? `, ${l.left}` : ""}${l.right ? `, ${l.right}` : ""}. Open it.`} data-account={a.id}>
                <span className="prop-row-head"><span className="side-row-name">{a.name}</span><span className="prop-row-tag" style={{ color: s.color }}>{SHORT[s.label] || s.label}</span></span>
                {l.bar != null && <Meter value={l.bar * 100} color={l.bar >= 1 ? C.green : "var(--accent)"} label={`${a.name}: target reached`} />}
                <span className="prop-row-sub"><span>{l.left}</span>{l.right && <span>{l.right}</span>}</span>
              </button>
            );
          })}
        </div>
      ) : <p className="nsf-hint" style={{ margin: "6px 0 0" }}>No active accounts. Add one in Accounts &amp; capital.</p>}

      <div className="g2-fixed" style={{ marginTop: 12, gap: 8 }}>
        <div><div className="nsf-stat-label">Adherence</div><div className="tnum" style={{ fontSize: 16, fontWeight: 650, marginTop: 4, color: adherence == null ? C.textD : adherence >= 80 ? C.green : adherence >= 60 ? C.amber : C.red }}>{adherence == null ? "—" : `${Math.round(adherence)}%`}</div><div className="nsf-stat-sub">all time</div></div>
        <div><div className="nsf-stat-label">Clean streak</div><div className="tnum" style={{ fontSize: 16, fontWeight: 650, marginTop: 4, color: streak >= 5 ? C.green : C.text }}>{streak}</div></div>
      </div>
    </div>
  );
}
