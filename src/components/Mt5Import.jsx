import { useState } from "react";
import { usePersisted } from "../ui/hooks.js";
import { accountsOf, BUILT_IN, isMemberApp, isOwnUsd } from "../lib/accounts.js";
import { fmtDay } from "../lib/dates.js";
import { amt, fmt, px } from "../lib/money.js";
import { buildTrades, mergeMt5, parseReport, readReportFile, reportCheck } from "../lib/mt5.js";
import { buildPasted, parsePaste } from "../lib/paste.js";
import { defaultProgram, defaultTz, firmOf, PHASE_LABEL, PROGRAMS, programsFor, startToInclude } from "../lib/prop.js";
import { Alert, Badge, Btn, Card, Icon, Input, Segmented, Select, Textarea } from "../ui/kit.jsx";
import { C, cx, tone } from "../ui/theme.js";

const NEW = "__new";
// The trades an import would bring in, newest first
function TradeTable({ built, m }) {
  return (
    <div style={{ maxHeight: 340, overflow: "auto" }}>
      <table className="import-table">
        <thead><tr><th>Closed</th><th>Trade</th><th className="num">Lots</th><th className="num">Net</th></tr></thead>
        <tbody>
          {[...built].reverse().slice(0, 200).map(t => {
            const net = t.pnl + t.commission + t.swap;
            return (
              <tr key={t.id}>
                <td className="tnum" style={{ whiteSpace: "nowrap" }}>{fmtDay(t.exitDate)} {t.exitTime}</td>
                <td><span style={{ fontWeight: 600 }}>{t.stockName}</span> <Badge color={t.direction === "Long" ? C.green : C.red}>{t.direction}</Badge> <span className="faint tnum">{px(t.entry, true)} → {px(t.exitPrice, true)}{t.positions.length > 1 ? ` · ${t.positions.length} positions` : ""}</span></td>
                <td className="num">{t.qty}</td>
                <td className="num" style={{ color: tone(net), fontWeight: 650, whiteSpace: "nowrap" }}>{m(net, { signed: true })}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
const kOf = (size) => size >= 1000 ? `${Math.round(size / 1000)}K` : "";

// MT5 history → trades on the right prop account. Read the file, show exactly what will change, then import.
// personal: the same for Exness, your own $ account in the Personal world (no programs, sizes or payouts).
// R in the previews is 1% of the account the trades go into (capOf: its size, or your capital on your own $ account), as
// in the journal; never of all the prop accounts added up
export function Mt5Import({ settings, trades, ignored, onImport, onImportPaste, currentAccount, notify, disp, capOf = (a) => a?.size || 0, personal = false }) {
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null); // { tone, text }
  const [rep, setRep] = useState(null);       // { report, fileName }
  const [form, setForm] = useState(null);     // { account, name, program, phase, size }

  const props = accountsOf(settings).filter(a => personal ? isOwnUsd(a) && !a.archived : a.kind === "prop");
  const read = async (file) => {
    if (!file) return;
    setBusy(true); setStatus(null);
    try {
      const report = parseReport(await readReportFile(file));
      if (!report.positions.length) throw new Error("This report has no closed positions. Pick All History before saving the report.");
      // a member's app: BrightFunded when the report doesn't say (their firm here; the form can change it)
      const firm = firmOf(report.company) || firmOf(report.server) || (isMemberApp() ? "BrightFunded" : "");
      const linked = props.find(a => a.login === report.login);
      const cand = personal ? props[0] : props.find(a => !a.login && !a.archived && (!firm || a.firm === firm));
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
  const linkedAlready = personal ? !!target : !!target?.login && target.login === rep?.report.login;
  const preview = (() => {
    if (!rep || !form) return null;
    const built = buildTrades(rep.report, { account: target ? target.id : NEW, tz: target?.tz || defaultTz(form.firm) });
    const res = mergeMt5(trades, built, { account: target ? target.id : NEW, ignored });
    return { built, res, check: reportCheck(rep.report) };
  })();
  const up = (patch) => setForm(f => ({ ...f, ...patch }));
  const choices = personal ? props.map(a => ({ value: a.id, label: a.name }))
    : [...props.filter(a => !a.archived || a.login === rep?.report.login).map(a => ({ value: a.id, label: `${a.name}${a.login ? ` · #${a.login}` : " · not linked yet"}` })), { value: NEW, label: "A new account" }];
  const prog = PROGRAMS[form?.program] || PROGRAMS.custom;

  const doImport = () => {
    const r = rep.report;
    const startDay = (r.deposit?.t || r.positions[0]?.openT || "").slice(0, 10);
    const size = +form.size || 0;
    // An account set up by hand before its trades came in started with the report (its deposit), not the day it was
    // added: its cockpit counts trades from its start. Also when only newer trades were pasted in so far (prop.js).
    const fresh = !!target && !!startToInclude(target, trades, startDay);
    let patch;
    if (personal) patch = {}; // Exness: only its trades come in; its deposits you add in Accounts & capital
    else if (linkedAlready) patch = { ...(target.size ? {} : { size }), ...(fresh ? { start: startDay } : {}) };
    else {
      patch = { name: form.name.trim() || `${form.firm || "Prop"} ${kOf(size)}`, login: r.login, firm: target?.firm || form.firm, program: form.program, phase: form.phase, size, status: "active",
        ...(target ? {} : { tz: defaultTz(form.firm) }),
        ...(target?.start && !fresh ? {} : { start: startDay }) };
      if (!target) patch = { ...patch, kind: "prop", cur: "$", split: prog.split || 80, order: 10 + accountsOf(settings).filter(a => a.order < 90).length };
    }
    const res = onImport({ report: r, account: target ? target.id : null, patch });
    const parts = [res.added && `${res.added} new`, res.updated && `${res.updated} updated`, res.matched && `${res.matched} matched to trades you added`, res.unchanged && `${res.unchanged} already in`].filter(Boolean);
    setStatus({ tone: "ok", text: `Imported: ${parts.join(", ") || "nothing new"}.${personal ? ` On ${target?.name || "Exness"}, in Personal.` : ""}${res.payouts ? ` ${res.payouts} payout${res.payouts !== 1 ? "s" : ""} added to Accounts & capital — add the ₹ that reached you.` : ""}${res.payoutsMatched ? ` ${res.payoutsMatched} payout${res.payoutsMatched !== 1 ? "s were" : " was"} already recorded, so not added again.` : ""}` });
    notify(`MT5 report imported · ${res.added + res.updated + res.matched} trade${res.added + res.updated + res.matched !== 1 ? "s" : ""}`);
    setRep(null); setForm(null);
  };

  // the size the import will save (typed in, or the account's), or your own $ account's capital
  const m = (n, o) => amt(n, { ...disp, cur: "$", cap: personal ? (target ? capOf(target) : +form?.size || 0) : +form?.size || (target ? capOf(target) : 0) }, { cur: "$", ...o });
  // balances, deposits and payouts: dollars, or nothing while amounts are hidden
  const usd = (n) => disp?.mode === "hidden" ? "•••" : fmt(n, "$");
  const statusColor = status ? { ok: C.green, warn: C.amber, err: C.red }[status.tone] : null;
  return (
    <>
      <Card title={personal ? `MT5 history · ${props[0]?.name || "Exness"}` : "MT5 history"} sub={personal ? "Your own $ account. Import the whole history every time: trades already in are updated, never doubled." : "FundingPips, FundedNext, BrightFunded or any MT5 account. Import the whole history every time: trades already in are updated, never doubled."}>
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
          aside={<Btn variant="primary" icon="check" onClick={doImport} disabled={!form.account || form.account === NEW && personal || (!linkedAlready && !(+form.size > 0))}>Import</Btn>}>
          <div className="stack" style={{ gap: 14 }}>
            <Select label="Which account is this?" value={form.account} onChange={e => {
              const a = props.find(x => x.id === e.target.value);
              up({ account: e.target.value, ...(a ? { program: a.program, phase: a.login ? a.phase : form.phase, size: String(a.size || form.size), name: BUILT_IN[a.id] && a.name === a.id ? form.name : a.name } : {}) });
            }} options={choices} hint={linkedAlready ? "Linked to this login: its trades update in place." : "From now on this login always goes to the account you pick."} />
            {!linkedAlready && (
              <div className="g2" style={{ gap: 12 }}>
                <Input label="Account name" className="text" value={form.name} onChange={e => up({ name: e.target.value })} />
                <Input label="Account size ($)" type="number" value={form.size} onChange={e => up({ size: e.target.value })} hint={rep.report.deposit ? `Initial deposit ${usd(rep.report.deposit.amount)} on ${fmtDay(rep.report.deposit.t.slice(0, 10))}` : null} />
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
              ? <Alert color={C.green} icon="check">Adds up: deposits, withdrawals and every trade come to {usd(preview.check.balance)}, the balance in the report.</Alert>
              : <Alert color={C.amber}>The trades come to {usd(preview.check.expected)}, but the report's balance is {usd(preview.check.balance)}. Something in the report wasn't read; check the trades after importing.</Alert>)}
            {personal && (rep.report.deposit || rep.report.withdrawals.length > 0) && <Alert color={C.blue} icon="info">Deposits and withdrawals in this report don't come in: add them in Accounts &amp; capital → {target?.name || "Exness"}, so 1R follows your capital.</Alert>}
            {!personal && rep.report.withdrawals.length > 0 && <Alert color={C.blue} icon="info">{rep.report.withdrawals.length} payout{rep.report.withdrawals.length !== 1 ? "s" : ""} found ({rep.report.withdrawals.map(w => usd(-w.amount)).join(", ")}). They go to Accounts &amp; capital, where you add the ₹ that reached you.</Alert>}
            {rep.report.openCount > 0 && <Alert color={C.blue} icon="info">{rep.report.openCount} position{rep.report.openCount !== 1 ? "s are" : " is"} still open. {rep.report.openCount !== 1 ? "They come" : "It comes"} in with the next report, once closed.</Alert>}
            {preview.res.skipped > 0 && <p className="nsf-hint">{preview.res.skipped} trade{preview.res.skipped !== 1 ? "s" : ""} you deleted stay deleted.</p>}
            <TradeTable built={preview.built} m={m} />
            <p className="nsf-hint">Times are shown in India time (the report uses the broker's server clock). Orders sent together count as one trade, and so does adding to a position while it's open.</p>
          </div>
        </Card>
      )}
      {!personal && <PasteImport settings={settings} trades={trades} ignored={ignored} onImport={onImportPaste} currentAccount={currentAccount} notify={notify} disp={disp} capOf={capOf} />}
    </>
  );
}

// The phone route: the trade history table from the firm's website, copied and pasted
function PasteImport({ settings, trades, ignored, onImport, currentAccount, notify, disp, capOf }) {
  const [text, setText] = useState("");
  const [status, setStatus] = useState(null);
  const live = accountsOf(settings).filter(a => a.kind === "prop" && !a.archived);
  const [account, setAccount] = useState(() => (live.find(a => a.id === currentAccount) || live.find(a => a.login) || live[0])?.id || "");
  const [clock, setClock] = usePersisted("nsf_paste_clock", "server"); // FundedNext's trade details: the firm's clock or this device's
  const [phoneClock, setPhoneClock] = usePersisted("nsf_paste_clock_phone", clock); // the same details copied on a phone: their own setting
  const [bfClock, setBfClock] = usePersisted("nsf_paste_clock_bf", "local"); // BrightFunded's table: this device's clock or the firm's
  const acct = live.find(a => a.id === account) || null;
  const m = (n, o) => amt(n, { ...disp, cur: "$", cap: acct ? capOf(acct) : 0 }, { cur: "$", ...o });
  const first = text.trim() ? parsePaste(text, { tz: acct?.tz || "ny", clock, phoneClock }) : null;
  const parsed = first?.format === "bf-table" && bfClock !== clock ? parsePaste(text, { tz: acct?.tz || "cet", clock: bfClock }) : first;
  const fnTable = parsed?.format === "fn-table", fnDetails = parsed?.format === "fn-details", bfTable = parsed?.format === "bf-table";
  const fnLayout = fnDetails ? parsed.layout : null, dropped = fnDetails ? parsed.rows - parsed.positions.length : 0;
  const clockSwitch = (lbl, value, onChange) => <div className="nsf-field"><div className="nsf-label">{lbl}</div><Segmented label={lbl} options={[["server", "The firm's clock"], ["local", "India time"]]} value={value} onChange={onChange} /></div>;
  // Pasted from another firm's dashboard than the account picked: go to that firm's account when there's just one
  const paste = (v) => {
    setText(v); setStatus(null);
    const firm = v.trim() && !text.trim() ? parsePaste(v, { tz: acct?.tz || "ny", clock }).firm : null;
    const theirs = firm && acct?.firm !== firm ? live.filter(a => a.firm === firm) : [];
    if (theirs.length === 1) setAccount(theirs[0].id);
  };
  const built = parsed && acct ? buildPasted(parsed, { account: acct.id, tz: acct.tz || "ny" }) : [];
  const res = built.length ? mergeMt5(trades, built, { account: acct.id, ignored }) : null;
  const net = built.reduce((s, t) => s + t.pnl + t.commission + t.swap, 0);
  const doImport = () => {
    const r = onImport({ account: acct.id, built });
    const parts = [r.added && `${r.added} new`, r.updated && `${r.updated} updated`, r.matched && `${r.matched} matched to trades you added`, r.known && `${r.known} already in from the MT5 report`, r.unchanged && `${r.unchanged} already in`].filter(Boolean);
    setStatus({ ok: true, text: `Pasted into ${acct.name}: ${parts.join(", ") || "nothing new"}.` });
    notify(`${r.added + r.updated + r.matched} pasted trade${r.added + r.updated + r.matched !== 1 ? "s" : ""} saved`);
    setText("");
  };
  return (
    <Card title="Paste from your firm's dashboard" sub="From your phone: copy the trade history on the firm's website (FundingPips, FundedNext or BrightFunded), or one trade's details, and paste it here. Exact numbers, no file needed.">
      <div className="stack" style={{ gap: 12 }}>
        {live.length > 1 && <Select label="Account" value={account} onChange={e => setAccount(e.target.value)} options={live.map(a => ({ value: a.id, label: `${a.name}${a.login ? ` · #${a.login}` : ""}` }))} />}
        {!live.length && <Alert color={C.amber}>Add a prop account first (Accounts &amp; capital), or import its MT5 report once.</Alert>}
        <Textarea label="Trade history" rows={5} value={text} onChange={e => paste(e.target.value)} placeholder={"Symbol  Type  Open Date  Open  Closed Date  Closed  TP  SL  Lots  Commission  Profit\nEURUSD  Sell  9/2/2026, 14:05  1.10250  …"}
          hint="Select the rows (the header too, if you can), copy, paste. Pasting the same trades again never doubles them." />
        {parsed && !built.length && fnDetails && parsed.rows > 0 && <Alert color={C.red} role="alert">FundedNext's trade details are there, but they couldn't be read in full. Copy the whole page again: from the symbol at the top to the trade ID at the bottom.</Alert>}
        {parsed && !built.length && !(fnDetails && parsed.rows > 0) && <Alert color={C.red} role="alert">No trades found in what you pasted. Copy the rows of the trade history table (each with its symbol, buy/sell, prices, lots and profit), or everything on a trade's details.</Alert>}
        {parsed && built.length > 0 && <p className="nsf-hint" style={{ margin: 0 }} data-paste-format={parsed.format} data-paste-layout={parsed.layout || null}>Read as {fnDetails ? `FundedNext's trade details${fnLayout === "phone" ? " from the phone" : fnLayout === "both" ? " from a computer and a phone" : ""} (${built.length} trade${built.length !== 1 ? "s" : ""})` : fnTable ? "FundedNext's trade history" : bfTable ? "BrightFunded's trade history" : "a trade history table"}{acct ? `, into ${acct.name}` : ""}.</p>}
        {fnDetails && built.length > 0 && dropped > 0 && <div data-paste-dropped><Alert color={C.amber}>{dropped} of the {parsed.rows} trades pasted couldn't be read in full, so {dropped === 1 ? "it's" : "they're"} left out. Copy {dropped === 1 ? "its" : "their"} details again, the whole page.</Alert></div>}
        {fnDetails && built.length > 0 && fnLayout !== "both" && clockSwitch("The times on the page are", fnLayout === "phone" ? phoneClock : clock, fnLayout === "phone" ? setPhoneClock : setClock)}
        {fnDetails && built.length > 0 && fnLayout === "both" && <>{clockSwitch("The computer's times are", clock, setClock)}{clockSwitch("The phone's times are", phoneClock, setPhoneClock)}</>}
        {bfTable && built.length > 0 && <div className="nsf-field"><div className="nsf-label">The times on the page are</div><Segmented label="The times on the page are" options={[["local", "India time"], ["server", "The firm's clock"]]} value={bfClock} onChange={setBfClock} /></div>}
        {res && <>
          <div className="g4" style={{ gap: 8 }}>
            <div className="inset"><div className="nsf-stat-label">Trades</div><div className="tnum" style={{ fontSize: 18, fontWeight: 650 }}>{built.length}</div><div className="nsf-stat-sub">from {parsed.rows} row{parsed.rows !== 1 ? "s" : ""}</div></div>
            <div className="inset"><div className="nsf-stat-label">New</div><div className="tnum" style={{ fontSize: 18, fontWeight: 650, color: "var(--accent)" }}>{res.added}</div><div className="nsf-stat-sub">{res.matched ? `${res.matched} match yours` : "\u00a0"}</div></div>
            <div className="inset"><div className="nsf-stat-label">Already in</div><div className="tnum" style={{ fontSize: 18, fontWeight: 650 }}>{res.unchanged + res.known + res.updated}</div><div className="nsf-stat-sub">{res.known ? `${res.known} from the report` : res.updated ? `${res.updated} updated` : "\u00a0"}</div></div>
            <div className="inset"><div className="nsf-stat-label">Net result</div><div className="tnum" style={{ fontSize: 18, fontWeight: 650, color: tone(net) }}>{m(net, { signed: true })}</div><div className="nsf-stat-sub">after commission</div></div>
          </div>
          {parsed.netOff > 0 && <p className="nsf-hint" data-paste-net-off>FundedNext's Net PnL on the phone adds the commission back instead of taking it off. The net here takes it off, as your balance does.</p>}
          {res.skipped > 0 && <p className="nsf-hint">{res.skipped} trade{res.skipped !== 1 ? "s" : ""} you deleted stay deleted.</p>}
          <TradeTable built={built} m={m} />
          <p className="nsf-hint">{fnTable ? "FundedNext's table has no times or stops, so these go on their day only. For a trade's times, paste its details (the eye icon): they fill in the same trade. The next MT5 report brings everything, in place."
            : fnDetails ? "The times below are India time. If they aren't when you traded, switch the clock above. No stops on this page: the next MT5 report brings them, and finds the trade by its ID."
            : bfTable ? "The times below are India time. If they aren't when you traded, switch the clock above. BrightFunded's table has no stops and only the profit after commission: the commission is what it has beyond the price move. The next MT5 report brings the stops and exact fills, and finds each trade by its number."
            : "The table shows each stop where it ended, not where you placed it, so R can read high on trailed trades. The next MT5 report swaps in your original stops and exact fills, in place. Times are this device's."}</p>
          <Btn variant="primary" icon="check" onClick={doImport} disabled={!acct || (!res.added && !res.updated && !res.matched)} style={{ alignSelf: "flex-start" }}>
            {res.added + res.updated + res.matched ? `Save ${res.added + res.updated + res.matched} trade${res.added + res.updated + res.matched !== 1 ? "s" : ""} to ${acct?.name}` : "Nothing new"}
          </Btn>
        </>}
        {status && <Alert color={C.green} icon="check" role="status">{status.text}</Alert>}
      </div>
    </Card>
  );
}
