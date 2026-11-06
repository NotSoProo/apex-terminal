import { useRef, useState } from "react";
import { fmtDay } from "../lib/dates.js";
import { Alert, Btn } from "../ui/kit.jsx";
import { C } from "../ui/theme.js";

// Restoring replaces everything, so it takes two steps: pick a file and see what's in it, then confirm. An add-only file
// ({ nsf: "add-trades", trades }) adds the trades you don't have yet and changes nothing else.
// backup = { read(file) → Promise<{ ok, data, trades, exportedAt, add?, fresh?, skipped? }>, apply(data), add(data), cloudOn }
// skipped: trades left out of the file because their dates aren't written YYYY-MM-DD
const leftOut = (n) => n > 0 ? ` ${n} trade${n !== 1 ? "s" : ""} in the file ${n !== 1 ? "are" : "is"} left out: ${n !== 1 ? "their dates aren't" : "its date isn't"} written as YYYY-MM-DD.` : "";
export function RestoreBackup({ backup, notify, style }) {
  const fileRef = useRef(null);
  const [pending, setPending] = useState(null);
  const pick = async (file) => {
    if (!file) return;
    const r = await backup.read(file);
    if (!r.ok) { notify("That file isn't an NSF backup"); return; }
    setPending(r);
  };
  return (
    <>
      <Btn icon="upload" onClick={() => fileRef.current?.click()} style={style}>Restore backup</Btn>
      <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-hidden="true"
        onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      {pending?.add && (
        <div style={{ flexBasis: "100%" }}>
          <Alert color={C.blue} role="alert">
            <b>Add {pending.fresh} trade{pending.fresh !== 1 ? "s" : ""} to your journal?</b> {pending.fresh < pending.trades ? `${pending.trades - pending.fresh} of the file's ${pending.trades} are already in. ` : ""}Nothing else changes: this file only adds.{leftOut(pending.skipped)}
            <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              <Btn size="sm" variant="accent" disabled={!pending.fresh} onClick={() => { backup.add(pending.data); setPending(null); }}>{pending.fresh ? `Add ${pending.fresh} trade${pending.fresh !== 1 ? "s" : ""}` : "Nothing new"}</Btn>
              <Btn size="sm" variant="ghost" onClick={() => setPending(null)}>Cancel</Btn>
            </div>
          </Alert>
        </div>
      )}
      {pending && !pending.add && (
        <div style={{ flexBasis: "100%" }}>
          <Alert color={C.amber} role="alert">
            <b>Replace everything with this backup?</b> It has {pending.trades} trade{pending.trades !== 1 ? "s" : ""}{pending.exportedAt ? `, saved ${fmtDay(pending.exportedAt.slice(0, 10), { day: "numeric", month: "short", year: "numeric" })}` : ""}.
            {" "}Your current data on this device{backup.cloudOn ? " and in the cloud" : ""} gets replaced. A copy of it downloads first, so you can undo this.{leftOut(pending.skipped)}
            <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              <Btn size="sm" variant="accent" onClick={() => { backup.apply(pending.data); setPending(null); }}>Replace with backup</Btn>
              <Btn size="sm" variant="ghost" onClick={() => setPending(null)}>Cancel</Btn>
            </div>
          </Alert>
        </div>
      )}
    </>
  );
}
