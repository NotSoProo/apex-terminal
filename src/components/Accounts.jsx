import { useState } from "react";
import { accountsOf, DEFAULT_SPLIT, newAccountId, PHASES } from "../lib/accounts.js";
import { LEDGER_LABEL, LEDGER_TYPES, ledgerOf, newLedgerId, propMoney } from "../lib/capital.js";
import { fmtDay, today } from "../lib/dates.js";
import { fmt } from "../lib/money.js";
import { personalCapital, platformOf } from "../lib/trades.js";
import { Alert, Badge, Btn, IconBtn, Input, Modal, Segmented, Select } from "../ui/kit.jsx";
import { C, tone } from "../ui/theme.js";

// Accounts & capital: your starting capital, money in and out, and the accounts trades are kept in.
// Changes apply straight away (each one is its own synced record), like adding a trade.
export function AccountsModal({ settings, trades, capital, onChange, onClose, notify }) {
  const accounts = accountsOf(settings);
  const ledger = ledgerOf(settings);
  const used = new Set(trades.map(platformOf));
  const setAccount = (id, fields) => onChange(prev => ({ ...prev, accounts: { ...(prev.accounts || {}), [id]: { ...(prev.accounts?.[id] || {}), ...fields } } }));
  const setEntry = (id, entry) => onChange(prev => {
    const next = { ...(prev.ledger || {}) };
    if (entry) next[id] = entry; else delete next[id];
    return { ...prev, ledger: next };
  });
  return (
    <Modal title="Accounts & capital" eyebrow="Your money" width={680} onClose={onClose} footer={<Btn variant="primary" size="lg" onClick={onClose} style={{ flex: 1 }}>Done</Btn>}>
      <div className="stack" style={{ gap: 18 }}>
        <CapitalSection settings={settings} capital={capital} ledger={ledger} onChange={onChange} notify={notify} />
        <LedgerSection accounts={accounts} ledger={ledger} setEntry={setEntry} notify={notify} />
        <AccountsSection accounts={accounts} used={used} ledger={ledger} settings={settings} trades={trades} setAccount={setAccount} onChange={onChange} notify={notify} />
      </div>
    </Modal>
  );
}

function CapitalSection({ settings, capital, ledger, onChange, notify }) {
  const [start, setStart] = useState(() => String(personalCapital(settings) || ""));
  const saved = personalCapital(settings);
  const flows = ledger.reduce((s, e) => s + (e.type === "deposit" ? e.amount : e.type === "withdrawal" ? -e.amount : 0), 0);
  const now = capital.now();
  const pnl = now - saved - flows;
  const save = (e) => {
    e?.preventDefault();
    const v = +start || 0;
    if (v === saved) return;
    onChange(prev => ({ ...prev, totalCapital: v, inrCapital: v }));
    notify("Starting capital saved");
  };
  return (
    <section className="stack" style={{ gap: 10 }} aria-labelledby="acc-capital">
      <h3 id="acc-capital" className="sub-head" style={{ marginTop: 0 }}>Personal capital</h3>
      <div className="inset">
        <div className="nsf-stat-label">Capital now · every ₹ account</div>
        <div className="tnum" style={{ fontSize: 24, fontWeight: 700, marginTop: 2 }}>{fmt(now)}</div>
        <div className="nsf-hint tnum" style={{ marginTop: 4 }}>
          Starting {fmt(saved)} · money in/out <span style={{ color: tone(flows) }}>{flows >= 0 ? "+" : ""}{fmt(flows)}</span> · net P&amp;L <span style={{ color: tone(pnl) }}>{pnl >= 0 ? "+" : ""}{fmt(pnl)}</span>
        </div>
      </div>
      <form className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }} onSubmit={save}>
        <Input label="Starting capital (₹)" type="number" value={start} onChange={e => setStart(e.target.value)} placeholder="e.g. 1200000" wrapStyle={{ flex: "1 1 220px" }}
          hint={`What your ₹ accounts held before your first trade here${+start > 0 ? ` (${fmt(+start)})` : ""}. Later deposits and withdrawals go below.`} />
        <Btn type="submit" variant="accent" disabled={(+start || 0) === saved}>Save</Btn>
      </form>
      <p className="nsf-hint">Risk %, the weekly ceiling, drawdown mode and returns use your capital as it stood at the time, so a withdrawal or a good month moves them the way it moves your account.</p>
    </section>
  );
}

const emptyEntry = () => ({ type: "deposit", account: "", date: today(), amount: "", usd: "", note: "" });
function LedgerSection({ accounts, ledger, setEntry, notify }) {
  const [f, setF] = useState(emptyEntry);
  const [err, setErr] = useState("");
  const isProp = f.type === "payout" || f.type === "fee";
  const choices = accounts.filter(a => isProp ? a.kind === "prop" : a.cur === "₹" && a.kind === "broker").filter(a => !a.archived || isProp);
  const acct = choices.some(a => a.id === f.account) ? f.account : choices[0]?.id || "";
  const up = (patch) => { setF(prev => ({ ...prev, ...patch })); setErr(""); };
  const add = (e) => {
    e.preventDefault();
    if (!(+f.amount > 0)) return setErr("Enter the amount in ₹.");
    if (!f.date || f.date > today()) return setErr("Pick a date up to today.");
    if (isProp && !acct) return setErr("Add a prop account first (below).");
    const id = newLedgerId();
    setEntry(id, { type: f.type, account: acct, date: f.date, amount: +f.amount, ...(f.type === "payout" && +f.usd > 0 ? { usd: +f.usd } : {}), ...(f.note.trim() ? { note: f.note.trim() } : {}) });
    notify(`${LEDGER_LABEL[f.type]} of ${fmt(+f.amount)} added`);
    setF({ ...emptyEntry(), type: f.type, account: acct });
  };
  const nameOf = (id) => accounts.find(a => a.id === id)?.name || id;
  const sign = (t) => t === "deposit" || t === "payout" ? 1 : -1;
  const list = [...ledger].reverse();
  return (
    <section className="stack" style={{ gap: 10 }} aria-labelledby="acc-ledger">
      <h3 id="acc-ledger" className="sub-head">Money in and out</h3>
      {list.length ? (
        <div>
          {list.map(e => (
            <div key={e.id} className="list-row">
              <div style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}><span className="row-title">{LEDGER_LABEL[e.type]}</span><Badge color={C.textM}>{nameOf(e.account) || "Personal"}</Badge></div>
                <div className="row-meta">{fmtDay(e.date, { day: "numeric", month: "short", year: "numeric" })}{e.usd ? ` · $${e.usd.toLocaleString("en-US")} out of the account` : ""}{e.note ? ` · ${e.note}` : ""}</div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <span className="tnum" style={{ fontWeight: 650, color: sign(e.type) > 0 ? C.green : C.red }}>{sign(e.type) > 0 ? "+" : "−"}{fmt(e.amount)}</span>
                <IconBtn icon="trash" className="sm" label={`Delete ${LEDGER_LABEL[e.type].toLowerCase()} of ${fmt(e.amount)} on ${fmtDay(e.date)}`} onClick={() => {
                  const { id, ...entry } = e;
                  setEntry(id, null);
                  notify(`${LEDGER_LABEL[e.type]} deleted`, { label: "Undo", fn: () => setEntry(id, Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== "" && v !== 0))) });
                }} />
              </div>
            </div>
          ))}
        </div>
      ) : <p className="nsf-hint">Nothing yet. Add deposits and withdrawals on your ₹ accounts, and prop payouts and fees, as they happen.</p>}
      <form className="inset stack" style={{ gap: 12 }} onSubmit={add} aria-label="Add money in or out">
        <div className="g2" style={{ gap: 12 }}>
          <Select label="Type" value={f.type} onChange={e => up({ type: e.target.value })} options={LEDGER_TYPES.map(([v, l]) => ({ value: v, label: l }))} />
          <Select label="Account" value={acct} onChange={e => up({ account: e.target.value })} disabled={!choices.length}
            options={choices.length ? choices.map(a => ({ value: a.id, label: a.name + (a.archived ? " (archived)" : "") })) : [{ value: "", label: "No prop accounts yet" }]} />
          <Input label="Date" type="date" value={f.date} max={today()} onChange={e => up({ date: e.target.value })} />
          <Input label={f.type === "payout" ? "Received (₹)" : f.type === "fee" ? "Paid (₹)" : "Amount (₹)"} type="number" value={f.amount} onChange={e => up({ amount: e.target.value })} placeholder="0"
            hint={isProp ? "What actually reached or left your bank, in rupees" : null} />
          {f.type === "payout" && <Input label={<>Taken out of the account ($) <span className="opt">· optional</span></>} type="number" value={f.usd} onChange={e => up({ usd: e.target.value })} placeholder="e.g. 2500" hint="The gross profit withdrawn, before the split. Keeps the account's unpaid profit right." />}
          <Input label={<>Note <span className="opt">· optional</span></>} className="text" value={f.note} onChange={e => up({ note: e.target.value })} placeholder={f.type === "fee" ? "e.g. 100K challenge" : ""} />
        </div>
        {err && <Alert color={C.red} role="alert">{err}</Alert>}
        <Btn type="submit" variant="accent" icon="plus" style={{ alignSelf: "flex-start" }}>Add {LEDGER_LABEL[f.type].toLowerCase()}</Btn>
      </form>
    </section>
  );
}

const blankAccount = () => ({ name: "", kind: "prop", size: "", split: String(DEFAULT_SPLIT), phase: "challenge" });
function AccountsSection({ accounts, used, ledger, settings, trades, setAccount, onChange, notify }) {
  const [editing, setEditing] = useState(null); // id
  const [adding, setAdding] = useState(false);
  const money = propMoney(settings, trades);
  const shown = accounts.filter(a => !a.archived || used.has(a.id) || a.id === editing || ledger.some(e => e.account === a.id) || a.kind === "prop");
  const nameTaken = (name, except) => accounts.some(a => a.id !== except && a.name.trim().toLowerCase() === name.trim().toLowerCase());
  return (
    <section className="stack" style={{ gap: 10 }} aria-labelledby="acc-list">
      <h3 id="acc-list" className="sub-head">Accounts</h3>
      <div>
        {shown.map(a => {
          const pm = money.accounts.find(x => x.id === a.id);
          const has = used.has(a.id) || ledger.some(e => e.account === a.id);
          return (
            <div key={a.id} className="list-row" style={{ flexWrap: "wrap", opacity: a.archived ? 0.65 : 1 }}>
              <div style={{ minWidth: 0, flex: "1 1 220px" }}>
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  <span className="row-title">{a.name}</span>
                  <Badge color={a.kind === "prop" ? C.blue : C.textM}>{a.kind === "prop" ? "Prop · $" : `Broker · ${a.cur}`}</Badge>
                  {a.kind === "prop" && <Badge color={a.phase === "funded" ? C.green : C.amber}>{a.phase === "funded" ? "Funded" : "Challenge"}</Badge>}
                  {a.archived && <Badge color={C.textD}>Archived</Badge>}
                </div>
                <div className="row-meta tnum">
                  {a.kind === "prop" ? <>{a.size ? `$${a.size.toLocaleString("en-US")} account` : "Size not set"} · {a.split}% split{pm && pm.pnl ? <> · P&amp;L <span style={{ color: tone(pm.pnl) }}>{pm.pnl > 0 ? "+" : "−"}{fmt(Math.abs(pm.pnl), "$")}</span>{pm.unpaid > 0 ? ` · your share unpaid ≈ ${fmt(pm.share, "$")}` : ""}</> : null}</>
                    : a.id === "Kite" ? "Zerodha · synced trades land here" : "Part of your personal capital"}
                </div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                {a.id !== "Kite" && editing !== a.id && <Btn size="sm" variant="ghost" icon="edit" onClick={() => { setEditing(a.id); setAdding(false); }}>Edit</Btn>}
                {a.id !== "Kite" && (
                  <Btn size="sm" variant="quiet" onClick={() => {
                    if (!a.archived || has || a.id in BUILT_IN_IDS) { setAccount(a.id, { archived: !a.archived }); notify(a.archived ? `${a.name} restored` : `${a.name} archived — its trades stay`); }
                    else { onChange(prev => { const next = { ...(prev.accounts || {}) }; delete next[a.id]; return { ...prev, accounts: next }; }); notify(`${a.name} removed`); }
                  }}>{a.archived ? (has || a.id in BUILT_IN_IDS ? "Restore" : "Remove") : "Archive"}</Btn>
                )}
              </div>
              {editing === a.id && <AccountForm initial={{ name: a.name, kind: a.kind, size: a.size ? String(a.size) : "", split: String(a.split || DEFAULT_SPLIT), phase: a.phase || "funded" }} lockKind
                nameTaken={(n) => nameTaken(n, a.id)} onCancel={() => setEditing(null)}
                onSave={(v) => { setAccount(a.id, a.kind === "prop" ? { name: v.name, size: +v.size || 0, split: +v.split || DEFAULT_SPLIT, phase: v.phase } : { name: v.name }); setEditing(null); notify(`${v.name} saved`); }} />}
            </div>
          );
        })}
      </div>
      {adding ? (
        <AccountForm initial={blankAccount()} nameTaken={(n) => nameTaken(n)} onCancel={() => setAdding(false)} onSave={(v) => {
          const id = newAccountId();
          const order = 10 + accounts.filter(a => a.order < 90).length;
          setAccount(id, v.kind === "prop" ? { name: v.name, kind: "prop", cur: "$", size: +v.size || 0, split: +v.split || DEFAULT_SPLIT, phase: v.phase, order } : { name: v.name, kind: "broker", cur: "₹", order });
          setAdding(false);
          notify(`${v.name} added`);
        }} />
      ) : <Btn variant="ghost" icon="plus" onClick={() => { setAdding(true); setEditing(null); }} style={{ alignSelf: "flex-start" }}>Add an account</Btn>}
      <p className="nsf-hint">Archiving hides an account from the pickers; its trades and history stay. Broker accounts are part of your personal capital. Prop accounts trade the firm's money: their P&amp;L stays in $, and only payouts count as yours.</p>
    </section>
  );
}
const BUILT_IN_IDS = { Kite: 1, Offline: 1, FundingPips: 1, FundedNext: 1, Exness: 1 };

function AccountForm({ initial, lockKind, nameTaken, onSave, onCancel }) {
  const [v, setV] = useState(initial);
  const [err, setErr] = useState("");
  const up = (patch) => { setV(prev => ({ ...prev, ...patch })); setErr(""); };
  const submit = (e) => {
    e.preventDefault();
    const name = v.name.trim();
    if (!name) return setErr("Give the account a name.");
    if (nameTaken(name)) return setErr("Another account already has that name.");
    if (v.kind === "prop" && !(+v.split > 0 && +v.split <= 100)) return setErr("The profit split is a % between 1 and 100.");
    onSave({ ...v, name });
  };
  return (
    <form className="inset stack" style={{ gap: 12, flexBasis: "100%", marginTop: 8 }} onSubmit={submit} aria-label={lockKind ? "Edit account" : "New account"}>
      {!lockKind && (
        <Segmented label="Account type" options={[["prop", "Prop firm ($)"], ["broker", "Broker (₹)"]]} value={v.kind} onChange={(k) => up({ kind: k })} />
      )}
      <div className="g2" style={{ gap: 12 }}>
        <Input label="Name" className="text" value={v.name} onChange={e => up({ name: e.target.value })} placeholder={v.kind === "prop" ? "e.g. Tradeify 50K" : "e.g. Groww"} autoFocus />
        {v.kind === "prop" && <>
          <Input label="Account size ($)" type="number" value={v.size} onChange={e => up({ size: e.target.value })} placeholder="e.g. 100000" hint="Risk % on this account is of this size" />
          <Input label="Your profit split (%)" type="number" value={v.split} onChange={e => up({ split: e.target.value })} placeholder="80" />
          <div className="nsf-field"><div className="nsf-label">Phase</div><Segmented label="Phase" options={PHASES} value={v.phase} onChange={(p) => up({ phase: p })} /></div>
        </>}
      </div>
      {err && <Alert color={C.red} role="alert">{err}</Alert>}
      <div className="row" style={{ gap: 8 }}>
        <Btn type="submit" variant="accent">{lockKind ? "Save account" : "Add account"}</Btn>
        <Btn variant="quiet" onClick={onCancel}>Cancel</Btn>
      </div>
    </form>
  );
}
