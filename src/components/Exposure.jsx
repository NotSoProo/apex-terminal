import { useState } from "react";
import { AddStop } from "./AddStop.jsx";
import { accountName } from "../lib/accounts.js";
import { labelOf } from "../lib/instruments.js";
import { amt, px } from "../lib/money.js";
import { dailyIfStopsHit, enteredOn, exposure, exposureOpts, levText as lev, nth, optionOf, overLimits, pctText as pctTxt, thesisLabel, thesisLimits, thesisSide, leanOf, worldKey } from "../lib/thesis.js";
import { isOpen, isUsd, platformOf, presetsOf, riskOf, stopForRisk } from "../lib/trades.js";
import { today } from "../lib/dates.js";
import { Badge, Btn, Card } from "../ui/kit.jsx";
import { C } from "../ui/theme.js";

const DELTAS = [0.25, 0.5, 0.75, 1];
// an idea's leverage, or "—" while every option on it still needs a delta
const levOf = (g) => g.gross === 0 && g.noDelta.length ? "—" : lev(g.levNet);
const dailyColor = (share) => share >= 1 ? C.red : share >= 0.8 ? C.amber : undefined;

/**
 * How much rides on each idea (#54): per idea (DXY, gold, oil, Nifty) and world, what every open stop would lose and
 * how big the positions are against the capital behind them, today's trades on it against your limit, and the open
 * trades still missing a stop or (options) a delta. On prop, each account's daily loss limit if every stop hits today.
 */
export function ExposureCard({ trades, allTrades = trades, settings, capital, kiteLive, disp, propStates = [], onSetStop, onSetDelta }) {
  const [stopping, setStopping] = useState(null);
  const opts = exposureOpts(settings, capital, kiteLive), capOf = opts.capOf;
  const groups = exposure(trades, opts);
  const limits = thesisLimits(settings);
  const day = today();
  // today's trades in a world leaning one way on an idea (open or closed; not plans), against your trades a day on one
  const todayOn = (world, thesis, sign) => enteredOn(allTrades, day, world, thesis, sign);
  // Prop: each account with something open, its daily limit if every stop hits today
  const daily = propStates.map(({ acct, st }) => {
    const d = dailyIfStopsHit(trades.filter(t => isOpen(t) && platformOf(t) === acct.id), st);
    return d && { id: acct.id, ...d };
  }).filter(Boolean);
  if (!groups.length && !daily.length) return null;
  const many = new Set(groups.map(g => g.world)).size > 1;
  const worldName = (w) => w === "₹" ? "Kite & Offline" : w === "prop" ? "Prop" : accountName(settings, w);
  const money = (g, n) => amt(n, { ...disp, cur: g.cur, cap: g.capital }, { cur: g.cur });

  const missing = (t) => {
    const opt = optionOf(t);
    const needsStop = riskOf(t) == null, needsDelta = opt && !(+t.delta > 0);
    if (!needsStop && !needsDelta) return null;
    const cap = capOf(t);
    return (
      <div key={t.id} className="list-row" data-exposure-missing={t.id} style={{ flexWrap: "wrap", gap: 8, paddingLeft: 0 }}>
        <span className="row-meta tnum" style={{ flex: "1 1 160px" }}>{labelOf(t)} · {t.direction} {+t.openQty || +t.qty} @ {px(t.entry, isUsd(t))}{needsStop ? " · no stop: risk unknown" : ""}{needsDelta ? " · delta?" : ""}</span>
        {needsDelta && onSetDelta && <div className="row" role="group" aria-label={`Delta for ${labelOf(t)}`} style={{ gap: 6, flexWrap: "wrap" }}>
          {DELTAS.map(d => <Btn key={d} size="sm" variant="ghost" onClick={() => onSetDelta(t.id, d)}>{d}</Btn>)}
        </div>}
        {needsStop && onSetStop && stopping !== t.id && <div className="row" role="group" aria-label={`Stop for ${labelOf(t)}`} style={{ gap: 6, flexWrap: "wrap" }}>
          {presetsOf(settings).map(p => [p, stopForRisk(t, p, cap)]).filter(([, s]) => s != null).map(([p, s]) =>
            <Btn key={p} size="sm" variant="ghost" aria-label={`Stop that risked ${p}% of capital`} onClick={() => onSetStop(t.id, String(s))}>{p}%</Btn>)}
          <Btn size="sm" variant="quiet" data-add-stop-btn onClick={() => setStopping(t.id)}>Type it</Btn>
        </div>}
        {stopping === t.id && <AddStop t={t} autoFocus onSave={(id, v) => { onSetStop(id, v); setStopping(null); }} onCancel={() => setStopping(null)} />}
      </div>
    );
  };

  return (
    <Card id="exposure" title="Exposure by idea" sub="What every open stop would lose, and how big the positions are against the capital behind them.">
      <div className="stack" style={{ gap: 4 }} data-exposure>
        {groups.map(g => {
          const over = overLimits(g, limits), n = todayOn(g.world, g.thesis, g.sign), overN = n > limits.trades;
          const risky = over.risk || over.lev || overN;
          return (
            <div key={g.key} className="list-row" data-exposure-row={g.key} style={{ flexWrap: "wrap", alignItems: "flex-start", gap: 6, borderLeft: risky ? `3px solid ${over.risk ? C.red : C.amber}` : undefined, paddingLeft: risky ? 10 : undefined }}>
              <div style={{ flex: "1 1 200px", minWidth: 0 }}>
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  <span className="row-title">{thesisLabel(g.thesis, g.sign)}</span>
                  <span className="row-meta">{thesisSide(g.thesis, g.sign)}</span>
                  {g.hedged && <Badge color={C.blue}>hedged</Badge>}
                  {many && <Badge color={C.textD}>{worldName(g.world)}</Badge>}
                </div>
                <div className="row-meta tnum">{g.trades.length} open · {n} today{overN ? ` · over your ${limits.trades} a day` : ` of your ${limits.trades}`}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="tnum" data-exposure-risk style={{ fontSize: 14, fontWeight: 650, color: over.risk ? C.red : undefined }}>
                  {money(g, -g.risk)}{g.riskPct != null && disp.mode !== "R" ? ` · ${pctTxt(g.riskPct)}` : ""}{g.noStop.length ? ` + ${g.noStop.length} unknown` : ""}
                </div>
                <div className="row-meta">if every stop hits{over.risk ? ` · over your ${limits.riskPct}%` : ""}</div>
                <div className="tnum" data-exposure-lev style={{ fontSize: 13, color: over.lev ? C.amber : undefined }}>
                  {levOf(g)} leverage{g.hedged ? ` · ${lev(g.levGross)} gross` : ""}{g.noDelta.length ? ` + ${g.noDelta.length} option${g.noDelta.length === 1 ? "" : "s"} without a delta` : ""}
                  {over.lev ? ` · over your ${limits.lev[g.thesis]}×` : ""}
                </div>
              </div>
              {g.trades.map(missing)}
            </div>
          );
        })}
        {daily.length > 0 && <div className="stack" style={{ gap: 4, marginTop: groups.length ? 8 : 0 }}>
          <div className="row-meta" style={{ fontWeight: 600 }}>Daily loss limit if every stop hits today</div>
          {daily.map(x => (
            <div key={x.id} className="list-row" data-exposure-daily={x.id} style={{ gap: "2px 8px", flexWrap: "wrap" }}>
              <span className="row-title" style={{ flex: "0 0 auto", whiteSpace: "nowrap" }}>{accountName(settings, x.id)}</span>
              <span className="tnum" style={{ marginLeft: "auto", textAlign: "right", color: dailyColor(x.share), fontWeight: 600 }}>
                {amt(x.used, { ...disp, cur: "$", cap: x.size }, { cur: "$" })} of {amt(x.of, { ...disp, cur: "$", cap: x.size }, { cur: "$" })} · {Math.round(x.share * 100)}% of your {x.pct}%{x.noStop ? ` + ${x.noStop} without a stop` : ""}
              </span>
            </div>
          ))}
        </div>}
      </div>
    </Card>
  );
}

/**
 * Before you take a trade (#54): the idea it leans on, with what's already open on it, before → after: the risk if
 * every stop hits, the leverage, and its place among today's trades on that idea, against your limits. Nothing for a
 * trade that leans on none of the four. On a prop account with other trades open, its daily loss limit if every stop
 * hits today, this one included (the calculator's own room counts closed trades only).
 *   trade      the trade the calculator would log (its fields); null while it isn't sized yet
 *   propState  { acct, st } for a prop account
 */
export function ThesisAfter({ trade, trades, settings, capital, disp, propState = null }) {
  if (!trade) return null;
  const t = { id: "__calc", status: "Open", date: today(), ...trade };
  const real = trades.filter(x => x.source !== "plan" && x.id !== t.id);
  const lean = leanOf(t);
  let idea = null;
  if (lean) {
    const opts = exposureOpts(settings, capital), world = worldKey(t), key = `${world}|${lean.thesis}`;
    const before = exposure(real, opts).find(g => g.key === key) || null;
    const after = exposure([...real, t], opts).find(g => g.key === key);
    const limits = thesisLimits(settings), n = enteredOn(real, today(), world, lean.thesis, lean.sign) + 1;
    idea = { key, before, after, limits, n, over: overLimits(after, limits), overN: n > limits.trades, hedge: !!before && before.sign !== lean.sign };
  }
  const others = propState ? real.filter(x => isOpen(x) && platformOf(x) === propState.acct.id) : [];
  const daily = others.length ? dailyIfStopsHit([...others, t], propState.st) : null;
  if (!idea && !daily) return null;
  const risky = idea && (idea.over.risk || idea.over.lev || idea.overN);
  const edge = idea?.over.risk || daily?.share >= 1 ? C.red : risky || daily?.share >= 0.8 ? C.amber : null;
  // a line: what it is on the left, the figures on the right (only the figures in the number font)
  const line = (k, label, value, color) => (
    <div className="between" data-after={k} style={{ gap: "2px 10px", flexWrap: "wrap", alignItems: "baseline", fontSize: 13, color }}>
      <span className={color ? undefined : "muted"}>{label}</span>
      <span style={{ textAlign: "right", marginLeft: "auto" }}>{value}</span>
    </div>
  );
  const limit = (over, text) => <span className="faint" style={{ fontSize: 12 }}>{over ? ` · over your ${text}` : ` · your limit ${text}`}</span>;
  return (
    <div className="inset stack" data-thesis-after={idea?.key || ""} style={{ gap: 6, borderLeft: edge ? `3px solid ${edge}` : undefined }}>
      {idea && <>
        <div>
          <div className="nsf-stat-label">After this trade, on one idea</div>
          <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 2 }}>
            <span className="row-title">{thesisLabel(lean.thesis, lean.sign)}</span>
            <span className="row-meta" style={{ marginTop: 0 }}>{thesisSide(lean.thesis, lean.sign)} · {idea.before ? `${idea.before.trades.length} open on it` : "nothing else open on it"}</span>
            {idea.hedge && <Badge color={C.blue}>hedge</Badge>}
          </div>
        </div>
        {line("risk", "Risk if every stop hits", <>
          <span className="tnum">{idea.before ? `${pctTxt(idea.before.riskPct)} → ` : ""}<b>{pctTxt(idea.after.riskPct)}</b></span>{idea.after.noStop.length ? ` + ${idea.after.noStop.length} unknown` : ""}
          {limit(idea.over.risk, `${idea.limits.riskPct}%`)}
        </>, idea.over.risk ? C.red : undefined)}
        {line("lev", "Leverage", <>
          <span className="tnum">{idea.before ? `${levOf(idea.before)} → ` : ""}<b>{levOf(idea.after)}</b></span>{idea.after.hedged ? <> net · <span className="tnum">{lev(idea.after.levGross)}</span> gross</> : ""}
          {idea.after.noDelta.length ? ` + ${idea.after.noDelta.length} option${idea.after.noDelta.length === 1 ? "" : "s"} without a delta` : ""}
          {idea.over.lev ? limit(true, `${idea.limits.lev[lean.thesis]}×`) : ""}
        </>, idea.over.lev ? C.amber : undefined)}
        {line("count", "Today on this idea", <><b>{nth(idea.n)}</b> trade{limit(idea.overN, `${idea.limits.trades} a day`)}</>, idea.overN ? C.amber : undefined)}
        {idea.hedge && <div className="nsf-hint">Against your open {thesisLabel(lean.thesis, idea.before.sign)}: the leverage nets off, but both stops count in the risk.</div>}
      </>}
      {daily && <div style={{ borderTop: idea ? `1px solid ${C.border}` : undefined, paddingTop: idea ? 6 : 0 }}>
        {line("daily", `${accountName(settings, propState.acct.id)}'s daily limit if every stop hits today, this one too`, <>
          <span className="tnum"><b>{amt(daily.used, { ...disp, cur: "$", cap: daily.size }, { cur: "$" })}</b> of {amt(daily.of, { ...disp, cur: "$", cap: daily.size }, { cur: "$" })}</span> · {Math.round(daily.share * 100)}% of your {daily.pct}%{daily.noStop ? ` + ${daily.noStop} without a stop` : ""}
        </>, dailyColor(daily.share))}
      </div>}
    </div>
  );
}
