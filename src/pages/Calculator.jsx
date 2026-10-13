import { useState, useEffect } from "react";
import { ConfidenceBadge } from "../components/Plans.jsx";
import { activeAccounts } from "../lib/accounts.js";
import { accountCapital } from "../lib/capital.js";
import { MARKETS_INR, OPTIONS_MULTIPLIERS, MARKETS_USD, USD_MULTIPLIERS, CONTRACT_MULTIPLIERS, WHOLE_LOT_MARKETS, OPTIONS_MCX, OPTIONS_NSE } from "../lib/constants.js";
import { today, addDays, daysBetween } from "../lib/dates.js";
import { fmtAbs, px, fmt, amt } from "../lib/money.js";
import { bsPrice, bsGreeks, bsImpliedVol } from "../lib/options.js";
import { store } from "../lib/storage.js";
import { platformOf, netOf, isClosed, isOpen, calcMetrics } from "../lib/trades.js";
import { usePersisted } from "../ui/hooks.js";
import { Btn, Chip, Segmented, Card, Stat, Alert, Empty, Input, Select, Group } from "../ui/kit.jsx";
import { C, tone } from "../ui/theme.js";

function OptionsBS({ isMobile }) {
  const plus30 = () => addDays(today(), 30);
  const DEF = { mode: "long", type: "call", spot: "1000", k1: "1000", k2: "1050", lot: "1", lots: "1", expiry: plus30(), ivMode: "manual", iv: "20", prem: "25", target: "1010", stop: "970", expDays: "15", ivTarget: "15" };
  const [o, setO] = usePersisted("nsf_optbs", DEF);
  const [tab, setTab] = useState("decay");
  const v = { ...DEF, ...o };
  const set = (k) => (e) => setO({ ...v, [k]: e.target.value });

  const S = +v.spot || 0, K1 = +v.k1 || 0, K2 = +v.k2 || 0;
  const mult = (+v.lot || 1) * (+v.lots || 1);
  const isCall = v.type === "call", spread = v.mode === "spread";
  const T_days = Math.max(0, daysBetween(today(), v.expiry || today()));
  const T = T_days / 365;
  const sigma = v.ivMode === "manual" ? (+v.iv || 20) / 100 : bsImpliedVol(+v.prem || 0, S, K1, T, isCall);
  const posPrice = (s, t, sg) => bsPrice(s, K1, t, sg, isCall) - (spread ? bsPrice(s, K2, t, sg, isCall) : 0);
  const posGreeks = (s, t, sg) => {
    const a = bsGreeks(s, K1, t, sg, isCall);
    if (!spread) return a;
    const b = bsGreeks(s, K2, t, sg, isCall);
    return { delta: a.delta - b.delta, gamma: a.gamma - b.gamma, theta: a.theta - b.theta, vega: a.vega - b.vega };
  };
  const entry = posPrice(S, T, sigma);
  const g = posGreeks(S, T, sigma);
  const netDebit = entry * mult;
  const maxProfit = spread ? (Math.abs(K2 - K1) - entry) * mult : Infinity;
  const breakeven = isCall ? K1 + entry : K1 - entry;
  const spreadBad = spread && (isCall ? K2 <= K1 : K2 >= K1);

  const target = +v.target || S, stopPx = +v.stop || S;
  const expDays = Math.max(0, +v.expDays || 0);
  const ivT = (+v.ivTarget || sigma * 100) / 100;
  const sigOnDay = (d) => sigma + (ivT - sigma) * (T_days > 0 ? d / T_days : 0); // IV drifts from entry IV to IV-at-target
  const pnlsAtTarget = [];
  for (let d = 0; d <= T_days; d++) pnlsAtTarget.push((posPrice(target, (T_days - d) / 365, sigOnDay(d)) - entry) * mult);
  let safeDays = T_days;
  for (let d = 0; d <= T_days; d++) if (pnlsAtTarget[d] < 0) { safeDays = Math.max(0, d - 1); break; }
  const neverProfitable = pnlsAtTarget.length > 0 && pnlsAtTarget[0] < 0;
  const tight = safeDays < expDays;
  const dUse = Math.min(expDays, T_days);
  const pnlT = pnlsAtTarget[dUse] ?? 0;
  const pnlS = (posPrice(stopPx, (T_days - dUse) / 365, sigma) - entry) * mult;
  const rr = pnlS < 0 && pnlT > 0 ? pnlT / Math.abs(pnlS) : null;

  const money = (n) => fmt(n);
  const money2 = (n) => (n < 0 ? "−" : "") + "₹" + Math.abs(n).toFixed(2);
  const axis = (n) => (n < 0 ? "−" : n > 0 ? "+" : "") + fmtAbs(Math.abs(n), "₹");

  // ── charts ──
  const W = 640, H = 280, pl = 64, pr = 16, pt = 14, pb = 30;
  const decaySvg = (() => {
    if (T_days === 0) return null;
    const minY = Math.min(0, ...pnlsAtTarget), maxY = Math.max(0, ...pnlsAtTarget), span = (maxY - minY) || 1;
    const x = (i) => pl + (W - pl - pr) * (i / Math.max(1, T_days));
    const y = (val) => pt + (H - pt - pb) * (1 - (val - minY) / span);
    const path = pnlsAtTarget.map((val, i) => `${i ? "L" : "M"} ${x(i)} ${y(val)}`).join(" ");
    const stepD = Math.max(1, Math.round(T_days / 6));
    return (
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label={`P&L at target by day held. Positive for ${safeDays} days.`}>
        {[0, 1, 2, 3, 4].map(i => { const gy = pt + (H - pt - pb) * i / 4, val = maxY - span * i / 4; return <g key={i}><line x1={pl} y1={gy} x2={W - pr} y2={gy} stroke={C.border} /><text x={pl - 8} y={gy + 4} fill={C.textD} fontSize="11" textAnchor="end">{axis(val)}</text></g>; })}
        {minY < 0 && maxY > 0 && <line x1={pl} y1={y(0)} x2={W - pr} y2={y(0)} stroke={C.borderH} strokeDasharray="4 4" />}
        {Array.from({ length: Math.floor(T_days / stepD) + 1 }, (_, k) => k * stepD).map(d => <text key={d} x={x(d)} y={H - 8} fill={C.textD} fontSize="11" textAnchor="middle">{d}d</text>)}
        <path d={`${path} L ${x(T_days)} ${y(0)} L ${x(0)} ${y(0)} Z`} fill={C.green} opacity="0.08" />
        <path d={path} fill="none" stroke={C.green} strokeWidth="2.5" />
        {expDays <= T_days && <><line x1={x(expDays)} y1={pt} x2={x(expDays)} y2={H - pb} stroke={C.amber} strokeWidth="1.5" strokeDasharray="4 3" /><circle cx={x(expDays)} cy={y(pnlsAtTarget[expDays])} r="5" fill={C.amber} /></>}
      </svg>
    );
  })();
  const payoffSvg = (() => {
    if (S <= 0) return null;
    const lo = S * 0.7, hi = S * 1.3, N = 80, now = [], atExp = [];
    for (let i = 0; i <= N; i++) { const px = lo + (hi - lo) * i / N; now.push((posPrice(px, T, sigma) - entry) * mult); atExp.push((posPrice(px, 0, sigma) - entry) * mult); }
    const all = [...now, ...atExp, 0], minY = Math.min(...all), maxY = Math.max(...all), span = (maxY - minY) || 1;
    const x = (i) => pl + (W - pl - pr) * (i / N), y = (val) => pt + (H - pt - pb) * (1 - (val - minY) / span);
    const line = (arr) => arr.map((val, i) => `${i ? "L" : "M"} ${x(i)} ${y(val)}`).join(" ");
    return (
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Payoff diagram: P&L today and at expiry across underlying prices">
        {[0, 1, 2, 3, 4].map(i => { const gy = pt + (H - pt - pb) * i / 4, val = maxY - span * i / 4, px = lo + (hi - lo) * i / 4; return <g key={i}><line x1={pl} y1={gy} x2={W - pr} y2={gy} stroke={C.border} /><text x={pl - 8} y={gy + 4} fill={C.textD} fontSize="11" textAnchor="end">{axis(val)}</text><text x={x(N * i / 4)} y={H - 8} fill={C.textD} fontSize="11" textAnchor="middle">{Math.round(px)}</text></g>; })}
        {minY < 0 && maxY > 0 && <line x1={pl} y1={y(0)} x2={W - pr} y2={y(0)} stroke={C.borderH} strokeDasharray="4 4" />}
        <line x1={x(N * (S - lo) / (hi - lo))} y1={pt} x2={x(N * (S - lo) / (hi - lo))} y2={H - pb} stroke={C.textD} strokeDasharray="2 4" />
        <path d={line(atExp)} fill="none" stroke={C.textD} strokeWidth="2" />
        <path d={line(now)} fill="none" stroke={C.accent} strokeWidth="2.5" />
      </svg>
    );
  })();

  return (
    <div className="stack" style={{ gap: 16 }}>
      <Segmented label="Strategy" options={[["long", "Long option"], ["spread", "Debit spread"]]} value={v.mode} onChange={(m) => setO({ ...v, mode: m })} />

      <Card title="Position">
        <div className="g2" style={{ gap: 14 }}>
          <Input label="Underlying spot" type="number" value={v.spot} onChange={set("spot")} />
          <Group label="Option type">
            <div className="row" style={{ gap: 6 }}>
              <Chip className="square fill" on={isCall} color={C.green} onClick={() => setO({ ...v, type: "call" })}>Call</Chip>
              <Chip className="square fill" on={!isCall} color={C.red} onClick={() => setO({ ...v, type: "put" })}>Put</Chip>
            </div>
          </Group>
          <Input label={spread ? "Long strike (you buy)" : "Strike"} type="number" value={v.k1} onChange={set("k1")} />
          {spread && <Input label="Short strike (you sell)" type="number" value={v.k2} onChange={set("k2")} aria-invalid={spreadBad} hint={spreadBad ? `For a ${isCall ? "call" : "put"} spread this must be ${isCall ? "above" : "below"} the long strike` : `Calls: above the long strike. Puts: below it.`} />}
          <Input label="Lot size" type="number" value={v.lot} onChange={set("lot")} />
          <Input label="Lots" type="number" value={v.lots} onChange={set("lots")} />
          <Input label={`Expiry · ${T_days} day${T_days !== 1 ? "s" : ""} left`} type="date" value={v.expiry} onChange={set("expiry")} min={today()} />
          <Group label="Volatility">
            <Segmented label="Volatility input" options={[["manual", "Enter IV"], ["premium", "From premium"]]} value={v.ivMode} onChange={(m) => setO({ ...v, ivMode: m })} />
            {v.ivMode === "manual"
              ? <Input aria-label="Implied volatility, % per year" type="number" value={v.iv} onChange={set("iv")} placeholder="IV % a year" />
              : <Input aria-label={spread ? "Long leg premium" : "Premium"} type="number" value={v.prem} onChange={set("prem")} placeholder={spread ? "Long leg premium" : "Premium"} />}
            <div className="nsf-hint">{v.ivMode === "manual" ? "Annual IV, in %" : `Implied volatility: ${(sigma * 100).toFixed(1)}%`}</div>
          </Group>
        </div>
      </Card>

      <Card title="Your trade plan">
        <div className="g2" style={{ gap: 14 }}>
          <Input label="Target (underlying)" type="number" value={v.target} onChange={set("target")} />
          <Input label="Stop (underlying)" type="number" value={v.stop} onChange={set("stop")} />
          <Input label="Expected days to target" type="number" value={v.expDays} onChange={set("expDays")} hint="Your honest estimate. Make it longer and watch the P&L." />
          <Input label="IV at target (%)" type="number" value={v.ivTarget} onChange={set("ivTarget")} hint="IV often drops after a sharp move. Lower it to model that." />
        </div>
      </Card>

      <Card title={neverProfitable ? "Time budget: none" : `Time budget: ${safeDays} day${safeDays === 1 ? "" : "s"}`} toneColor={tight ? C.red : C.green}
        aside={<div className="tnum" style={{ fontSize: 28, fontWeight: 750, color: tight ? C.red : C.green, lineHeight: 1 }}>{safeDays}d</div>}>
        <p style={{ fontSize: 14, color: C.textM, lineHeight: 1.6 }}>
          {neverProfitable
            ? <>Even reaching <b style={{ color: C.text }}>{target}</b> today wouldn't cover the premium. Move the target or pick a closer strike.</>
            : <>With price at <b style={{ color: C.text }}>{target}</b> you can wait <b style={{ color: C.text }}>{safeDays} day{safeDays === 1 ? "" : "s"}</b> before decay eats the gain. You expect <b style={{ color: C.text }}>{expDays}</b> — {tight ? <b style={{ color: C.red }}>{expDays - safeDays} day{expDays - safeDays === 1 ? "" : "s"} over budget: right on direction, still losing money.</b> : <b style={{ color: C.green }}>inside the budget.</b>}</>}
        </p>
      </Card>

      <Card title="Entry snapshot">
        <div className="g4" style={{ gap: 8, marginBottom: 8 }}>
          <div className="inset"><Stat size="sm" label="Net premium" value={money(netDebit)} /></div>
          <div className="inset"><Stat size="sm" label="Max loss" value={money(-netDebit)} color={C.red} /></div>
          <div className="inset"><Stat size="sm" label="Max profit" value={maxProfit === Infinity ? "Unlimited" : money(maxProfit)} color={C.green} /></div>
          <div className="inset"><Stat size="sm" label="Breakeven at expiry" value={px(breakeven)} /></div>
        </div>
        <div className="g3" style={{ gap: 8, marginBottom: 8 }}>
          <div className="inset"><Stat size="sm" label={`At target · day ${dUse}`} value={money(pnlT)} color={tone(pnlT)} /></div>
          <div className="inset"><Stat size="sm" label={`At stop · day ${dUse}`} value={money(pnlS)} color={tone(pnlS)} /></div>
          <div className="inset"><Stat size="sm" label="Reward : risk" value={rr == null ? "—" : `${rr.toFixed(2)} : 1`} color={rr != null && rr >= 2 ? C.green : C.amber} /></div>
        </div>
        <div className="g4" style={{ gap: 8 }}>
          {[["Delta", g.delta.toFixed(3), "Value change per ₹1 move"], ["Theta", money2(g.theta * mult) + "/day", "Lost per day, all else equal"], ["Gamma", g.gamma.toFixed(4), "How fast delta changes"], ["Vega", money2(g.vega * mult), "Per 1% change in IV"]].map(([n, val, d]) => (
            <div key={n} className="inset"><Stat size="sm" label={n} value={val} sub={d} /></div>
          ))}
        </div>
      </Card>

      <Card title={tab === "decay" ? "P&L at target, by day held" : "Payoff diagram"} aside={<Segmented className="inline" label="Chart" options={[["decay", "Decay"], ["payoff", "Payoff"]]} value={tab} onChange={setTab} />}>
        <div style={{ margin: isMobile ? "0 -6px" : 0 }}>{tab === "decay" ? (decaySvg || <Empty icon="calendar" title="Pick an expiry in the future" />) : payoffSvg}</div>
        <p className="nsf-hint" style={{ marginTop: 10 }}>
          {tab === "decay"
            ? <><span style={{ color: C.green }}>Green</span>: P&L if price is at your target on that day. <span style={{ color: C.amber }}>Amber</span>: the day you expect to get there. Decay speeds up near expiry.</>
            : <><span style={{ color: C.accent }}>Gold</span>: P&L today. <span style={{ color: C.textM }}>Grey</span>: at expiry. The gap is the time value you pay for.</>}
        </p>
      </Card>
    </div>
  );
}

export function Calculator({ settings, trades, disp, capital, isMobile, recommendedRisk, onLogTrade, onLockPlan, openAccounts }) {
  const [calcMode, setCalcMode] = usePersisted("nsf_calc_tab", "size");
  const accounts = activeAccounts(settings);
  const [platformRaw, setPlatform] = useState(() => { let p = store.get("nsf_calc_platform", "Kite"); if (p === "AB") p = "Kite"; if (p === "Exness") p = "FundingPips"; return p; });
  const acct = accounts.find(a => a.id === platformRaw) || accounts.find(a => a.id === "Kite") || accounts[0];
  const platform = acct.id;
  const propOf = (id) => accounts.find(a => a.id === id)?.cur === "$";
  const [tradeType, setTradeType] = usePersisted("nsf_calc_tradetype", "futures");
  const [mode, setMode] = usePersisted("nsf_calc_mode", "auto");
  const [c, setC] = useState(() => {
    const def = {
      entry: "", sl: "", target: "", riskPct: settings.defaultRiskPct ?? 1, rr: 3,
      market: "MCX Gold Mini", direction: "Long", multiplier: CONTRACT_MULTIPLIERS["MCX Gold Mini"], marginPerLot: "",
      manualLots: "", stockName: "", customMarket: "", customMult: 1,
      optionSubmarket: "Nifty Options", strike: "", optionSide: "CE", expiry: "", isWriter: false,
    };
    const s = store.get("nsf_calc_state", null);
    return s && typeof s === "object" ? { ...def, ...s, customMult: s.customMult ?? s.exnessCustomMult ?? 1 } : def;
  });
  useEffect(() => { store.set("nsf_calc_state", c); }, [c]);
  useEffect(() => { store.set("nsf_calc_platform", platform); }, [platform]);
  const up = (patch) => setC(prev => ({ ...prev, ...patch }));

  const onTradeTypeChange = (type) => {
    setTradeType(type);
    if (type === "options") up({ market: "Nifty Options", multiplier: OPTIONS_MULTIPLIERS["Nifty Options"], optionSubmarket: "Nifty Options", direction: c.isWriter ? "Short" : "Long" });
    else if (type === "stocks") up({ market: "Stocks", multiplier: 1 });
    else up({ market: MARKETS_INR[0], multiplier: CONTRACT_MULTIPLIERS[MARKETS_INR[0]] });
  };
  const onMarketChange = (mkt) => {
    let mult;
    if (tradeType === "options" && !propOf(platform)) mult = OPTIONS_MULTIPLIERS[mkt] || 0;
    else if (propOf(platform)) mult = USD_MULTIPLIERS[mkt] ?? 1;
    else mult = CONTRACT_MULTIPLIERS[mkt] ?? 1;
    up({ market: mkt, multiplier: mult, stockName: "", customMarket: "", optionSubmarket: tradeType === "options" ? mkt : c.optionSubmarket });
  };
  const onPlatformChange = (p) => {
    const wasUsd = propOf(platform), nowUsd = propOf(p);
    setPlatform(p);
    if (wasUsd === nowUsd) return; // same currency — keep the market
    if (nowUsd) { up({ market: "XAU/USD (Gold)", multiplier: USD_MULTIPLIERS["XAU/USD (Gold)"], stockName: "", customMarket: "" }); setTradeType("futures"); }
    else up({ market: MARKETS_INR[0], multiplier: CONTRACT_MULTIPLIERS[MARKETS_INR[0]], stockName: "", customMarket: "" });
  };

  // ── Derived ──
  const isProp = acct.cur === "$";
  const isOptions = !isProp && tradeType === "options";
  const isStocksCalc = c.market === "Stocks";
  const isStockFut = c.market === "Stock Futures";
  const isCustom = c.market === "Custom";
  // Capital in the account's own currency: your personal capital now (₹), or the prop account's size ($)
  const { cap: capAcct, dayStart } = accountCapital(settings, capital, platform);
  const cur = isProp ? "$" : "₹";
  const riskPct = +c.riskPct || 0;
  const riskBudget = capAcct * riskPct / 100;
  const mult = isProp ? (isCustom ? (+c.customMult || 1) : (USD_MULTIPLIERS[c.market] || +c.multiplier || 1)) : (+c.multiplier || 0);
  const entry = +c.entry || 0, stop = +c.sl || 0;
  const direction = isOptions ? (c.isWriter ? "Short" : "Long") : c.direction;
  const isLong = direction === "Long";
  // Per-unit risk: futures = |entry − stop|; option buyer = premium (or premium − stop premium); writer = stop premium − premium
  const perUnitRisk = isOptions
    ? (c.isWriter ? (stop > entry ? stop - entry : 0) : (stop > 0 && stop < entry ? entry - stop : entry))
    : (entry && stop ? Math.abs(entry - stop) : 0);
  const stopWrongSide = !isOptions && entry > 0 && stop > 0 && (isLong ? stop >= entry : stop <= entry);
  const riskPerLot = perUnitRisk * mult;
  const needsWholeLot = WHOLE_LOT_MARKETS.includes(c.market) || isOptions;
  const roundLot = (n) => (n - Math.floor(n)) >= 0.75 ? Math.ceil(n) : Math.floor(n);
  const rawQty = riskPerLot > 0 ? riskBudget / riskPerLot : 0;
  const qtyAuto = needsWholeLot ? roundLot(rawQty) : Math.floor(rawQty * 100) / 100;
  const qty = mode === "auto" ? qtyAuto : (+c.manualLots || 0);
  const ready = qty > 0 && riskPerLot > 0 && !stopWrongSide;
  const actualRisk = qty * riskPerLot;
  const actualRiskPct = capAcct > 0 ? actualRisk / capAcct * 100 : 0;
  const defRisk = settings.defaultRiskPct ?? 1, maxRisk = settings.maxRiskPct || 2.5;
  const riskColor = actualRiskPct > maxRisk ? C.red : actualRiskPct > defRisk + 0.05 ? C.amber : C.green;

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
  const openRisk = openTrades.reduce((a, t) => a + calcMetrics(t).riskAmt, 0);
  const openRiskPct = capAcct > 0 ? openRisk / capAcct * 100 : 0;
  const newTotalRiskPct = openRiskPct + (ready ? actualRiskPct : 0);
  const todayNet = trades.filter(t => isClosed(t) && platformOf(t) === platform && t.exitDate === today()).reduce((a, t) => a + netOf(t), 0);
  const dailyLimit = settings.dailyDDLimit || 3;
  const dailyRoom = dayStart * dailyLimit / 100 + Math.min(0, todayNet);
  const sameMarketOpen = openTrades.filter(t => t.market === c.market).length;
  const cd = { ...disp, cur, cap: capAcct };
  const m$ = (n, o) => amt(n, cd, { cur, ...o });

  // Option names carry the underlying, strike and side ("Nifty 24000 CE", "Reliance 1500 CE"), so a plan can be matched
  // to the Kite contract later
  const nameNow = () => {
    if (!isOptions) return c.stockName || (isCustom ? c.customMarket : "") || c.market;
    const under = c.optionSubmarket === "Stock Options" ? (c.stockName || "Stock") : c.optionSubmarket.replace(" Options", "");
    return `${under} ${c.strike} ${c.optionSide}`.replace(/\s+/g, " ").trim();
  };
  const tradeFields = () => {
    const name = nameNow();
    return {
      platform, instrument: name, market: isOptions ? name : c.market, multiplier: mult,
      direction, entry: c.entry, stopLoss: c.sl,
      target: calcTarget > 0 ? String(Math.round(calcTarget * 100) / 100) : "",
      qty: String(needsWholeLot ? qty : qty.toFixed(2)), isOption: isOptions,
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
                <div className="tnum" style={{ fontSize: 13, color: riskColor }}>{actualRiskPct.toFixed(2)}% <span className="faint">of {m$(capAcct)}</span></div>
              </div>
            </div>
            {actualRiskPct > maxRisk && <Alert color={C.red} style={{ marginTop: 14 }}><b>Over your {maxRisk}% max.</b> Cut the size before you enter.</Alert>}
          </>
        ) : (
          <Empty icon="calc" title={stopWrongSide ? "Stop is on the wrong side" : qty <= 0 && riskPerLot > 0 ? "Stop too wide for this risk" : "Enter entry and stop"}>
            {stopWrongSide ? `For a ${direction.toLowerCase()} the stop must be ${isLong ? "below" : "above"} entry.` : qty <= 0 && riskPerLot > 0 ? `One ${lotWord === "shares" ? "share" : "lot"} risks ${m$(riskPerLot)} — more than your ${riskPct}% budget of ${m$(riskBudget)}.` : capAcct > 0 ? `Sizing ${riskPct}% of ${m$(capAcct)} on ${acct.name}${isProp ? "" : " (your capital now)"}.` : <>Set your {isProp ? `${acct.name} account size` : "starting capital"} in <button type="button" className="link-btn" onClick={openAccounts}>Accounts &amp; capital</button> first.</>}
          </Empty>
        )}
      </Card>

      {ready && (
        <div className="g2-fixed" style={{ gap: 8 }}>
          <div className="inset"><Stat size="sm" label="Target profit" value={calcTarget > 0 ? m$(actualRisk * effectiveRR, { signed: true }) : "—"} color={C.green} sub={calcTarget > 0 ? `@ ${px(calcTarget, isProp)} · ${effectiveRR.toFixed(1)}R` : null} /></div>
          <div className="inset"><Stat size="sm" label={isProp ? "Notional" : "Capital needed"} value={m$(capitalReq)} sub={leverage ? `${leverage.toFixed(1)}× leverage` : isProp ? "prop leverage applies" : "add margin per lot for leverage"} /></div>
          <div className="inset"><Stat size="sm" label="1R level" value={oneR > 0 ? px(oneR, isProp) : "—"} color={C.green} sub="Move stop to breakeven here" /></div>
          <div className="inset"><Stat size="sm" label="60% partial" value={partial > 0 ? px(partial, isProp) : "—"} color={C.amber} sub="First scale-out level" /></div>
        </div>
      )}

      <div className="g2-fixed" style={{ gap: 8 }}>
        <div className="inset" style={{ border: `1px solid ${newTotalRiskPct > maxRisk ? C.red + "70" : "transparent"}` }}>
          <Stat size="sm" label={`Open risk · ${acct.name}`} value={<>{openRiskPct.toFixed(1)}%{ready && <span style={{ color: C.accent }}> + {actualRiskPct.toFixed(1)}%</span>}</>}
            color={newTotalRiskPct > maxRisk ? C.red : newTotalRiskPct > maxRisk * 0.7 ? C.amber : C.text}
            sub={<>{newTotalRiskPct > maxRisk ? `${newTotalRiskPct.toFixed(1)}% total — over ${maxRisk}%` : `${newTotalRiskPct.toFixed(1)}% total`}{sameMarketOpen > 0 ? ` · ${sameMarketOpen} ${c.market.replace("MCX ", "")} already open` : ""}</>} />
        </div>
        <div className="inset">
          <Stat size="sm" label="Today, net" value={todayNet === 0 ? "—" : amt(todayNet, cd, { signed: true })} color={tone(todayNet)} sub={<>{amt(Math.max(0, dailyRoom), cd)} left of the {dailyLimit}% daily limit</>} />
        </div>
      </div>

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

      {calcMode === "options" && <OptionsBS isMobile={isMobile} />}
      {calcMode === "size" && (
        <div className="calc-grid">
          <div className="stack" style={{ gap: 16 }}>
            {recommendedRisk < (+settings.defaultRiskPct > 0 ? +settings.defaultRiskPct : 1) && <Alert><b>Drawdown mode.</b> This month is down — recommended risk is {+recommendedRisk.toFixed(2)}% per trade until you recover.</Alert>}
            <Card title="Setup">
              <div className="stack" style={{ gap: 16 }}>
                <Group label="Account">
                  <div className="g4" style={{ gap: 6 }}>{accounts.map(a => <Chip key={a.id} className="square" on={platform === a.id} onClick={() => onPlatformChange(a.id)}>{a.name}</Chip>)}</div>
                </Group>
                {!isProp && (
                  <Group label="Instrument type">
                    <Segmented label="Instrument type" options={[["futures", "Futures"], ["options", "Options"], ["stocks", "Stocks"]]} value={tradeType} onChange={onTradeTypeChange} />
                  </Group>
                )}
                <Select label="Market" value={c.market} onChange={e => onMarketChange(e.target.value)} options={isProp ? MARKETS_USD : isOptions ? [...OPTIONS_NSE, ...OPTIONS_MCX] : tradeType === "stocks" ? ["Stocks"] : MARKETS_INR.filter(m => m !== "Stocks")} />
                {(isStocksCalc || isStockFut || (isOptions && c.optionSubmarket === "Stock Options")) && <Input label="Stock name" className="text" value={c.stockName} onChange={e => up({ stockName: e.target.value })} placeholder="e.g. Reliance" />}
                {isCustom && isProp && (
                  <div className="g2-fixed" style={{ gap: 12 }}>
                    <Input label="Instrument" className="text" value={c.customMarket} onChange={e => up({ customMarket: e.target.value })} placeholder="e.g. US30" />
                    <Input label="Contract size" type="number" value={c.customMult} onChange={e => up({ customMult: e.target.value })} placeholder="e.g. 100" />
                  </div>
                )}
                {isOptions ? (
                  <>
                    <div className="g2-fixed" style={{ gap: 12 }}>
                      <Input label="Strike" type="number" value={c.strike} onChange={e => up({ strike: e.target.value })} placeholder="e.g. 24000" />
                      <Input label={<>Expiry <span className="opt">· optional</span></>} type="date" value={c.expiry} onChange={e => up({ expiry: e.target.value })} />
                    </div>
                    <div className="g2-fixed" style={{ gap: 12 }}>
                      <Group label="Type"><Segmented label="Option type" options={[["CE", "Call (CE)"], ["PE", "Put (PE)"]]} value={c.optionSide} onChange={(s) => up({ optionSide: s })} /></Group>
                      <Group label="Action"><Segmented label="Buy or write" options={[["buy", "Buy"], ["write", "Write"]]} value={c.isWriter ? "write" : "buy"} onChange={(a) => up({ isWriter: a === "write" })} /></Group>
                    </div>
                  </>
                ) : (
                  <Group label="Direction">
                    <div className="row" style={{ gap: 6 }}>
                      <Chip className="square fill" on={c.direction === "Long"} color={C.green} onClick={() => up({ direction: "Long" })}>Long</Chip>
                      <Chip className="square fill" on={c.direction === "Short"} color={C.red} onClick={() => up({ direction: "Short" })}>Short</Chip>
                    </div>
                  </Group>
                )}
              </div>
            </Card>

            <Card title="Risk and prices">
              <div className="stack" style={{ gap: 16 }}>
                <Group label={`Risk per trade · ${m$(riskBudget)}`} hint={`Default ${defRisk}% · max ${maxRisk}%`}>
                  <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                    {[0.25, 0.5, 1, 1.5, 2, 2.5].map(r => <Chip key={r} className="square" on={+c.riskPct === r} color={r > maxRisk ? C.red : undefined} onClick={() => up({ riskPct: r })}><span className="tnum">{r}%</span></Chip>)}
                    <Input aria-label="Custom risk %" type="number" value={[0.25, 0.5, 1, 1.5, 2, 2.5].includes(+c.riskPct) ? "" : c.riskPct} onChange={e => up({ riskPct: e.target.value })} placeholder="Other %" className="compact" style={{ width: 96 }} />
                  </div>
                </Group>
                <div className="g2-fixed" style={{ gap: 12 }}>
                  <Input label={isOptions ? "Premium" : "Entry"} type="number" value={c.entry} onChange={e => up({ entry: e.target.value })} placeholder="0.00" />
                  <Input label={isOptions ? (c.isWriter ? "Stop premium" : <>Stop premium <span className="opt">· optional</span></>) : "Stop loss"} type="number" value={c.sl} onChange={e => up({ sl: e.target.value })} placeholder="0.00" aria-invalid={stopWrongSide}
                    hint={isOptions ? (c.isWriter ? "Where you buy back" : "Empty = risk the whole premium") : stopWrongSide ? `Must be ${isLong ? "below" : "above"} entry` : entry && stop ? `${(Math.abs(entry - stop) / entry * 100).toFixed(2)}% from entry` : null} />
                </div>
                <Input label={<>Target <span className="opt">· optional, sets R:R</span></>} type="number" value={c.target} onChange={e => up({ target: e.target.value })} placeholder="Leave empty to use a preset" hint={targetPx > 0 && perUnitRisk > 0 ? `R:R ${rrFromTarget.toFixed(2)} : 1` : null} />
                {!targetPx && (
                  <Group label="Target R:R">
                    <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>{[2, 3, 4, 5, 7, 10].map(r => <Chip key={r} className="square" on={+c.rr === r} onClick={() => up({ rr: r })}><span className="tnum">{r}R</span></Chip>)}</div>
                  </Group>
                )}
                <Group label="Size">
                  <Segmented label="Sizing mode" options={[["auto", "Auto from risk"], ["manual", "Manual"]]} value={mode} onChange={setMode} />
                  {mode === "manual" && <Input aria-label={`Number of ${lotWord}`} type="number" value={c.manualLots} onChange={e => up({ manualLots: e.target.value })} placeholder={`e.g. ${needsWholeLot ? "4" : "0.5"} ${lotWord}`} />}
                </Group>
                {!isStocksCalc && !isOptions && !isProp && <Input label={<>Margin per lot <span className="opt">· optional</span></>} type="number" value={c.marginPerLot} onChange={e => up({ marginPerLot: e.target.value })} placeholder="e.g. 55000" />}
                {!isProp && !isStocksCalc && (
                  <Input label={isOptions ? "Lot size" : "Contract multiplier"} type="number" value={c.multiplier} onChange={e => up({ multiplier: e.target.value })} hint={multLocked ? `Standard for ${c.market}. Change only if your contract differs.` : isStockFut ? "Enter the stock's lot size" : null} />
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
