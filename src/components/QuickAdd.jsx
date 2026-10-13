import { useState, useEffect, useRef } from "react";
import { accountById, activeAccounts } from "../lib/accounts.js";
import { today } from "../lib/dates.js";
import { fmt } from "../lib/money.js";
import { isUsd } from "../lib/trades.js";

import { Btn, IconBtn, Meter, Alert, Input } from "../ui/kit.jsx";
import { C } from "../ui/theme.js";

const QA_INSTRUMENTS = {
  INR: [
    { label: "Gold", market: "MCX Gold", mult: 100 }, { label: "Gold Mini", market: "MCX Gold Mini", mult: 10 },
    { label: "Silver", market: "MCX Silver", mult: 30 }, { label: "Silver Mini", market: "MCX Silver Mini", mult: 5 },
    { label: "Crude Oil", market: "MCX Crude Oil", mult: 100 }, { label: "Natural Gas", market: "MCX Natural Gas", mult: 1250 },
    { label: "Copper", market: "MCX Copper", mult: 2500 }, { label: "Nifty", market: "Nifty 50", mult: 65 },
    { label: "BankNifty", market: "BankNifty", mult: 30 }, { label: "Stock / other", market: "Stock Futures", mult: 1, custom: true },
  ],
  USD: [
    { label: "XAUUSD", market: "XAU/USD (Gold)", mult: 100 }, { label: "XAGUSD", market: "XAG/USD (Silver)", mult: 5000 },
    { label: "USOIL", market: "Oil (WTI/USOIL)", mult: 1000 }, { label: "EURUSD", market: "EUR/USD", mult: 100000 },
    { label: "GBPUSD", market: "GBP/USD", mult: 100000 }, { label: "US30", market: "US30", mult: 1 },
    { label: "NAS100", market: "NAS100", mult: 1 }, { label: "Other", market: "Custom", mult: 1, custom: true },
  ],
};
const QA_STEPS = ["account", "instrument", "direction", "prices", "size", "pnl"];
const QaTitle = ({ headRef, children }) => <h2 ref={headRef} tabIndex={-1} className="qa-q">{children}</h2>;

// A saved manual trade, back into the form's fields (to edit it)
const formOf = (t) => {
  const usd = isUsd(t);
  const preset = QA_INSTRUMENTS[usd ? "USD" : "INR"].find(it => !it.custom && it.market === t.market && it.label === (t.stockName || ""));
  const mult = +t.multiplier || 1;
  const auto = t.exitPrice && t.entry && t.qty ? (t.direction === "Long" ? +t.exitPrice - +t.entry : +t.entry - +t.exitPrice) * +t.qty * mult : null;
  return {
    platform: t.platform || "Kite", instrument: t.stockName || t.market || "", market: t.market || "", multiplier: String(mult), customPick: !preset,
    direction: t.direction || "Long", entry: String(t.entry ?? ""), stopLoss: String(t.stopLoss ?? ""), target: String(t.target ?? ""),
    exitPrice: String(t.exitPrice ?? ""), qty: String(t.qty ?? ""), pnl: String(t.pnl ?? ""),
    pnlEdited: auto != null && Math.abs(auto - (+t.pnl || 0)) > 0.5, // keep a P&L you typed in (broker figure)
    entryTime: t.entryTime && t.entryTime !== "00:00" ? t.entryTime : "", date: t.date || today(), exitDate: t.exitDate || today(), isOption: !!t.isOption,
  };
};

// editing: a saved manual trade to change (its review — grade, notes, tags — is kept). prefill: fields to start a new one.
export function QuickAdd({ settings, prefill, editing, fromPlan, onSave, onClose, isMobile }) {
  const accounts = activeAccounts(settings);
  const [f, setF] = useState(() => ({
    platform: "", instrument: "", market: "", multiplier: "", direction: "",
    entry: "", stopLoss: "", target: "", exitPrice: "", qty: "", pnl: "", pnlEdited: false, entryTime: "",
    date: today(), exitDate: today(), ...(editing ? formOf(editing) : prefill || {}),
  }));
  const [step, setStep] = useState(prefill || editing ? 3 : 0);
  const headRef = useRef(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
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
  const autoPnl = (f.entry && f.exitPrice && f.qty) ? ((f.direction === "Long" ? +f.exitPrice - +f.entry : +f.entry - +f.exitPrice) * +f.qty * mult) : null;
  const pnlVal = f.pnlEdited ? f.pnl : (autoPnl == null ? "" : String(Math.round(autoPnl * 100) / 100));
  const up = (patch) => setF(prev => ({ ...prev, ...patch }));
  const exitBeforeEntry = !isOpen && f.exitDate && f.date && f.exitDate < f.date;
  const stopWrongSide = +f.stopLoss > 0 && +f.entry > 0 && (f.direction === "Long" ? +f.stopLoss >= +f.entry : +f.stopLoss <= +f.entry);

  const canNext = [
    !!f.platform,
    !!f.instrument.trim() && +f.multiplier > 0,
    !!f.direction,
    +f.entry > 0 && !!f.date && (isOpen || (!!f.exitDate && !exitBeforeEntry)),
    +f.qty > 0 && +f.multiplier > 0,
    true,
  ][step];
  const lastStep = isOpen ? 4 : 5; // still-open trades skip the P&L screen
  // Editing sends only what this form controls; the app applies it to the trade as it is now, so a grade or note that
  // synced in while the form was open isn't reverted.
  const save = () => {
    const pnlNum = isOpen ? 0 : (pnlVal === "" ? 0 : +pnlVal);
    const review = editing ? {} : { setupTag: "", checklist: {}, mistakeTag: null };
    onSave({
      ...review,
      id: editing ? editing.id : "m_" + Date.now(), source: "manual", platform: f.platform, ...(usd ? { cur: "$" } : {}),
      market: f.market || f.instrument, stockName: f.instrument.trim(), direction: f.direction,
      entry: f.entry, stopLoss: f.stopLoss || "", target: f.target || "", exitPrice: isOpen ? "" : f.exitPrice,
      qty: String(f.qty), multiplier: mult, pnl: pnlNum,
      status: isOpen ? "Open" : "Closed", date: f.date, exitDate: isOpen ? "" : f.exitDate,
      entryTime: f.entryTime || "00:00", // unknown time → no false revenge/tilt flags
      segment: usd ? "" : (f.market || "").startsWith("MCX") ? "COM" : f.market === "Stocks" ? "EQ_DELIVERY" : "FO",
      isOption: !!f.isOption,
    });
  };
  const next = () => { if (!canNext) return; if (step >= lastStep) save(); else setStep(step + 1); };
  const back = () => step > 0 ? setStep(step - 1) : onClose();
  const pick = (patch, toStep) => { up(patch); if (toStep != null) setStep(toStep); };

  const pills = [f.platform, f.instrument, f.direction].filter(Boolean).join(" · ");

  return (
    <div className="qa" role="dialog" aria-modal="true" aria-label={editing ? "Edit trade" : "Add a trade"}>
      <div className="qa-inner" style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px" }}>
        <IconBtn icon="x" label="Close" onClick={onClose} />
        <div style={{ flex: 1 }}><Meter value={((step + 1) / (lastStep + 1)) * 100} label={`Step ${step + 1} of ${lastStep + 1}`} /></div>
        <div className="tnum faint" style={{ fontSize: 13, minWidth: 34, textAlign: "right" }}>{step + 1}/{lastStep + 1}</div>
      </div>

      <form className="qa-inner" style={{ flex: 1, overflowY: "auto", padding: isMobile ? "16px 20px" : "40px 20px 20px" }} onSubmit={(e) => { e.preventDefault(); next(); }} id="qa-form" noValidate>
        {step > 0 && pills && <div className="faint" style={{ fontSize: 13, marginBottom: 10 }}>{pills}</div>}

        {QA_STEPS[step] === "account" && <>
          <QaTitle headRef={headRef}>Which account?</QaTitle>
          <p className="qa-hint">Your own accounts are in ₹. Prop firms are in $.</p>
          <div className="g2-fixed" style={{ gap: 10 }}>
            {accounts.map(a => <button key={a.id} type="button" className="choice" aria-pressed={f.platform === a.id} onClick={() => pick({ platform: a.id, ...((a.cur === "$") !== usd || !f.platform ? { instrument: "", market: "", multiplier: "", customPick: false } : {}) }, 1)}>{a.name}</button>)}
          </div>
          {f.platform === "Kite" && <Alert color={C.blue} icon="info" style={{ marginTop: 16 }}>Kite trades also arrive with your tradebook import. Log one here only if you won't import it, or it'll be counted twice.</Alert>}
        </>}

        {QA_STEPS[step] === "instrument" && <>
          <QaTitle headRef={headRef}>What did you trade?</QaTitle>
          <p className="qa-hint">Pick one, or choose “{usd ? "Other" : "Stock / other"}” to type a name.</p>
          <div className={isMobile ? "g2-fixed" : "g3-fixed"} style={{ gap: 8 }}>
            {QA_INSTRUMENTS[usd ? "USD" : "INR"].map(it => (
              <button key={it.label} type="button" className="choice" style={{ fontSize: 15, minHeight: 54 }}
                aria-pressed={f.market === it.market && (it.custom ? !!f.customPick : f.instrument === it.label)}
                onClick={() => pick({ instrument: it.custom ? "" : it.label, market: it.market, multiplier: it.mult, customPick: !!it.custom }, it.custom ? null : 2)}>{it.label}</button>
            ))}
          </div>
          {f.customPick && (
            <div className="g2" style={{ marginTop: 18, gap: 14 }}>
              <Input label="Name" className="text" value={f.instrument} onChange={e => up({ instrument: e.target.value })} placeholder={usd ? "e.g. GER40" : "e.g. RELIANCE"} autoFocus />
              <Input label={`${cur} per 1 point, per lot`} type="number" value={f.multiplier} onChange={e => up({ multiplier: e.target.value })} placeholder="1" hint="Lot size for stock futures, 1 for cash stocks" />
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
            {exitBeforeEntry && <Alert color={C.red} role="alert">Exit date is before the entry date.</Alert>}
          </div>
        </>}

        {QA_STEPS[step] === "size" && <>
          <QaTitle headRef={headRef}>How many lots?</QaTitle>
          <p className="qa-hint">{f.instrument} moves {cur}{mult.toLocaleString("en-IN")} per point per lot. Change it if your contract differs.</p>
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
          <Input label={`P&L (${cur})`} type="number" value={pnlVal} onChange={e => up({ pnl: e.target.value, pnlEdited: true })} placeholder="0"
            style={{ fontSize: 28, minHeight: 64, fontWeight: 650, color: (+pnlVal || 0) >= 0 ? C.green : C.red }} autoFocus
            hint={usd ? "The account's P&L in $. It stays the firm's money until a payout." : null} />
        </>}
      </form>

      <div className="qa-inner" style={{ display: "flex", gap: 10, padding: "12px 20px 18px" }}>
        <Btn variant="ghost" size="lg" onClick={back} style={{ flex: 1 }}>{step === 0 ? "Cancel" : "Back"}</Btn>
        <Btn variant="primary" size="lg" type="submit" form="qa-form" disabled={!canNext} style={{ flex: 2 }}>{step >= lastStep ? (editing ? "Save changes" : "Save trade") : "Next"}</Btn>
      </div>
    </div>
  );
}
