import { useState } from "react";
import { accountsOf, BUILT_IN } from "../lib/accounts.js";
import { fmtDay } from "../lib/dates.js";
import { amt, fmt, px } from "../lib/money.js";
import { buildTrades, mergeMt5, parseReport, readReportFile, reportCheck } from "../lib/mt5.js";
import { defaultProgram, firmOf, PHASE_LABEL, PROGRAMS, programsFor } from "../lib/prop.js";
import { Alert, Badge, Btn, Card, Icon, Input, Segmented, Select } from "../ui/kit.jsx";
import { C, cx, tone } from "../ui/theme.js";

const NEW = "__new";
const kOf = (size) => size >= 1000 ? `${Math.round(size / 1000)}K` : "";

// MT5 history → trades on the right prop account. Read the file, show exactly what will change, then import.
export function Mt5Import({ settings, trades, ignored, onImport, notify, disp }) {
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null); // { tone, text }
  const [rep, setRep] = useState(null);       // { report, fileName }
  const [form, setForm] = useState(null);     // { account, name, program, phase, size }

  const props = accountsOf(settings).filter(a => a.kind === "prop");
  const read = async (file) => {
    if (!file) return;
    setBusy(true); setStatus(null);
    try {
      const report = parseReport(await readReportFile(file));
      if (!report.positions.length) throw new Error("This report has no closed positions. Pick All History before saving the report.");
      const firm = firmOf(report.company) || firmOf(report.server);
      const linked = props.find(a => a.login === report.login);
      const cand = props.find(a => !a.login && !a.archived && (!firm || a.firm === firm));
      const target = linked || cand || null;
      const size = target?.size || report.deposit?.amount || 0;
      const program = target?.login ? target.program : target?.program || defaultProgram(firm);
      setForm({
        account: target ? target.id : NEW, firm,
        name: target && !(BUILT_IN[target.id] && target.name === target.id) ? target.name : `${firm || "Prop"} ${kOf(size)}`.trim(),
        program, phase: target?.login ? target.phase : "p1", size: String(size || ""),
      });
      setRep({ report, fileName: file.name });
    } catch (e) {
      setRep(null); setForm(null);
      setStatus({ tone: "err", text: e.message || "Couldn't read this file." });
    }
    setBusy(false);
  };

  // What the import would do, worked out the same way the import itself does it
  const target = form && form.account !== NEW ? props.find(a => a.id === form.account) : null;
  const linkedAlready = !!target?.login && target.login === rep?.report.login;
  const preview = (() => {
    if (!rep || !form) return null;
    const built = buildTrades(rep.report, { account: target ? target.id : NEW, tz: target?.tz || "ny" });
    const res = mergeMt5(trades, built, { account: target ? target.id : NEW, ignored });
    return { built, res, check: reportCheck(rep.report) };
  })();
  const up = (patch) => setForm(f => ({ ...f, ...patch }));
  const choices = [...props.filter(a => !a.archived || a.login === rep?.report.login).map(a => ({ value: a.id, label: `${a.name}${a.login ? ` · #${a.login}` : " · not linked yet"}` })), { value: NEW, label: "A new account" }];
  const prog = PROGRAMS[form?.program] || PROGRAMS.custom;

  const doImport = () => {
    const r = rep.report;
    const startDay = (r.deposit?.t || r.positions[0]?.openT || "").slice(0, 10);
    const size = +form.size || 0;
    let patch;
    if (linkedAlready) patch = { ...(target.size ? {} : { size }), ...(target.start ? {} : { start: startDay }) };
    else {
      patch = { name: form.name.trim() || `${form.firm || "Prop"} ${kOf(size)}`, login: r.login, firm: target?.firm || form.firm, program: form.program, phase: form.phase, size, status: "active",
        ...(target?.start ? {} : { start: startDay }) };
      if (!target) patch = { ...patch, kind: "prop", cur: "$", split: prog.split || 80, order: 10 + accountsOf(settings).filter(a => a.order < 90).length };
    }
    const res = onImport({ report: r, account: target ? target.id : null, patch });
    const parts = [res.added && `${res.added} new`, res.updated && `${res.updated} updated`, res.matched && `${res.matched} matched to trades you added`, res.unchanged && `${res.unchanged} already in`].filter(Boolean);
    setStatus({ tone: "ok", text: `Imported: ${parts.join(", ") || "nothing new"}.${res.payouts ? ` ${res.payouts} payout${res.payouts !== 1 ? "s" : ""} added to Accounts & capital — add the ₹ that reached you.` : ""}` });
    notify(`MT5 report imported · ${res.added + res.updated + res.matched} trade${res.added + res.updated + res.matched !== 1 ? "s" : ""}`);
    setRep(null); setForm(null);
  };

  const m = (n, o) => amt(n, { ...disp, cur: "$" }, { cur: "$", ...o });
  const statusColor = status ? { ok: C.green, warn: C.amber, err: C.red }[status.tone] : null;
  return (
    <>
      <Card title="MT5 history" sub="FundingPips, FundedNext or any MT5 account. Import the whole history every time: trades already in are updated, never doubled.">
        <ol style={{ margin: "0 0 16px", paddingLeft: 20, color: C.textM, fontSize: 14, lineHeight: 1.8 }}>
          <li>On your laptop, open MT5 and log in to the account (the read-only investor password is enough)</li>
          <li>Toolbox → History tab → right-click → All History</li>
          <li>Right-click again → Report → Open XML (or HTML), and save it</li>
          <li>Drop the file here</li>
        </ol>
        <label className={cx("drop", drag && "drag")} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); read(e.dataTransfer.files?.[0]); }}>
          <span style={{ width: 44, height: 44, borderRadius: 12, display: "grid", placeItems: "center", background: C.surface3, color: "var(--accent)" }}><Icon name="upload" size={20} /></span>
          <span style={{ fontSize: 15, fontWeight: 600 }}>{busy ? "Reading…" : "Choose MT5 report"}</span>
          <span className="nsf-hint">or drag it here · ReportHistory-XXXX.xlsx or .html</span>
          <input type="file" accept=".xlsx,.html,.htm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/html" className="sr-only" aria-label="Choose MT5 report" onChange={(e) => { read(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        <p className="nsf-hint" style={{ marginTop: 10 }}>The file is read on this device; only the trades you import are saved and synced.</p>
        {status && <div style={{ marginTop: 12 }}><Alert color={statusColor} icon={status.tone === "ok" ? "check" : "alert"} role={status.tone === "err" ? "alert" : "status"}>{status.text}</Alert></div>}
      </Card>

      {rep && form && preview && (
        <Card title={`Login ${rep.report.login}`} sub={`${rep.report.company || rep.report.server}${rep.report.demo ? " · evaluation/demo server" : ""} · ${rep.fileName}`}
          aside={<Btn variant="primary" icon="check" onClick={doImport} disabled={!form.account || (!linkedAlready && !(+form.size > 0))}>Import</Btn>}>
          <div className="stack" style={{ gap: 14 }}>
            <Select label="Which account is this?" value={form.account} onChange={e => {
              const a = props.find(x => x.id === e.target.value);
              up({ account: e.target.value, ...(a ? { program: a.program, phase: a.login ? a.phase : form.phase, size: String(a.size || form.size), name: BUILT_IN[a.id] && a.name === a.id ? form.name : a.name } : {}) });
            }} options={choices} hint={linkedAlready ? "Linked to this login: its trades update in place." : "From now on this login always goes to the account you pick."} />
            {!linkedAlready && (
              <div className="g2" style={{ gap: 12 }}>
                <Input label="Account name" className="text" value={form.name} onChange={e => up({ name: e.target.value })} />
                <Input label="Account size ($)" type="number" value={form.size} onChange={e => up({ size: e.target.value })} hint={rep.report.deposit ? `Initial deposit ${fmt(rep.report.deposit.amount, "$")} on ${fmtDay(rep.report.deposit.t.slice(0, 10))}` : null} />
                <Select label="Program" value={form.program} onChange={e => { const p = PROGRAMS[e.target.value]; up({ program: e.target.value, phase: p.phases.includes(form.phase) ? form.phase : p.phases[0] }); }}
                  options={programsFor(form.firm).map(([id, p]) => ({ value: id, label: `${p.firm ? p.firm + " " : ""}${p.name}` }))} />
                <div className="nsf-field"><div className="nsf-label">Phase</div><Segmented label="Phase" options={prog.phases.map(ph => [ph, PHASE_LABEL[ph]])} value={form.phase} onChange={(ph) => up({ phase: ph })} /></div>
              </div>
            )}
            <div className="g4" style={{ gap: 8 }}>
              <div className="inset"><div className="nsf-stat-label">Trades</div><div className="tnum" style={{ fontSize: 18, fontWeight: 650 }}>{preview.built.length}</div><div className="nsf-stat-sub">from {rep.report.positions.length} positions</div></div>
              <div className="inset"><div className="nsf-stat-label">New</div><div className="tnum" style={{ fontSize: 18, fontWeight: 650, color: "var(--accent)" }}>{preview.res.added}</div><div className="nsf-stat-sub">{preview.res.matched ? `${preview.res.matched} match yours` : " "}</div></div>
              <div className="inset"><div className="nsf-stat-label">Updated</div><div className="tnum" style={{ fontSize: 18, fontWeight: 650 }}>{preview.res.updated}</div><div className="nsf-stat-sub">{preview.res.unchanged ? `${preview.res.unchanged} unchanged` : " "}</div></div>
              <div className="inset"><div className="nsf-stat-label">Net result</div><div className="tnum" style={{ fontSize: 18, fontWeight: 650, color: tone(preview.check.net) }}>{m(preview.check.net, { signed: true })}</div><div className="nsf-stat-sub">after commission &amp; swap</div></div>
            </div>
            {preview.check.balance != null && (preview.check.matches
              ? <Alert color={C.green} icon="check">Adds up: deposits, withdrawals and every trade come to {fmt(preview.check.balance, "$")}, the balance in the report.</Alert>
              : <Alert color={C.amber}>The trades come to {fmt(preview.check.expected, "$")}, but the report's balance is {fmt(preview.check.balance, "$")}. Something in the report wasn't read; check the trades after importing.</Alert>)}
            {rep.report.withdrawals.length > 0 && <Alert color={C.blue} icon="info">{rep.report.withdrawals.length} payout{rep.report.withdrawals.length !== 1 ? "s" : ""} found ({rep.report.withdrawals.map(w => fmt(-w.amount, "$")).join(", ")}). They go to Accounts &amp; capital, where you add the ₹ that reached you.</Alert>}
            {rep.report.openCount > 0 && <Alert color={C.blue} icon="info">{rep.report.openCount} position{rep.report.openCount !== 1 ? "s are" : " is"} still open. {rep.report.openCount !== 1 ? "They come" : "It comes"} in with the next report, once closed.</Alert>}
            {preview.res.skipped > 0 && <p className="nsf-hint">{preview.res.skipped} trade{preview.res.skipped !== 1 ? "s" : ""} you deleted stay deleted.</p>}
            <div style={{ maxHeight: 340, overflow: "auto" }}>
              <table className="import-table">
                <thead><tr><th>Closed</th><th>Trade</th><th className="num">Lots</th><th className="num">Net</th></tr></thead>
                <tbody>
                  {[...preview.built].reverse().slice(0, 200).map(t => {
                    const net = t.pnl + t.commission + t.swap;
                    return (
                      <tr key={t.id}>
                        <td className="tnum" style={{ whiteSpace: "nowrap" }}>{fmtDay(t.exitDate)} {t.exitTime}</td>
                        <td><span style={{ fontWeight: 600 }}>{t.stockName}</span> <Badge color={t.direction === "Long" ? C.green : C.red}>{t.direction}</Badge> <span className="faint tnum">{px(t.entry, true)} → {px(t.exitPrice, true)}{t.positions.length > 1 ? ` · ${t.positions.length} positions` : ""}</span></td>
                        <td className="num">{t.qty}</td>
                        <td className="num" style={{ color: tone(net), fontWeight: 650 }}>{m(net, { signed: true })}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="nsf-hint">Times are shown in India time (the report uses the broker's server clock). Orders sent together count as one trade, and so does adding to a position while it's open.</p>
          </div>
        </Card>
      )}
    </>
  );
}
