import { useState } from "react";
import { CHARGE_PARTS } from "../lib/charges.js";
import { CHARGE_KIND_LABEL, notSorted } from "../lib/kiteBook.js";
import { fmtDay } from "../lib/dates.js";
import { fmt, fmt as fmtMoney } from "../lib/money.js";
import { accountName } from "../lib/accounts.js";
import { chargesOf, isUsd, platformOf } from "../lib/trades.js";
import { Btn, Input, Modal } from "../ui/kit.jsx";
import { C } from "../ui/theme.js";

// Kite's own book on screens that already exist (#77, lib/kiteBook.js): the top card's charges and money in and out,
// the funds statement's lines waiting for you, and setting the month's trading capital.

const Row = ({ label, value, sub, color, strong, ...rest }) => (
  <div className="between list-row" style={{ minHeight: 0, padding: "7px 0" }} {...rest}>
    <div style={{ minWidth: 0 }}><div style={{ fontSize: 14, fontWeight: strong ? 650 : 500 }}>{label}</div>{sub && <div className="row-meta">{sub}</div>}</div>
    <span className="tnum" style={{ fontWeight: strong ? 700 : 600, color }}>{value}</span>
  </div>
);
const day = (d) => fmtDay(d, { day: "numeric", month: "short", year: "numeric" });

/** The top card's "Charges & taxes ›": each trade's charges by kind, and the account's own (from the statement) */
export function ChargesSheet({ trades, settings, book, money, pName, onClose }) {
  const parts = Object.fromEntries(CHARGE_PARTS.map(([k]) => [k, 0]));
  const own = new Map(); // an account's own per-lot commission (Offline), apart from Zerodha's itemised charges
  for (const t of trades) {
    if (isUsd(t)) continue;
    const c = chargesOf(t);
    if (!c) continue;
    if (c.flat) { own.set(platformOf(t), (own.get(platformOf(t)) || 0) + (c.totalInr || 0)); continue; }
    for (const [k] of CHARGE_PARTS) parts[k] += c[k] || 0;
  }
  const tradeTotal = Object.values(parts).reduce((s, v) => s + v, 0) + [...own.values()].reduce((s, v) => s + v, 0);
  const kinds = Object.entries(book?.byKind || {}).sort((a, b) => b[1] - a[1]);
  const acct = book?.charges || 0;
  return (
    <Modal title="Charges & taxes" eyebrow={pName} onClose={onClose} width={460}>
      <div className="stack" style={{ gap: 14 }} data-charges-sheet>
        <section aria-label="Trade charges">
          <h3 className="sub-head" style={{ margin: "0 0 4px" }}>Trade charges</h3>
          {CHARGE_PARTS.filter(([k]) => k !== "dp" || parts.dp > 0).map(([k, label]) => <Row key={k} label={label} value={money(parts[k])} data-charge-part={k} />)}
          {[...own.entries()].map(([id, v]) => <Row key={id} label={`${accountName(settings, id)}'s own commission`} value={money(v)} />)}
          <Row label="Trade charges" value={money(tradeTotal)} strong />
        </section>
        {book && (
          <section aria-label="Account charges">
            <h3 className="sub-head" style={{ margin: "0 0 4px" }}>Account charges</h3>
            {kinds.length ? kinds.map(([k, v]) => <Row key={k} label={CHARGE_KIND_LABEL[k] || k} value={money(v)} data-account-charge={k} />)
              : <p className="nsf-hint" style={{ margin: 0 }}>None {pName}. They come from Kite's funds statement, uploaded when you close a month.</p>}
            {kinds.length > 0 && <Row label="Account charges" value={money(acct)} strong />}
          </section>
        )}
        <Row label="All charges & taxes" value={money(tradeTotal + acct)} strong color={C.amber} data-charges-total />
      </div>
    </Modal>
  );
}

/** The top card's "Deposits · Withdrawals ›": the period's money in and out of Kite */
export function FlowsSheet({ book, money, pName, onClose }) {
  // trading money into investments and back, a line a day
  const moves = [];
  for (const f of book?.transfers || []) {
    // an investing withdrawal beyond the investing money left: that part was trading money, a line of its own
    if (f.kind === "out") { moves.push({ id: `invout_${f.date}_${moves.length}`, date: f.date, v: f.v, type: "transfer", out: true }); continue; }
    const last = moves.filter(m => !m.out).pop();
    if (last && last.date === f.date) last.v += f.v; else moves.push({ id: `inv_${f.date}`, date: f.date, v: f.v, type: "transfer" });
  }
  const list = [...(book?.flows || []), ...(book?.investing || []), ...moves.filter(m => Math.abs(m.v) >= 1)].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return (
    <Modal title="Money in and out · Kite" eyebrow={pName} onClose={onClose} width={460}>
      <div data-flows-sheet>
        {list.map(e => e.type === "transfer" ? (
          <Row key={e.id} data-flow={e.out ? "investing-over" : "investments"} label={e.out ? "Withdrawn from trading money" : e.v < 0 ? "Into investments" : "Back from investments"}
            sub={e.out ? `${day(e.date)} · an investing withdrawal beyond the investing money in Kite` : `${day(e.date)} · stocks or MTF, paid from trading money`}
            value={money(e.v, { signed: true })} color={C.textM} />
        ) : (
          <Row key={e.id} data-flow={e.type} label={`${e.type === "deposit" ? "Deposit" : "Withdrawal"}${e.book === "investing" ? " · investing" : ""}`}
            sub={`${day(e.date)}${e.src === "statement" ? " · from the statement" : e.stmt ? " · matched to the statement" : ""}${e.book === "investing" ? " · not trading capital" : ""}`}
            value={money(e.type === "deposit" ? e.amount : -e.amount, { signed: true })} color={e.book === "investing" ? C.textD : e.type === "deposit" ? C.green : C.red} />
        ))}
        <p className="nsf-hint" style={{ marginTop: 10 }}>Trading money moves your capital from its day; the return (time-weighted) never counts it. Money a stock or MTF buy takes from trading leaves it that day, and a sale brings it back.</p>
      </div>
    </Modal>
  );
}

// ── The funds statement's lines waiting for you ──
// What a line can be, by which way its money went: out of Kite (a charge, a withdrawal) or into it (a deposit, a charge
// given back)
const CHOICES = {
  out: [["charge-trading", "Trading charge"], ["charge-investments", "Investment charge"], ["withdrawal", "Withdrawal"], ["ignore", "Ignore"]],
  in: [["deposit", "Deposit"], ["charge-trading", "Trading charge refund"], ["charge-investments", "Investment charge refund"], ["ignore", "Ignore"]],
};
export function NotSorted({ ledger, onSort, hidden = false }) {
  const list = notSorted(ledger);
  if (!list.length) return null;
  const byId = new Map(ledger.map(e => [e.id, e]));
  const amount = (e) => hidden ? "•••" : `${e.type === "deposit" || e.dir === "in" ? "+" : "−"}${fmt(e.amount)}`;
  return (
    <section className="stack" style={{ gap: 6 }} aria-label="Not sorted" data-not-sorted={list.length}>
      <h3 className="sub-head" style={{ margin: 0 }}>Not sorted · {list.length}</h3>
      <p className="nsf-hint" style={{ margin: 0 }}>Lines from Kite's funds statement NSF² won't guess. Trading money moves your trading capital from its day; investing money never does.</p>
      {list.slice(0, 30).map(e => (
        <div key={e.id} className="inset stack" style={{ gap: 6, padding: "10px 12px" }} data-sort-line={e.id}>
          <div className="between" style={{ gap: 10 }}>
            <span style={{ minWidth: 0, fontSize: 13.5 }}><b>{day(e.date)}</b> · {e.note || "Statement line"}</span>
            <span className="tnum" style={{ fontWeight: 650 }}>{amount(e)}</span>
          </div>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {e.cands?.length ? <>
              <span className="nsf-hint" style={{ margin: 0, flexBasis: "100%" }}>Two of your own entries could be this one. Which?</span>
              {e.cands.filter(id => byId.has(id)).map(id => <Btn key={id} size="sm" variant="accent" onClick={() => onSort(e.id, id)}>Yours on {fmtDay(byId.get(id).date)}</Btn>)}
              <Btn size="sm" variant="ghost" onClick={() => onSort(e.id, "trading")}>Neither: trading</Btn>
              <Btn size="sm" variant="ghost" onClick={() => onSort(e.id, "investing")}>Neither: investing</Btn>
            </> : e.type === "deposit" || e.type === "withdrawal" ? <>
              <Btn size="sm" variant="accent" onClick={() => onSort(e.id, "trading")} data-sort="trading">Trading</Btn>
              <Btn size="sm" variant="ghost" onClick={() => onSort(e.id, "investing")} data-sort="investing">Investing</Btn>
            </> : CHOICES[e.dir === "in" ? "in" : "out"].map(([k, l]) => <Btn key={k} size="sm" variant="ghost" onClick={() => onSort(e.id, k)} data-sort={k}>{l}</Btn>)}
          </div>
        </div>
      ))}
      {list.length > 30 && <p className="nsf-hint" style={{ margin: 0 }}>{list.length - 30} more after these.</p>}
    </section>
  );
}

// ── Setting the month's trading capital ──
/** The step itself: Kite total (− money for investing, when there is any) = ₹Z beside what NSF² has (₹W), the difference and why, then the buttons.
 *  At a month close once a capital you set came before: NSF²'s figure leads ([Keep ₹W] [Use Kite's ₹Z]); the first
 *  time, or Recalculate (asked because it's off from Kite): Kite's does ([Use ₹Z] [Keep ₹W]). [Other…] either way. */
export function CapitalPanel({ sug, title, onSet, busy = false, hidden = false }) {
  const [other, setOther] = useState(null);
  const fmt = (n) => hidden ? "•••" : fmtMoney(n); // Hide mode: no amounts, even here
  const full = (n) => hidden ? "•••" : `₹${Math.round(n).toLocaleString("en-IN")}`; // the buttons: to the rupee
  const signed = (n) => hidden ? "•••" : `${n >= 0 ? "+" : "−"}${fmtMoney(Math.abs(n))}`;
  if (!sug) return <p className="nsf-hint" style={{ margin: 0 }} data-capital-panel="none">Nothing from Kite to set it from yet: sync Kite (or close a month with its funds statement), then try again.</p>;
  const { B, Z, W, D, cash, unsettled, open, openFut, mtfBlock = 0, mtfApprox = [], mtfSkipped = [], fromStatement, explainedBy, unexplained, after, wLeads, lastSet } = sug;
  // Kite's total as of the capital's day (the day's own trades and money moved back out or in), so the line adds up
  const total = Z + B;
  const lead = W != null && W > 0 && !!wLeads, canKeep = W != null && W > 0;
  const keepBtn = canKeep && <Btn key="k" variant={lead ? "primary" : "ghost"} disabled={busy} onClick={() => onSet(W)} data-capital-keep
    aria-label={`Keep NSF²'s figure${hidden ? "" : `, ${full(W)}`}`}>Keep {full(W)}</Btn>;
  const useBtn = <Btn key="u" variant={lead ? "ghost" : "primary"} disabled={busy} onClick={() => onSet(Z)} data-capital-use
    aria-label={`Use Kite's figure${hidden ? "" : `, ${full(Z)}`}`}>{lead ? `Use Kite's ${full(Z)}` : `Use ${full(Z)}`}</Btn>;
  const kiteSum = (check) => (
    <p style={{ margin: 0, fontSize: check ? 14 : 15 }} data-capital-sum>{check ? "Check: " : ""}Kite total <b className="tnum" style={check || Math.abs(B) >= 1 ? undefined : { color: C.accent }}>{fmt(total)}</b>{Math.abs(B) >= 1 ? <> − money for investing <b className="tnum">{fmt(B)}</b> = <b className="tnum" style={check ? undefined : { color: C.accent }}>{fmt(Z)}</b></> : null}</p>
  );
  const since = lastSet ? `Since the ${fmt(lastSet.amount)} set from ${fmtDay(lastSet.date)}: plus` : "Your starting capital, plus";
  return (
    <div className="stack" style={{ gap: 10 }} data-capital-panel={Z} data-capital-lead={lead ? "nsf" : "kite"}>
      {title && <h3 className="sub-head" style={{ margin: 0 }}>{title}</h3>}
      {lead ? <>
        <p style={{ margin: 0, fontSize: 15 }} data-capital-w={W}>NSF² has <b className="tnum" style={{ color: C.accent }}>{fmt(W)}</b></p>
        <p className="nsf-hint" style={{ margin: 0 }}>{since} trading money in, less out (stocks and MTF included), plus P&amp;L, less charges.</p>
        {kiteSum(true)}
      </> : kiteSum(false)}
      <p className="nsf-hint" style={{ margin: 0 }}>
        Cash {fmt(cash)} ({fromStatement ? `the statement's closing balance, ${fmtDay(sug.asOf)}` : `the Kite sync of ${fmtDay(sug.syncDay || sug.asOf)}`})
        {Math.abs(unsettled) >= 1 ? ` · ${signed(unsettled)} closed that day, not in the cash yet` : ""}
        {Math.abs(open) >= 1 ? ` · ${signed(open)} for open F&O / MCX positions (what they took from the cash, put back)` : ""}
        {mtfBlock >= 1 ? ` · ${signed(mtfBlock)} MTF mark-to-market Kite holds back (your holdings' paper loss, not trading)` : ""}
        {Math.abs(after) >= 1 ? ` · ${signed(-after)} ${after > 0 ? "since" : "before"} ${fmtDay(sug.at)}, counted on its own day` : ""}
      </p>
      {W != null && (
        <div className="stack" style={{ gap: 4 }} data-capital-diff={Math.round(D)}>
          {lead ? <p style={{ margin: 0 }}>{Math.abs(D) < 1 ? <span style={{ color: C.green }}>Kite agrees ✓</span> : <>Difference <b className="tnum">{signed(D)}</b> (NSF² − Kite)</>}</p>
            : <p style={{ margin: 0 }}>NSF² has <b className="tnum">{fmt(W)}</b> · Kite has <b className="tnum">{fmt(Z)}</b> · {Math.abs(D) < 1 ? <span style={{ color: C.green }}>they agree ✓</span> : <>difference <b className="tnum">{signed(D)}</b></>}</p>}
          {explainedBy.length > 0 && <p className="nsf-hint" style={{ margin: 0 }} data-capital-explained>Explained: {explainedBy.map(x => `${x.label} ${fmt(Math.abs(x.amount))}`).join(", ")}.</p>}
          {openFut > 0 && Math.abs(D) >= 1 && <p className="nsf-hint" style={{ margin: 0 }} data-capital-futures>{openFut} future{openFut !== 1 ? "s" : ""} open at the month's end: {openFut !== 1 ? "their" : "its"} daily settlements are in Kite's cash but not P&amp;L until {openFut !== 1 ? "they close" : "it closes"}, so some of the difference is expected.</p>}
          {mtfSkipped.length > 0 && (() => {
            const noClose = mtfSkipped.filter(x => x.why === "close").map(x => x.sym), noAvg = mtfSkipped.filter(x => x.why === "avg").map(x => x.sym);
            return <p className="nsf-hint" style={{ margin: 0 }} data-capital-mtf-skipped>
              {noClose.length > 0 ? `${noClose.join(", ")}: no closing price from Kite yet, so what Kite holds back for ${noClose.length > 1 ? "their" : "its"} MTF loss isn't counted. Sync again after the market opens. ` : ""}
              {noAvg.length > 0 ? `${noAvg.join(", ")}: Kite didn't send ${noAvg.length > 1 ? "their" : "its"} MTF average, so what it holds back for ${noAvg.length > 1 ? "them" : "it"} isn't counted.` : ""}
            </p>;
          })()}
          {mtfApprox.length > 0 && unexplained !== 0 && <p className="nsf-hint" style={{ margin: 0 }} data-capital-mtf-approx>Bought on MTF over several days ({mtfApprox.join(", ")})? Zerodha counts each day's buy apart, so part of the gap may be that.</p>}
          {unexplained !== 0 && <p style={{ margin: 0, color: C.amber }} data-capital-unexplained>{openFut > 0 ? "Up to " : ""}{fmt(Math.abs(unexplained))} not explained: a missing trade, deposit, withdrawal or charge?{lead ? " Worth a look before you keep NSF²'s." : ""}</p>}
        </div>
      )}
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        {lead ? [keepBtn, useBtn] : [useBtn, keepBtn]}
        {other == null ? <Btn variant="ghost" onClick={() => setOther("")} data-capital-other>Other…</Btn> : (
          <form className="row" style={{ gap: 6 }} onSubmit={(e) => { e.preventDefault(); if (+other > 0) onSet(+other); }} noValidate>
            <Input aria-label="Trading capital" type="number" className="compact" style={{ width: 140 }} value={other} onChange={e => setOther(e.target.value)} placeholder="₹" autoFocus />
            <Btn size="sm" type="submit" variant="accent" disabled={!(+other > 0)}>Set</Btn>
          </form>
        )}
      </div>
      <p className="nsf-hint" style={{ margin: 0 }}>{lead ? "Keep: nothing moves. Kite's or your own: the change" : "The change"} counts as money in or out, never as return.</p>
    </div>
  );
}

/** The bell's "Set December's trading capital", and Recalculate from Accounts & capital */
export function CapitalSheet({ sug, title, eyebrow, onSet, onClose, hidden = false }) {
  return (
    <Modal title={title} eyebrow={eyebrow} onClose={onClose} width={500}>
      <CapitalPanel sug={sug} onSet={(v) => { onSet(v); onClose(); }} hidden={hidden} />
    </Modal>
  );
}
