import { useState } from "react";
import { REVIEW_SHEETS, toggleIn } from "../lib/reviewFields.js";
import { Badge, CloseButton, Icon, Modal, Toggle } from "../ui/kit.jsx";
import { C } from "../ui/theme.js";

const colorOf = (col) => C[col] || col || C.accent;

/**
 * The review's picked-from-a-list fields (#53, lib/reviewFields.js): each a row with only what you picked, as chips
 * ("Add" while nothing is); a tap opens its sheet. Several mistakes per trade.
 *   name  the trade, shown above each sheet's title
 */
export function ReviewSheets({ t, net, name, update, updateAndReflag }) {
  const [open, setOpen] = useState(null);
  const fields = REVIEW_SHEETS.filter(f => !f.when || f.when(t, net));
  const save = (f, patch) => (f.reflag ? updateAndReflag : update)(t.id, patch);
  const field = fields.find(f => f.key === open) || null;

  // what's picked in a field: [{ key, text, color }]
  const picked = (f) => {
    if (f.kind === "questions") {
      return f.questions(net).filter(q => t[q.key]).map(q => ({ key: q.key, text: `${q.short}: ${t[q.key]}`, color: colorOf(q.options.find(([v]) => v === t[q.key])?.[1]) }));
    }
    const v = f.get(t), list = f.kind === "one" ? (v ? [v] : []) : v;
    return list.map(x => { const opt = f.options.find(([o]) => o === x); return { key: x, text: opt?.[2] || x, color: colorOf(opt?.[1]) }; });
  };

  return (
    <div className="sheet-rows" data-review-sheets>
      {fields.map(f => {
        const chips = picked(f);
        return (
          <button key={f.key} type="button" className="sheet-row" data-sheet-row={f.key} aria-haspopup="dialog" onClick={() => setOpen(f.key)}
            aria-label={`${f.label}: ${chips.length ? chips.map(c => c.text).join(", ") : "none picked"}`}>
            <span className="sheet-row-label">{f.label}</span>
            <span className="sheet-row-chips">{chips.length ? chips.map(c => <Badge key={c.key} color={c.color}>{c.text}</Badge>) : <span className="sheet-row-add">Add</span>}</span>
            <Icon name="chevR" size={16} style={{ flexShrink: 0, color: C.textD }} />
          </button>
        );
      })}
      {field && <Sheet f={field} t={t} net={net} name={name} save={save} onClose={() => setOpen(null)} />}
    </div>
  );
}

// One field's sheet: tick boxes (several), a single pick (closes once picked), or its questions
function Sheet({ f, t, net, name, save, onClose }) {
  const one = f.kind === "one";
  return (
    <Modal title={f.label} eyebrow={name} onClose={onClose} width={460}
      footer={one ? null : <CloseButton variant="primary" block>Done</CloseButton>}>
      {f.hint && <p className="nsf-hint" style={{ margin: "-6px 0 12px" }}>{f.hint[0].toUpperCase() + f.hint.slice(1)}</p>}
      {f.kind === "questions" ? (
        <div className="check-list" role="group" aria-label={f.label} data-sheet={f.key}>
          {f.questions(net).map(q => (
            <div key={q.key} className="check-row" data-check={q.key}>
              <span className="check-q">{q.label}</span>
              <Toggle label={q.label} value={t[q.key]} options={q.options} onChange={v => save(f, { [q.key]: v })} />
            </div>
          ))}
        </div>
      ) : (
        <div className="sheet-options" role="group" aria-label={f.label} data-sheet={f.key}>
          {f.options.map(([v, col, label]) => {
            const cur = f.get(t), on = one ? cur === v : cur.includes(v);
            const pick = () => {
              if (one) { save(f, f.set(on ? null : v)); onClose(); }
              else save(f, f.set(toggleIn(f, cur, v)));
            };
            return (
              <button key={v} type="button" className="sheet-option" aria-pressed={on} style={{ "--c": colorOf(col) }} onClick={pick}>
                <span className="sheet-tick" aria-hidden="true">{on && <Icon name="check" size={14} strokeWidth={2.4} />}</span>
                <span>{label || v}</span>
              </button>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
