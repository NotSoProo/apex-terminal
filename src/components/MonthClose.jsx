import { useEffect, useMemo, useState } from "react";
import { fmtDay } from "../lib/dates.js";
import { parseKiteCsv } from "../lib/kite.js";
import { checkMonth, kiteMonths, monthBounds, monthNeeds } from "../lib/monthClose.js";
import { spanOfFills } from "../lib/coverage.js";
import { labelOf } from "../lib/instruments.js";
import { Btn, Card, Icon } from "../ui/kit.jsx";
import { C } from "../ui/theme.js";

// Closing a month with Kite (monthClose.js): the month's tradebook in, the checking all here. One card on Import: what
// to download, a drop for the files, and the result — "matches Kite", or one line per thing that doesn't.
const LONG = (ym) => new Date(`${ym}-15T00:00:00Z`).toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const SHORT = (ym) => new Date(`${ym}-15T00:00:00Z`).toLocaleString("en-IN", { month: "short", timeZone: "UTC" });
const qty = (q) => (+q || 0).toLocaleString("en-IN");

export function MonthClose({ due, trades = null, fills, ignored, settings, onImportBook, onKiteIgnored, onMonthChecked, notify }) {
  const months = useMemo(() => kiteMonths({ fills, settings }).slice(0, 12), [fills, settings]);
  const [month, setMonth] = useState(() => due?.month || months.find(m => !m.ok)?.month || months[0]?.month || null);
  const [book, setBook] = useState(null); // this month's tradebook fills, as uploaded this session
  const [err, setErr] = useState(null);
  const needs = month ? monthNeeds({ month, fills, ignored, trades }) : null;
  const res = useMemo(() => (book && month ? checkMonth({ month, book, fills, ignored, settings, trades }) : null), [book, month, fills, ignored, settings, trades]);
  const verified = !!(month && settings?.kiteMonths?.[month]?.ok);
  // A clean result is saved as the month's status (once)
  useEffect(() => { if (res?.ok && !verified) onMonthChecked?.(month, res); }, [res, verified, month, onMonthChecked]);
  if (!months.length || !month) return null;

  const read = async (list) => {
    const files = [...(list || [])];
    if (!files.length) return;
    setErr(null);
    try {
      const texts = await Promise.all(files.map(f => f.text()));
      const all = new Map();
      for (let i = 0; i < files.length; i++) {
        const r = parseKiteCsv(texts[i]);
        if (r.missing.length) { setErr(`"${files[i].name}" doesn't look like a Kite tradebook (no ${r.missing.join(", ")} column).`); return; }
        r.fills.forEach(f => { if (!all.has(f.key)) all.set(f.key, f); });
      }
      const got = [...all.values()];
      if (!got.length) { setErr("No trades could be read from these files."); return; }
      // The month's tradebook covers the whole month for each segment it brings (and any days around it the file spans)
      const [from, to] = monthBounds(month);
      const spans = {};
      for (const [seg, [a, b]] of Object.entries(spanOfFills(got))) spans[seg] = b < from || a > to ? [a, b] : [a < from ? a : from, b > to ? b : to];
      const n = onImportBook(got, spans);
      setBook(got);
      notify?.(n ? `${n} new fill${n !== 1 ? "s" : ""} from the tradebook` : "Tradebook read: every fill already here");
    } catch (e) { setErr("Couldn't read these files: " + e.message); }
  };

  const segs = needs?.segments || [];
  return (
    <Card id="month-close" title={`Close ${LONG(month)}`} sub="Prove the month matches Kite: upload its tradebook and every fill, deletion and month-end position is checked here."
      aside={verified ? <span data-month-status="ok" style={{ color: C.green, fontSize: 13, fontWeight: 600 }}>✓ Verified</span> : null}>
      <div className="stack" style={{ gap: 12 }} data-month-close={month}>
        {months.length > 1 && (
          <div className="row" role="group" aria-label="Month" style={{ gap: 6, flexWrap: "wrap" }}>
            {months.slice(0, 6).map(m => (
              <button key={m.month} type="button" className="mc-chip" aria-pressed={m.month === month} data-month={m.month} onClick={() => { setMonth(m.month); setBook(null); setErr(null); }}>
                {SHORT(m.month)}{m.ok ? " ✓" : ""}
              </button>
            ))}
          </div>
        )}
        {segs.length > 0 && (
          <p className="nsf-hint" style={{ margin: 0 }} data-month-what>
            Console → Reports → Tradebook · <b>{segs.join(" and ")}</b> · {fmtDay(needs.from)} – {fmtDay(needs.to)}{segs.length > 1 ? ", one file each" : ""}, then drop {segs.length > 1 ? "them" : "it"} here.
          </p>
        )}
        <label className="month-drop" style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", border: `1px dashed ${C.border}`, borderRadius: 12, cursor: "pointer" }}>
          <input type="file" multiple accept=".csv,.txt,text/csv" className="sr-only" data-month-files onChange={(e) => { read(e.target.files); e.target.value = ""; }} />
          <Icon name="upload" size={18} /> <span style={{ fontWeight: 600 }}>Choose {LONG(month).split(" ")[0]}'s tradebook{segs.length > 1 ? "s" : ""}</span>
        </label>
        {err && <p role="alert" style={{ margin: 0, color: C.red }}>{err}</p>}
        {res && (
          <div className="stack" style={{ gap: 8 }} data-month-result={res.ok ? "ok" : "issues"} role="status">
            {res.ok
              ? <p style={{ margin: 0, color: C.green, fontWeight: 600 }}>✓ {LONG(month).split(" ")[0]} matches Kite{res.typed ? ` · ${res.typed} typed exit${res.typed !== 1 ? "s" : ""} replaced by the real ones` : ""}</p>
              : <p style={{ margin: 0, fontWeight: 600 }}>{res.issues} thing{res.issues !== 1 ? "s" : ""} to fix</p>}
            {res.missingSegs.map(s => <p key={s} style={{ margin: 0 }} data-month-issue="segment">Still needed: the <b>{s}</b> tradebook for {SHORT(month)}.</p>)}
            {res.deleted.length > 0 && (
              <div className="row" style={{ gap: 8, flexWrap: "wrap" }} data-month-issue="deleted">
                <span>{res.deleted.length} real fill{res.deleted.length !== 1 ? "s" : ""} you deleted {res.deleted.length !== 1 ? "are" : "is"} in Kite's tradebook.</span>
                <Btn size="sm" variant="accent" onClick={() => { onKiteIgnored([], res.deleted.map(f => f.key)); notify?.("Restored"); }}>Restore</Btn>
              </div>
            )}
            {res.extra.length > 0 && (
              <div className="stack" style={{ gap: 4 }} data-month-issue="extra">
                <span>{res.extra.length} fill{res.extra.length !== 1 ? "s" : ""} here {res.extra.length !== 1 ? "aren't" : "isn't"} in Kite's tradebook:</span>
                {res.extra.slice(0, 6).map(f => <span key={f.key} className="nsf-hint tnum">{labelOf({ stockName: f.sym, market: f.sym })} · {fmtDay(f.date)} · {f.side} {qty(f.qty)} @ {f.price}</span>)}
                <div><Btn size="sm" variant="ghost" onClick={() => { const keys = res.extra.map(f => f.key); onKiteIgnored(keys, []); notify?.(`${keys.length} removed`, { label: "Undo", fn: () => onKiteIgnored([], keys) }); }}>Remove {res.extra.length !== 1 ? "them" : "it"}</Btn></div>
              </div>
            )}
            {res.positions.map(p => (
              <p key={p.sym} style={{ margin: 0 }} data-month-issue="position">
                <b>{labelOf({ stockName: p.sym, market: p.sym })}</b>: {qty(Math.abs(p.here))} {p.here < 0 ? "short" : p.here > 0 ? "long" : ""} here at the month's end, Kite {qty(Math.abs(p.kite))} {p.kite < 0 ? "short" : p.kite > 0 ? "long" : ""} at the open on {fmtDay(res.next)}.
              </p>
            ))}
            {res.unchecked && <p className="nsf-hint" style={{ margin: 0 }}>No Kite record of {fmtDay(res.unchecked)}'s open, so the month-end positions weren't checked.</p>}
          </div>
        )}
      </div>
    </Card>
  );
}
