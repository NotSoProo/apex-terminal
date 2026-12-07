import { useState } from "react";
import { AddStop } from "./AddStop.jsx";
import { accountName } from "../lib/accounts.js";
import { tradeCapital } from "../lib/capital.js";
import { labelOf } from "../lib/instruments.js";
import { amt, px } from "../lib/money.js";
import { dailyIfStopsHit, deltaOf, exposure, exposureOpts, fundedTogether, leanOf, levText as lev, optionOf, overLimits, pctText as pctTxt, stopLocked, thesisLabel, thesisLimits, thesisSide } from "../lib/thesis.js";
import { isOpen, isUsd, platformOf, presetsOf, riskNowOf, stopForRisk } from "../lib/trades.js";
import { Badge, Btn, Card } from "../ui/kit.jsx";
import { C } from "../ui/theme.js";

const DELTAS = [0.25, 0.5, 0.75, 1];
// an idea's leverage, or "—" while every option on it still needs a delta
const levOf = (g, lim = null) => g.gross === 0 && g.noDelta.length ? "—" : lev(g.levNet, lim);
const dailyColor = (share) => share >= 1 ? C.red : share >= 0.8 ? C.amber : undefined;
// the room left under a limit, rounded down (never more than is left): two decimals under 1%, else one
const roomTxt = (x) => `${x < 1 ? (Math.floor(x * 100 + 1e-6) / 100).toFixed(2) : (Math.floor(x * 10 + 1e-6) / 10).toFixed(1)}%`;

/**
 * How much rides on each idea (#54): per idea (DXY, gold, oil, Nifty) and world, what every open stop would lose (any
 * number of trades) against your limit, with the room left under it, how big the positions are against the capital
 * behind them, and the open trades still missing a stop or (options) a delta. A trade at breakeven or better has left.
 * Prop: with several accounts in view (all prop, a firm), the funded ones together, as a % of their combined size;
 * challenges show when you pick that account, on its own. Each account's daily loss limit if every stop hits today.
 */
export function ExposureCard({ trades, allTrades = trades, view = null, settings, capital, kiteLive, disp, propStates = [], onSetStop, onSetDelta }) {
  const [stopping, setStopping] = useState(null);
  const prop = view?.world === "prop", one = prop && view.accounts.length === 1;
  const together = prop && !one ? fundedTogether(view.accounts) : null;
  const inScope = (t) => !prop || (one ? platformOf(t) === view.accounts[0].id : together.ids.has(platformOf(t)));
  // Kite or Offline on its own: your ₹ money is one pot, so the card shows all of it (as the bell does)
  const rupeeOne = !prop && view?.cur === "₹" && view.accounts.length === 1;
  const shown = rupeeOne ? allTrades.filter(t => !isUsd(t) && t.source !== "plan") : trades.filter(inScope);
  const groups = exposure(shown, exposureOpts(settings, capital, kiteLive, together ? { propTotal: together.size } : {}));
  const limits = thesisLimits(settings);
  // a missing stop's one-tap presets: % of the capital behind that trade, as its R in the journal
  const capOf = tradeCapital(settings, capital || { on: () => 0 });
  // Prop: each account in view with something open, its daily limit if every stop hits today
  const daily = propStates.filter(({ acct }) => !prop || (one ? acct.id === view.accounts[0].id : together.ids.has(acct.id))).map(({ acct, st }) => {
    const d = dailyIfStopsHit(shown.filter(t => isOpen(t) && platformOf(t) === acct.id), st);
    return d && { id: acct.id, ...d };
  }).filter(Boolean);
  // open trades on an idea on challenges, left out of the funded accounts together
  const challenges = together ? trades.filter(t => isOpen(t) && !inScope(t) && leanOf(t) && !stopLocked(t)).length : 0;
  if (!groups.length && !daily.length && !challenges) return null;
  const many = new Set(groups.map(g => g.world)).size > 1;
  const worldName = (w) => w === "₹" ? "Kite & Offline" : w === "prop" ? "Prop" : accountName(settings, w);
  // With your capital hidden, a % beside rupees gives it back: the card reads in R then, as the Dashboard does (ST4)
  const inR = disp.mode === "R" || (disp.capHidden && disp.mode === "numbers");
  const riskText = (g) => inR
    ? amt(-g.risk, { ...disp, mode: "R", cur: g.cur, cap: g.capital }, { cur: g.cur })
    : `${amt(-g.risk, { ...disp, cur: g.cur }, { cur: g.cur })}${g.riskPct != null ? ` · ${pctTxt(g.riskPct, limits.riskPct)}` : ""}`;
  // the funded total in dollars (not R: it's the base the % is of), masked when amounts are hidden
  const sub = together ? (together.size > 0
      ? <>Funded accounts together, as a % of their combined {amt(together.size, { ...disp, mode: disp.mode === "hidden" ? "hidden" : "numbers", cur: "$" }, { cur: "$" })}. Pick an account to see it on its own.</>
      : "No live funded account. Pick an account to see it on its own.")
    : one ? `${view.accounts[0].name} on its own, as a % of its size.`
    : rupeeOne ? "Kite and Offline together: your ₹ money is one pot, as a % of all of it."
    : "What every open stop would lose, and how big the positions are against the capital behind them.";

  const missing = (t) => {
    const opt = optionOf(t);
    const needsStop = riskNowOf(t) == null && !stopLocked(t), needsDelta = opt && deltaOf(t) == null; // any stop, first or moved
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
    <Card id="exposure" title="Exposure by idea" sub={sub}>
      <div className="stack" style={{ gap: 4 }} data-exposure>
        {!groups.length && challenges > 0 && <p className="nsf-hint" data-exposure-none>No funded account has an idea open. Challenges show on their own: pick the account.</p>}
        {groups.map(g => {
          const over = overLimits(g, limits), risky = over.risk || over.lev;
          // room left on the idea before your limit: what the next trade on it may risk. Unknown while a trade on it
          // has no stop (its risk isn't 0)
          const left = g.riskPct != null && !over.risk && !g.noStop.length ? Math.max(0, limits.riskPct - g.riskPct) : null;
          return (
            <div key={g.key} className="list-row" data-exposure-row={g.key} style={{ flexWrap: "wrap", alignItems: "flex-start", gap: 6, borderLeft: risky ? `3px solid ${over.risk ? C.red : C.amber}` : undefined, paddingLeft: risky ? 10 : undefined }}>
              <div style={{ flex: "1 1 200px", minWidth: 0 }}>
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  <span className="row-title">{thesisLabel(g.thesis, g.sign)}</span>
                  <span className="row-meta">{thesisSide(g.thesis, g.sign)}</span>
                  {g.hedged && <Badge color={C.blue}>hedged</Badge>}
                  {many && <Badge color={C.textD}>{worldName(g.world)}</Badge>}
                </div>
                <div className="row-meta tnum">{g.trades.length} open</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="tnum" data-exposure-risk style={{ fontSize: 14, fontWeight: 650, color: over.risk ? C.red : undefined }}>
                  {riskText(g)}{g.noStop.length ? ` + ${g.noStop.length} unknown` : ""}
                </div>
                <div className="row-meta" data-exposure-room>if every stop hits{over.risk ? ` · over your ${limits.riskPct}%` : left != null ? ` · ${roomTxt(left)} left of your ${limits.riskPct}%` : !over.risk && g.noStop.length ? ` · room unknown: ${g.noStop.length} without a stop` : ""}</div>
                <div className="tnum" data-exposure-lev style={{ fontSize: 13, color: over.lev ? C.amber : undefined }}>
                  {levOf(g, limits.lev[g.thesis])} leverage{g.hedged ? ` · ${lev(g.levGross)} gross` : ""}{g.noDelta.length ? ` + ${g.noDelta.length} option${g.noDelta.length === 1 ? "" : "s"} without a delta` : ""}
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
                {x.unknown ? "— · add today's daily loss level" : <>{amt(x.used, { ...disp, cur: "$", cap: x.size }, { cur: "$" })} of {amt(x.of, { ...disp, cur: "$", cap: x.size }, { cur: "$" })} · {Math.round(x.share * 100)}% {x.level ? "of the day's room to the firm's line" : `of your ${x.pct}%`}</>}{x.noStop ? ` + ${x.noStop} without a stop` : ""}
              </span>
            </div>
          ))}
        </div>}
      </div>
    </Card>
  );
}

