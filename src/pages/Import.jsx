import { useState } from "react";
import { fmtDay, fmtClock, shiftMonth, today } from "../lib/dates.js";
import { parseKiteCsv, buildKitePositions } from "../lib/kite.js";
import { px, fmt } from "../lib/money.js";
import { Icon, Btn, Badge, Card, Alert } from "../ui/kit.jsx";
import { C, cx, tone } from "../ui/theme.js";
import { Mt5Import } from "../components/Mt5Import.jsx";
import { labelOf } from "../lib/instruments.js";
import { spanOfFills } from "../lib/coverage.js";
import { Statement } from "../components/MonthClose.jsx";
import { accountById } from "../lib/accounts.js";
import { isPlan } from "../lib/plans.js";
import { OldPlans } from "../components/Plans.jsx";

// What the Kite sync missed (needs.js kiteMissed), and exactly which tradebook brings it in
const missLine = (i) => {
  const name = labelOf(i.t), n = (q) => (+q || 0).toLocaleString("en-IN");
  if (i.kind === "gone") return `${name} isn't open in Kite any more.`;
  if (i.kind === "less") return `Kite holds ${n(i.kiteQty)} of ${name}, not ${n(i.qty)}.`;
  if (i.kind === "extra") return `Kite holds ${name} ${i.t.direction.toLowerCase()} ${n(i.kiteQty)} that isn't here.`;
  return `${name} was ${i.t.direction === "Short" ? "sold" : "bought"} on a day the sync missed.`;
};
function MissedAsk({ missed }) {
  const range = missed.from === missed.to ? fmtDay(missed.from) : `${fmtDay(missed.from)} to ${fmtDay(missed.to)}`;
  const many = missed.segments.length > 1;
  return (
    <div style={{ marginBottom: 16 }}>
      <Alert>
        <span data-missed-ask>
          <b>Kite missed trades since {fmtDay(missed.from)}.</b> {missed.items.slice(0, 4).map(missLine).join(" ")}{missed.items.length > 4 ? ` And ${missed.items.length - 4} more.` : ""}
          <br />Download Console → Reports → Tradebook · <b data-missed-what>{missed.segments.join(" and ")} · {range}</b>{many ? ", one file each," : ""} and drop {many ? "them" : "it"} below. Trades already here are skipped and your reviews stay.
        </span>
      </Alert>
    </div>
  );
}

export function Import({ world, settings, onImportMt5, onImportPaste, currentAccount, disp, capOf, kite, openSettings, trades, fills, ignored, onImportFills, onImportBook = null, notify, missed = null, book = null, openMonthClose = null }) {
  const [status, setStatus] = useState(null); // { tone: "ok"|"warn"|"err", text }
  const [pending, setPending] = useState(null); // { fills, newCount, preview, fileName }
  const [drag, setDrag] = useState(false);

  const kiteFills = fills.filter(f => f.source === "kite");
  const legacyCount = trades.filter(t => t.source === "kite_import" && !t.fillKeys).length;
  const latest = kiteFills.map(f => f.date).sort().pop();

  // One file or several at once (Console downloads each segment on its own: Commodity, F&O…)
  const readFiles = async (list) => {
    const files = [...(list || [])];
    if (!files.length) return;
    const bad = files.find(f => !/\.(csv|txt)$/i.test(f.name));
    if (bad) { setStatus({ tone: "err", text: `"${bad.name}" isn't a CSV. Download the tradebook as CSV from Zerodha Console.` }); return; }
    try {
      const texts = await Promise.all(files.map(f => typeof f.text === "function" ? f.text()
        : new Promise((res, rej) => { const r = new FileReader(); r.onload = (ev) => res(String(ev.target.result || "")); r.onerror = rej; r.readAsText(f); })));
      const byKey = new Map(), skipped = [], ranges = []; // ranges: the days each file covers, per segment
      for (let i = 0; i < files.length; i++) {
        const r = parseKiteCsv(texts[i]);
        const name = files.length > 1 ? `"${files[i].name}" ` : "This ";
        if (r.missing.length) { setPending(null); setStatus({ tone: "err", text: `${name}doesn't look like a Kite tradebook: no ${r.missing.join(", ")} column. Download it again from Console → Reports → Tradebook.` }); return; }
        r.fills.forEach(f => { if (!byKey.has(f.key)) byKey.set(f.key, f); });
        for (const [seg, [a, z]] of Object.entries(spanOfFills(r.fills))) ranges.push([seg, a, z]);
        skipped.push(...r.skipped);
      }
      const parsed = [...byKey.values()];
      const skipNote = skipped.length ? ` ${skipped.length} row${skipped.length !== 1 ? "s" : ""} skipped as unreadable (row ${skipped.slice(0, 3).map(x => `${x.row}: ${x.reason}`).join("; row ")}${skipped.length > 3 ? "…" : ""}).` : "";
      if (!parsed.length) { setPending(null); setStatus({ tone: "err", text: `No trades could be read from ${files.length > 1 ? "these files" : "this file"}.${skipNote}` }); return; }
      const have = new Set(fills.map(f => f.key));
      const fresh = parsed.filter(f => !have.has(f.key));
      const freshKeys = new Set(fresh.map(f => f.key));
      const preview = buildKitePositions([...kiteFills, ...fresh].filter(f => !ignored.includes(f.key))).filter(p => p.fillKeys.some(k => freshKeys.has(k)));
      // The days the file covers, per segment (its first to last trade): there, the tradebook is the final word
      const spans = ranges;
      const covers = ranges.map(([seg, a, z]) => `${seg} ${fmtDay(a)} – ${fmtDay(z)}`).join(" · ");
      setPending(fresh.length ? { fills: parsed, newCount: fresh.length, preview, fileName: files.map(f => f.name).join(", "), spans, covers } : null);
      if (!fresh.length && onImportBook) onImportBook(parsed, spans); // nothing new, but its days are settled now
      setStatus(fresh.length
        ? { tone: "warn", text: `Found ${fresh.length} new fill${fresh.length !== 1 ? "s" : ""}${parsed.length > fresh.length ? ` (${parsed.length - fresh.length} already in the app)` : ""}. Check the preview, then import.${skipNote}` }
        : { tone: skipped.length ? "warn" : "ok", text: `All ${parsed.length} fills in ${files.length > 1 ? "these files" : "this file"} are already in the app. Covered now: ${covers}.${skipNote}` });
    } catch (err) { setStatus({ tone: "err", text: "Couldn't read this file: " + err.message }); }
  };
  const doImport = () => {
    if (!pending) return;
    const n = onImportBook ? onImportBook(pending.fills, pending.spans) : onImportFills(pending.fills);
    setStatus({ tone: "ok", text: `Imported ${n} new fill${n !== 1 ? "s" : ""}. Positions rebuilt and behaviour flags re-checked.` });
    setPending(null);
    notify(`${pending.preview.length} position${pending.preview.length !== 1 ? "s" : ""} imported`);
  };
  const statusColor = status ? { ok: C.green, warn: C.amber, err: C.red }[status.tone] : null;

  return (
    <div className="stack" style={{ gap: 16 }}>
      {world === "prop" && <Mt5Import settings={settings} trades={trades} ignored={ignored} onImport={onImportMt5} onImportPaste={onImportPaste} currentAccount={currentAccount} notify={notify} disp={disp} capOf={capOf} />}
      {world !== "prop" && <>
      {/* Closing a month is Review → Month (#84 6); the funds statement still comes in here too, with Bring in */}
      {book && (
        <Card id="funds-statement" title="Kite funds statement" sub="Deposits, withdrawals and every account charge. Closing a month, with its tradebook check, is in Review → Month."
          aside={openMonthClose ? <Btn size="sm" variant="ghost" onClick={openMonthClose} data-open-month-close>Close a month</Btn> : null}>
          <Statement month={shiftMonth(today().slice(0, 7), -1)} settings={settings} trades={trades} fills={fills} book={book} notify={notify} />
        </Card>
      )}
      <Card title="Kite daily sync" sub="Pulls today's trades and your open positions straight from Zerodha."
        aside={kite.live?.syncedAt ? <Badge color={C.green}>{fmtDay(new Date(kite.live.syncedAt).toISOString().slice(0, 10))} · {fmtClock(kite.live.syncedAt)}</Badge> : <Badge>Not synced yet</Badge>}>
        {!kite.cloudOn ? (
          <Alert color={C.blue} icon="cloud">Kite sync uses your cloud-sync passcode. <button type="button" className="link-btn" onClick={openSettings}>Turn on cloud sync</button> first.</Alert>
        ) : (
          <div className="stack" style={{ gap: 12 }}>
            <Btn variant="primary" icon="refresh" onClick={kite.sync} disabled={kite.busy} style={{ alignSelf: "flex-start" }}>{kite.busy ? "Syncing…" : "Sync Kite now"}</Btn>
            <p className="nsf-hint">Zerodha makes you log in once a day. After that, the app syncs by itself every time you open it or come back to it — on every device — until 6 AM. Kite only shares <b>today's</b> trades, so sync every trading day, or upload the tradebook CSV below for days you missed.</p>
            {kite.live?.missing?.length > 0 && <Alert><b>{kite.live.missing.join(", ")}</b> {kite.live.missing.length === 1 ? "was" : "were"} opened before your trade history here. Upload a tradebook CSV that covers the entry date so the position is built correctly.</Alert>}
          </div>
        )}
      </Card>

      <Card title="Kite tradebook" sub="Upload as often as you like — fills already in the app are skipped, so overlapping date ranges are fine.">
        {missed && <MissedAsk missed={missed} />}
        <ol style={{ margin: "0 0 16px", paddingLeft: 20, color: C.textM, fontSize: 14, lineHeight: 1.8 }}>
          <li>Open Zerodha Console → Reports → Tradebook</li>
          <li>Pick a date range and download the CSV</li>
          <li>Drop it below</li>
        </ol>
        <label className={cx("drop", drag && "drag")}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); readFiles(e.dataTransfer.files); }}>
          <span style={{ width: 44, height: 44, borderRadius: 12, display: "grid", placeItems: "center", background: C.surface3, color: C.accent }}><Icon name="upload" size={20} /></span>
          <span style={{ fontSize: 15, fontWeight: 600 }}>Choose tradebook CSVs</span>
          <span className="nsf-hint">or drag them here · one file or one per segment</span>
          <input type="file" multiple accept=".csv,.txt,text/csv" className="sr-only" onChange={(e) => { readFiles(e.target.files); e.target.value = ""; }} />
        </label>
        {(kiteFills.length > 0 || legacyCount > 0) && (
          <p className="nsf-hint" style={{ marginTop: 12 }}>
            {kiteFills.length > 0 && <>In the app: <span className="tnum" style={{ color: C.text }}>{kiteFills.length}</span> Kite fill{kiteFills.length !== 1 ? "s" : ""}{latest ? `, latest ${fmtDay(latest, { day: "numeric", month: "short", year: "numeric" })}` : ""}.</>}
          </p>
        )}
        {legacyCount > 0 && <Alert style={{ marginTop: 12 }}><b>{legacyCount} trade{legacyCount !== 1 ? "s" : ""} from the old importer</b> will be replaced on your next import. Their grades, stops and notes won't carry over.</Alert>}
        {status && <div style={{ marginTop: 12 }}><Alert color={statusColor} icon={status.tone === "ok" ? "check" : status.tone === "err" ? "alert" : "info"} role={status.tone === "err" ? "alert" : "status"}>{status.text}</Alert></div>}
      </Card>

      {pending && (
        <Card title={`${pending.preview.length} position${pending.preview.length !== 1 ? "s" : ""} new or updated`} sub={`${pending.fileName} · covers ${pending.covers}`}
          aside={<Btn variant="primary" icon="check" onClick={doImport}>Import all</Btn>}>
          <div style={{ maxHeight: 360, overflowY: "auto", margin: "0 -4px", padding: "0 4px" }}>
            {pending.preview.map((p, i) => (
              <div key={i} className="list-row">
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6 }}><span className="row-title">{p.stockName}</span><Badge color={p.direction === "Long" ? C.green : C.red}>{p.direction}</Badge></div>
                  <div className="row-meta tnum">{fmtDay(p.date)} · {p.qty} @ {px(p.entry)}{p.exitPrice ? ` → ${px(p.exitPrice)}` : ""}</div>
                </div>
                {p.status === "Open" ? <Badge color={C.accent}>Open</Badge>
                  : <span className="tnum" style={{ fontWeight: 650, color: tone(p.pnl || 0) }}>{disp?.mode === "hidden" ? "•••" : `${(p.pnl || 0) >= 0 ? "+" : ""}${fmt(p.pnl || 0)}`}</span>}
              </div>
            ))}
          </div>
          <p className="nsf-hint" style={{ marginTop: 10 }}>Gross P&L from the tradebook. Charges &amp; taxes (STT, GST, stamp duty, exchange fees, brokerage) come off after import.</p>
        </Card>
      )}
      {/* Exness's MT5 history: only while Exness is on (archived, it's out of every view, #84) */}
      {!accountById(settings, "ExnessUSD")?.archived && <Mt5Import personal settings={settings} trades={trades} ignored={ignored} onImport={onImportMt5} currentAccount={currentAccount} notify={notify} disp={disp} capOf={capOf} />}
      </>}

      {/* Import only imports: backups, re-checking flags and clearing trades are in Settings → Your data (LG6) */}
      <p className="nsf-hint" data-data-pointer style={{ margin: 0 }}>Backups, re-checking behaviour flags and clearing trades are in <button type="button" className="link-btn" onClick={() => openSettings("data")}>Settings → Your data</button>.</p>
      {/* Plans are retired (#84 4f): the old ones, to read */}
      <OldPlans plans={(trades || []).filter(isPlan)} settings={settings} hidden={disp?.mode === "hidden"} />
    </div>
  );
}
