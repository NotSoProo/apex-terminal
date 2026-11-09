import { useState } from "react";
import { isUsd } from "../lib/trades.js";
import { px } from "../lib/money.js";
import { Btn, Input } from "../ui/kit.jsx";
import { labelOf } from "../lib/instruments.js";

// A stop for an open position that has none, typed in place
export function AddStop({ t, onSave, onCancel, autoFocus = false }) {
  const [v, setV] = useState("");
  const long = (t.direction || "Long") === "Long";
  const e = +t.entry || 0, s = +v;
  const wrong = s > 0 && e > 0 && (long ? s >= e : s <= e);
  const ok = Number.isFinite(s) && s > 0 && !wrong;
  return (
    <form className="row add-stop" data-add-stop={t.id} style={{ gap: 8, alignItems: "flex-end", flexWrap: "wrap", flexBasis: "100%" }}
      onSubmit={(ev) => { ev.preventDefault(); if (ok) onSave(t.id, String(v)); }}>
      <Input label={`Stop · ${labelOf(t)} ${(t.direction || "").toLowerCase()} @ ${px(t.entry, isUsd(t))}`} type="number" value={v} onChange={ev => setV(ev.target.value)}
        placeholder={long ? "Below entry" : "Above entry"} aria-invalid={wrong} hint={wrong ? `Should be ${long ? "below" : "above"} the entry` : null} wrapStyle={{ flex: "1 1 180px" }} autoFocus={autoFocus} />
      <div className="row" style={{ gap: 6 }}>
        <Btn type="submit" variant="primary" disabled={!ok}>Save stop</Btn>
        {onCancel && <Btn variant="quiet" onClick={onCancel}>Cancel</Btn>}
      </div>
    </form>
  );
}
