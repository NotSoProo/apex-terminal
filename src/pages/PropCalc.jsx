import { useState } from "react";
import { ConfidenceBadge } from "../components/Plans.jsx";
import { worldAccounts } from "../lib/accounts.js";
import { amt, px } from "../lib/money.js";
import { canonSymbol, commissionPerLot, pointValue, PROP_SYMBOLS, riskPctOf, symbolInfo } from "../lib/prop.js";
import { isUsd } from "../lib/trades.js";
import { usePersisted } from "../ui/hooks.js";
import { Alert, Btn, Card, Chip, Empty, Group, Input, Stat } from "../ui/kit.jsx";
import { C } from "../ui/theme.js";

const RISKS = [0.25, 0.5, 0.75, 1, 1.5, 2];
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "es"}`;

// Position size on a prop account. Your risk per trade, but never more than what's left under your own daily stop, the
// firm's daily limit and the max-loss line (prop.js), with the commission counted in the risk.
export function PropCalc({ settings, propStates, trades, disp, isMobile, onLogTrade, onLockPlan, openAccounts, go, viewIds = [] }) {
  const accounts = worldAccounts(settings, "prop").filter(a => a.kind === "prop");
  const [c, setC] = usePersisted("nsf_pcalc", { account: "", sym: "XAUUSD", direction: "Long", entry: "", sl: "", target: "", riskPct: "", custom: "", contract: "", confidence: "" });
  const up = (patch) => setC(prev => ({ ...prev, ...patch }));
  // Opens on the account you're looking at (or one of the firm's), else the one you sized on last; a tap here changes it (LG2)
  const [startOn] = useState(() => viewIds.includes(c.account) ? c.account : viewIds.find(id => accounts.some(a => a.id === id)) || null);
  const [picked, setPicked] = useState(false);
  const acctId = !picked && startOn ? startOn : c.account;
  const acct = accounts.find(a => a.id === acctId) || accounts[0];
  if (!acct) {
    return <Card><Empty icon="calc" title="No live prop account" action={<><Btn variant="primary" icon="upload" onClick={() => go("import")}>Import an MT5 report</Btn><Btn onClick={() => openAccounts()}>Add a prop account</Btn></>}>The calculator sizes a trade on a prop account against its rules: your risk, your daily stop, the firm's limits.</Empty></Card>;
  }
  const st = propStates.find(x => x.acct.id === acct.id)?.st || null;
  const size = +acct.size || 0;
  const custom = c.sym === "custom";
  const sym = custom ? canonSymbol(c.custom) : c.sym;
  const entry = +c.entry || 0, stop = +c.sl || 0, target = +c.target || 0;
  const long = c.direction === "Long";
  const vpp = custom ? +c.contract || 0 : pointValue(sym, entry || 1) || 0; // $ per 1.0 move per lot
  const cpl = commissionPerLot(acct, sym);
  const stopWrong = entry > 0 && stop > 0 && (long ? stop >= entry : stop <= entry);
  const riskPerLot = entry && stop && !stopWrong ? Math.abs(entry - stop) * vpp + cpl : 0;
  const riskPct = +c.riskPct > 0 ? +c.riskPct : riskPctOf(acct, settings);
  const want = size * riskPct / 100;
  const caps = [
    ["your risk per trade", want],
    st?.myRoom != null && ["your daily stop", st.myRoom],
    st?.roomToday != null && ["the firm's daily limit", st.roomToday],
    // #84 3e: open over the reset and the day's loss level not given yet: the day's room isn't known, so nothing is sized
    st?.dayLevelNeeded && ["the firm's daily limit", 0],
    st && ["the max-loss line", st.roomMax],
  ].filter(Boolean).map(([k, v]) => [k, Math.max(0, v)]);
  const [capBy, budget] = caps.reduce((m, x) => x[1] < m[1] ? x : m, caps[0]);
  const lots = riskPerLot > 0 ? Math.floor(budget / riskPerLot * 100 + 1e-9) / 100 : 0;
  const risk = lots * riskPerLot;
  const ready = lots > 0 && riskPerLot > 0;
  const reward = target && ready ? Math.abs(target - entry) * vpp * lots - cpl * lots : null;
  const rr = target && entry && stop ? Math.abs(target - entry) / Math.abs(entry - stop) : null;
  const targetWrong = target > 0 && entry > 0 && (long ? target <= entry : target >= entry);
  const d = { ...disp, cur: "$", cap: size };
  const m = (n, o) => amt(n, d, { cur: "$", ...o });
  const used = new Map();
  for (const t of trades) if (isUsd(t)) { const k = canonSymbol(t.stockName || t.market); used.set(k, (used.get(k) || 0) + 1); }
  const symbols = [...PROP_SYMBOLS].sort((a, b) => (used.get(b.sym) || 0) - (used.get(a.sym) || 0)).slice(0, 9);
  const fields = () => ({ platform: acct.id, instrument: sym, market: sym, multiplier: Math.round(vpp * 100) / 100, customPick: !symbolInfo(sym),
    direction: c.direction, entry: c.entry, stopLoss: c.sl, target: c.target || "", qty: lots.toFixed(2), isOption: false });
  const lock = () => { const f = fields(); onLockPlan({ ...f, stockName: sym, cur: "$", confidence: c.confidence || "" }); up({ confidence: "" }); };
  const lotsText = lots.toFixed(2);

  const results = (
    <div className="stack" style={{ gap: 16 }}>
      <Card toneColor={ready ? "var(--accent)" : undefined}>
        {ready ? (
          <>
            <div className="between" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
              <div>
                <div className="nsf-stat-label">Position size</div>
                <div className="tnum" data-stat="Lots" style={{ fontSize: 52, fontWeight: 750, color: "var(--accent)", lineHeight: 1.05, marginTop: 4 }}>{lotsText}<span style={{ fontSize: 18, color: C.textM, fontWeight: 600, marginLeft: 8 }}>lots</span></div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="nsf-stat-label">Risk with commission</div>
                <div className="tnum" style={{ fontSize: 24, fontWeight: 700 }}>{m(risk)}</div>
                <div className="tnum faint" style={{ fontSize: 13 }}>{size ? (risk / size * 100).toFixed(2) : "—"}% of {m(size)}</div>
              </div>
            </div>
            {capBy !== "your risk per trade" && <Alert color={C.amber} style={{ marginTop: 14 }}><b>Smaller than your {riskPct}%:</b> capped by {capBy} — {m(budget)} left.</Alert>}
          </>
        ) : (
          <Empty icon="calc" title={stopWrong ? "Stop is on the wrong side" : st?.dayLevelNeeded ? "Today's room isn't known yet" : budget <= 0 && caps.length > 1 ? "No room left" : riskPerLot > 0 ? "Stop too wide for the room" : "Enter entry and stop"}>
            {stopWrong ? `For a ${c.direction.toLowerCase()} the stop goes ${long ? "below" : "above"} the entry.` : st?.dayLevelNeeded ? `A position was open over ${acct.firm || "the firm"}'s reset: add today's daily loss level from its dashboard on the account's card, then size here.` : budget <= 0 && caps.length > 1 ? `Nothing left under ${capBy}. Done for today.` : riskPerLot > 0 ? `One lot risks ${m(riskPerLot)}; ${capBy} leaves ${m(budget)}.` : !vpp ? "Enter the instrument's $ per point for one lot." : `Sizing ${riskPct}% of ${m(size)} on ${acct.name}.`}
          </Empty>
        )}
      </Card>
      {ready && (
        <div className="g2-fixed" style={{ gap: 8 }}>
          <div className="inset"><Stat size="sm" label="If it stops out" value={st?.roomToday != null ? m(st.roomToday - risk) : "—"} sub={st?.roomToday != null ? `left today${st.myRoom != null ? ` · your stop ${m(Math.max(0, st.myRoom - risk))}` : ""} · then ${plural(Math.max(0, Math.floor((st.roomToday - risk) / Math.max(1, st.riskAmt))), "loss")}` : st?.dayLevelNeeded ? "add today's daily loss level first" : st?.dailyAmt == null ? "no daily limit" : "set the account size"} color={st && st.roomToday != null && st.roomToday - risk < st.riskAmt ? C.red : C.text} /></div>
          <div className="inset"><Stat size="sm" label="To the max-loss line" value={st ? m(st.roomMax - risk) : "—"} sub="after a stop-out" color={st && st.roomMax - risk < st.riskAmt * 3 ? C.red : C.text} /></div>
          <div className="inset"><Stat size="sm" label="At the target" value={reward != null && !targetWrong ? m(reward, { signed: true }) : "—"} sub={rr && !targetWrong ? `1:${+rr.toFixed(1)} · after commission` : "add a target"} color={C.green} /></div>
          <div className="inset"><Stat size="sm" label="Commission" value={m(cpl * lots)} sub={`${m(cpl)} per lot`} /></div>
        </div>
      )}
      {st?.progress != null && ready && reward != null && !targetWrong && <p className="nsf-hint">A win here takes the account to {Math.round(((st.balance - size) + reward) / st.tgtAmt * 100)}% of its target.</p>}
      {ready && (
        <Card title="Lock a plan" sub="Saved with its time; when the MT5 import brings the trade in, it links itself to this plan.">
          <Group label="Confidence">
            <div className="row" style={{ gap: 6 }}>
              {[1, 2, 3, 4, 5].map(n => <Chip key={n} className="square" on={+c.confidence === n} onClick={() => up({ confidence: +c.confidence === n ? "" : n })}><span className="tnum">{n}</span></Chip>)}
              {+c.confidence > 0 && <ConfidenceBadge n={c.confidence} />}
            </div>
          </Group>
          <Btn variant="accent" size="lg" block icon="target" onClick={lock} style={{ marginTop: 14 }}>Lock plan · {lotsText} lots</Btn>
        </Card>
      )}
      <Btn variant={ready ? "ghost" : "primary"} size="lg" block icon="plus" onClick={() => onLogTrade(fields())} disabled={!ready}>{ready ? `Log as a trade instead · ${lotsText} lots` : "Log this trade"}</Btn>
    </div>
  );

  return (
    <div className="calc-grid">
      <div className="stack" style={{ gap: 16 }}>
        <Card title="Setup">
          <div className="stack" style={{ gap: 16 }}>
            <Group label="Account">
              <div className="g4" style={{ gap: 6 }}>{accounts.map(a => <Chip key={a.id} className="square" on={acct.id === a.id} onClick={() => { up({ account: a.id }); setPicked(true); }}>{a.name}</Chip>)}</div>
            </Group>
            <Group label="Instrument">
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {symbols.map(x => <Chip key={x.sym} className="square" on={c.sym === x.sym} onClick={() => up({ sym: x.sym })}>{x.sym}</Chip>)}
                <Chip className="square" on={custom} onClick={() => up({ sym: "custom" })}>Other</Chip>
              </div>
            </Group>
            {custom && (
              <div className="g2-fixed" style={{ gap: 12 }}>
                <Input label="Instrument" className="text" value={c.custom} onChange={e => up({ custom: e.target.value })} placeholder="e.g. GER40" />
                <Input label="$ per point, one lot" type="number" value={c.contract} onChange={e => up({ contract: e.target.value })} placeholder="e.g. 1" />
              </div>
            )}
            {!custom && symbolInfo(sym)?.kind === "fx" && !sym.includes("USD") && <Alert color={C.amber}>{sym}'s profit is in another currency; the size here assumes $1 per point. Use Other with the contract value from MT5.</Alert>}
            <Group label="Direction">
              <div className="row" style={{ gap: 6 }}>
                <Chip className="square fill" on={long} color={C.green} onClick={() => up({ direction: "Long" })}>Long</Chip>
                <Chip className="square fill" on={!long} color={C.red} onClick={() => up({ direction: "Short" })}>Short</Chip>
              </div>
            </Group>
          </div>
        </Card>
        <Card title="Risk and prices">
          <div className="stack" style={{ gap: 16 }}>
            <Group label={`Risk per trade · ${m(want)}`} hint={`${acct.name}: ${riskPctOf(acct, settings)}% by default (Rules & limits)`}>
              <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                {RISKS.map(r => <Chip key={r} className="square" on={riskPct === r} onClick={() => up({ riskPct: r })}><span className="tnum">{r}%</span></Chip>)}
              </div>
            </Group>
            <div className="g2-fixed" style={{ gap: 12 }}>
              <Input label="Entry" type="number" value={c.entry} onChange={e => up({ entry: e.target.value })} placeholder="0.00" />
              <Input label="Stop loss" type="number" value={c.sl} onChange={e => up({ sl: e.target.value })} placeholder="0.00" aria-invalid={stopWrong}
                hint={stopWrong ? `Must be ${long ? "below" : "above"} entry` : entry && stop ? `${px(Math.abs(entry - stop), true)} away · ${m(riskPerLot)} per lot` : null} />
            </div>
            <Input label={<>Target <span className="opt">· optional</span></>} type="number" value={c.target} onChange={e => up({ target: e.target.value })} placeholder="0.00" aria-invalid={targetWrong} hint={targetWrong ? `Should be ${long ? "above" : "below"} entry` : rr ? `Reward : risk 1:${+rr.toFixed(2)}` : null} />
          </div>
        </Card>
        {st && (
          <Card title={`${acct.name} right now`} sub="From closed trades">
            <div className="g3-fixed">
              <Stat size="sm" label="Room today" value={st.roomToday == null ? "—" : m(Math.max(0, st.roomToday))} sub={st.myRoom != null ? `your stop: ${m(Math.max(0, st.myRoom))}` : null} />
              <Stat size="sm" label="To max line" value={m(Math.max(0, st.roomMax))} />
              <Stat size="sm" label="Target" value={st.progress == null ? "—" : `${Math.max(0, Math.round(st.progress * 100))}%`} />
            </div>
          </Card>
        )}
      </div>
      <div className="calc-results">{results}</div>
      {isMobile && ready && (
        <div className="calc-dock" role="region" aria-label="Position size summary">
          <div style={{ minWidth: 0 }}>
            <div className="tnum" style={{ fontSize: 18, fontWeight: 700, color: "var(--accent)" }}>{lotsText} lots</div>
            <div className="tnum" style={{ fontSize: 12, color: C.textM }}>risk {m(risk)}{capBy !== "your risk per trade" ? ` · capped by ${capBy}` : ""}</div>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <Btn variant="accent" icon="target" onClick={lock}>Lock plan</Btn>
            <Btn variant="ghost" icon="plus" onClick={() => onLogTrade(fields())} aria-label="Log as a trade">Log</Btn>
          </div>
        </div>
      )}
    </div>
  );
}
