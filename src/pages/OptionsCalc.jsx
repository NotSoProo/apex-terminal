import { useState } from "react";
import { ThesisAfter } from "../components/Exposure.jsx";
import { ConfidenceBadge } from "../components/Plans.jsx";
import { activeAccounts } from "../lib/accounts.js";
import { addDays, today } from "../lib/dates.js";
import { amt, axisAmt, pct, px } from "../lib/money.js";
import { analyse, OPT_INSTRUMENTS, optionName, presetOf, yearsTo } from "../lib/optcalc.js";
import { usePersisted } from "../ui/hooks.js";
import { Alert, Badge, Btn, Card, Chip, Empty, Group, IconBtn, Input, Select, Stat } from "../ui/kit.jsx";
import { C, tone } from "../ui/theme.js";
import { riskOn } from "../lib/risk.js";

const SPEEDS = [[0.25, "Hours"], [1, "1 day"], [2, "2 days"], [3, "3 days"], [5, "5 days"]];
const RISKS = [0.25, 0.5, 1, 1.5, 2];
const DEF = { account: "Kite", inst: "CRUDEOIL", stock: "", futNow: "", entry: "", sl: "", target: "", strike: "", premium: "", iv: "", delta: "", expiry: "", speed: 1, ivAfter: "", riskPct: "", confidence: "", estimated: false };
const speedLabel = (d) => d < 1 ? `${Math.round(d * 24)} hours` : `${+d.toFixed(2)} day${d === 1 ? "" : "s"}`;

// Options for a futures setup: your stop and target come from the futures chart; this turns them into the premium
// levels for the option you're looking at, sizes it for your risk, and sets it next to the future and nearby strikes.
export function OptionsCalc({ settings, setSettings, capital, pledged = 0, disp, isMobile, onLockPlan, onLogTrade, openAccounts, trades = [] }) {
  const [saved, setO] = usePersisted("nsf_opt", DEF);
  const o = { ...DEF, ...saved };
  const set = (k) => (e) => setO(prev => ({ ...DEF, ...prev, [k]: e.target.value, ...(k === "premium" || k === "strike" ? { estimated: false } : {}) }));
  const up = (patch) => setO(prev => ({ ...DEF, ...prev, ...patch }));
  const accounts = activeAccounts(settings).filter(a => a.cur === "₹");
  const account = accounts.find(a => a.id === o.account) || accounts[0];
  const inst = presetOf(settings, o.inst);
  const riskPct = +o.riskPct > 0 ? +o.riskPct : riskOn(settings, account).per; // the account's own risk unless you pick one here
  // the account's own capital once split (else all your own money), plus the margin pledged holdings give on Kite
  // Sized on the account's capital at the open, like the futures calculator and every trade's R (ST3)
  const cap = (capital.of ? capital.of(account?.id) : capital).on(today()) + (account?.id === "Kite" ? pledged : 0);
  const r = analyse({ inst, futNow: o.futNow, entry: o.entry, sl: o.sl, target: o.target, strike: o.strike, premium: o.premium, iv: o.iv, delta: o.delta,
    expiry: o.expiry, speedDays: +o.speed || 0, ivAfter: o.ivAfter, riskPct, capital: cap, today: today() });
  const ok = !r.error;
  const name = optionName(inst, o.strike, ok ? r.side : (+o.sl < +(o.entry || o.futNow) ? "CE" : "PE"), o.stock);
  const m = (n, opt) => amt(n, disp, opt);
  const decimals = inst.tick < 0.1 ? 2 : inst.tick < 1 ? 1 : 0;
  const pr = (x) => x == null || !isFinite(x) ? "—" : (+x).toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const leftT = o.expiry ? yearsTo(o.expiry, inst.time) * 365 : null;
  const leftText = leftT == null ? null : leftT <= 0 ? "Expired" : leftT < 1 ? `${Math.round(leftT * 24)} hours left` : `${Math.floor(leftT)} day${Math.floor(leftT) === 1 ? "" : "s"} ${Math.round((leftT % 1) * 24)} h left`;
  const nudgeStrike = (k) => { const s = (+o.strike || Math.round((+o.futNow || 0) / (inst.step || 1)) * (inst.step || 1)) + k * (inst.step || 1); if (s > 0) up({ strike: String(s), premium: "", estimated: false }); };
  const pickStrike = (row) => up({ strike: String(row.strike), premium: String(Math.round(row.premium / inst.tick) * inst.tick).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ""), iv: o.iv || (r.sigma * 100).toFixed(1), delta: "", estimated: true });
  const fields = () => ({
    platform: account.id, multiplier: inst.lot, direction: "Long", isOption: true, market: inst.market,
    entry: String(r.levels.entry), stopLoss: String(r.levels.sl), target: String(r.levels.target), qty: String(r.option.lots || 1),
    // the delta it's priced at: the option's leverage on its idea counts at strike × delta (#54)
    ...(r.greeks?.delta ? { delta: Math.round(Math.abs(r.greeks.delta) * 100) / 100 } : {}),
  });
  const lock = () => {
    onLockPlan({ ...fields(), stockName: name, cur: "₹", confidence: o.confidence || "",
      under: { dir: r.long ? "Long" : "Short", price: +o.futNow, entry: r.entry, sl: r.sl, target: r.target, speedDays: +o.speed || 0, iv: Math.round(r.sigma * 1000) / 10 } });
    up({ confidence: "" });
  };
  const log = () => onLogTrade({ ...fields(), instrument: name, customPick: true });

  const results = !ok ? (
    <Card><Empty icon="calc" title="Your futures setup, as an option">{r.error}</Empty></Card>
  ) : (
    <div className="stack" style={{ gap: 16 }}>
      <Card toneColor={C.accent} title={`Buy ${name}`} sub={`${r.long ? "Long" : "Short"} on the future · ${account.name} · IV ${(r.sigma * 100).toFixed(1)}%${r.sigmaAfter !== r.sigma ? ` → ${(r.sigmaAfter * 100).toFixed(1)}%` : ""}`}
        aside={<div style={{ textAlign: "right" }}><div className="tnum" style={{ fontSize: 34, fontWeight: 750, color: C.accent, lineHeight: 1 }} data-stat="Lots">{r.option.lots}</div><div className="nsf-hint">lot{r.option.lots === 1 ? "" : "s"} for {riskPct}% risk</div></div>}>
        <div className="g3-fixed" style={{ gap: 8 }}>
          {[["Entry", r.levels.entry, `future ${px(r.entry)}`, C.text], ["Stop loss", r.levels.sl, `future ${px(r.sl)} within ${speedLabel(r.speedDays)}`, C.red], ["Target", r.levels.target, `future ${px(r.target)} in ${speedLabel(r.speedDays)}`, C.green]].map(([k, v, sub, col]) => (
            <div key={k} className="inset" data-level={k}><Stat size="sm" label={`${k} premium`} value={`₹${pr(v)}`} color={col} sub={sub} /></div>
          ))}
        </div>
        <div className="g4" style={{ gap: 8, marginTop: 8 }}>
          <div className="inset"><Stat size="sm" label="Loss at stop" value={m(-r.option.loss)} color={C.red} sub={r.option.lots ? "charges included" : "for 1 lot"} /></div>
          <div className="inset"><Stat size="sm" label="Profit at target" value={m(r.option.profit, { signed: true })} color={C.green} sub={r.option.lots ? "charges included" : "for 1 lot"} /></div>
          <div className="inset"><Stat size="sm" label="Reward : risk" value={r.option.rr == null ? "—" : `${r.option.rr.toFixed(2)} : 1`} color={r.option.rr >= 2 ? C.green : C.amber} /></div>
          <div className="inset"><Stat size="sm" label="Capital" value={r.option.lots ? m(r.option.capital) : "—"} sub={`₹${pr(r.entryPrem)} × ${inst.lot} × ${r.option.lots}`} /></div>
        </div>
        <ul className="opt-notes">
          <li><b>1R</b> at a premium of ₹{pr(r.levels.oneR)}{r.oneRFut ? ` (future ≈ ${px(r.oneRFut)})` : ""}: move your stop to cost there.</li>
          <li><b>Breakeven</b> {r.breakeven ? <>with the future at {px(r.breakeven)} ({r.long ? "+" : "−"}{Math.round(Math.abs(r.breakeven - r.entry))} points) in {speedLabel(r.speedDays)}, after decay and charges.</> : "isn't reached even at your target in that time."}</li>
          <li><b>Delta</b> {r.greeks.delta.toFixed(2)} · <b>decay</b> {m(r.greeks.thetaLot)} a lot per day · <b>IV</b> 1 point = {m(r.greeks.vegaLot)} a lot</li>
        </ul>
        {r.warnings.map(w => <Alert key={w.kind} color={w.kind === "size" || w.kind === "late" ? C.red : C.amber} style={{ marginTop: 8 }}>{w.text}</Alert>)}
        {o.estimated && <Alert color={C.blue} icon="info" style={{ marginTop: 8 }}>The premium for this strike is an estimate. Type Kite's premium (and delta) to price it exactly.</Alert>}
      </Card>

      <ThesisAfter trade={r.option.lots > 0 ? { ...fields(), stockName: name, cur: "₹" } : null} trades={trades} settings={settings} capital={capital} disp={disp} />

      <Card title="Option vs future" sub={`The same setup, each sized for your ${riskPct}% risk (${m(r.budget)})`}>
        <div className="scroll-x">
          <table className="opt-table">
            <thead><tr><th scope="col"><span className="sr-only">Measure</span></th><th scope="col">Option</th><th scope="col">Future</th></tr></thead>
            <tbody>
              <tr><th scope="row">Lots</th><td className="tnum">{r.option.lots}</td><td className="tnum">{r.future.lots}</td></tr>
              <tr><th scope="row">Capital needed</th><td className="tnum">{r.option.lots ? m(r.option.capital) : "—"}</td><td className="tnum">{r.future.capital != null ? m(r.future.capital) : "—"}</td></tr>
              <tr><th scope="row">Loss at stop</th><td className="tnum down">{m(-r.option.loss)}</td><td className="tnum down">{m(-r.future.loss)}</td></tr>
              <tr><th scope="row">Profit at target</th><td className="tnum up">{m(r.option.profit, { signed: true })}</td><td className="tnum up">{m(r.future.profit, { signed: true })}</td></tr>
              <tr><th scope="row">Reward : risk</th><td className="tnum">{r.option.rr?.toFixed(2) ?? "—"}</td><td className="tnum">{r.future.rr?.toFixed(2) ?? "—"}</td></tr>
              <tr><th scope="row">Return on capital</th><td className="tnum">{r.option.roc != null ? pct(r.option.roc * 100) : "—"}</td><td className="tnum">{r.future.roc != null ? pct(r.future.roc * 100) : "—"}</td></tr>
            </tbody>
          </table>
        </div>
        {r.future.capital == null && <p className="nsf-hint" style={{ marginTop: 8 }}>Add the futures margin per lot in Contract details to compare the capital each needs.</p>}
        {r.future.lots === 0 && <p className="nsf-hint" style={{ marginTop: 8 }}>One future lot risks more than your budget; the future column shows 1 lot.</p>}
      </Card>

      {r.strikes.length > 0 && (
        <Card title="Pick the strike" sub="Nearby strikes at the same IV, each sized for your risk. Tap one to use it; then type Kite's premium for it.">
          <div className="scroll-x">
            <table className="opt-table strikes">
              <thead><tr>{["Strike", "Premium", "Delta", "Lots", "Capital", "Profit at target", "Return", "Decay a day", "At stop", "At target"].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
              <tbody>
                {r.strikes.map(s => (
                  <tr key={s.strike} className={s.chosen ? "chosen" : undefined} data-strike={s.strike}>
                    <th scope="row"><button type="button" className="link-btn" onClick={() => pickStrike(s)} aria-label={`Use the ${s.strike} ${r.side}`} disabled={s.chosen}>{s.strike}</button>
                      {s.bestProfit && <Badge color={C.green}>Most profit</Badge>}{s.bestRoc && <Badge color={C.accent}>Best return</Badge>}</th>
                    <td className="tnum">{pr(s.premium)}{s.estimated ? <span className="faint">*</span> : ""}</td>
                    <td className="tnum">{s.delta.toFixed(2)}</td>
                    <td className="tnum">{s.lots}</td>
                    <td className="tnum">{s.lots ? m(s.capital) : "—"}</td>
                    <td className="tnum">{s.lots ? m(s.profit, { signed: true }) : "—"}</td>
                    <td className="tnum">{s.roc != null ? pct(s.roc * 100) : "—"}</td>
                    <td className="tnum down">{m(s.decay)}</td>
                    <td className="tnum">{pr(s.slPrem)}</td>
                    <td className="tnum">{pr(s.tgtPrem)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="nsf-hint" style={{ marginTop: 8 }}>{(() => {
            const rrs = r.strikes.map(x => x.rr).filter(x => x != null && isFinite(x));
            const lo = Math.min(...rrs), hi = Math.max(...rrs);
            return rrs.length && hi - lo < Math.abs(hi) * 0.05
              ? `With your stop and target on the future, reward : risk comes out about the same for every strike (${hi.toFixed(2)}). What changes is the capital it ties up, how many lots fit your risk, and decay. `
              : rrs.length ? `Reward : risk runs from ${lo.toFixed(2)} to ${hi.toFixed(2)} across these strikes: decay weighs more on the cheaper ones. ` : "";
          })()}* Estimated from the IV: Kite's premium for that strike can differ a little (out-of-the-money strikes usually trade at a higher IV).</p>
        </Card>
      )}

      <div className="g2" style={{ gap: 16, alignItems: "start" }}>
        <Card title="If the move is late" sub={`Profit with the future at ${px(r.target)}, reached after…`}>
          <div className="opt-late">
            {r.late.map(x => <div key={x.days} className="inset"><Stat size="sm" label={`${x.days} day${x.days === 1 ? "" : "s"}`} value={m(x.profit, { signed: true })} color={tone(x.profit)} /></div>)}
          </div>
          {!r.late.length && <p className="nsf-hint">Expires in under a day.</p>}
        </Card>
        <Card title="Odds" sub={`From the IV, for ${speedLabel(r.speedDays)}`}>
          <div className="g2-fixed" style={{ gap: 8 }}>
            <div className="inset"><Stat size="sm" label="Future touches your target" value={pct(r.touch * 100)} color={r.touch >= 0.35 ? C.green : r.touch >= 0.2 ? C.amber : C.red} sub={`${Math.round(Math.abs(r.target - r.entry))} points away`} /></div>
            <div className="inset"><Stat size="sm" label="Move the market expects" value={`±${Math.round(r.expectedMove)}`} sub="points, one standard deviation" /></div>
          </div>
        </Card>
      </div>

      <Card title="P&L by futures price" sub={`Your ${r.option.lots || 1} lot${(r.option.lots || 1) === 1 ? "" : "s"}: in ${speedLabel(r.speedDays)} (gold) and at expiry (grey)`}>
        <PayoffChart r={r} disp={disp} />
      </Card>

      <Card title="Lock a plan" sub="Saves the option levels and the futures levels they came from. The Kite fill links to it by itself.">
        <Group label="Confidence">
          <div className="row" style={{ gap: 6 }}>
            {[1, 2, 3, 4, 5].map(k => <Chip key={k} className="square" on={+o.confidence === k} onClick={() => up({ confidence: +o.confidence === k ? "" : k })}><span className="tnum">{k}</span></Chip>)}
            {+o.confidence > 0 && <ConfidenceBadge n={o.confidence} />}
          </div>
        </Group>
        <Btn variant="accent" size="lg" block icon="target" onClick={lock} disabled={!r.option.lots} style={{ marginTop: 14 }}>Lock plan · {r.option.lots} lot{r.option.lots === 1 ? "" : "s"} of {name}</Btn>
        <Btn variant="ghost" block icon="plus" onClick={log} disabled={!r.option.lots} style={{ marginTop: 8 }}>Log as a trade instead</Btn>
      </Card>
    </div>
  );

  return (
    <div className="calc-grid opt">
      <div className="stack" style={{ gap: 16 }}>
        <Card title="Setup">
          <div className="stack" style={{ gap: 14 }}>
            <Group label="Account">
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>{accounts.map(a => <Chip key={a.id} className="square" on={account.id === a.id} onClick={() => up({ account: a.id })}>{a.name}</Chip>)}</div>
            </Group>
            <Select label="Instrument" value={inst.id} onChange={e => up({ inst: e.target.value, strike: "", premium: "", iv: "", delta: "", estimated: false })}
              options={OPT_INSTRUMENTS.map(i => ({ value: i.id, label: `${i.name} · ${i.ex}` }))} />
            {inst.custom && <Input label="Stock symbol" className="text" value={o.stock} onChange={set("stock")} placeholder="e.g. RELIANCE" hint="As Kite writes it" />}
            <ContractDetails key={inst.id} inst={inst} setSettings={setSettings} />
          </div>
        </Card>

        <Card title="Your futures levels" sub="From your chart">
          <div className="g2-fixed" style={{ gap: 12 }}>
            <Input label="Future now" type="number" value={o.futNow} onChange={set("futNow")} placeholder="e.g. 8800" />
            <Input label={<>Entry <span className="opt">· empty = now</span></>} type="number" value={o.entry} onChange={set("entry")} placeholder={o.futNow || "0"} />
            <Input label="Stop loss" type="number" value={o.sl} onChange={set("sl")} placeholder="0" />
            <Input label="Target" type="number" value={o.target} onChange={set("target")} placeholder="0" />
          </div>
          {ok && <p className="nsf-hint" style={{ marginTop: 10 }}>{r.long ? "Long" : "Short"} on the future, so you buy a <b>{r.side === "CE" ? "call (CE)" : "put (PE)"}</b>.</p>}
        </Card>

        <Card title="The option" sub="From Kite's option chain">
          <div className="stack" style={{ gap: 12 }}>
            <div className="nsf-field">
              <label className="nsf-label" htmlFor="opt-strike">Strike</label>
              <div className="row" style={{ gap: 6 }}>
                <IconBtn icon="chevL" label="Lower strike" className="outlined" onClick={() => nudgeStrike(-1)} />
                <input id="opt-strike" type="number" step="any" inputMode="decimal" className="nsf-input" value={o.strike} onChange={set("strike")} placeholder={inst.step ? `steps of ${inst.step}` : "e.g. 8500"} style={{ flex: 1 }} />
                <IconBtn icon="chevR" label="Higher strike" className="outlined" onClick={() => nudgeStrike(1)} />
              </div>
            </div>
            <div className="g2-fixed" style={{ gap: 12 }}>
              <Input label="Premium" type="number" value={o.premium} onChange={set("premium")} placeholder="LTP" />
              <Input label={<>Expiry <span className="opt">· {inst.time} IST</span></>} type="date" value={o.expiry} min={today()} max={addDays(today(), 400)} onChange={set("expiry")} hint={leftText} />
              <Input label={<>IV % <span className="opt">· optional</span></>} type="number" value={o.iv} onChange={set("iv")} placeholder="e.g. 38" hint="Checks the premium" />
              <Input label={<>Delta <span className="opt">· optional</span></>} type="number" value={o.delta} onChange={set("delta")} placeholder="e.g. 0.6" hint="Checks strike and expiry" />
            </div>
          </div>
        </Card>

        <Card title="Speed and risk">
          <div className="stack" style={{ gap: 14 }}>
            <Group label="Target expected in">
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {SPEEDS.map(([d, l]) => <Chip key={d} className="square" on={+o.speed === d} onClick={() => up({ speed: d })}>{l}</Chip>)}
                <Input aria-label="Days to target" type="number" value={SPEEDS.some(([d]) => d === +o.speed) ? "" : o.speed} onChange={set("speed")} placeholder="days" className="compact" style={{ width: 84 }} />
              </div>
            </Group>
            <Input label={<>IV after the move (%) <span className="opt">· optional</span></>} type="number" value={o.ivAfter} onChange={set("ivAfter")} placeholder={ok ? `same (${(r.sigma * 100).toFixed(1)})` : "same"}
              hint="Lower it for event days (inventory data, RBI, results): IV usually drops once the news is out" />
            <Group label={`Risk per trade · ${m(cap * riskPct / 100)}`} hint={cap > 0 ? (disp.capHidden || disp.mode === "hidden" ? `of ${account?.name ? `${account.name}'s` : "your"} capital at the open` : `of ${account?.name ? `${account.name}'s` : "your"} capital at the open, ${m(cap)}`) : null}>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {RISKS.map(x => <Chip key={x} className="square" on={riskPct === x} onClick={() => up({ riskPct: x })}><span className="tnum">{x}%</span></Chip>)}
              </div>
            </Group>
            {!(cap > 0) && <p className="nsf-hint">Set your starting capital in <button type="button" className="link-btn" onClick={openAccounts}>Accounts &amp; capital</button> to size the trade.</p>}
          </div>
        </Card>
      </div>
      <div className="calc-results">{results}</div>
      {isMobile && ok && r.option.lots > 0 && (
        <div className="calc-dock" role="region" aria-label="Option summary">
          <div style={{ minWidth: 0 }}>
            <div className="tnum" style={{ fontSize: 16, fontWeight: 700, color: C.accent }}>{r.option.lots} × {name}</div>
            <div className="tnum" style={{ fontSize: 12, color: C.textM }}>₹{pr(r.levels.entry)} · SL ₹{pr(r.levels.sl)} · T ₹{pr(r.levels.target)}</div>
          </div>
          <Btn variant="accent" icon="target" onClick={lock}>Lock plan</Btn>
        </div>
      )}
    </div>
  );
}

// Lot size, strike step, tick, expiry time and futures margin: kept per instrument, synced with your settings
function ContractDetails({ inst, setSettings }) {
  const [v, setV] = useState(() => ({ lot: String(inst.lot || ""), step: String(inst.step || ""), tick: String(inst.tick), time: inst.time, margin: inst.margin ? String(inst.margin) : "" }));
  const commit = (k) => () => {
    const val = k === "time" ? v.time : +v[k] || 0;
    setSettings(prev => ({ ...prev, optionPresets: { ...(prev.optionPresets || {}), [inst.id]: { ...(prev.optionPresets?.[inst.id] || {}), [k]: val } } }));
  };
  const field = (k, label, type = "number", hint) => <Input label={label} type={type} className={type === "time" ? "text" : undefined} value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} onBlur={commit(k)} hint={hint} />;
  return (
    <details className="opt-details">
      <summary>Contract details · lot {inst.lot || "?"} · strikes every {inst.step || "?"}{inst.margin ? ` · margin ${inst.margin.toLocaleString("en-IN")}` : ""}</summary>
      <div className="g2-fixed" style={{ gap: 12, marginTop: 12 }}>
        {field("lot", "Lot size (units)")}
        {field("step", "Strike step")}
        {field("tick", "Tick size")}
        {field("time", "Expiry time (IST)", "time")}
        {field("margin", <>Futures margin per lot (₹) <span className="opt">· optional</span></>, "number", "As Kite shows it; for the option vs future comparison")}
      </div>
      <p className="nsf-hint" style={{ marginTop: 8 }}>Check these against Kite the first time; they're saved for {inst.name} on all your devices.</p>
    </details>
  );
}

function PayoffChart({ r, disp }) {
  const W = 640, H = 220, pl = 58, pr = 12, pt = 12, pb = 26;
  const xs = r.curve.map(p => p.F), ys = r.curve.flatMap(p => [p.then, p.expiry]);
  const x0 = xs[0], x1 = xs[xs.length - 1], y0 = Math.min(0, ...ys), y1 = Math.max(0, ...ys), span = (y1 - y0) || 1;
  const x = (F) => pl + (W - pl - pr) * (F - x0) / (x1 - x0 || 1);
  const y = (v) => pt + (H - pt - pb) * (1 - (v - y0) / span);
  const path = (k) => r.curve.map((p, i) => `${i ? "L" : "M"} ${x(p.F).toFixed(1)} ${y(p[k]).toFixed(1)}`).join(" ");
  const mark = (F, col, label) => <g key={label}><line x1={x(F)} y1={pt} x2={x(F)} y2={H - pb} stroke={col} strokeDasharray="3 4" /><text x={x(F)} y={H - 8} fill={col} fontSize="11" textAnchor="middle">{label}</text></g>;
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img"
      aria-label={`Profit or loss by futures price: ${amt(r.curve[0].then, disp, { signed: true })} at ${Math.round(x0)}, ${amt(r.curve[r.curve.length - 1].then, disp, { signed: true })} at ${Math.round(x1)}`}>
      {[0, 1, 2, 3].map(i => { const v = y1 - span * i / 3; return <g key={i}><line x1={pl} y1={y(v)} x2={W - pr} y2={y(v)} stroke={C.border} /><text x={pl - 6} y={y(v) + 4} fill={C.textD} fontSize="11" textAnchor="end">{disp.mode === "hidden" ? "" : axisAmt(v, disp)}</text></g>; })}
      <line x1={pl} y1={y(0)} x2={W - pr} y2={y(0)} stroke={C.borderH} />
      <path d={path("expiry")} fill="none" stroke={C.textD} strokeWidth="1.8" strokeDasharray="5 4" />
      <path d={path("then")} fill="none" stroke={C.accent} strokeWidth="2.5" />
      {mark(r.sl, C.red, `SL ${Math.round(r.sl)}`)}
      {mark(r.entry, C.textM, `Entry ${Math.round(r.entry)}`)}
      {mark(r.target, C.green, `T ${Math.round(r.target)}`)}
    </svg>
  );
}
