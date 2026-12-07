import { createContext, useContext, useEffect, useId, useState } from "react";
import { accountsOf, DEFAULT_SPLIT, isMemberApp, isOwnUsd, newAccountId, worldOfAccount } from "../lib/accounts.js";
import { dayBaseOf, LEDGER_LABEL, LEDGER_TYPES, ledgerOf, newLedgerId, pledgedOn, propMoney, withStartCapital } from "../lib/capital.js";
import { notSorted, statementTwin } from "../lib/kiteBook.js";
import { NotSorted } from "./KiteBook.jsx";
import { addDays, fmtDay, today } from "../lib/dates.js";
import { riskChange, riskDefaults, riskHistory, riskOn } from "../lib/risk.js";
import { fmt, fmt as fmtMoney } from "../lib/money.js";
import { platformOf } from "../lib/trades.js";
import { defaultProgram, defaultTz, firmOf, FIRMS, nextPhase, PAYOUT_PLANS, PHASE_LABEL, phaseName, programOf, PROGRAMS, programsFor, rulesOf, SERVER_TZ, STATUSES } from "../lib/prop.js";
import { investmentsOf } from "../lib/investments.js";
import { Alert, Badge, Btn, IconBtn, Input, Modal, Segmented, Select } from "../ui/kit.jsx";
import { showFirstError } from "../ui/focus.js";
import { InvestmentsPanel } from "./Investments.jsx";
import { C, cx, tone } from "../ui/theme.js";

// Edits typed but not yet saved, by form: Done saves them all, closing any other way asks first (ST1)
const Pending = createContext(null);
// Each entry: { dirty(), flush() }. A form registers itself; a scope (one account's tab, the account list) registers
// its forms as one entry, so they can be saved on their own and still count for the dialog's Done.
function usePending(dirty, flush) {
  const reg = useContext(Pending), id = useId();
  useEffect(() => { if (!reg) return; reg.set(id, { dirty: () => dirty, flush }); return () => { reg.delete(id); }; });
}
const anyDirty = (reg) => [...reg.values()].some(p => p.dirty());
// Save every form with something typed; false (and the first error in view) when one isn't valid
const flushAll = (reg, show = true) => {
  const ok = [...reg.values()].filter(p => p.dirty()).map(p => p.flush()).every(x => x !== false);
  if (!ok && show) showFirstError();
  return ok;
};
function usePendingScope() {
  const [scope] = useState(() => new Map());
  const parent = useContext(Pending), id = useId();
  useEffect(() => {
    if (!parent) return;
    parent.set(id, { dirty: () => anyDirty(scope), flush: () => flushAll(scope, false) });
    return () => { parent.delete(id); };
  }, [parent, id, scope]);
  return scope;
}

// Accounts & capital, for the world you're in. Personal: your own money, one tab per ₹ account (Kite, Offline…) with
// its own starting capital and money in and out. Prop: what the firms paid you, your prop accounts (with what each
// challenge cost) and their payouts and fees. Changes apply straight away (each one is its own synced record).
export function AccountsModal({ settings, trades, capital, kiteLive = null, mtfBuys = [], onChange, onClose, notify, focus = null, world = "personal", propActions, kiteBook = null }) {
  const accounts = accountsOf(settings);
  const ledger = ledgerOf(settings);
  const used = new Set(trades.map(platformOf));
  const [pending] = useState(() => new Map());
  const dirty = () => anyDirty(pending);
  // Every form with something typed saves; one that isn't valid keeps the dialog open and shows why
  const saveAll = () => flushAll(pending);
  const setAccount = (id, fields) => onChange(prev => ({ ...prev, accounts: { ...(prev.accounts || {}), [id]: { ...(prev.accounts?.[id] || {}), ...fields } } }));
  const setEntry = (id, entry) => onChange(prev => {
    const next = { ...(prev.ledger || {}) };
    if (entry) next[id] = entry; else delete next[id];
    return { ...prev, ledger: next };
  });
  return (
    <Modal title="Accounts & capital" eyebrow="Your money" width={680} onClose={onClose} unsaved={{ dirty, save: saveAll }}
      footer={<Btn variant="primary" size="lg" onClick={() => { if (saveAll()) onClose(); }} style={{ flex: 1 }}>Done</Btn>}>
      <Pending.Provider value={pending}>
      <div className="stack" style={{ gap: 18 }}>
        {world === "prop" ? <>
          <PropMoneySection settings={settings} trades={trades} />
          <AccountsSection accounts={accounts} used={used} ledger={ledger} settings={settings} trades={trades} setAccount={setAccount} setEntry={setEntry} onChange={onChange} notify={notify} focus={focus} world={world} propActions={propActions} />
          <LedgerSection accounts={accounts} ledger={ledger} setEntry={setEntry} notify={notify} world={world} focus={focus} />
        </> : <>
          <PersonalSection settings={settings} accounts={accounts} used={used} ledger={ledger} capital={capital} kiteLive={kiteLive} mtfBuys={mtfBuys} focus={focus} setEntry={setEntry} onChange={onChange} notify={notify} kiteBook={kiteBook} />
          <AccountsSection accounts={accounts} used={used} ledger={ledger} settings={settings} trades={trades} setAccount={setAccount} setEntry={setEntry} onChange={onChange} notify={notify} focus={focus} world={world} propActions={propActions} />
        </>}
      </div>
      </Pending.Provider>
    </Modal>
  );
}

// Prop: what the firms have actually paid you, in rupees. Their balances are theirs until paid out, so prop never
// counts in your personal capital (that lives in the Personal world).
function PropMoneySection({ settings, trades }) {
  const pm = propMoney(settings, trades);
  return (
    <section className="stack" style={{ gap: 10 }} aria-labelledby="acc-propmoney">
      <h3 id="acc-propmoney" className="sub-head" style={{ marginTop: 0 }}>Prop money</h3>
      <div className="inset">
        <div className="nsf-stat-label">What prop trading has paid you · payouts less fees</div>
        <div className="tnum" style={{ fontSize: 24, fontWeight: 700, marginTop: 2, color: pm.payouts || pm.fees ? tone(pm.net) : C.text }}>{pm.net > 0 ? "+" : pm.net < 0 ? "−" : ""}{fmt(Math.abs(pm.net))}</div>
        <div className="nsf-hint tnum" style={{ marginTop: 4 }}>Payouts received {fmt(pm.payouts)} · fees paid {fmt(pm.fees)}</div>
      </div>
      <p className="nsf-hint">Only rupees that reached or left your bank. Your personal capital is in the Personal world: prop money never counts in it.</p>
    </section>
  );
}

// Personal: your capital, every ₹ account together, then one tab per account with its own, and your investments
const INV = "__investments";
function PersonalSection({ settings, accounts, used, ledger, capital, kiteLive, mtfBuys, focus, setEntry, onChange, notify, kiteBook = null }) {
  const keep = (a) => !a.archived || used.has(a.id) || ledger.some(e => e.account === a.id);
  const own = accounts.filter(a => a.kind === "broker" && a.cur === "₹" && keep(a));
  const usd = accounts.filter(a => isOwnUsd(a) && keep(a) && !(a.id === "ExnessUSD" && a.archived)); // Exness: your own $, apart from the ₹ total; none while archived (#84)
  const tabs = [...own, ...usd];
  const [seg, setSeg] = useState(focus === "investments" ? INV : focus === "kite-book" ? "Kite" : tabs.some(x => x.id === focus) ? focus : own[0]?.id || "Kite");
  useEffect(() => { if (focus === "kite-book") document.getElementById("acc-kite-book")?.scrollIntoView({ block: "start" }); }, [focus]);
  const a = seg === INV ? null : tabs.find(x => x.id === seg) || own[0];
  // Another tab: what's typed on this one (its capital, risk and ledger forms) is saved first, as Done would, and never
  // carried over to the next account. Forms elsewhere in the dialog are left alone.
  const tab = usePendingScope();
  const pickTab = (id) => { if (id === (a?.id || INV)) return; if (flushAll(tab)) setSeg(id); };
  return (
    <section className="stack" style={{ gap: 12 }} aria-labelledby="acc-capital">
      <h3 id="acc-capital" className="sub-head" style={{ marginTop: 0 }}>Personal capital</h3>
      <div className="inset">
        <div className="nsf-stat-label">Capital now · every ₹ account</div>
        <div className="tnum" style={{ fontSize: 24, fontWeight: 700, marginTop: 2 }}>{fmt(capital.now())}</div>
        <div className="nsf-hint tnum" style={{ marginTop: 4 }}>{own.map(x => `${x.name} ${fmt(capital.account(x.id).now())}`).join(" · ")}</div>
      </div>
      {!capital.split && <p className="nsf-hint" style={{ margin: 0 }}>Your starting capital is all Kite's for now. Give each account its own below and each is tracked apart: its capital, risk per trade and returns.</p>}
      <Segmented label="Account" options={[...tabs.map(x => [x.id, x.name]), [INV, "Investments"]]} value={a?.id || INV} onChange={pickTab} />
      {!a && <InvestmentsPanel inv={investmentsOf(kiteLive, { settings, fills: mtfBuys })} settings={settings}
        onMtf={(sym, patch) => onChange(s => ({ ...s, mtf: { ...(s.mtf || {}), [sym]: { ...(s.mtf?.[sym] || {}), ...patch } } }))} />}
      {a && isOwnUsd(a) && <p className="nsf-hint" style={{ margin: 0 }} data-own-usd={a.id}>Your own money in $, kept apart: it never counts in your ₹ capital, risk per trade or weekly ceiling. 1R is 1% of its own capital on the day of each trade, so add deposits below (not by changing the starting capital) and your R stays comparable.</p>}
      <Pending.Provider value={tab}>
      {a && <AccountCapital key={a.id} account={a} model={capital.account(a.id)} start={isOwnUsd(a) ? +a.startCapital || 0 : capital.starts[a.id] || 0} locked={used.has(a.id)} onChange={onChange} notify={notify} />}
      {a?.id === "Kite" && kiteBook && <TradingCapital ledger={ledger} model={capital.account("Kite")} onRecalculate={kiteBook.onRecalculate} hidden={kiteBook.hidden} />}
      {a?.id === "Kite" && kiteBook && <NotSorted ledger={ledger} onSort={kiteBook.onSort} hidden={kiteBook.hidden} />}
      {a && <AccountRisk key={"r" + a.id} settings={settings} account={a} capitalOpen={dayBaseOf(capital.of(a.id), today()) + (a.id === "Kite" ? pledgedOn(settings, today()) : 0)} onChange={onChange} notify={notify} />}
      {a && <LedgerSection key={"l" + a.id} accounts={accounts} ledger={ledger} setEntry={setEntry} notify={notify} world="personal" account={a.id} />}
      </Pending.Provider>
    </section>
  );
}

// Kite's trading capital (#77): a figure you set, checked against Kite once a month; Recalculate resets it any day
function TradingCapital({ ledger, model, onRecalculate, hidden }) {
  const last = ledger.filter(e => e.type === "capital-set" && (e.account || "Kite") === "Kite").pop();
  return (
    <div className="inset between" style={{ gap: 12, flexWrap: "wrap" }} id="acc-kite-book" data-trading-capital={last ? last.date : "none"}>
      <div style={{ minWidth: 0 }}>
        <div className="nsf-stat-label">Trading capital · Kite</div>
        <div className="tnum" style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>{hidden ? "•••" : fmt(model.now())}</div>
        <div className="nsf-hint" style={{ marginTop: 2 }}>{last ? `Set to ${hidden ? "•••" : fmt(last.amount)} from ${fmtDay(last.date, { day: "numeric", month: "short", year: "numeric" })}, then trading money in and out, P&L and charges.` : "Not set from Kite yet: the first is at your next month close, or Recalculate now."}</div>
      </div>
      <Btn size="sm" variant="ghost" icon="refresh" onClick={onRecalculate} data-recalculate>Recalculate from Kite</Btn>
    </div>
  );
}

// Starting capital locks once the account has trades (#84 3d): changing it would move every past trade's R and the
// drawdown history. Money in or out from then on is a dated deposit or withdrawal below; a real mistake in the starting
// figure can still be corrected, after saying what it changes.
function AccountCapital({ account, model, start, locked = false, onChange, notify }) {
  const [v, setV] = useState(() => String(start || ""));
  const [unlocked, setUnlocked] = useState(false);
  const lockedNow = locked && !unlocked;
  const now = model.now(), flows = model.flows, pnl = model.pnl, cur = account.cur;
  const setJumps = (model.jumps || []).reduce((x, j) => x + j.v, 0); // trading capital you set (#77): not money in or out
  // A small $ account (Exness) to the cent: $1,010, not $1.0K
  const fmt = (n) => cur === "$" ? "$" + (+n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 }) : fmtMoney(n, cur);
  const save = (e) => {
    e?.preventDefault();
    const n = Math.max(0, +v || 0);
    if (n === start) return true;
    // Exness ($) is apart from your ₹ total: only its own starting capital changes
    onChange(prev => isOwnUsd(account) ? { ...prev, accounts: { ...(prev.accounts || {}), [account.id]: { ...(prev.accounts?.[account.id] || {}), startCapital: n } } } : withStartCapital(prev, account.id, n));
    notify(`${account.name} starting capital saved`);
    return true;
  };
  // An emptied field (or "12,00,000", which a number field reads as empty) is not "₹0": Done leaves it alone
  usePending(!lockedNow && v.trim() !== "" && Math.max(0, +v || 0) !== start, save);
  return (
    <div className="stack" style={{ gap: 10 }} data-capital={account.id}>
      <div className="inset">
        <div className="nsf-stat-label">{account.name} · capital now</div>
        <div className="tnum" style={{ fontSize: 22, fontWeight: 700, marginTop: 2, color: now < 0 ? C.red : C.text }}>{now < 0 ? "−" : ""}{fmt(Math.abs(now))}</div>
        <div className="nsf-hint tnum" style={{ marginTop: 4 }}>
          Starting {fmt(start)} · money in/out <span style={{ color: tone(flows - setJumps), whiteSpace: "nowrap" }}>{flows - setJumps >= 0 ? "+" : "−"}{fmt(Math.abs(flows - setJumps))}</span>{Math.abs(setJumps) >= 1 ? <> · capital you set <span style={{ whiteSpace: "nowrap" }}>{setJumps >= 0 ? "+" : "−"}{fmt(Math.abs(setJumps))}</span></> : ""} · net P&amp;L{model.jumps?.length || account.id === "Kite" ? " after account charges" : ""} <span style={{ color: tone(pnl), whiteSpace: "nowrap" }}>{pnl >= 0 ? "+" : "−"}{fmt(Math.abs(pnl))}</span>
        </div>
      </div>
      <form className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }} onSubmit={save} noValidate>
        <Input label={`${account.name} starting capital (${cur})`} type="number" value={v} onChange={e => setV(e.target.value)} placeholder={cur === "$" ? "e.g. 1000" : "e.g. 1200000"} wrapStyle={{ flex: "1 1 220px" }} disabled={lockedNow} data-start-locked={lockedNow ? "yes" : "no"}
          hint={lockedNow ? `Locked: ${account.name} has trades, and changing this would change every past trade's R and your drawdowns. Add money in or out below, on its date.` : unlocked ? "Correcting a mistake: this changes every past trade's R and your drawdown history." : `What ${account.name} held before your first trade here${+v > 0 ? ` (${fmt(+v)})` : ""}. Later deposits and withdrawals go below.`} />
        {lockedNow ? <Btn type="button" variant="quiet" onClick={() => setUnlocked(true)} data-start-unlock>Correct a mistake</Btn>
          : <Btn type="submit" variant="accent" disabled={Math.max(0, +v || 0) === start}>Save</Btn>}
      </form>
    </div>
  );
}

// When an account's risk changed: "2% until 17 Oct · 2.5% from 18 Oct"
const riskHistoryText = (acct, withAdd = true) => riskHistory(acct).map(h => {
  const pctTxt = `${h.per}%${withAdd && h.add !== h.per ? ` (adds ${h.add}%)` : ""}`;
  const until = h.to ? fmtDay(addDays(h.to, -1)) : "";
  return h.from === "0000" ? `${pctTxt} until ${until}` : h.to ? `${pctTxt} ${fmtDay(h.from)} – ${until}` : `${pctTxt} from ${fmtDay(h.from)}`;
}).join(" · ");

// One personal account's risk per trade (and per add), as % of its capital; 1R = 1%. A change applies from today.
// capitalOpen: its capital at the start of today (Kite: plus pledged margin), the base the sidebar and calculator size on (ST3)
function AccountRisk({ settings, account, capitalOpen, onChange, notify }) {
  const fmt = (n) => fmtMoney(n, account.cur);
  const saved = { risk: String(account.risk ?? ""), add: String(account.add ?? "") };
  const [v, setV] = useState(saved);
  const [err, setErr] = useState("");
  const d = riskDefaults(settings, account), cur = riskOn(settings, account);
  const per = +v.risk > 0 ? +v.risk : d.per, add = v.add !== "" && +v.add >= 0 ? +v.add : +v.risk > 0 ? per : d.add;
  const dirty = v.risk !== saved.risk || v.add !== saved.add;
  const save = (e) => {
    e?.preventDefault();
    if ([v.risk, v.add].some(x => x !== "" && !(+x >= 0))) { setErr("Enter a % (e.g. 2.5), or leave it empty for your default."); return false; }
    if (v.risk !== "" && !(+v.risk > 0)) { setErr("Risk per trade is more than 0%."); return false; }
    const patch = riskChange(settings, account, v);
    onChange(prev => ({ ...prev, accounts: { ...(prev.accounts || {}), [account.id]: { ...(prev.accounts?.[account.id] || {}), ...patch } } }));
    notify(per === cur.per && add === cur.add ? `${account.name} risk saved` : `${account.name}: ${per}% a trade from today`);
    return true;
  };
  usePending(dirty, save);
  const hist = riskHistoryText(account);
  return (
    <form className="stack" style={{ gap: 10 }} onSubmit={save} noValidate data-risk-form={account.id}>
      <div className="nsf-stat-label" style={{ marginTop: 4 }}>{account.name} · risk per trade</div>
      <div className="g2-fixed" style={{ gap: 12 }}>
        <Input label={`${account.name} risk per trade (%)`} type="number" value={v.risk} onChange={e => { setV({ ...v, risk: e.target.value }); setErr(""); }} placeholder={String(d.per)}
          hint={capitalOpen > 0 ? `= ${fmt(capitalOpen * per / 100)} a trade (${per}R) · 1R today ${fmt(capitalOpen / 100)} (at the open)` : `${per}R`} />
        <Input label={`Each add on ${account.name} (%)`} type="number" value={v.add} onChange={e => { setV({ ...v, add: e.target.value }); setErr(""); }} placeholder={String(+v.risk > 0 ? per : d.add)}
          hint={add > 0 ? `+${fmt(capitalOpen * add / 100)} on each add` : "0 = you don't add"} />
      </div>
      {err && <Alert color={C.red} role="alert">{err}</Alert>}
      <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <Btn type="submit" variant="accent" disabled={!dirty}>Save risk</Btn>
        <span className="nsf-hint">{v.risk === "" ? `Empty: your default (${d.per}%, Settings).` : "A change applies from today: older trades keep the risk of their day."}</span>
      </div>
      {hist && <p className="nsf-hint" style={{ margin: 0 }} data-risk-history={account.id}>{hist}</p>}
    </form>
  );
}

const emptyEntry = (type = "deposit") => ({ type, account: "", date: today(), amount: "", usd: "", note: "" });
// Money in and out for the world you're in: Personal, one account's deposits and withdrawals (those from before
// accounts were picked count as Kite's); Prop, the firms' payouts and what the challenges cost.
const PROP_TYPES = new Set(["payout", "fee"]);
const LISTED = new Set(["deposit", "withdrawal", "capital-set"]);
function LedgerSection({ accounts, ledger, setEntry, notify, world, focus, account: fixed = null }) {
  const notSortedIds = new Set(notSorted(ledger).map(e => e.id));
  const isProp = world === "prop";
  const cur = fixed ? accounts.find(a => a.id === fixed)?.cur || "₹" : "₹"; // Exness: its money in and out in $
  const fmt = (n) => fmtMoney(n, cur);
  const [f, setF] = useState(() => emptyEntry(isProp ? "fee" : "deposit"));
  useEffect(() => { if (focus === "ledger") document.getElementById("acc-ledger")?.scrollIntoView({ block: "start" }); }, [focus]);
  const [err, setErr] = useState("");
  const types = LEDGER_TYPES.filter(([t]) => PROP_TYPES.has(t) === isProp);
  const choices = fixed ? accounts.filter(a => a.id === fixed) : accounts.filter(a => isProp ? a.kind === "prop" : a.cur === "₹" && a.kind === "broker").filter(a => !a.archived || isProp).filter(a => !a.unclaimed || ledger.some(e => e.account === a.id));
  const acct = choices.some(a => a.id === f.account) ? f.account : choices[0]?.id || "";
  const up = (patch) => { setF(prev => ({ ...prev, ...patch })); setErr(""); };
  const cycleAcct = isProp && rulesOf(accounts.find(a => a.id === acct) || {}).settle === "cycle";
  const add = (e) => {
    e?.preventDefault();
    if (!(+f.amount > 0)) { setErr(`Enter the amount in ${cur}.`); return false; }
    if (!f.date || f.date > today()) { setErr("Pick a date up to today."); return false; }
    if (isProp && !acct) { setErr("Add a prop account first (below)."); return false; }
    const id = newLedgerId();
    // the same money already in from Kite's funds statement: this entry is that line (#77)
    const stmt = !isProp ? statementTwin(ledger, { type: f.type, account: acct, date: f.date, amount: +f.amount }) : null;
    // a payout on a FundedNext cycle account is the reward reaching your bank: the cycle's settlement moved the balance (#78)
    const received = f.type === "payout" && cycleAcct;
    setEntry(id, { type: f.type, account: acct, date: f.date, amount: +f.amount, ...(f.type === "payout" && +f.usd > 0 ? { usd: +f.usd } : {}), ...(received ? { received: true } : {}), ...(f.note.trim() ? { note: f.note.trim() } : {}), ...(stmt ? { stmt } : {}) });
    notify(`${LEDGER_LABEL[f.type]} of ${fmt(+f.amount)} added`);
    setF({ ...emptyEntry(), type: f.type, account: acct });
    return true;
  };
  usePending(f.amount !== "" || !!f.note.trim() || f.usd !== "", add);
  const nameOf = (id) => accounts.find(a => a.id === id)?.name || id;
  const sign = (t) => t === "deposit" || t === "payout" ? 1 : -1;
  // Money in and out (and the trading capital you set); the statement's charges are on the Dashboard's charges and the
  // Investments card, and its lines still to sort just above
  const shown = isProp ? PROP_TYPES : LISTED;
  const list = ledger.filter(e => shown.has(e.type) && !(e.type !== "capital-set" && notSortedIds.has(e.id)) && (!fixed || (e.account || "Kite") === fixed)).reverse();
  return (
    <section className="stack" style={{ gap: 10 }} aria-labelledby="acc-ledger">
      <h3 id="acc-ledger" className="sub-head">{fixed ? `Money in and out · ${choices[0]?.name || fixed}` : isProp ? "Payouts and fees" : "Money in and out"}</h3>
      {list.length ? (
        <div>
          {list.map(e => (
            <div key={e.id} className="list-row">
              <div style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}><span className="row-title">{LEDGER_LABEL[e.type]}</span><Badge color={C.textM}>{nameOf(e.account) || "Personal"}</Badge>
                  {e.book === "investing" && <Badge color={C.textM}>Investing</Badge>}{(e.src === "statement" || e.stmt) && <Badge color={C.green}>{e.src === "statement" ? "Statement" : "✓ Statement"}</Badge>}</div>
                <div className="row-meta">{fmtDay(e.date, { day: "numeric", month: "short", year: "numeric" })}{e.usd ? ` · $${e.usd.toLocaleString("en-US")} ${e.received ? "paid to you" : "out of the account"}` : ""}{e.note ? ` · ${e.note}` : ""}</div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                {e.type === "payout" && !e.amount ? <RupeesFor e={e} setEntry={setEntry} notify={notify} /> :
                e.type === "capital-set" ? <span className="tnum" style={{ fontWeight: 650 }}>{fmt(e.amount)}</span> :
                <span className="tnum" style={{ fontWeight: 650, color: e.book === "investing" ? C.textD : sign(e.type) > 0 ? C.green : C.red }}>{sign(e.type) > 0 ? "+" : "−"}{fmt(e.amount)}</span>}
                {/* Kite's money: trading unless you say it was for investing (#77) */}
                {(e.type === "deposit" || e.type === "withdrawal") && (e.account || "Kite") === "Kite" && !isProp && (
                  <Btn size="sm" variant="ghost" data-book-toggle={e.book === "investing" ? "investing" : "trading"} aria-label={`${LEDGER_LABEL[e.type]} of ${fmt(e.amount)} on ${fmtDay(e.date)}: ${e.book === "investing" ? "investing. Make it trading" : "trading. Make it investing"}`}
                    onClick={() => {
                      const { id, ...entry } = e; setEntry(id, { ...Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== "" && v !== 0)), book: e.book === "investing" ? "trading" : "investing" });
                      // a capital you set after it took the money as it then stood: it changes only when you set it again
                      const set = ledger.filter(x => x.type === "capital-set" && (x.account || "Kite") === "Kite" && x.date > e.date).pop();
                      if (set) notify?.(`Kite's capital from ${fmtDay(set.date)} already counts this. Recalculate it at the month close to pick it up.`);
                    }}>
                    {e.book === "investing" ? "Investing" : "Trading"}
                  </Btn>
                )}
                <IconBtn icon="trash" className="sm" label={`Delete ${LEDGER_LABEL[e.type].toLowerCase()} of ${fmt(e.amount)} on ${fmtDay(e.date)}`} onClick={() => {
                  const { id, ...entry } = e;
                  setEntry(id, null);
                  notify(`${LEDGER_LABEL[e.type]} deleted`, { label: "Undo", fn: () => setEntry(id, Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== "" && v !== 0))) });
                }} />
              </div>
            </div>
          ))}
        </div>
      ) : <p className="nsf-hint">{isProp ? "Nothing yet. Add each challenge's fee and every payout as they happen, in rupees." : "Nothing yet. Add deposits and withdrawals as they happen."}</p>}
      <form className="inset stack" style={{ gap: 12 }} onSubmit={add} aria-label="Add money in or out" noValidate>
        <div className="g2" style={{ gap: 12 }}>
          <Select label="Type" value={f.type} onChange={e => up({ type: e.target.value })} options={types.map(([v, l]) => ({ value: v, label: l }))} />
          {!fixed && <Select label="Account" value={acct} onChange={e => up({ account: e.target.value })} disabled={!choices.length}
            options={choices.length ? choices.map(a => ({ value: a.id, label: a.name + (a.archived ? " (archived)" : "") })) : [{ value: "", label: "No prop accounts yet" }]} />}
          <Input label="Date" type="date" value={f.date} max={today()} onChange={e => up({ date: e.target.value })} />
          <Input label={f.type === "payout" ? "Received (₹)" : f.type === "fee" ? "Paid (₹)" : `Amount (${cur})`} type="number" value={f.amount} onChange={e => up({ amount: e.target.value })} placeholder="0"
            hint={isProp ? "What actually reached or left your bank, in rupees" : null} />
          {f.type === "payout" && <Input label={<>{cycleAcct ? "Your share ($, after the split)" : "Taken out of the account ($)"} <span className="opt">· optional</span></>} type="number" value={f.usd} onChange={e => up({ usd: e.target.value })} placeholder="e.g. 2500"
            hint={cycleAcct ? "FundedNext settles each cycle itself and resets the account: this never moves it." : "The gross profit withdrawn, before the split. Keeps the account's unpaid profit right."} />}
          <Input label={<>Note <span className="opt">· optional</span></>} className="text" value={f.note} onChange={e => up({ note: e.target.value })} placeholder={f.type === "fee" ? "e.g. 100K challenge" : ""} />
        </div>
        {err && <Alert color={C.red} role="alert">{err}</Alert>}
        <Btn type="submit" variant="accent" icon="plus" style={{ alignSelf: "flex-start" }}>Add {LEDGER_LABEL[f.type].toLowerCase()}</Btn>
      </form>
    </section>
  );
}

// A payout found in an MT5 report: the $ taken out is known, the ₹ that reached your bank isn't yet
function RupeesFor({ e, setEntry, notify }) {
  const [v, setV] = useState("");
  const [err, setErr] = useState("");
  const save = (ev) => {
    ev?.preventDefault();
    if (!(+v > 0)) { setErr("Enter the rupees received, or clear it."); return false; }
    const { id, ...entry } = e;
    setEntry(id, { ...Object.fromEntries(Object.entries(entry).filter(([, x]) => x !== "")), amount: +v });
    notify(`Payout of ${fmt(+v)} saved`);
    return true;
  };
  usePending(v !== "", save);
  return (
    <form className="row" style={{ gap: 6, flexWrap: "wrap" }} onSubmit={save} noValidate>
      <Input aria-label={`Rupees received for the $${e.usd} payout`} type="number" value={v} onChange={ev => { setV(ev.target.value); setErr(""); }} placeholder="₹ received" className="compact" style={{ width: 120 }} aria-invalid={!!err} />
      <Btn size="sm" type="submit" variant="accent" disabled={!(+v > 0)}>Save</Btn>
      {err && <span role="alert" className="nsf-hint" style={{ color: C.red, flexBasis: "100%" }}>{err}</span>}
    </form>
  );
}

// A new prop account starts on FundingPips (yours) or BrightFunded (a member's app); typing another firm's name, or
// picking it, switches the firm, its program and its clock
const blankFirm = () => isMemberApp() ? "BrightFunded" : "FundingPips";
const blankAccount = (world) => ({ name: "", kind: world === "prop" ? "prop" : "broker", size: "", split: String(DEFAULT_SPLIT), firm: blankFirm(), program: defaultProgram(blankFirm()), phase: "p1", status: "active", login: "", start: today(),
  risk: "", myDaily: "", commission: "", tz: defaultTz(blankFirm()), rules: { target: "", daily: "", max: "", minDays: "", payoutDays: "" }, lotFee: "", lotFeePer: "trade", share: "100", fee: "" });
// A prop account's challenge fee: one ledger entry per account (more fees, resets say, go in Payouts and fees)
const feeId = (id) => `l_fee_${id}`;
const formOfAccount = (a) => ({ name: a.name, kind: a.kind, size: a.size ? String(a.size) : "", split: String(a.split || DEFAULT_SPLIT), firm: a.firm || "", program: a.program, phase: a.phase || "funded",
  status: a.status || "active", login: a.login || "", start: a.start || "", bought: a.bought || "", payoutPlan: a.payoutPlan || "", risk: String(a.risk ?? ""), myDaily: String(a.myDaily ?? ""), commission: String(a.commission ?? ""), tz: a.tz || "ny",
  rules: Object.fromEntries(Object.entries(a.rules || {}).map(([k, v]) => [k, String(v ?? "")])), lotFee: String(a.lotFee ?? ""), lotFeePer: a.lotFeePer || "trade", share: String(a.share ?? 100) });
const accountFields = (v) => v.kind === "prop" ? {
  name: v.name, size: +v.size || 0, split: +v.split || DEFAULT_SPLIT, firm: v.firm, program: v.program, phase: v.phase, status: v.status, login: v.login.trim(), start: v.start,
  bought: v.bought || "", ...(PROGRAMS[v.program]?.plans ? { payoutPlan: v.payoutPlan || PROGRAMS[v.program].plan } : { payoutPlan: "" }),
  risk: v.risk === "" ? "" : +v.risk, myDaily: v.myDaily === "" ? "" : +v.myDaily, commission: v.commission === "" ? "" : +v.commission, tz: v.tz,
  rules: Object.fromEntries(Object.entries(v.rules || {}).map(([k, x]) => [k, x === "" ? "" : +x])),
} : { name: v.name, lotFee: v.lotFee === "" ? "" : +v.lotFee, lotFeePer: v.lotFeePer || "trade", share: v.share === "" ? 100 : +v.share };

function AccountsSection({ accounts, used, ledger, settings, trades, setAccount, setEntry, onChange, notify, focus, world, propActions }) {
  const feeOf = (id) => ledger.find(e => e.id === feeId(id))?.amount;
  const saveFee = (id, v) => {
    if (v.kind !== "prop") return;
    const had = feeOf(id), amount = +v.fee > 0 ? +v.fee : 0;
    if (amount === (had || 0)) return;
    setEntry(feeId(id), amount ? { type: "fee", account: id, date: v.start && v.start <= today() ? v.start : today(), amount, note: "Challenge fee" } : null);
  };
  const [editing, setEditing] = useState(focus === "ledger" ? null : focus); // id
  const [adding, setAdding] = useState(false);
  // One account form open at a time: opening another saves the one you typed in first (or stays, saying why)
  const forms = usePendingScope();
  const openForm = (id) => { if (!flushAll(forms)) return; setEditing(id); setAdding(id == null); };
  useEffect(() => { if (focus) document.getElementById(`acct-${focus}`)?.scrollIntoView({ block: "start" }); }, [focus]);
  const money = propMoney(settings, trades);
  const mine = (a) => worldOfAccount(a) === world;
  const inUse = (a) => used.has(a.id) || ledger.some(e => e.account === a.id);
  // Exness always has its row: archived, its trades are out of every view (#84), so this row is how it comes back
  const shown = accounts.filter(a => mine(a) && !(a.unclaimed && !inUse(a)) && (!a.archived || inUse(a) || a.id === editing || a.kind === "prop" || a.id === "ExnessUSD"));
  const nameTaken = (name, except) => accounts.some(a => a.id !== except && a.name.trim().toLowerCase() === name.trim().toLowerCase());
  return (
    <section className="stack" style={{ gap: 10 }} aria-labelledby="acc-list">
      <h3 id="acc-list" className="sub-head">{world === "prop" ? "Prop accounts" : "Accounts"}</h3>
      <Pending.Provider value={forms}>
      <div>
        {shown.map(a => {
          const pm = money.accounts.find(x => x.id === a.id);
          const has = used.has(a.id) || ledger.some(e => e.account === a.id);
          const next = a.kind === "prop" && a.status === "active" ? nextPhase(a) : null;
          return (
            <div key={a.id} id={`acct-${a.id}`} className={cx("list-row", a.archived && editing !== a.id && "is-archived")} style={{ flexWrap: "wrap" }}>
              <div style={{ minWidth: 0, flex: "1 1 220px" }}>
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  <span className="row-title">{a.name}</span>
                  {a.kind === "prop" ? <Badge color={a.status === "failed" ? C.red : a.status === "passed" || a.phase === "funded" ? C.green : C.amber}>{a.status === "failed" ? "Failed" : a.status === "passed" ? "Passed" : PHASE_LABEL[a.phase]}</Badge>
                    : <Badge color={C.textM}>{`Broker · ${a.cur}`}</Badge>}
                  {a.archived && <Badge color={C.textD}>Archived</Badge>}
                </div>
                <div className="row-meta tnum">
                  {a.kind === "prop" ? <>{a.firm ? `${a.firm} ` : ""}{programOf(a).name} · {a.size ? `$${a.size.toLocaleString("en-US")}` : "size not set"}{a.login ? ` · #${a.login}` : ""} · {a.split}% split{feeOf(a.id) ? ` · fee ${fmt(feeOf(a.id))}` : ""}{pm && pm.pnl ? <> · P&amp;L <span style={{ color: tone(pm.pnl) }}>{pm.pnl > 0 ? "+" : "−"}{fmt(Math.abs(pm.pnl), "$")}</span></> : null}</>
                    : a.id === "Kite" ? "Zerodha · synced trades land here" : a.id === "ExnessUSD" && a.archived ? "Out of every view, stat and queue · its trades are kept · Restore brings it back" : isOwnUsd(a) ? "Your own $ · its own capital and R, apart from your ₹" : a.cur === "$" ? "Older $ trades" : `Part of your personal capital${a.share < 100 ? ` · ${a.share}% yours` : ""} · ${+a.lotFee > 0 ? `${fmt(a.lotFee)} a lot${a.lotFeePer === "side" ? " each side" : " a trade"}, no other charges` : "Zerodha's charges"}`}
                </div>
              </div>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {next && propActions && editing !== a.id && <Btn size="sm" variant="ghost" icon="check" onClick={() => propActions.pass(a, { phase: next, name: `${a.firm || a.name.split(" ")[0]} ${a.size >= 1000 ? Math.round(a.size / 1000) + "K " : ""}${PHASE_LABEL[next] === "Funded" ? "Funded" : PHASE_LABEL[next].replace("Phase ", "P")}` })}>Passed → {PHASE_LABEL[next]}</Btn>}
                {a.id !== "Kite" && editing !== a.id && <Btn size="sm" variant="ghost" icon="edit" onClick={() => openForm(a.id)}>Edit</Btn>}
                {a.id !== "Kite" && (
                  <Btn size="sm" variant="quiet" onClick={() => {
                    if (!a.archived || has || a.id in BUILT_IN_IDS) { setAccount(a.id, { archived: !a.archived }); notify(a.archived ? `${a.name} restored` : a.id === "ExnessUSD" ? `${a.name} archived: out of every view, its trades kept` : `${a.name} archived — its trades stay`); }
                    else { onChange(prev => { const next2 = { ...(prev.accounts || {}) }; delete next2[a.id]; return { ...prev, accounts: next2 }; }); notify(`${a.name} removed`); }
                  }}>{a.archived ? (has || a.id in BUILT_IN_IDS ? "Restore" : "Remove") : "Archive"}</Btn>
                )}
              </div>
              {editing === a.id && <AccountForm initial={{ ...formOfAccount(a), cur: a.cur, fee: String(feeOf(a.id) ?? "") }} riskHistory={riskHistoryText(a, false)} lockKind
                nameTaken={(n) => nameTaken(n, a.id)} onCancel={() => setEditing(null)}
                onSave={(v) => { setAccount(a.id, { ...accountFields(v), ...(v.kind === "prop" ? riskChange(settings, a, { risk: v.risk }) : {}) }); saveFee(a.id, v); setEditing(null); notify(`${v.name} saved`); }} />}
            </div>
          );
        })}
      </div>
      {adding ? (
        <AccountForm initial={blankAccount(world)} nameTaken={(n) => nameTaken(n)} onCancel={() => setAdding(false)} onSave={(v) => {
          const id = newAccountId();
          const order = 10 + accounts.filter(a => a.order < 90).length;
          setAccount(id, v.kind === "prop" ? { ...accountFields(v), kind: "prop", cur: "$", order } : { ...accountFields(v), kind: "broker", cur: "₹", order });
          saveFee(id, v);
          setAdding(false);
          notify(`${v.name} added`);
        }} />
      ) : <Btn variant="ghost" icon="plus" onClick={() => openForm(null)} style={{ alignSelf: "flex-start" }}>{world === "prop" ? "Add a prop account" : "Add an account"}</Btn>}
      </Pending.Provider>
      <p className="nsf-hint">{world === "prop" ? "One account per MT5 login: each challenge phase gets its own. Passing a phase archives it and opens the next one in the same challenge, so the Challenges card can show what each challenge cost and paid. Importing an MT5 report links its login for you." : "Archiving hides an account from the pickers; its trades and history stay. Broker accounts are part of your personal capital."}</p>
    </section>
  );
}
const RULE_LABEL = { target: "Profit target", daily: "Firm's daily loss limit", max: "Firm's max loss", minDays: "Minimum trading days", payoutDays: "Payout every" };
const BUILT_IN_IDS = { Kite: 1, Offline: 1, ExnessUSD: 1, FundingPips: 1, FundedNext: 1, Exness: 1 };

function AccountForm({ initial, lockKind, nameTaken, onSave, onCancel, riskHistory: riskHist = "" }) {
  const [v, setV] = useState(initial);
  const [opened] = useState(initial); // what the form opened with: "edited" means changed from this, not from a later sync
  // A new prop account takes its firm from its name ("FundedNext 200K") until you pick the firm or program yourself
  const [firmPicked, setFirmPicked] = useState(!!lockKind);
  const firmFromName = (name) => {
    const f = firmOf(name);
    if (firmPicked || v.kind !== "prop" || !f || f === v.firm) return {};
    const p = programsFor(f)[0][0];
    return { firm: f, program: p, phase: PROGRAMS[p].phases.includes(v.phase) ? v.phase : PROGRAMS[p].phases[0], ...clockFor(f) };
  };
  // The clock follows the firm until you set it yourself
  const [tzPicked, setTzPicked] = useState(!!lockKind);
  const clockFor = (f) => tzPicked ? {} : { tz: defaultTz(f) };
  const [err, setErr] = useState("");
  const up = (patch) => { setV(prev => ({ ...prev, ...patch })); setErr(""); };
  const upRule = (k, x) => setV(prev => ({ ...prev, rules: { ...(prev.rules || {}), [k]: x } }));
  const prog = PROGRAMS[v.program] || programOf({ firm: v.firm });
  const preset = v.kind === "prop" ? rulesOf({ ...v, rules: {} }) : null;
  const commit = () => {
    const name = v.name.trim();
    const no = (msg) => { setErr(msg); return false; };
    if (!name) return no("Give the account a name.");
    if (nameTaken(name)) return no("Another account already has that name.");
    if (v.kind === "prop" && !(+v.split > 0 && +v.split <= 100)) return no("The profit split is a % between 1 and 100.");
    if (v.kind === "prop" && v.size !== "" && !(+v.size >= 0)) return no("The account size is a number of dollars, e.g. 100000.");
    if (v.kind === "prop" && v.fee !== "" && v.fee != null && !(+v.fee >= 0)) return no("The challenge fee is rupees, e.g. 45000, or empty.");
    if (v.kind === "broker" && v.lotFee !== "" && v.lotFee != null && !(+v.lotFee >= 0)) return no("The commission is rupees per lot, e.g. 5000, or empty for Zerodha's charges.");
    if (v.kind === "broker" && v.share !== "" && v.share != null && !(+v.share > 0 && +v.share <= 100)) return no("Your share is a % between 1 and 100 (100 if it's all yours).");
    if (v.kind === "prop" && v.start > today()) return no("The start date can't be after today.");
    const bad = v.kind === "prop" && [["Your risk per trade", v.risk], ["Your daily stop", v.myDaily], ["Commission per lot", v.commission], ...Object.entries(v.rules || {}).map(([k, x]) => [RULE_LABEL[k], x])]
      .find(([, x]) => x !== "" && x != null && !(+x >= 0));
    if (bad) return no(`${bad[0]}: enter a number, or leave it empty.`);
    onSave({ ...v, name });
    return true;
  };
  const submit = (e) => { e.preventDefault(); commit(); };
  usePending(JSON.stringify(v) !== JSON.stringify(opened), commit);
  const firmOpts = [...FIRMS, ...(v.firm && !FIRMS.includes(v.firm) ? [v.firm] : []), ""].map(f => ({ value: f, label: f || "Another firm" }));
  return (
    <form className="inset stack" style={{ gap: 12, flexBasis: "100%", marginTop: 8 }} onSubmit={submit} aria-label={lockKind ? "Edit account" : "New account"} noValidate>
      {!lockKind && (
        <Segmented label="Account type" options={[["prop", "Prop firm ($)"], ["broker", "Broker (₹)"]]} value={v.kind} onChange={(k) => up({ kind: k })} />
      )}
      <div className="g2" style={{ gap: 12 }}>
        <Input label="Name" className="text" value={v.name} onChange={e => up({ name: e.target.value, ...firmFromName(e.target.value) })} placeholder={v.kind === "prop" ? `e.g. ${v.firm || "FundingPips"} 100K` : "e.g. Groww"} autoFocus />
        {v.kind === "prop" && <>
          <Select label="Firm" value={v.firm} onChange={e => { setFirmPicked(true); const f = e.target.value; const keep = PROGRAMS[v.program] && (!PROGRAMS[v.program].firm || PROGRAMS[v.program].firm === f); up({ firm: f, ...(keep ? {} : { program: programsFor(f)[0][0] }), ...clockFor(f) }); }} options={firmOpts} />
          <Select label="Program" value={v.program} onChange={e => { setFirmPicked(true); const p = PROGRAMS[e.target.value]; up({ program: e.target.value, phase: p.phases.includes(v.phase) ? v.phase : p.phases[0] }); }}
            options={programsFor(v.firm).map(([id, p]) => ({ value: id, label: p.name }))} />
          <div className="nsf-field"><div className="nsf-label">Phase</div><Segmented label="Phase" options={prog.phases.map(ph => [ph, PHASE_LABEL[ph]])} value={v.phase} onChange={(p) => up({ phase: p })} /></div>
          <div className="nsf-field"><div className="nsf-label">Status</div><Segmented label="Status" options={STATUSES} value={v.status} onChange={(x) => up({ status: x })} /></div>
          <Input label="Account size ($)" type="number" value={v.size} onChange={e => up({ size: e.target.value })} placeholder="e.g. 100000" hint="The firm's limits and your risk % are of this size" />
          <Input label={<>MT5 login <span className="opt">· optional</span></>} className="text" inputMode="numeric" value={v.login} onChange={e => up({ login: e.target.value })} placeholder="e.g. 12345678" hint="Imports of this login land here" />
          <Input label="Started" type="date" value={v.start} max={today()} onChange={e => up({ start: e.target.value })} hint="Trades before this belong to an earlier account" />
          {prog.plans && <Select label="Payout plan" value={v.payoutPlan || prog.plan} onChange={e => { const id = e.target.value; up({ payoutPlan: id, split: String(PAYOUT_PLANS[id].split) }); }}
            options={prog.plans.map(id => ({ value: id, label: `${PAYOUT_PLANS[id].name} · ${PAYOUT_PLANS[id].split}%` }))} hint="Picked at checkout. Sets the split, the payout clock and the best-day rule." />}
          {(prog.changes || prog.plans) && (() => {
            const from = prog.changes?.[0]?.from || PAYOUT_PLANS[v.payoutPlan || prog.plan]?.from;
            return <Input label={<>Bought or reset on <span className="opt">· optional</span></>} type="date" value={v.bought || ""} max={today()} onChange={e => up({ bought: e.target.value })}
              hint={from ? `Rules changed for accounts bought from ${fmtDay(from, { day: "numeric", month: "short", year: "numeric" })}. Empty: the challenge's first start decides.` : "Some rules depend on it. Empty: the challenge's first start decides."} />;
          })()}
          <Input label="Your profit split (%)" type="number" value={v.split} onChange={e => up({ split: e.target.value })} placeholder="80" />
          <Input label={<>Challenge fee (₹) <span className="opt">· optional</span></>} type="number" value={v.fee ?? ""} onChange={e => up({ fee: e.target.value })} placeholder="e.g. 45000"
            hint="What you paid for this challenge, in rupees. It counts in your prop money and the Challenges card." />
        </>}
      </div>
      {v.kind === "broker" && (
        <Input label={<>Your share of this account (%) <span className="opt">· optional</span></>} type="number" min="1" max="100" value={v.share ?? "100"} onChange={e => up({ share: e.target.value })} placeholder="100"
          hint={+v.share > 0 && +v.share < 100 ? `Its trades count at ${+v.share}% for you: P&L, charges, capital, R. Sizing stays on the whole position.` : "100 if it's all yours. Less if a partner owns part of it: its trades then count at your share."} />
      )}
      {v.kind === "broker" && v.cur !== "$" && (
        <div className="g2" style={{ gap: 12 }}>
          <Input label={<>Commission per lot (₹) <span className="opt">· optional</span></>} type="number" value={v.lotFee} onChange={e => up({ lotFee: e.target.value })} placeholder="Zerodha's charges"
            hint="A flat fee per lot on everything, in place of Zerodha's charges and taxes. Empty: Zerodha's rate card." />
          {+v.lotFee > 0 && <div className="nsf-field"><div className="nsf-label">Charged</div><Segmented label="Charged" options={[["trade", "Once a trade"], ["side", "On each side"]]} value={v.lotFeePer || "trade"} onChange={(x) => up({ lotFeePer: x })} />
            <div className="nsf-hint">{v.lotFeePer === "side" ? `${fmt(+v.lotFee * 2)} a lot for a round trip (in and out)` : `${fmt(+v.lotFee)} a lot for a round trip (in and out)`}</div></div>}
        </div>
      )}
      {v.kind === "prop" && (
        <details className="opt-details" open={!lockKind ? undefined : true}>
          <summary>Rules and your limits</summary>
          <p className="nsf-hint" style={{ margin: "8px 0 12px" }}>{prog.firm || "Custom"} {prog.name}, {phaseName({ ...v })}: leave a field empty to use the program's number (shown greyed). Check them against your firm's dashboard.</p>
          <div className="g2" style={{ gap: 12 }}>
            <Input label="Your risk per trade (%)" type="number" value={v.risk} onChange={e => up({ risk: e.target.value })} placeholder="1"
              hint={riskHist ? `${riskHist}. A change applies from today.` : `This phase's own (1R = 1% of the size). Turns room into losses left.`} />
            <Input label="Your daily stop (%)" type="number" value={v.myDaily} onChange={e => up({ myDaily: e.target.value })} placeholder={preset.daily ? String(preset.daily / 2) : ""} hint="Yours, under the firm's limit. Half of it by default." />
            {v.phase !== "funded" && <Input label="Profit target (%)" type="number" value={v.rules?.target ?? ""} onChange={e => upRule("target", e.target.value)} placeholder={preset.target != null ? String(preset.target) : ""} />}
            <Input label="Firm's daily loss limit (%)" type="number" value={v.rules?.daily ?? ""} onChange={e => upRule("daily", e.target.value)} placeholder={String(preset.daily ?? "")} />
            <Input label="Firm's max loss (%)" type="number" value={v.rules?.max ?? ""} onChange={e => upRule("max", e.target.value)} placeholder={String(preset.max ?? "")} />
            {v.phase !== "funded" && <Input label="Minimum trading days" type="number" value={v.rules?.minDays ?? ""} onChange={e => upRule("minDays", e.target.value)} placeholder={String(preset.minDays ?? 0)} />}
            {v.phase === "funded" && <Input label="Payout every (days)" type="number" min={1} step={1} value={v.rules?.payoutDays ?? ""} onChange={e => upRule("payoutDays", e.target.value)} placeholder={String(preset.payoutDays ?? "")} />}
            <Input label="Commission per lot ($)" type="number" value={v.commission} onChange={e => up({ commission: e.target.value })} placeholder="5" hint="Forex and metals, round trip. Oil and indices: none." />
            <Select label="Server clock" value={v.tz} onChange={e => { setTzPicked(true); up({ tz: e.target.value }); }} options={SERVER_TZ.map(([value, label]) => ({ value, label }))} hint="When the firm's day (and its daily limit) resets" />
          </div>
        </details>
      )}
      {err && <Alert color={C.red} role="alert">{err}</Alert>}
      <div className="row" style={{ gap: 8 }}>
        <Btn type="submit" variant="accent">{lockKind ? "Save account" : "Add account"}</Btn>
        <Btn variant="quiet" onClick={onCancel}>Cancel</Btn>
      </div>
    </form>
  );
}
