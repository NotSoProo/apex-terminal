import { useState, useEffect } from "react";
import { AddStop } from "../components/AddStop.jsx";
import { ConfidenceBadge } from "../components/Plans.jsx";
import { OptionsCalc } from "./OptionsCalc.jsx";
import { worldAccounts } from "../lib/accounts.js";
import { accountCapital, overDefault } from "../lib/capital.js";
import { riskOn } from "../lib/risk.js";
import { MARKETS_INR, MARKETS_USD, USD_MULTIPLIERS, CONTRACT_MULTIPLIERS, WHOLE_LOT_MARKETS } from "../lib/constants.js";
import { today } from "../lib/dates.js";
import { px, amt } from "../lib/money.js";
import { store } from "../lib/storage.js";
import { platformOf, netOf, isClosed, isOpen, calcMetrics, noStopOf, stopNowOf } from "../lib/trades.js";
import { stopLocked } from "../lib/thesis.js";
import { usePersisted } from "../ui/hooks.js";
import { Btn, Chip, Segmented, Card, Stat, Alert, Empty, Input, Select, Group } from "../ui/kit.jsx";
import { C, tone } from "../ui/theme.js";

export function Calculator({ settings, setSettings, trades, disp, capital, pledged = 0, isMobile, ddScale = 1, onLogTrade, onLockPlan, openAccounts, onSetStop }) {
  const [calcMode, setCalcMode] = usePersisted("nsf_calc_tab", "size");
  const accounts = worldAccounts(settings, "personal"); // prop accounts size in the Prop world's calculator
  const [platformRaw, setPlatform] = useState(() => { let p = store.get("nsf_calc_platform", "Kite"); if (p === "AB") p = "Kite"; return p; });
  const acct = accounts.find(a => a.id === platformRaw) || accounts.find(a => a.id === "Kite") || accounts[0];
  const platform = acct.id;
  const propOf = (id) => accounts.find(a => a.id === id)?.cur === "$";
  // Options have their own tab now (sized from your futures levels); an old "options" choice here reads as futures
  const [tradeTypeRaw, setTradeType] = usePersisted("nsf_calc_tradetype", "futures");
  const tradeType = tradeTypeRaw === "stocks" ? "stocks" : "futures";
  const [mode, setMode] = usePersisted("nsf_calc_mode", "auto");
  const [c, setC] = useState(() => {
    const def = {
      entry: "", sl: "", target: "", riskPct: "", rr: 3, // riskPct "": the account's own risk per trade
      market: "MCX Gold Mini", direction: "Long", multiplier: CONTRACT_MULTIPLIERS["MCX Gold Mini"], marginPerLot: "",
      manualLots: "", stockName: "", customMarket: "", customMult: 1,
    };
    const s = store.get("nsf_calc_state", null);
    const v = s && typeof s === "object" ? { ...def, ...s, customMult: s.customMult ?? s.exnessCustomMult ?? 1 } : def;
    if (v.riskPct !== "" && +v.riskPct === +(settings.defaultRiskPct ?? 1)) v.riskPct = ""; // the old saved default: follow the account now
    // a market left over from the old options type falls back to the first futures market
    return / Options$/.test(v.market || "") || /^(Nifty|BankNifty|Stock) \d/.test(v.market || "") ? { ...v, market: MARKETS_INR[0], multiplier: CONTRACT_MULTIPLIERS[MARKETS_INR[0]] } : v;
  });
  useEffect(() => { store.set("nsf_calc_state", c); }, [c]);
  useEffect(() => { store.set("nsf_calc_platform", platform); }, [platform]);
  const up = (patch) => setC(prev => ({ ...prev, ...patch }));

  const onTradeTypeChange = (type) => {
    setTradeType(type);
    if (type === "stocks") up({ market: "Stocks", multiplier: 1 });
    else up({ market: MARKETS_INR[0], multiplier: CONTRACT_MULTIPLIERS[MARKETS_INR[0]] });
  };
  const onMarketChange = (mkt) => {
    const mult = propOf(platform) ? USD_MULTIPLIERS[mkt] ?? 1 : CONTRACT_MULTIPLIERS[mkt] ?? 1;
    up({ market: mkt, multiplier: mult, stockName: "", customMarket: "" });
  };
  const onPlatformChange = (p) => {
    const wasUsd = propOf(platform), nowUsd = propOf(p);
    setPlatform(p);
    up({ riskPct: "" }); // each account sizes at its own risk
    if (wasUsd === nowUsd) return; // same currency — keep the market
    if (nowUsd) { up({ market: "XAU/USD (Gold)", multiplier: USD_MULTIPLIERS["XAU/USD (Gold)"], stockName: "", customMarket: "" }); setTradeType("futures"); }
    else up({ market: MARKETS_INR[0], multiplier: CONTRACT_MULTIPLIERS[MARKETS_INR[0]], stockName: "", customMarket: "" });
  };

  // ── Derived ──
  const isProp = acct.cur === "$";
  const isStocksCalc = c.market === "Stocks";
  const isStockFut = c.market === "Stock Futures";
  const isCustom = c.market === "Custom";
  // Capital in the account's own currency: your personal capital at the start of today (₹), the base the journal then
  // judges the trade's risk and R on (today's closed P&L counts from tomorrow), or the prop account's size ($)
  const { dayStart } = accountCapital(settings, capital, platform);
  const capAcct = dayStart + (platform === "Kite" ? pledged : 0); // Kite: plus the margin your pledged holdings give
  const cur = isProp ? "$" : "₹";
  // Your risk for this account (Accounts & capital), halved or quartered in drawdown mode; a chip overrides it here
  const yours = +(riskOn(settings, acct).per * (isProp ? 1 : ddScale)).toFixed(3);
  const ownRisk = c.riskPct === "" || c.riskPct == null;
  const riskPct = ownRisk ? yours : +c.riskPct || 0;
  const riskBudget = capAcct * riskPct / 100;
  const mult = isProp ? (isCustom ? (+c.customMult || 1) : (USD_MULTIPLIERS[c.market] || +c.multiplier || 1)) : (+c.multiplier || 0);
  const entry = +c.entry || 0, stop = +c.sl || 0;
  const direction = c.direction;
  const isLong = direction === "Long";
  const perUnitRisk = entry && stop ? Math.abs(entry - stop) : 0;
  const stopWrongSide = entry > 0 && stop > 0 && (isLong ? stop >= entry : stop <= entry);
  const riskPerLot = perUnitRisk * mult;
  const needsWholeLot = WHOLE_LOT_MARKETS.includes(c.market);
  const roundLot = (n) => (n - Math.floor(n)) >= 0.75 ? Math.ceil(n) : Math.floor(n);
  const rawQty = riskPerLot > 0 ? riskBudget / riskPerLot : 0;
  const qtyAuto = needsWholeLot ? roundLot(rawQty) : Math.floor(rawQty * 100) / 100;
  const qty = mode === "auto" ? qtyAuto : (+c.manualLots || 0);
  const ready = qty > 0 && riskPerLot > 0 && !stopWrongSide;
  const actualRisk = qty * riskPerLot;
  const actualRiskPct = capAcct > 0 ? actualRisk / capAcct * 100 : 0;
  // An account you own part of (Offline): the whole position is sized at your risk; your share of it is what you lose
  const share = acct.kind === "broker" && +acct.share > 0 && +acct.share < 100 ? +acct.share / 100 : 1;
  const defRisk = yours, maxRisk = settings.maxRiskPct || 2.5;
  // amber where the journal would flag it once logged: past 20% over your risk per trade (overDefault)
  const riskColor = actualRiskPct > maxRisk ? C.red : overDefault(actualRiskPct, { def: defRisk, max: maxRisk }) ? C.amber : C.green;

  const marginPerLot = +c.marginPerLot || 0;
  const notional = qty * mult * entry;
  const capitalReq = marginPerLot > 0 ? qty * marginPerLot : notional;
  const leverage = marginPerLot > 0 && qty > 0 ? notional / (qty * marginPerLot) : null;

  const targetPx = +c.target || 0;
  const rrFromTarget = perUnitRisk > 0 && targetPx > 0 && entry ? Math.abs(targetPx - entry) / perUnitRisk : 0;
  const effectiveRR = targetPx ? rrFromTarget : +c.rr || 0;
  const calcTarget = targetPx || (perUnitRisk > 0 && entry ? (isLong ? entry + perUnitRisk * effectiveRR : entry - perUnitRisk * effectiveRR) : 0);
  const oneR = perUnitRisk > 0 && entry ? (isLong ? entry + perUnitRisk : entry - perUnitRisk) : 0;
  const partial = calcTarget ? entry + (calcTarget - entry) * 0.6 : 0;
  const multLocked = WHOLE_LOT_MARKETS.includes(c.market) && !isStockFut;

  // ── Open risk + today (this account) ──
  const openTrades = trades.filter(t => isOpen(t) && platformOf(t) === platform);
  // at the stop where it stands now (trailed, or at breakeven: nothing) — what's actually still at risk
  const openRisk = openTrades.reduce((a, t) => a + (stopLocked(t) ? 0 : calcMetrics({ ...t, stopLoss: stopNowOf(t) }).riskAmt), 0);
  const openRiskPct = capAcct > 0 ? openRisk / capAcct * 100 : 0;
  const newTotalRiskPct = openRiskPct + (ready ? actualRiskPct : 0);
  // A position without a stop is unknown risk, not zero: said so in amber, with its stop a tap away (LG1)
  const noStop = noStopOf(openTrades).filter(t => !(+stopNowOf(t) > 0)); // a stop moved to or past the entry is a stop
  const allUnknown = noStop.length > 0 && noStop.length === openTrades.length;
  const [addingStops, setAddingStops] = useState(false);
  const todayNet = trades.filter(t => isClosed(t) && platformOf(t) === platform && t.exitDate === today()).reduce((a, t) => a + netOf(t), 0);
  const dailyLimit = +settings.dailyDDLimit > 0 ? +settings.dailyDDLimit : 3;
  // on the day's base without pledged margin (#84 3e): borrowed collateral sizes trades, never widens a loss limit
  const dailyRoom = dayStart * dailyLimit / 100 + Math.min(0, todayNet);
  const sameMarketOpen = openTrades.filter(t => t.market === c.market).length;
  const cd = { ...disp, cur, cap: capAcct };
  const m$ = (n, o) => amt(n, cd, { cur, ...o });

  const tradeFields = () => {
    const name = c.stockName || (isCustom ? c.customMarket : "") || c.market;
    return {
      platform, instrument: name, market: c.market, multiplier: mult,
      direction, entry: c.entry, stopLoss: c.sl,
      target: calcTarget > 0 ? String(Math.round(calcTarget * 100) / 100) : "",
      qty: String(needsWholeLot ? qty : qty.toFixed(2)), isOption: false,
    };
  };
  const logThisTrade = () => onLogTrade(tradeFields());
  const lockPlan = () => {
    const f = tradeFields();
    onLockPlan({ ...f, stockName: f.instrument, cur, confidence: c.confidence || "" });
    up({ confidence: "" });
  };
  const lotWord = isStocksCalc ? "shares" : "lots";
  const qtyText = needsWholeLot ? String(qty) : qty.toFixed(2);

  const results = (
    <div className="stack" style={{ gap: 16 }}>
      <Card toneColor={ready ? C.accent : undefined}>
        {ready ? (
          <>
            <div className="between" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
              <div>
                <div className="nsf-stat-label">{mode === "auto" ? "Position size" : "Your size"}</div>
                <div className="tnum" style={{ fontSize: 52, fontWeight: 750, color: C.accent, lineHeight: 1.05, marginTop: 4 }}>{qtyText}<span style={{ fontSize: 18, color: C.textM, fontWeight: 600, marginLeft: 8 }}>{lotWord}</span></div>
                {mode === "auto" && needsWholeLot && Math.abs(rawQty - qty) > 0.001 && <div className="nsf-hint tnum">exact {rawQty.toFixed(2)} → rounded {qty > rawQty ? "up" : "down"}</div>}
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="nsf-stat-label">Risk</div>
                <div className="tnum" style={{ fontSize: 24, fontWeight: 700, color: riskColor }}>{m$(actualRisk)}</div>
                <div className="tnum" style={{ fontSize: 13, color: riskColor }}>{actualRiskPct.toFixed(2)}% <span className="faint">of {disp.capHidden || disp.mode === "hidden" ? `${acct.name}'s capital` : m$(capAcct)}</span></div>
                {share < 1 && <div style={{ fontSize: 12, marginTop: 2 }} className="faint" data-share-risk>your {Math.round(share * 100)}%: <span className="tnum">{m$(actualRisk * share)}</span></div>}
              </div>
            </div>
            {actualRiskPct > maxRisk && <Alert color={C.red} style={{ marginTop: 14 }}><b>Over your {maxRisk}% max.</b> Cut the size before you enter.</Alert>}
          </>
        ) : (
          <Empty icon="calc" title={stopWrongSide ? "Stop is on the wrong side" : qty <= 0 && riskPerLot > 0 ? "Stop too wide for this risk" : "Enter entry and stop"}>
            {stopWrongSide ? `For a ${direction.toLowerCase()} the stop must be ${isLong ? "below" : "above"} entry.` : qty <= 0 && riskPerLot > 0 ? `One ${lotWord === "shares" ? "share" : "lot"} risks ${m$(riskPerLot)} — more than your ${riskPct}% budget of ${m$(riskBudget)}.` : capAcct > 0 ? `Sizing ${riskPct}% of ${disp.capHidden ? `${acct.name}'s capital at today's start` : `${m$(capAcct)} on ${acct.name}${acct.kind === "prop" ? "" : capAcct > dayStart ? ` (its capital at today's start ${m$(dayStart)} + ${m$(capAcct - dayStart)} pledged margin)` : " (its capital at today's start)"}`}.${share < 1 ? ` The whole position; ${Math.round(share * 100)}% of it is yours.` : ""}` : <>Set {acct.kind === "prop" ? `${acct.name}'s account size` : `${acct.name}'s starting capital`} in <button type="button" className="link-btn" onClick={openAccounts}>Accounts &amp; capital</button> first.</>}
          </Empty>
        )}
      </Card>

      {ready && (
        <div className="g2-fixed" style={{ gap: 8 }}>
          <div className="inset"><Stat size="sm" label="Target profit" value={calcTarget > 0 ? m$(actualRisk * effectiveRR, { signed: true }) : "—"} color={C.green} sub={calcTarget > 0 ? `@ ${px(calcTarget, isProp)} · 1:${+effectiveRR.toFixed(1)}${capAcct > 0 ? ` · +${+(actualRisk * effectiveRR / capAcct * 100).toFixed(1)}R` : ""}${share < 1 ? ` · your ${Math.round(share * 100)}% ${m$(actualRisk * effectiveRR * share)}` : ""}` : null} /></div>
          <div className="inset" data-stat="contract"><Stat size="sm" label={isProp ? "Notional" : marginPerLot > 0 ? "Margin needed" : "Contract value"} value={m$(capitalReq)}
            sub={leverage ? `contract value ${m$(notional)} · ${leverage.toFixed(1)}× leverage` : isProp ? "prop leverage applies" : "enter the margin per lot to see what it ties up"} /></div>
          <div className="inset"><Stat size="sm" label="1R level" value={oneR > 0 ? px(oneR, isProp) : "—"} color={C.green} sub="Move stop to breakeven here" /></div>
          <div className="inset"><Stat size="sm" label="60% partial" value={partial > 0 ? px(partial, isProp) : "—"} color={C.amber} sub="First scale-out level" /></div>
        </div>
      )}

      <div className="g2-fixed" style={{ gap: 8 }}>
        <div className="inset" data-open-risk style={{ border: `1px solid ${newTotalRiskPct > maxRisk ? C.red + "70" : noStop.length ? C.amber + "70" : "transparent"}` }}>
          <Stat size="sm" label={`Open risk · ${acct.name}`}
            value={<>{allUnknown ? "Unknown" : `${openRiskPct.toFixed(1)}%${noStop.length ? "+" : ""}`}{ready && <span style={{ color: C.accent }}> + {actualRiskPct.toFixed(1)}%</span>}</>}
            color={newTotalRiskPct > maxRisk ? C.red : noStop.length || newTotalRiskPct > maxRisk * 0.7 ? C.amber : C.text}
            sub={<>
              {noStop.length > 0 && <>{onSetStop
                ? <button type="button" className="link-btn" data-no-stop={noStop.length} aria-expanded={addingStops} style={{ color: C.amber }} onClick={() => setAddingStops(v => !v)}>{noStop.length} open, no stop: risk unknown</button>
                : <span data-no-stop={noStop.length} style={{ color: C.amber }}>{noStop.length} open, no stop: risk unknown</span>}<br /></>}
              {allUnknown && !ready ? null : newTotalRiskPct > maxRisk ? `${noStop.length ? "at least " : ""}${newTotalRiskPct.toFixed(1)}% total — over ${maxRisk}%` : `${noStop.length ? "at least " : ""}${newTotalRiskPct.toFixed(1)}% total`}{sameMarketOpen > 0 ? `${allUnknown && !ready ? "" : " · "}${sameMarketOpen} ${c.market.replace("MCX ", "")} already open` : ""}
            </>} />
        </div>
        <div className="inset">
          <Stat size="sm" label={`Today · ${acct.name}`} value={todayNet === 0 ? "—" : amt(todayNet, cd, { signed: true })} color={tone(todayNet)} sub={<>{amt(Math.max(0, dailyRoom), cd)} left of {acct.name}'s {dailyLimit}% daily limit</>} />
        </div>
      </div>

      {addingStops && noStop.length > 0 && onSetStop && (
        <Card title="Add the stops" sub="Each position's risk counts in the total once it has a stop. The journal keeps it when the trade closes." toneColor={C.amber}>
          <div className="stack" style={{ gap: 12 }}>
            {noStop.map((t, i) => <AddStop key={t.id} t={t} onSave={onSetStop} autoFocus={i === 0} />)}
          </div>
        </Card>
      )}

      {ready && (
        <Card title="Lock a plan" sub="Before you enter: the plan is saved with its time, so the journal can compare it with what you do.">
          <Group label="Confidence" hint="How sure you are of this setup. Later the dashboard shows whether your high-confidence trades really do better.">
            <div className="row" style={{ gap: 6 }}>
              {[1, 2, 3, 4, 5].map(n => <Chip key={n} className="square" on={+c.confidence === n} onClick={() => up({ confidence: +c.confidence === n ? "" : n })}><span className="tnum">{n}</span></Chip>)}
              {+c.confidence > 0 && <ConfidenceBadge n={c.confidence} />}
            </div>
          </Group>
          <Btn variant="accent" size="lg" block icon="target" onClick={lockPlan} style={{ marginTop: 14 }}>Lock plan · {qtyText} {lotWord}</Btn>
        </Card>
      )}
      <Btn variant={ready ? "ghost" : "primary"} size="lg" block icon="plus" onClick={logThisTrade} disabled={!ready}>{ready ? `Log as a trade instead · ${qtyText} ${lotWord}` : "Log this trade"}</Btn>
    </div>
  );

  return (
    <div className="stack" style={{ gap: 16 }}>
      <Segmented label="Calculator" variant="accent" options={[["size", "Position size"], ["options", "Options"]]} value={calcMode} onChange={setCalcMode} className="seg-auto" />

      {calcMode === "options" && <OptionsCalc settings={settings} setSettings={setSettings} capital={capital} pledged={pledged} disp={disp} isMobile={isMobile} onLockPlan={onLockPlan} onLogTrade={onLogTrade} openAccounts={openAccounts} />}
      {calcMode === "size" && (
        <div className="calc-grid">
          <div className="stack" style={{ gap: 16 }}>
            {ddScale < 1 && !isProp && <Alert><b>Drawdown mode.</b> This month is down — {acct.name}'s risk is cut to {ddScale === 0.5 ? "half" : "a quarter"}, {yours}% per trade, until you recover.</Alert>}
            <Card title="The trade">
              <div className="stack" style={{ gap: 16 }}>
                <Group label="Account">
                  {/* one line on a phone, scrolling sideways if there are many (LG3) */}
                  <div className="g4 calc-accounts" style={{ gap: 6 }}>{accounts.map(a => <Chip key={a.id} className="square" on={platform === a.id} onClick={() => onPlatformChange(a.id)}>{a.name}</Chip>)}</div>
                </Group>
                {/* Direction beside the instrument type, so entry and stop come up sooner (LG3) */}
                <div className={isProp ? undefined : "g2-fixed"} style={{ gap: 12 }}>
                  {!isProp && (
                    <Group label="Instrument type">
                      <Segmented label="Instrument type" options={[["futures", "Futures"], ["stocks", "Stocks"]]} value={tradeType} onChange={onTradeTypeChange} />
                    </Group>
                  )}
                  <Group label="Direction">
                    <div className="row" style={{ gap: 6 }}>
                      <Chip className="square fill" on={c.direction === "Long"} color={C.green} onClick={() => up({ direction: "Long" })}>Long</Chip>
                      <Chip className="square fill" on={c.direction === "Short"} color={C.red} onClick={() => up({ direction: "Short" })}>Short</Chip>
                    </div>
                  </Group>
                </div>
                <Select label="Market" value={c.market} onChange={e => onMarketChange(e.target.value)} options={isProp ? MARKETS_USD : tradeType === "stocks" ? ["Stocks"] : MARKETS_INR.filter(m => m !== "Stocks")} />
                {(isStocksCalc || isStockFut) && <Input label="Stock name" className="text" value={c.stockName} onChange={e => up({ stockName: e.target.value })} placeholder="e.g. Reliance" />}
                {isCustom && isProp && (
                  <div className="g2-fixed" style={{ gap: 12 }}>
                    <Input label="Instrument" className="text" value={c.customMarket} onChange={e => up({ customMarket: e.target.value })} placeholder="e.g. US30" />
                    <Input label="Contract size" type="number" value={c.customMult} onChange={e => up({ customMult: e.target.value })} placeholder="e.g. 100" />
                  </div>
                )}
                {/* Entry and stop with the trade, near the top: on a phone they used to sit a screen and a half down (LG3) */}
                <div className="g2-fixed" style={{ gap: 12 }}>
                  <Input label="Entry" type="number" value={c.entry} onChange={e => up({ entry: e.target.value })} placeholder="0.00" />
                  <Input label="Stop loss" type="number" value={c.sl} onChange={e => up({ sl: e.target.value })} placeholder="0.00" aria-invalid={stopWrongSide}
                    hint={stopWrongSide ? `Must be ${isLong ? "below" : "above"} entry` : entry && stop ? `${(Math.abs(entry - stop) / entry * 100).toFixed(2)}% from entry` : null} />
                </div>
              </div>
            </Card>

            <Card title="Risk, target and size">
              <div className="stack" style={{ gap: 16 }}>
                <Group label={`Risk per trade · ${m$(riskBudget)} · ${+riskPct.toFixed(2)}R`} hint={<>{acct.name}'s risk per trade is {yours}%{ddScale < 1 && !isProp ? " in drawdown mode" : ""} (set it in <button type="button" className="link-btn" onClick={openAccounts}>Accounts &amp; capital</button>) · max {maxRisk}%</>}>
                  <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                    <Chip className="square" on={ownRisk} onClick={() => up({ riskPct: "" })}>{acct.name} <span className="tnum">{yours}%</span></Chip>
                    {[0.25, 0.5, 1, 1.5, 2, 2.5].filter(r => r !== yours).map(r => <Chip key={r} className="square" on={!ownRisk && +c.riskPct === r} color={r > maxRisk ? C.red : undefined} onClick={() => up({ riskPct: r })}><span className="tnum">{r}%</span></Chip>)}
                    <Input aria-label="Custom risk %" type="number" value={ownRisk || [0.25, 0.5, 1, 1.5, 2, 2.5].includes(+c.riskPct) ? "" : c.riskPct} onChange={e => up({ riskPct: e.target.value })} placeholder="Other %" className="compact" style={{ width: 96 }} />
                  </div>
                </Group>
                <Input label={<>Target <span className="opt">· optional, sets reward : risk</span></>} type="number" value={c.target} onChange={e => up({ target: e.target.value })} placeholder="Leave empty to use a preset" hint={targetPx > 0 && perUnitRisk > 0 ? `Reward : risk 1:${+rrFromTarget.toFixed(2)}` : null} />
                {!targetPx && (
                  <Group label="Target, reward : risk">
                    <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>{[2, 3, 4, 5, 7, 10].map(r => <Chip key={r} className="square" on={+c.rr === r} onClick={() => up({ rr: r })}><span className="tnum">1:{r}</span></Chip>)}</div>
                  </Group>
                )}
                <Group label="Size">
                  <Segmented label="Sizing mode" options={[["auto", "Auto from risk"], ["manual", "Manual"]]} value={mode} onChange={setMode} />
                  {mode === "manual" && <Input aria-label={`Number of ${lotWord}`} type="number" value={c.manualLots} onChange={e => up({ manualLots: e.target.value })} placeholder={`e.g. ${needsWholeLot ? "4" : "0.5"} ${lotWord}`} />}
                </Group>
                {!isStocksCalc && !isProp && <Input label={<>Margin per lot <span className="opt">· optional</span></>} type="number" value={c.marginPerLot} onChange={e => up({ marginPerLot: e.target.value })} placeholder="e.g. 55000" />}
                {!isProp && !isStocksCalc && (
                  <Input label="Contract multiplier" type="number" value={c.multiplier} onChange={e => up({ multiplier: e.target.value })} hint={multLocked ? `Standard for ${c.market}. Change only if your contract differs.` : isStockFut ? "Enter the stock's lot size" : null} />
                )}
              </div>
            </Card>
          </div>
          <div className="calc-results">{results}</div>
          {isMobile && ready && (
            <div className="calc-dock" role="region" aria-label="Position size summary">
              <div style={{ minWidth: 0 }}>
                <div className="tnum" style={{ fontSize: 18, fontWeight: 700, color: C.accent }}>{qtyText} {lotWord}</div>
                <div className="tnum" style={{ fontSize: 12, color: riskColor }}>risk {m$(actualRisk)} · {actualRiskPct.toFixed(2)}%</div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <Btn variant="accent" icon="target" onClick={lockPlan}>Lock plan</Btn>
                <Btn variant="ghost" icon="plus" onClick={logThisTrade} aria-label="Log as a trade">Log</Btn>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
