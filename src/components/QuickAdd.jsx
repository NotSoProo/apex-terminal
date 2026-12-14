import { useReviewExtras } from "../app/reviewExtrasContext.js";
import { useState, useEffect, useRef } from "react";
import { accountById, activeAccounts, worldAccounts } from "../lib/accounts.js";
import { today } from "../lib/dates.js";
import { fmt } from "../lib/money.js";
import { canonSymbol, commissionPerLot, pointValue, PROP_SYMBOLS, symbolInfo, usdMove } from "../lib/prop.js";
import { isUsd, multOf } from "../lib/trades.js";

import { Btn, IconBtn, Meter, Alert, Input, Segmented, UnsavedBar } from "../ui/kit.jsx";
import { C } from "../ui/theme.js";

const QA_INSTRUMENTS = {
  INR: [
    { label: "Gold", market: "MCX Gold", mult: 100 }, { label: "Gold Mini", market: "MCX Gold Mini", mult: 10 },
    { label: "Silver", market: "MCX Silver", mult: 30 }, { label: "Silver Mini", market: "MCX Silver Mini", mult: 5 },
    { label: "Crude Oil", market: "MCX Crude Oil", mult: 100 }, { label: "Natural Gas", market: "MCX Natural Gas", mult: 1250 },
    { label: "Copper", market: "MCX Copper", mult: 2500 }, { label: "Nifty", market: "Nifty 50", mult: 65 },
    { label: "BankNifty", market: "BankNifty", mult: 30 }, { label: "Stock / other", market: "Stock Futures", mult: 1, custom: true },
  ],
};
// A cross (EURGBP, GBPJPY) earns a currency that isn't the dollar: its $ per point depends on a rate the app doesn't
// have, so you type it (a closed one's comes from its P&L, as an MT5 report's does)
const isCross = (sym) => { const i = symbolInfo(sym); return i?.kind === "fx" && !i.sym.endsWith("USD") && !i.sym.startsWith("USD"); };
// Prop instruments, the ones you trade most first
const usdChoices = (trades) => {
  const n = new Map();
  for (const t of trades || []) if (isUsd(t)) { const k = canonSymbol(t.stockName || t.market); n.set(k, (n.get(k) || 0) + 1); }
  const list = [...PROP_SYMBOLS].sort((a, b) => (n.get(b.sym) || 0) - (n.get(a.sym) || 0)).slice(0, 11);
  return [...list.map(x => ({ label: x.sym, market: x.sym, mult: isCross(x.sym) ? "" : x.contract, sym: x.sym })), { label: "Other", market: "Custom", mult: 1, custom: true }];
};
const newId = () => "m_" + Date.now();
const QA_STEPS = ["account", "instrument", "direction", "prices", "size", "pnl"];
const QaTitle = ({ headRef, children }) => <h2 ref={headRef} tabIndex={-1} className="qa-q">{children}</h2>;

// A saved manual trade, back into the form's fields (to edit it)
const formOf = (t) => {
  const usd = isUsd(t);
  const preset = usd ? symbolInfo(t.stockName) : QA_INSTRUMENTS.INR.find(it => !it.custom && it.market === t.market && it.label === (t.stockName || ""));
  const mult = multOf(t);
  const auto = t.exitPrice && t.entry && t.qty ? (t.direction === "Long" ? +t.exitPrice - +t.entry : +t.entry - +t.exitPrice) * +t.qty * mult : null;
  return {
    platform: t.platform || "Kite", instrument: t.stockName || t.market || "", market: t.market || "", multiplier: String(mult), customPick: !preset,
    direction: t.direction || "Long", entry: String(t.entry ?? ""), stopLoss: String(t.stopLoss ?? ""), target: String(t.target ?? ""),
    exitPrice: String(t.exitPrice ?? ""), qty: String(t.qty ?? ""), pnl: String(t.pnl ?? ""), exitTime: t.exitTime || "",
    commission: t.commission != null ? String(Math.abs(t.commission)) : "", commissionEdited: t.commission != null, swap: t.swap ? String(t.swap) : "",
    pnlEdited: auto != null && Math.abs(auto - (+t.pnl || 0)) > 0.5, // keep a P&L you typed in (broker figure)
    entryTime: t.entryTime && t.entryTime !== "00:00" ? t.entryTime : "", date: t.date || today(), exitDate: t.exitDate || today(), isOption: !!t.isOption,
    kind: t.isOption ? "opt" : /^EQ/i.test(t.segment || "") ? "cash" : "fut", kindSet: true,
  };
};

// editing: a saved manual trade to change (its review — grade, notes, tags — is kept). prefill: fields to start a new one.
export function QuickAdd({ settings, prefill, editing, fromPlan, onSave, onClose, onImport = null, isMobile, world = "personal", trades }) {
  const extras = useReviewExtras(); // a setup you didn't take goes in its own sheet (Dec 2026)
  const inWorld = worldAccounts(settings, world);
  const accounts = inWorld.length ? inWorld : activeAccounts(settings);
  const only = !prefill && !editing && accounts.length === 1 ? accounts[0].id : "";
  const [f, setF] = useState(() => ({
    platform: only, instrument: "", market: "", multiplier: "", direction: "",
    entry: "", stopLoss: "", target: "", exitPrice: "", qty: "", pnl: "", pnlEdited: false, entryTime: "", exitTime: "",
    commission: "", commissionEdited: false, swap: "",
    date: today(), exitDate: today(), ...(editing ? formOf(editing) : prefill || {}),
    // a prefill from the options calculator or an option plan says it's an option (the form opens past the kind)
    ...(!editing && prefill?.isOption && !prefill.kind ? { kind: "opt", kindSet: true } : {}),
  }));
  const [step, setStep] = useState(prefill || editing ? 3 : only ? 1 : 0);
  const [init] = useState(f);
  // Escape or the x with something entered asks first, like every dialog (ST1); Cancel on the first step stays a plain "drop it"
  const [asking, setAsking] = useState(false);
  const wasOn = useRef(null); // where you were when it asked: Keep editing puts you back there
  const keep = () => { setAsking(false); requestAnimationFrame(() => (wasOn.current?.isConnected ? wasOn.current : headRef.current)?.focus?.()); };
  const tryClose = () => {
    if (asking) keep();
    else if (JSON.stringify(f) !== JSON.stringify(init)) { wasOn.current = document.activeElement; setAsking(true); }
    else onClose();
  };
  const headRef = useRef(null);
  const closeRef = useRef(tryClose);
  useEffect(() => { closeRef.current = tryClose; });
  useEffect(() => { if (step < 3) headRef.current?.focus(); }, [step]); // later steps autofocus their first field
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") closeRef.current?.(); };
    document.addEventListener("keydown", onKey);
    const ov = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ov; };
  }, []);

  const acct = accountById(settings, f.platform);
  const usd = acct ? acct.cur === "$" : isUsd({ platform: f.platform });
  const cur = usd ? "$" : "₹";
  const isOpen = !f.exitPrice;
  const mult = +f.multiplier || 1;
  const sym = usd ? canonSymbol(f.instrument) : "";
  const autoPnl = (f.entry && f.exitPrice && f.qty) ? (usd ? usdMove(sym, f.direction, +f.entry, +f.exitPrice, +f.qty, mult) ?? (isCross(sym) && +f.multiplier > 0 ? (f.direction === "Long" ? +f.exitPrice - +f.entry : +f.entry - +f.exitPrice) * +f.qty * mult : null) : (f.direction === "Long" ? +f.exitPrice - +f.entry : +f.entry - +f.exitPrice) * +f.qty * mult) : null;
  // Prop: the commission the firm charges for this many lots (you can change it), and any swap
  const autoComm = usd && +f.qty > 0 ? Math.round(commissionPerLot(acct, sym) * +f.qty * 100) / 100 : 0;
  const commVal = f.commissionEdited ? f.commission : String(autoComm || "");
  const pnlVal = f.pnlEdited ? f.pnl : (autoPnl == null ? "" : String(Math.round(autoPnl * 100) / 100));
  const up = (patch) => setF(prev => ({ ...prev, ...patch }));
  const exitBeforeEntry = !isOpen && f.exitDate && f.date && f.exitDate < f.date;
  const stopWrongSide = +f.stopLoss > 0 && +f.entry > 0 && (f.direction === "Long" ? +f.stopLoss >= +f.entry : +f.stopLoss <= +f.entry);

  // Real, finite numbers only ("1e400" reads as Infinity)
  const pos = (v) => Number.isFinite(+v) && +v > 0, okOpt = (v) => v === "" || v == null || Number.isFinite(+v);
  const checks = [
    !!f.platform,
    !!f.instrument.trim() && pos(f.multiplier),
    !!f.direction,
    pos(f.entry) && !!f.date && (isOpen || (pos(f.exitPrice) || +f.exitPrice === 0) && !!f.exitDate && !exitBeforeEntry) && okOpt(f.stopLoss) && okOpt(f.target),
    pos(f.qty) && pos(f.multiplier),
    okOpt(pnlVal) && okOpt(commVal) && okOpt(f.swap),
  ];
  const canNext = checks[step];
  const lastStep = isOpen ? 4 : 5; // still-open trades skip the P&L screen
  const complete = checks.slice(0, lastStep + 1).every(Boolean);
  // Editing sends only what this form controls; the app applies it to the trade as it is now, so a grade or note that
  // synced in while the form was open isn't reverted.
  const save = () => {
    const pnlNum = isOpen ? 0 : (pnlVal === "" ? 0 : +pnlVal);
    const costs = usd && !isOpen ? { commission: -(+commVal || 0), swap: +f.swap || 0 } : {};
    // a dollar-based pair's $ per point depends on the price: kept at the entry, for risk and R
    const move = (f.direction === "Long" ? +f.exitPrice - +f.entry : +f.entry - +f.exitPrice) * +f.qty;
    const multOut = usd && symbolInfo(sym)?.kind === "fx" && sym.startsWith("USD") ? Math.round(pointValue(sym, +f.entry) * 100) / 100
      : usd && isCross(sym) && !isOpen && pnlNum && Math.abs(move) > 0 ? Math.abs(Math.round(pnlNum / move * 100) / 100) : mult;
    const review = editing ? {} : { setupTag: "", checklist: {}, mistakeTag: null };
    onSave({
      ...review,
      id: editing ? editing.id : newId(), source: "manual", platform: f.platform, ...(usd ? { cur: "$" } : {}),
      market: usd ? (sym || f.market || f.instrument) : f.market || f.instrument, stockName: usd ? sym || f.instrument.trim() : f.instrument.trim(), direction: f.direction,
      entry: f.entry, stopLoss: f.stopLoss || "", target: f.target || "", exitPrice: isOpen ? "" : f.exitPrice,
      qty: String(f.qty), multiplier: multOut, pnl: pnlNum, ...costs, ...(!isOpen && f.exitTime ? { exitTime: f.exitTime } : {}),
      status: isOpen ? "Open" : "Closed", date: f.date, exitDate: isOpen ? "" : f.exitDate,
      entryTime: f.entryTime || "00:00", // unknown time → no false revenge/tilt flags
      // charges follow what it was: MCX, futures, options (premiums) or shares (intraday or delivery by the exit date)
      segment: usd ? "" : (f.market || "").startsWith("MCX") ? "COM" : f.kind === "cash" ? "EQ" : f.market === "Stocks" ? "EQ_DELIVERY" : "FO",
      isOption: !usd && (f.kind ? f.kind === "opt" : !!f.isOption),
    });
  };
  const next = () => { if (!canNext) return; if (step >= lastStep) save(); else setStep(step + 1); };
  const back = () => step > 0 ? setStep(step - 1) : onClose();
  const pick = (patch, toStep) => { up(patch); if (toStep != null) setStep(toStep); };

  const pills = [f.platform, f.instrument, f.direction].filter(Boolean).join(" · ");

  return (
    <div className="qa" role="dialog" aria-modal="true" aria-label={editing ? "Edit trade" : "Add a trade"}>
      <div className="qa-inner" style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px" }}>
        <IconBtn icon="x" label="Close" onClick={tryClose} />
        <div style={{ flex: 1 }}><Meter value={((step + 1) / (lastStep + 1)) * 100} label={`Step ${step + 1} of ${lastStep + 1}`} /></div>
        <div className="tnum faint" style={{ fontSize: 13, minWidth: 34, textAlign: "right" }}>{step + 1}/{lastStep + 1}</div>
      </div>

      <form className="qa-inner" style={{ flex: 1, overflowY: "auto", padding: isMobile ? "16px 20px" : "40px 20px 20px" }} onSubmit={(e) => { e.preventDefault(); next(); }} id="qa-form" noValidate>
        {step > 0 && pills && <div className="faint" style={{ fontSize: 13, marginBottom: 10 }}>{pills}</div>}

        {QA_STEPS[step] === "account" && <>
          <QaTitle headRef={headRef}>Which account?</QaTitle>
          <p className="qa-hint">{world === "prop" ? "Prop accounts are in $." : accounts.some(a => a.id === "ExnessUSD") ? "Kite and Offline are in ₹, Exness in $." : "Kite and Offline are in ₹."}</p>
          <div className="g2-fixed" style={{ gap: 10 }}>
            {accounts.map(a => <button key={a.id} type="button" className="choice" aria-pressed={f.platform === a.id} onClick={() => pick({ platform: a.id, ...((a.cur === "$") !== usd || !f.platform ? { instrument: "", market: "", multiplier: "", customPick: false } : {}) }, 1)}>{a.name}</button>)}
          </div>
          {f.platform === "Kite" && <Alert color={C.blue} icon="info" style={{ marginTop: 16 }}>Kite trades also arrive with your tradebook import. Log one here only if you won't import it, or it'll be counted twice.</Alert>}
          {extras && !editing && <p className="qa-hint" style={{ marginTop: 16 }} data-qa-setup>A setup you didn't take? <button type="button" className="link-btn" onClick={() => { onClose(); extras.openSetup({ book: world === "prop" ? "prop" : "kite" }); }}>Log it as not taken</button></p>}
          {onImport && !editing && <p className="qa-hint" style={{ marginTop: 16 }} data-qa-import>Bringing in a {world === "prop" ? "MT5 report" : "Kite tradebook or an MT5 report"}? <button type="button" className="link-btn" onClick={onImport}>Import instead</button></p>}
        </>}

        {QA_STEPS[step] === "instrument" && <>
          <QaTitle headRef={headRef}>What did you trade?</QaTitle>
          <p className="qa-hint">Pick one, or choose “{usd ? "Other" : "Stock / other"}” to type a name.</p>
          {!usd && <div style={{ marginBottom: 14 }}>
            <Segmented label="Kind of trade" options={[["fut", "Futures"], ["opt", "Options"], ...(f.customPick || f.kind === "cash" ? [["cash", "Shares"]] : [])]} value={f.kind || (f.isOption ? "opt" : "fut")} onChange={(v) => up({ kind: v, kindSet: true })} />
            {f.kind === "opt" && <p className="qa-hint" style={{ margin: "8px 0 0" }}>Prices are the premiums; charges follow options (MCX's for commodities).</p>}
          </div>}
          <div className={isMobile ? "g2-fixed" : "g3-fixed"} style={{ gap: 8 }}>
            {(usd ? usdChoices(trades) : QA_INSTRUMENTS.INR).map(it => (
              <button key={it.label} type="button" className="choice" style={{ fontSize: 15, minHeight: 54 }}
                aria-pressed={f.market === it.market && (it.custom ? !!f.customPick : f.instrument === it.label)}
                onClick={() => pick({ instrument: it.custom ? "" : it.label, market: it.market, multiplier: it.mult, customPick: !!it.custom }, it.custom ? null : 2)}>{it.label}</button>
            ))}
          </div>
          {f.customPick && (
            <div className="g2" style={{ marginTop: 18, gap: 14 }}>
              <Input label="Name" className="text" value={f.instrument} onChange={e => { const v = e.target.value; up({ instrument: v, ...(!usd && !f.kindSet && /\d(CE|PE)$/i.test(v.trim()) ? { kind: "opt" } : {}) }); }} placeholder={usd ? "e.g. GER40" : "e.g. RELIANCE"} autoFocus />
              <Input label={`${cur} per 1 point, per lot`} type="number" value={f.multiplier} onChange={e => up({ multiplier: e.target.value })} placeholder="1" hint={f.kind === "cash" ? "1 for shares" : "Lot size"} />
            </div>
          )}
        </>}

        {QA_STEPS[step] === "direction" && <>
          <QaTitle headRef={headRef}>Long or short?</QaTitle>
          <p className="qa-hint">{f.instrument}</p>
          <div className="g2-fixed" style={{ gap: 10 }}>
            <button type="button" className="choice" style={{ "--c": C.green, minHeight: 80 }} aria-pressed={f.direction === "Long"} onClick={() => pick({ direction: "Long", pnlEdited: false }, 3)}>Long</button>
            <button type="button" className="choice" style={{ "--c": C.red, minHeight: 80 }} aria-pressed={f.direction === "Short"} onClick={() => pick({ direction: "Short", pnlEdited: false }, 3)}>Short</button>
          </div>
        </>}

        {QA_STEPS[step] === "prices" && <>
          <QaTitle headRef={headRef}>Prices</QaTitle>
          <p className="qa-hint">{fromPlan ? "Filled in from your plan. Change the entry to your real fill; leave exit empty while it's open." : "Leave exit empty if the trade is still open."}</p>
          <div className="stack" style={{ gap: 14 }}>
            <div className="g2-fixed" style={{ gap: 10 }}>
              <Input label="Entry" type="number" value={f.entry} onChange={e => up({ entry: e.target.value, pnlEdited: false })} placeholder="0.00" autoFocus={!prefill && !editing} />
              <Input label="Entry date" type="date" value={f.date} onChange={e => up({ date: e.target.value })} max={today()} />
            </div>
            <div className="g2-fixed" style={{ gap: 10 }}>
              <Input label={<>Stop loss <span className="opt">· optional</span></>} type="number" value={f.stopLoss} onChange={e => up({ stopLoss: e.target.value })} placeholder="0.00" aria-invalid={stopWrongSide} hint={stopWrongSide ? `Should be ${f.direction === "Long" ? "below" : "above"} entry for a ${f.direction.toLowerCase()}` : "Unlocks R"} />
              <Input label={<>Entry time <span className="opt">· optional</span></>} type="time" value={f.entryTime} onChange={e => up({ entryTime: e.target.value })} hint="Helps spot revenge trades" className="text" />
            </div>
            <div className="g2-fixed" style={{ gap: 10 }}>
              <Input label="Exit" type="number" value={f.exitPrice} onChange={e => up({ exitPrice: e.target.value, pnlEdited: false })} placeholder="Still open" />
              <Input label="Exit date" type="date" value={isOpen ? "" : f.exitDate} onChange={e => up({ exitDate: e.target.value })} disabled={isOpen} max={today()} aria-invalid={exitBeforeEntry} />
            </div>
            {!isOpen && <div className="g2-fixed" style={{ gap: 10 }}>
              <Input label={<>Target <span className="opt">· optional</span></>} type="number" value={f.target} onChange={e => up({ target: e.target.value })} placeholder="0.00" />
              <Input label={<>Exit time <span className="opt">· optional</span></>} type="time" value={f.exitTime} onChange={e => up({ exitTime: e.target.value })} className="text" hint={usd ? "Puts it on the firm's right day" : null} />
            </div>}
            {exitBeforeEntry && <Alert color={C.red} role="alert">Exit date is before the entry date.</Alert>}
          </div>
        </>}

        {QA_STEPS[step] === "size" && <>
          <QaTitle headRef={headRef}>How many lots?</QaTitle>
          <p className="qa-hint">{usd && symbolInfo(sym)?.kind === "fx" && sym.startsWith("USD") ? `${f.instrument} earns its quote currency; the P&L is converted at your exit price, like MT5 does.` : usd && isCross(sym) ? `${f.instrument} earns ${sym.slice(3)}, not dollars: type its $ per point per lot (a yen cross: 100,000 ÷ USDJPY, about 640; EURGBP: 100,000 × GBPUSD). For a closed trade it's then taken from the P&L you type.` : `${f.instrument} moves ${cur}${mult.toLocaleString("en-IN")} per point per lot. Change it if your contract differs.`}</p>
          <div className="g2-fixed" style={{ gap: 10 }}>
            <Input label="Lots / quantity" type="number" value={f.qty} onChange={e => up({ qty: e.target.value, pnlEdited: false })} placeholder="0" autoFocus />
            <Input label={`${cur} per point, per lot`} type="number" value={f.multiplier} onChange={e => up({ multiplier: e.target.value, pnlEdited: false })} />
          </div>
          {+f.stopLoss > 0 && +f.qty > 0 && +f.entry > 0 && <p className="nsf-hint" style={{ marginTop: 12 }}>Risk at your stop: <span className="tnum" style={{ color: C.text }}>{fmt(Math.abs(+f.entry - +f.stopLoss) * +f.qty * mult, cur)}</span></p>}
          {isOpen && <Alert color={C.accent} icon="info" style={{ marginTop: 16 }}>Still open — it'll sit in Open positions on the Dashboard, where you can close it later.</Alert>}
        </>}

        {QA_STEPS[step] === "pnl" && <>
          <QaTitle headRef={headRef}>Profit or loss</QaTitle>
          <p className="qa-hint">Worked out from your prices, before charges. Edit it if your broker shows a different figure.</p>
          <Input label={`P&L (${cur})${usd ? " · before commission" : ""}`} type="number" value={pnlVal} onChange={e => up({ pnl: e.target.value, pnlEdited: true })} placeholder="0"
            style={{ fontSize: 28, minHeight: 64, fontWeight: 650, color: (+pnlVal || 0) >= 0 ? C.green : C.red }} autoFocus
            hint={usd ? "MT5's Profit column. It stays the firm's money until a payout." : +acct?.share > 0 && +acct.share < 100 ? `The whole account's P&L. ${acct.share}% of it is yours${pnlVal !== "" ? `: ${fmt(+pnlVal * acct.share / 100, cur)}` : ""}.` : null} />
          {usd && <div className="g2-fixed" style={{ gap: 10, marginTop: 14 }}>
            <Input label="Commission ($)" type="number" value={commVal} onChange={e => up({ commission: e.target.value, commissionEdited: true })} placeholder="0" hint={`${commissionPerLot(acct, sym)} per lot`} />
            <Input label={<>Swap ($) <span className="opt">· optional</span></>} type="number" value={f.swap} onChange={e => up({ swap: e.target.value })} placeholder="0" hint="Overnight holds" />
          </div>}
          {usd && pnlVal !== "" && <p className="nsf-hint tnum" style={{ marginTop: 12 }}>Net to the account: <b style={{ color: (+pnlVal - (+commVal || 0) + (+f.swap || 0)) >= 0 ? C.green : C.red }}>{fmt(+pnlVal - (+commVal || 0) + (+f.swap || 0), "$")}</b></p>}
        </>}
      </form>

      {asking ? (
        <UnsavedBar className="qa-inner qa-foot" msg={editing ? "Your changes to this trade aren't saved." : complete ? "This trade isn't saved yet." : "This trade isn't saved yet, and isn't complete."}
          onSave={complete ? () => { setAsking(false); save(); } : null} onDiscard={() => { setAsking(false); onClose(); }} onKeep={keep} />
      ) : (
      <div className="qa-inner" style={{ display: "flex", gap: 10, padding: "12px 20px 18px" }}>
        <Btn variant="ghost" size="lg" onClick={back} style={{ flex: 1 }}>{step === 0 ? "Cancel" : "Back"}</Btn>
        <Btn variant="primary" size="lg" type="submit" form="qa-form" disabled={!canNext} style={{ flex: 2 }}>{step >= lastStep ? (editing ? "Save changes" : "Save trade") : "Next"}</Btn>
      </div>
      )}
    </div>
  );
}
