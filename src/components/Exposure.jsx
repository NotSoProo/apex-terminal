import { useState } from "react";
import { AddStop } from "./AddStop.jsx";
import { accountName } from "../lib/accounts.js";
import { tradeCapital } from "../lib/capital.js";
import { labelOf } from "../lib/instruments.js";
import { amt, px } from "../lib/money.js";
import { exposure, optionOf, overLimits, thesisLabel, thesisLimits, thesisSide, leanOf, worldKey } from "../lib/thesis.js";
import { isOwnUsdTrade, isUsd, platformOf, presetsOf, riskOf, stopForRisk } from "../lib/trades.js";
import { today } from "../lib/dates.js";
import { Badge, Btn, Card } from "../ui/kit.jsx";
import { C } from "../ui/theme.js";

const DELTAS = [0.25, 0.5, 0.75, 1];
// one decimal, rounded half up past float noise (0.7499999 is 0.75: 0.8)
const one = (x) => (Math.round(x * 10 + 1e-6) / 10).toFixed(1);
const lev = (x) => x == null ? "—" : `${x < 10 ? one(x) : Math.round(x)}×`;
const pctTxt = (p) => p == null ? "—" : `${p < 10 ? one(p) : Math.round(p)}%`;

/**
 * How much rides on each idea (#54): per idea (DXY, gold, oil, Nifty) and world, what every open stop would lose and
 * how big the positions are against the capital behind them, today's trades on it against your limit, and the open
 * trades still missing a stop or (options) a delta. On prop, each account's daily loss limit if every stop hits today.
 */
export function ExposureCard({ trades, allTrades = trades, settings, capital, kiteLive, disp, propStates = [], onSetStop, onSetDelta }) {
  const [stopping, setStopping] = useState(null);
  const capOf = tradeCapital(settings, capital);
  const live = new Map((kiteLive?.positions || []).map(p => [p.sym, p.last]));
  // one pool of capital per prop account, per own $ account, and for your ₹ accounts per capital (Kite and Offline
  // share one unless you've split it): counted once
  const poolOf = (t) => isUsd(t) && !isOwnUsdTrade(t) ? `prop:${platformOf(t)}` : capital?.of ? capital.of(platformOf(t)) : capital;
  const groups = exposure(trades, { capOf, poolOf, liveOf: (t) => platformOf(t) === "Kite" ? live.get(t.stockName) ?? null : null });
  const limits = thesisLimits(settings);
  const day = today();
  // today's trades in a world leaning one way on an idea (open or closed), against your trades a day on one idea
  const todayOn = (world, thesis, sign) => allTrades.filter(t => t.date === day && !t.carriedIn && worldKey(t) === world && leanOf(t)?.thesis === thesis && leanOf(t)?.sign === sign).length;
  // Prop: each account with something open, its daily limit if every stop hits today
  const daily = propStates.map(({ acct, st }) => {
    const open = trades.filter(t => t.status === "Open" && platformOf(t) === acct.id);
    if (!open.length || !(st?.dailyAmt > 0)) return null;
    const risk = open.reduce((v, t) => v + (riskOf(t) || 0), 0), noStop = open.filter(t => riskOf(t) == null).length;
    // the day's result if every open stop hits: what's closed today (a profit gives room), less every stop
    const used = Math.max(0, risk - (st.todayPnl || 0));
    return { id: acct.id, used, of: st.dailyAmt, share: used / st.dailyAmt, noStop, pct: st.rules?.daily, size: st.size };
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
    <Card title="Exposure by idea" sub="What every open stop would lose, and how big the positions are against the capital behind them.">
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
                  {g.gross === 0 && g.noDelta.length ? "—" : lev(g.levNet)} leverage{g.hedged ? ` · ${lev(g.levGross)} gross` : ""}{g.noDelta.length ? ` + ${g.noDelta.length} option${g.noDelta.length === 1 ? "" : "s"} without a delta` : ""}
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
              <span className="tnum" style={{ marginLeft: "auto", textAlign: "right", color: x.share >= 1 ? C.red : x.share >= 0.8 ? C.amber : undefined, fontWeight: 600 }}>
                {amt(x.used, { ...disp, cur: "$", cap: x.size }, { cur: "$" })} of {amt(x.of, { ...disp, cur: "$", cap: x.size }, { cur: "$" })} · {Math.round(x.share * 100)}% of your {x.pct}%{x.noStop ? ` + ${x.noStop} without a stop` : ""}
              </span>
            </div>
          ))}
        </div>}
      </div>
    </Card>
  );
}
