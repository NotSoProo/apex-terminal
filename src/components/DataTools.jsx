import { useEffect, useRef, useState } from "react";
import { buildKitePositions } from "../lib/kite.js";
import { Btn, Stat } from "../ui/kit.jsx";
import { RestoreBackup } from "./RestoreBackup.jsx";

// Where each trade came from: the parts add up to the total (LG6)
const SOURCES = [["kite_import", "From Kite"], ["mt5_import", "From MT5"], ["paste", "Pasted from a firm"], ["manual", "Added by hand"]];

/** Settings → Your data: what's on this device, backups, re-checking flags and clearing, all in one place (LG6) */
// member: a member's own app (Prop only): nothing about Kite
export function DataTools({ trades, fills, ignored, onExport, backup, notify, onReflag, onRestore, onClearKite, onClearAll, onImport, readOnly = false, member = false }) {
  const [confirming, setConfirming] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const arm = (which) => { setConfirming(which); clearTimeout(timer.current); timer.current = setTimeout(() => setConfirming(null), 5000); };
  const real = trades.filter(t => t.source !== "plan"); // plans aren't trades
  const counts = SOURCES.map(([k, label]) => [label, real.filter(t => t.source === k).length]);
  const other = real.length - counts.reduce((s, [, n]) => s + n, 0);
  const shown = [...counts, ["Other", other]].filter(([, n]) => n > 0);
  const kiteFills = fills.filter(f => f.source === "kite");
  const kiteTrades = real.filter(t => t.source === "kite_import").length;
  const hidden = ignored.length ? buildKitePositions(kiteFills.filter(f => ignored.includes(f.key))).length : 0;
  return (
    <div className="stack" style={{ gap: 12 }} data-data-tools>
      <div className="g4" style={{ gap: 8 }}>
        <div className="inset"><Stat size="sm" label="Trades" value={real.length} /></div>
        {shown.map(([label, n]) => <div key={label} className="inset"><Stat size="sm" label={label} value={n} /></div>)}
      </div>
      {onImport && !readOnly && <Btn icon="upload" variant="ghost" onClick={onImport} data-to-import style={{ alignSelf: "flex-start" }}>Import trades{member ? "" : " (Kite, MT5)"}</Btn>}
      <div className="row btn-row" style={{ flexWrap: "wrap" }}>
        <Btn icon="download" onClick={onExport} style={{ flex: "1 1 160px" }}>Export backup</Btn>
        {!readOnly && <RestoreBackup backup={backup} notify={notify} style={{ flex: "1 1 160px" }} />}
      </div>
      {!readOnly && <div className="row btn-row" style={{ flexWrap: "wrap" }}>
        <Btn icon="refresh" variant="ghost" onClick={onReflag}>Re-check behaviour flags</Btn>
        {hidden > 0 && <Btn icon="undo" variant="accent" onClick={onRestore}>Restore {hidden} deleted Kite trade{hidden !== 1 ? "s" : ""}</Btn>}
      </div>}
      <p className="nsf-hint" style={{ margin: 0 }}>Stored in this browser on this device. Export a backup before clearing browser data or switching phones. The cloud also keeps a copy of each day.</p>
      {!readOnly && (
        <div className="danger-zone" data-danger-zone>
          <div className="nsf-stat-label">Clear trades</div>
          <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
            {!member && <Btn variant="danger" disabled={!kiteTrades && !kiteFills.length} onClick={() => { if (confirming === "kite") { onClearKite(); setConfirming(null); notify("Kite trades cleared"); } else arm("kite"); }}>
              {confirming === "kite" ? `Tap again to delete ${kiteTrades} Kite trades` : "Clear Kite imports"}
            </Btn>}
            <Btn variant="danger" disabled={!trades.length} onClick={() => { if (confirming === "all") { onClearAll(); setConfirming(null); notify("All trades cleared"); } else arm("all"); }}>
              {confirming === "all" ? `Tap again to delete all ${real.length} trades and your plans` : "Clear everything"}
            </Btn>
          </div>
          <p className="nsf-hint" style={{ margin: 0 }}>Can't be undone. Export a backup first. Settings and reviews are kept.</p>
        </div>
      )}
    </div>
  );
}
