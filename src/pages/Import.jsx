import { useState, useEffect, useRef } from "react";
import { fmtDay, fmtClock } from "../lib/dates.js";
import { parseKiteCsv, buildKitePositions } from "../lib/kite.js";
import { px, fmt } from "../lib/money.js";
import { Icon, Btn, Badge, Card, Stat, Alert } from "../ui/kit.jsx";
import { C, cx, tone } from "../ui/theme.js";
import { Mt5Import } from "../components/Mt5Import.jsx";
import { RestoreBackup } from "../components/RestoreBackup.jsx";

export function Import({ world, settings, onImportMt5, onImportPaste, currentAccount, disp, kite, openSettings, trades, fills, ignored, onImportFills, onReflag, onRestore, onClearKite, onClearAll, onExport, backup, notify }) {
  const [status, setStatus] = useState(null); // { tone: "ok"|"warn"|"err", text }
  const [pending, setPending] = useState(null); // { fills, newCount, preview, fileName }
  const [drag, setDrag] = useState(false);
  const [confirming, setConfirming] = useState(null);
  const confirmTimer = useRef(null);
  useEffect(() => () => clearTimeout(confirmTimer.current), []);

  const kiteFills = fills.filter(f => f.source === "kite");
  const legacyCount = trades.filter(t => t.source === "kite_import" && !t.fillKeys).length;
  const kiteTrades = trades.filter(t => t.source === "kite_import").length;
  const manualTrades = trades.filter(t => t.source === "manual").length;
  const mt5Trades = trades.filter(t => t.source === "mt5_import").length;
  const tradeCount = trades.filter(t => t.source !== "plan").length; // plans aren't trades
  const latest = kiteFills.map(f => f.date).sort().pop();
  const hiddenPositions = ignored.length ? buildKitePositions(kiteFills.filter(f => ignored.includes(f.key))).length : 0;

  const readFile = (file) => {
    if (!file) return;
    if (!/\.(csv|txt)$/i.test(file.name)) { setStatus({ tone: "err", text: `"${file.name}" isn't a CSV. Download the tradebook as CSV from Zerodha Console.` }); return; }
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const { fills: parsed, skipped, missing } = parseKiteCsv(String(ev.target.result || ""));
        if (missing.length) { setPending(null); setStatus({ tone: "err", text: `This doesn't look like a Kite tradebook: no ${missing.join(", ")} column. Download it again from Console → Reports → Tradebook.` }); return; }
        const skipNote = skipped.length ? ` ${skipped.length} row${skipped.length !== 1 ? "s" : ""} skipped as unreadable (row ${skipped.slice(0, 3).map(x => `${x.row}: ${x.reason}`).join("; row ")}${skipped.length > 3 ? "…" : ""}).` : "";
        if (!parsed.length) { setPending(null); setStatus({ tone: "err", text: `No trades could be read from this file.${skipNote}` }); return; }
        const have = new Set(fills.map(f => f.key));
        const fresh = parsed.filter(f => !have.has(f.key));
        const freshKeys = new Set(fresh.map(f => f.key));
        const preview = buildKitePositions([...kiteFills, ...fresh].filter(f => !ignored.includes(f.key))).filter(p => p.fillKeys.some(k => freshKeys.has(k)));
        setPending(fresh.length ? { fills: parsed, newCount: fresh.length, preview, fileName: file.name } : null);
        setStatus(fresh.length
          ? { tone: "warn", text: `Found ${fresh.length} new fill${fresh.length !== 1 ? "s" : ""}${parsed.length > fresh.length ? ` (${parsed.length - fresh.length} already in the app)` : ""}. Check the preview, then import.${skipNote}` }
          : { tone: skipped.length ? "warn" : "ok", text: `All ${parsed.length} fills in this file are already in the app. Nothing new.${skipNote}` });
      } catch (err) { setStatus({ tone: "err", text: "Couldn't read this file: " + err.message }); }
    };
    reader.readAsText(file);
  };
  const doImport = () => {
    if (!pending) return;
    const n = onImportFills(pending.fills);
    setStatus({ tone: "ok", text: `Imported ${n} new fill${n !== 1 ? "s" : ""}. Positions rebuilt and behaviour flags re-checked.` });
    setPending(null);
    notify(`${pending.preview.length} position${pending.preview.length !== 1 ? "s" : ""} imported`);
  };
  const armConfirm = (which) => { setConfirming(which); clearTimeout(confirmTimer.current); confirmTimer.current = setTimeout(() => setConfirming(null), 5000); };
  const statusColor = status ? { ok: C.green, warn: C.amber, err: C.red }[status.tone] : null;

  return (
    <div className="stack" style={{ gap: 16 }}>
      {world === "prop" && <Mt5Import settings={settings} trades={trades} ignored={ignored} onImport={onImportMt5} onImportPaste={onImportPaste} currentAccount={currentAccount} notify={notify} disp={disp} />}
      {world !== "prop" && <>
      <Card title="Kite daily sync" sub="Pulls today's trades and your open positions straight from Zerodha."
        aside={kite.live?.syncedAt ? <Badge color={C.green}>{fmtDay(new Date(kite.live.syncedAt).toISOString().slice(0, 10))} · {fmtClock(kite.live.syncedAt)}</Badge> : <Badge>Not synced yet</Badge>}>
        {!kite.cloudOn ? (
          <Alert color={C.blue} icon="cloud">Kite sync uses your cloud-sync passcode. <button type="button" onClick={openSettings} style={{ background: "none", border: 0, padding: 0, color: C.accent, textDecoration: "underline", font: "inherit", cursor: "pointer" }}>Turn on cloud sync</button> first.</Alert>
        ) : (
          <div className="stack" style={{ gap: 12 }}>
            <Btn variant="primary" icon="refresh" onClick={kite.sync} disabled={kite.busy} style={{ alignSelf: "flex-start" }}>{kite.busy ? "Syncing…" : "Sync Kite now"}</Btn>
            <p className="nsf-hint">Zerodha makes you log in once a day. After that, the app syncs by itself every time you open it or come back to it — on every device — until 6 AM. Kite only shares <b>today's</b> trades, so sync every trading day, or upload the tradebook CSV below for days you missed.</p>
            {kite.live?.missing?.length > 0 && <Alert><b>{kite.live.missing.join(", ")}</b> {kite.live.missing.length === 1 ? "was" : "were"} opened before your trade history here. Upload a tradebook CSV that covers the entry date so the position is built correctly.</Alert>}
          </div>
        )}
      </Card>

      <Card title="Kite tradebook" sub="Upload as often as you like — fills already in the app are skipped, so overlapping date ranges are fine.">
        <ol style={{ margin: "0 0 16px", paddingLeft: 20, color: C.textM, fontSize: 14, lineHeight: 1.8 }}>
          <li>Open Zerodha Console → Reports → Tradebook</li>
          <li>Pick a date range and download the CSV</li>
          <li>Drop it below</li>
        </ol>
        <label className={cx("drop", drag && "drag")}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); readFile(e.dataTransfer.files?.[0]); }}>
          <span style={{ width: 44, height: 44, borderRadius: 12, display: "grid", placeItems: "center", background: C.surface3, color: C.accent }}><Icon name="upload" size={20} /></span>
          <span style={{ fontSize: 15, fontWeight: 600 }}>Choose tradebook CSV</span>
          <span className="nsf-hint">or drag it here · tradebook-XXXX.csv</span>
          <input type="file" accept=".csv,.txt,text/csv" className="sr-only" onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ""; }} />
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
        <Card title={`${pending.preview.length} position${pending.preview.length !== 1 ? "s" : ""} new or updated`} sub={pending.fileName}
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
      <Mt5Import personal settings={settings} trades={trades} ignored={ignored} onImport={onImportMt5} currentAccount={currentAccount} notify={notify} disp={disp} />
      </>}

      <Card title="Your data" sub="Stored in this browser on this device.">
        <div className="g3-fixed" style={{ marginBottom: 16 }}>
          <div className="inset"><Stat size="sm" label="Trades" value={tradeCount} /></div>
          <div className="inset"><Stat size="sm" label={world === "prop" ? "From MT5" : "From Kite"} value={world === "prop" ? mt5Trades : kiteTrades} color="var(--accent)" /></div>
          <div className="inset"><Stat size="sm" label="Added by hand" value={manualTrades} /></div>
        </div>
        <div className="row btn-row" style={{ flexWrap: "wrap" }}>
          <Btn icon="refresh" onClick={onReflag}>Re-check behaviour flags</Btn>
          <Btn icon="download" onClick={onExport}>Export backup</Btn>
          <RestoreBackup backup={backup} notify={notify} />
          {hiddenPositions > 0 && <Btn icon="undo" variant="accent" onClick={onRestore}>Restore {hiddenPositions} deleted Kite trade{hiddenPositions !== 1 ? "s" : ""}</Btn>}
        </div>
      </Card>

      <Card title="Danger zone" toneColor={C.red}>
        <div className="row" style={{ flexWrap: "wrap" }}>
          {world !== "prop" && <Btn variant="danger" disabled={!kiteTrades && !kiteFills.length} onClick={() => { if (confirming === "kite") { onClearKite(); setConfirming(null); setStatus({ tone: "ok", text: "Kite trades cleared." }); } else armConfirm("kite"); }}>
            {confirming === "kite" ? `Tap again to delete ${kiteTrades} Kite trades` : "Clear Kite imports"}
          </Btn>}
          <Btn variant="danger" disabled={!trades.length} onClick={() => { if (confirming === "all") { onClearAll(); setConfirming(null); setStatus({ tone: "ok", text: "All trades cleared." }); } else armConfirm("all"); }}>
            {confirming === "all" ? `Tap again to delete all ${tradeCount} trades and your plans` : "Clear everything"}
          </Btn>
        </div>
        <p className="nsf-hint" style={{ marginTop: 10 }}>Can't be undone. Export a backup first. Settings and reviews are kept.</p>
      </Card>
    </div>
  );
}
