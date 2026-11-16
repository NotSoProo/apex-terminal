import { useState } from "react";
import { isUsd, stopNowOf, yourRiskOf } from "../lib/trades.js";
import { px } from "../lib/money.js";
import { Btn, Input } from "../ui/kit.jsx";
import { labelOf } from "../lib/instruments.js";

// The stop of an open position, typed in place: the first one, or moving it (trailed, or to breakeven) later.
// The first stop (stopLoss) is what R and the review are measured from; a stop moved since is stopNow (trades.js),
// and it can be anywhere: past the entry it locks in profit. Editing later offers both: move the stop (the first stays
// for R), or fix a mistake (the first stop was typed wrong: it's replaced, and R with it).
// onSave(id, patch): patch is { stopLoss } and/or { stopNow }. money(n) formats an amount, when given.
export function AddStop({ t, onSave, onCancel, autoFocus = false, money = null }) {
  const first = +t.stopLoss > 0 ? +t.stopLoss : 0, now = +stopNowOf(t) || 0;
  const [v, setV] = useState(now ? String(stopNowOf(t)) : "");
  const long = (t.direction || "Long") === "Long";
  const e = +t.entry || 0, s = +v;
  const valid = Number.isFinite(s) && s > 0;
  const side = !valid || !e ? null : s === e ? "even" : (long ? s < e : s > e) ? "loss" : "past";
  // What the stop means, in money when it can be told: at stake below the entry, locked in past it
  const amtOf = (stop) => { const r = yourRiskOf({ ...t, stopLoss: String(stop) }); return r != null && money ? money(r) : null; };
  const atStake = side === "loss" ? amtOf(s) : null;
  const locked = side === "past" ? amtOf(2 * e - s) : null; // the same distance, mirrored to the loss side
  const hint = side === "even" ? "At entry: breakeven"
    : side === "past" ? `Past entry: locks in ${locked || "profit"}`
    : side === "loss" && atStake ? `${atStake} at stake` : null;
  const editing = first > 0 || now > 0;
  const save = (patch) => onSave(t.id, patch);
  // Adding: on the loss side it's the first stop; at or past the entry it's already a moved one (no first stop to keep)
  const add = () => save(side === "loss" ? { stopLoss: String(v) } : { stopNow: String(v) });
  const move = () => save({ stopNow: first && s === first ? "" : String(v) });
  // the first stop corrected; a stop moved since stays where it is (one box: it's the first one being fixed)
  const fix = () => save({ stopLoss: String(v), ...(now && now === first ? { stopNow: "" } : {}) });
  return (
    <form className="row add-stop" data-add-stop={t.id} style={{ gap: 8, alignItems: "flex-end", flexWrap: "wrap", flexBasis: "100%" }}
      onSubmit={(ev) => { ev.preventDefault(); if (!valid) return; if (editing) move(); else add(); }}>
      <Input label={`Stop · ${labelOf(t)} ${(t.direction || "").toLowerCase()} @ ${px(t.entry, isUsd(t))}${editing && first ? ` · first ${px(first, isUsd(t))}` : ""}`} type="number" value={v}
        onChange={ev => setV(ev.target.value)} placeholder={long ? "Below entry, or at it" : "Above entry, or at it"} hint={hint} wrapStyle={{ flex: "1 1 180px" }} autoFocus={autoFocus} />
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        {editing ? <>
          <Btn type="submit" variant="primary" disabled={!valid} data-stop-move>Move my stop</Btn>
          <Btn variant="ghost" disabled={!valid || side !== "loss"} onClick={fix} title="The first stop was typed wrong: replace it (R is measured from it)" data-stop-fix>Fix a mistake</Btn>
        </> : <Btn type="submit" variant="primary" disabled={!valid}>Save stop</Btn>}
        {onCancel && <Btn variant="quiet" onClick={onCancel}>Cancel</Btn>}
      </div>
    </form>
  );
}
