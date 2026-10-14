import { firmOfAccount, FIRM_VIEW, PROP } from "../lib/accounts.js";
import { propMoney } from "../lib/capital.js";
import { fmtDay } from "../lib/dates.js";
import { amt, fmt } from "../lib/money.js";
import { nextPhase, phaseName, PHASE_LABEL, programOf, runsOf, srvOffset } from "../lib/prop.js";
import { Alert, Badge, Btn, Card, Meter } from "../ui/kit.jsx";
import { platformOf } from "../lib/trades.js";
import { C, cx, tone } from "../ui/theme.js";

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

export function Cockpit({ acct, st, disp, actions }) {
  const program = programOf(acct);
  const r = st?.rules;
  const d = { ...disp, cur: "$", cap: acct.size };
  const m = (n, o) => amt(n, d, { cur: "$", ...o });
  const status = statusOf(acct, st);
  const next = nextName(acct);
  const head = `${acct.firm ? acct.firm + " " : ""}${program.name} · ${phaseName(acct)}${acct.size ? ` · ${fmt(acct.size, "$")}` : ""}${acct.login ? ` · #${acct.login}` : ""}`;
  if (!st) {
    return (
      <Card title={acct.name} sub={head} aside={<Badge color={status.color}>{status.label}</Badge>}>
        <p className="nsf-hint">Set the account size to see its rules: <button type="button" className="link-btn" onClick={() => actions.open(acct.id)}>Edit account</button>. Importing its MT5 report sets it for you.</p>
      </Card>
    );
  }
  const usedToday = Math.max(0, -st.todayPnl);
  const tone2 = st.breached ? C.red : st.ready ? C.green : st.myRoom != null && st.myRoom <= 0 ? C.amber : undefined;
  return (
    <div id={`cockpit-${acct.id}`}>
    <Card title={acct.name} sub={head} toneColor={tone2} aside={<Badge color={status.color}>{status.label}</Badge>} className="cockpit">
      <div className="stack" style={{ gap: 10, marginBottom: 6 }}>
        {st.maxBreach && <Alert color={C.red} role="alert"><b>Closed trades alone took this account below its max-loss line</b> ({m(st.maxFloor)}) on {day(st.maxBreach.day)}. If {acct.firm || "the firm"} hasn't failed it, check the rules below match your account.</Alert>}
        {!st.maxBreach && st.dailyBreach && <Alert color={C.red} role="alert"><b>Closed trades broke the daily limit on {day(st.dailyBreach.day)}</b> ({m(st.dailyBreach.pnl, { signed: true })} against {m(st.dailyBreach.amt)}). If the account is still live, check the rules below match it.</Alert>}
        {!st.breached && st.myRoom != null && st.myRoom <= 0 && <Alert color={C.amber}><b>Your daily stop is hit</b> ({m(st.todayPnl, { signed: true })} today). Done for today; the firm's limit is {m(st.roomToday)} away.</Alert>}
        {!st.breached && !(st.myRoom != null && st.myRoom <= 0) && st.roomToday != null && st.roomToday < st.riskAmt && <Alert color={C.red}><b>One more loss at your size breaks the firm's daily limit.</b> {m(st.roomToday)} left today.</Alert>}
        {st.ready && <Alert color={C.green} icon="check"><b>Target reached{r.minDays ? ` and ${r.minDays} trading days done` : ""}.</b> {next ? `Mark it passed to start ${PHASE_LABEL[next.phase]}.` : "Mark it passed."}</Alert>}
      </div>

      {st.tgtAmt != null && (
        <div className="cockpit-row" data-row="target">
          <span className="k">Target · {r.target}%</span>
          <span className="v" style={{ color: st.progress >= 1 ? C.green : C.text }}>{Math.max(0, Math.round(st.progress * 100))}%</span>
          <Meter value={Math.max(0, st.progress * 100)} color={st.progress >= 1 ? C.green : "var(--accent)"} label={`Profit target ${Math.round(st.progress * 100)}% reached`} />
          <span className="s">Balance <span className="tnum">{m(st.balance)}</span> · {st.progress >= 1 ? "target reached" : <><span className="tnum">{m(st.size + st.tgtAmt - st.balance)}</span> to go</>}</span>
        </div>
      )}

      {st.dailyAmt != null && (
        <div className="cockpit-row" data-row="today">
          <span className="k">Today · resets {resetIst(st.tz)} IST</span>
          <span className="v" style={{ color: st.roomToday < st.riskAmt ? C.red : C.text }}>{m(Math.max(0, st.roomToday))} <span className="faint" style={{ fontSize: 12, fontWeight: 500 }}>room</span></span>
          <LimitBar used={usedToday} limit={st.dailyAmt} mine={st.myAmt} label="Firm's daily limit used today" />
          <span className="s">
            <b style={{ color: st.lossesToday === 0 ? C.red : C.text }}>{plural(st.lossesToday, "loss")}</b> at your {st.riskPct}% before the firm's {r.daily}% limit
            {st.myAmt != null && <> · your stop ({+st.myPct.toFixed(2)}%): <b className="tnum" style={{ color: st.lossesMine === 0 ? C.amber : C.text }}>{m(Math.max(0, st.myRoom))} left</b></>}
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

      {st.funded && (
        <div className="cockpit-row" data-row="payout">
          <span className="k">Profit waiting for a payout</span>
          <span className="v" style={{ color: st.unpaid > 0 ? C.green : C.textD }}>{m(st.unpaid)}</span>
          <span className="s">Your {st.split}% ≈ {m(st.share)}{st.nextPayout ? ` · next payout from ${day(st.nextPayout)}` : ""}{st.consistency?.score != null ? ` · best day is ${Math.round(st.consistency.score)}% of this cycle's profit (${st.consistency.score <= st.consistency.limit ? "within" : "over"} the ${st.consistency.limit}% rule)` : ""}</span>
        </div>
      )}

      {(st.closest || st.worstDay) && (
        <p className="nsf-hint" style={{ paddingTop: 10, borderTop: `1px solid ${C.border}` }}>
          {st.closest && st.closest.room >= 0 && <>Closest call: <b className="tnum" style={{ color: st.closest.room < st.riskAmt * 2 ? C.red : C.text }}>{m(st.closest.room)}</b> above the max-loss line on {day(st.closest.day)}. </>}
          {st.worstDay && <>Worst day: <span className="tnum" style={{ color: C.red }}>{m(st.worstDay.pnl, { signed: true })}</span> on {day(st.worstDay.day)} ({Math.round(st.worstDay.used * 100)}% of that day's limit).</>}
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
        <Btn size="sm" variant="ghost" icon="sliders" onClick={() => actions.open(acct.id)}>Rules &amp; limits</Btn>
        {acct.status === "active" && <Btn size="sm" variant="quiet" onClick={() => actions.fail(acct)}>Failed</Btn>}
      </div>
      <p className="nsf-hint" style={{ marginTop: 10 }}>From closed trades. {acct.firm || "The firm"} also counts open trades, so while one is running the real room is smaller.</p>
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
        {st.tgtAmt != null && <div><div className="between nsf-hint"><span>Target {st.rules.target}%</span><span className="tnum">{Math.max(0, Math.round(st.progress * 100))}%</span></div><Meter value={Math.max(0, st.progress * 100)} color={st.progress >= 1 ? C.green : "var(--accent)"} label="Target reached" /></div>}
        <div className="between tnum" style={{ fontSize: 13 }}>
          <span>Today <b style={{ color: st.lossesToday === 0 ? C.red : C.text }}>{st.roomToday == null ? "—" : m(Math.max(0, st.roomToday))}</b></span>
          <span>Max <b style={{ color: st.lossesMax < 3 ? C.red : C.text }}>{m(Math.max(0, st.roomMax))}</b></span>
        </div>
        <span className="nsf-hint">{st.lossesToday == null ? "" : `${plural(st.lossesToday, "loss")} left today · `}{plural(st.lossesMax, "loss")} to the max line</span>
      </>}
    </button>
  );
}

// Every challenge you've bought: what it cost, how far it got, what it paid
export function RunsCard({ accounts, ledger, disp, onView, openAccounts }) {
  const r = runsOf(accounts, ledger);
  if (!r.runs.length) return null;
  const rs = { ...disp, cur: "₹" };
  const m = (n, o) => amt(n, rs, { cur: "₹", ...o });
  const net = r.payouts - r.fees;
  return (
    <Card title="Challenges" sub={`${plural(r.runs.length, "run")}${r.passRate != null ? ` · ${Math.round(r.passRate)}% reached funded` : ""}${r.costPerFunded != null ? ` · ${m(r.costPerFunded)} per funded account` : ""}`}
      aside={(r.fees || r.payouts) ? <div className="tnum" style={{ fontSize: 15, fontWeight: 700, color: tone(net) }}>{m(net, { signed: true })}</div> : null}>
      {r.runs.map(run => (
        <div key={run.id} className="run-row">
          <div style={{ minWidth: 0 }}>
            <div className="row-title">{run.firm || run.last.name} {run.program.name}{run.size ? ` · ${fmt(run.size, "$")}` : ""}</div>
            <div className="row-meta">{run.start ? `Started ${day(run.start)}` : "Start date not set"}{run.fees ? ` · fee ${m(run.fees)}` : ""}{run.payouts ? ` · paid ${m(run.payouts)}` : run.payoutsUsd ? ` · $${run.payoutsUsd.toLocaleString("en-US")} paid out` : ""}</div>
          </div>
          <Badge color={run.status === "failed" ? C.red : run.status === "funded" ? C.green : C.amber}>{run.status === "failed" ? "Failed" : run.status === "funded" ? "Funded" : run.status === "passed" ? "Passed" : "In progress"}</Badge>
          <div className="run-phases">
            {run.accounts.map(a => <button key={a.id} type="button" className="nsf-chip" aria-pressed={false} style={{ "--c": a.status === "failed" ? C.red : a.status === "passed" || a.phase === "funded" ? C.green : C.amber }} onClick={() => onView(a.id)}>{PHASE_LABEL[a.phase]}{a.status === "passed" ? " ✓" : a.status === "failed" ? " ✗" : ""}</button>)}
          </div>
        </div>
      ))}
      {!r.fees && <p className="nsf-hint" style={{ marginTop: 10 }}>Add each challenge's fee in <button type="button" className="link-btn" onClick={() => openAccounts()}>Accounts &amp; capital</button> to see what prop trading really costs and pays.</p>}
    </Card>
  );
}

// The Prop world's sidebar card, for whatever the dashboard is showing (all prop, a firm or one account): its P&L, a
// line per firm and account that opens it, what actually reached you, and how clean the trading was.
export function PropSide({ settings, trades, view, propStates, disp, onView, adherence, streak }) {
  const used = new Set(trades.map(platformOf));
  const mine = view.accounts.filter(a => a.kind === "prop");
  const pm = propMoney(settings, trades, { ids: mine.map(a => a.id) });
  const byId = new Map(pm.accounts.map(a => [a.id, a]));
  const pnlOf = (list) => list.reduce((s, a) => s + (byId.get(a.id)?.pnl || 0), 0);
  const sizeOf = (list) => list.filter(a => !a.archived).reduce((s, a) => s + (a.size || 0), 0) || list.reduce((s, a) => s + (a.size || 0), 0);
  const d$ = { ...disp, cur: "$" };
  const m = (n, list) => amt(n, d$, { cur: "$", signed: true, cap: sizeOf(list) || undefined });
  const stOf = (id) => propStates.find(x => x.acct.id === id)?.st || null;
  // Where an account stands: "Phase 1 · 59% of target"; short for the rows: "100K · P1 · 59% to target"
  const SHORT = { "Phase 1": "P1", "Phase 2": "P2" };
  const meta = (a, short) => {
    const st = stOf(a.id), s = statusOf(a, st), label = short ? SHORT[s.label] || s.label : s.label;
    const k = short && a.size >= 1000 ? `${Math.round(a.size / 1000)}K · ` : "";
    if (a.status === "active" && a.phase !== "funded" && st?.tgtAmt) return `${k}${label} · ${Math.max(0, Math.round(st.progress * 100))}% ${short ? "to" : "of"} target`;
    const unpaid = byId.get(a.id)?.unpaid || 0;
    if (a.status === "active" && a.phase === "funded" && unpaid > 0) return `${k}${label} · ${amt(unpaid, d$, { cur: "$" })} unpaid`;
    return k + label;
  };
  const listed = mine.filter(a => used.has(a.id) || (!a.archived && a.size > 0)); // set up or traded
  const one = mine.length === 1 ? mine[0] : null;
  const total = pnlOf(mine);
  const row = (key, id, name, sub, value, list, child) => (
    <button key={key} type="button" className={cx("side-row", child && "child", id === view.id && "on")} onClick={() => onView(id)} aria-label={`${name}: ${value === null ? "no trades" : amt(value, d$, { cur: "$", signed: true })}. Open it.`}>
      <span style={{ minWidth: 0 }}><span className="side-row-name">{name}</span>{sub && <span className="side-row-sub">{sub}</span>}</span>
      <span className="tnum" style={{ color: value ? tone(value) : C.textD, fontWeight: 650, whiteSpace: "nowrap" }}>{value === null ? "—" : m(value, list)}</span>
    </button>
  );
  let rows = null;
  if (!one) {
    const firms = [...new Set(listed.map(firmOfAccount))];
    rows = view.firm ? listed.map(a => row(a.id, a.id, a.name, meta(a, true), used.has(a.id) ? byId.get(a.id)?.pnl || 0 : null, [a], false))
      : firms.flatMap(f => {
        const accts = listed.filter(a => firmOfAccount(a) === f);
        if (accts.length === 1) return [row(f, accts[0].id, f === "Other" ? accts[0].name : f, meta(accts[0], true), used.has(accts[0].id) ? pnlOf(accts) : null, accts, false)];
        return [row(f, FIRM_VIEW + f, f === "Other" ? "Other firms" : f, null, pnlOf(accts), accts, false), ...accts.map(a => row(a.id, a.id, a.name, meta(a, true), used.has(a.id) ? byId.get(a.id)?.pnl || 0 : null, [a], true))];
      });
  }
  const st = one ? stOf(one.id) : null;
  const rs = { ...disp, cur: "₹" };
  return (
    <div data-prop="side">
      <div className="nsf-stat-label" title="Closed trades, after commission and swap">{view.id === PROP ? "Prop P&L" : view.label} · all time</div>
      <div className="tnum" style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: total ? tone(total) : C.text }}>{m(total, mine)}</div>
      {one && <div className="nsf-hint" style={{ marginTop: 2 }}>{meta(one)}{st && st.todayCount ? <> · today <span className="tnum" style={{ color: tone(st.todayPnl) }}>{amt(st.todayPnl, d$, { cur: "$", signed: true, cap: one.size })}</span></> : ""}</div>}
      {rows && rows.length > 0 && <div className="side-rows" role="group" aria-label="P&L by firm and account">{rows}</div>}
      {(pm.payouts > 0 || pm.fees > 0) && (
        <div className="nsf-hint" style={{ marginTop: 10 }}>
          Reached you <b className="tnum" style={{ color: tone(pm.net) }}>{amt(pm.net, rs, { cur: "₹", signed: true })}</b>
          <span style={{ display: "block" }}>{amt(pm.payouts, rs, { cur: "₹" })} paid out · {amt(pm.fees, rs, { cur: "₹" })} in fees</span>
        </div>
      )}
      <div className="g2-fixed" style={{ marginTop: 12, gap: 8 }}>
        <div><div className="nsf-stat-label">Adherence</div><div className="tnum" style={{ fontSize: 16, fontWeight: 650, marginTop: 4, color: adherence == null ? C.textD : adherence >= 80 ? C.green : adherence >= 60 ? C.amber : C.red }}>{adherence == null ? "—" : `${Math.round(adherence)}%`}</div></div>
        <div><div className="nsf-stat-label">Clean streak</div><div className="tnum" style={{ fontSize: 16, fontWeight: 650, marginTop: 4, color: streak >= 5 ? C.green : C.text }}>{streak}</div></div>
      </div>
    </div>
  );
}
