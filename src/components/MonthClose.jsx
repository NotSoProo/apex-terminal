import { useEffect, useMemo, useState } from "react";
import { addDays, fmtDay, isTradingDay, shiftMonth, today } from "../lib/dates.js";
import { ledgerOf } from "../lib/capital.js";
import { fmt } from "../lib/money.js";
import { openingOffer, parseStatement, suggestCapital } from "../lib/kiteBook.js";
import { CapitalPanel, NotSorted } from "./KiteBook.jsx";
import { parseKiteCsv } from "../lib/kite.js";
import { checkMonth, kiteMonths, monthBounds, monthNeeds, monthStatus } from "../lib/monthClose.js";
import { segOf, spanOfFills } from "../lib/coverage.js";
import { labelOf } from "../lib/instruments.js";
import { Btn, Card, Icon } from "../ui/kit.jsx";
import { C } from "../ui/theme.js";

// Closing a month with Kite (monthClose.js): the month's tradebook in, the checking all here. One card on Import: what
// to download, a drop for the files, and the result — "matches Kite", or one line per thing that doesn't.
const LONG = (ym) => new Date(`${ym}-15T00:00:00Z`).toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const SHORT = (ym) => new Date(`${ym}-15T00:00:00Z`).toLocaleString("en-IN", { month: "short", timeZone: "UTC" });
const qty = (q) => (+q || 0).toLocaleString("en-IN");

// The FY's start: the first funds statement reaches back to it, so the year's figures are whole from the start (#77)
const lastTradingDayOf = (d) => { let x = d; for (let i = 0; i < 15 && !isTradingDay(x); i++) x = addDays(x, -1); return x; };
const FY_START = (d = today()) => `${+d.slice(5, 7) >= 4 ? d.slice(0, 4) : +d.slice(0, 4) - 1}-04-01`;

export function MonthClose({ due, trades = null, fills, ignored, settings, onImportBook, onKiteIgnored, onMonthChecked, notify, kiteBook = null }) {
  const months = useMemo(() => kiteMonths({ fills, ignored, settings }).slice(0, 12), [fills, ignored, settings]);
  const [month, setMonth] = useState(() => due?.month || months.find(m => !m.ok)?.month || months[0]?.month || null);
  const [book, setBook] = useState(null); // this month's tradebook fills, every file dropped this session
  const [ranges, setRanges] = useState([]); // the days those files cover ([segment, from, to]), and months you confirmed
  const [err, setErr] = useState(null);
  const [partial, setPartial] = useState([]); // segments whose file doesn't reach the month's first and last day: asked
  const needs = month ? monthNeeds({ month, fills, ignored, trades }) : null;
  const res = useMemo(() => (book && month ? checkMonth({ month, book, fills, ignored, settings, trades, bookRanges: ranges }) : null), [book, ranges, month, fills, ignored, settings, trades]);
  const status = month ? monthStatus(settings, month, fills, ignored) : null;
  const verified = !!status;
  // The result is the month's status: saved when clean ("fills" when Kite has no record of the next open to check
  // positions against, upgraded to ok when a later check can), and taken back when a check finds something
  useEffect(() => {
    if (!res) return;
    // Taken back only for something found (deleted, extra, a position): a file still missing is an unfinished check
    const found = res.deleted.length || res.extra.length || res.positions.length;
    if (res.fillsOk ? (!verified || (res.ok && status !== "ok")) : verified && found) onMonthChecked?.(month, res);
  }, [res, verified, status, month, onMonthChecked]);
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
      // Each file covers its own first to last trade day, per segment, and no more (a range across files, or widened to
      // the month, would claim days no file reached). A file that doesn't reach the month's ends is asked about.
      const [from, to] = monthBounds(month), fresh = [];
      for (let i = 0; i < files.length; i++) for (const [seg, [a, z]] of Object.entries(spanOfFills(parseKiteCsv(texts[i]).fills))) fresh.push([seg, a, z]);
      const n = onImportBook(got, fresh);
      const all2 = [...ranges, ...fresh];
      const skip = new Set(ignored), asks = [];
      for (const seg of [...new Set(fresh.map(r => r[0]))]) {
        const mine = all2.filter(r => r[0] === seg);
        if (mine.some(([, a, z]) => a <= from && z >= to)) continue;
        // A file with no trades in this month at all: the wrong month, not a partial one
        const wrong = !mine.some(([, a, z]) => z >= from && a <= to);
        const reached = (d) => mine.some(([, a, z]) => d >= a && d <= z);
        // The journal's own trades outside the file's days: the file can't be the whole month
        const outside = [...new Set(fills.filter(f => f.source === "kite" && !f.via?.match?.(/settlement|logged/) && !/^(settle|logged):/.test(f.key || "") && !skip.has(f.key)
          && f.date >= from && f.date <= to && segOf(f) === seg && !reached(f.date)).map(f => f.date))].sort();
        asks.push({ seg, ranges: mine.map(([, a, z]) => [a, z]), outside, wrong });
      }
      setPartial(ps => [...ps.filter(p => !asks.some(x => x.seg === p.seg)), ...asks]);
      setRanges(all2);
      // Every file dropped for this month counts together (one per segment is the usual way)
      setBook(prev => { const m = new Map((prev || []).map(f => [f.key, f])); got.forEach(f => m.set(f.key, f)); return [...m.values()]; });
      notify?.(n ? `${n} new fill${n !== 1 ? "s" : ""} from the tradebook` : "Tradebook read: every fill already here");
    } catch (e) { setErr("Couldn't read these files: " + e.message); }
  };

  const segs = needs?.segments || [];
  return (
    <Card id="month-close" title={`Close ${LONG(month)}`} sub="Prove the month matches Kite: upload its tradebook and every fill, deletion and month-end position is checked here."
      aside={verified ? <span data-month-status={status} style={{ color: C.green, fontSize: 13, fontWeight: 600 }}>{status === "ok" ? "✓ Verified" : "✓ Fills verified"}</span> : null}>
      <div className="stack" style={{ gap: 12 }} data-month-close={month}>
        {months.length > 1 && (
          <div className="row" role="group" aria-label="Month" style={{ gap: 6, flexWrap: "wrap" }}>
            {months.slice(0, 6).map(m => (
              <button key={m.month} type="button" className="mc-chip" aria-pressed={m.month === month} data-month={m.month} onClick={() => { setMonth(m.month); setBook(null); setRanges([]); setErr(null); setPartial([]); }}>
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
        {partial.map(p => {
          const [from, to] = monthBounds(month), span = p.ranges.map(([a, z]) => `${fmtDay(a)} – ${fmtDay(z)}`).join(", ");
          return (
            <div key={p.seg} className="stack" style={{ gap: 6 }} data-month-partial={p.seg}>
              {p.wrong
                ? <span>The <b>{p.seg}</b> file has no {LONG(month).split(" ")[0]} trades ({span}). Download {fmtDay(from)} – {fmtDay(to)} and drop it here.</span>
                : p.outside.length
                ? <span>The <b>{p.seg}</b> file reaches {span}, but you traded {p.seg} on {p.outside.slice(0, 3).map(d => fmtDay(d)).join(", ")}{p.outside.length > 3 ? "…" : ""} too. Download {fmtDay(from)} – {fmtDay(to)} and drop it here.</span>
                : <>
                  <span>The <b>{p.seg}</b> file's trades run {span}. Did you download all of {LONG(month).split(" ")[0]} ({fmtDay(from)} – {fmtDay(to)})?</span>
                  <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                    <Btn size="sm" variant="accent" onClick={() => { onImportBook([], [[p.seg, from, to]]); setRanges(rs => [...rs, [p.seg, from, to]]); setPartial(ps => ps.filter(x => x.seg !== p.seg)); }}>Yes, all of {LONG(month).split(" ")[0]}</Btn>
                    <Btn size="sm" variant="ghost" onClick={() => setPartial(ps => ps.filter(x => x.seg !== p.seg))}>No, I'll download it</Btn>
                  </div>
                </>}
            </div>
          );
        })}
        {res && (
          <div className="stack" style={{ gap: 8 }} data-month-result={res.ok ? "ok" : "issues"} role="status">
            {res.fillsOk
              ? <p style={{ margin: 0, color: C.green, fontWeight: 600 }}>✓ {LONG(month).split(" ")[0]}{res.ok ? " matches Kite" : "'s fills match Kite"}{res.typed ? ` · ${res.typed} typed exit${res.typed !== 1 ? "s" : ""} replaced by the real ones` : ""}</p>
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
            {res.unchecked && <p className="nsf-hint" style={{ margin: 0 }}>No Kite record of {fmtDay(res.unchecked)}'s open (no sync that day), so what you held at the month's end couldn't be checked.</p>}
          </div>
        )}
        {kiteBook && <Statement month={month} settings={settings} trades={trades} fills={fills} book={kiteBook} notify={notify} />}
      </div>
    </Card>
  );
}

// ── The funds statement (#77): the second drop of the month close. Console's ledger, equity and commodity, each line
// kept once. Then what NSF² couldn't sort, and the month's trading capital. ──
function Statement({ month, settings, trades, fills = [], book, notify }) {
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);
  const [short, setShort] = useState(null); // the file's lines stop before the month's last trading day: asked
  const [, to] = monthBounds(month);
  const through = settings?.kiteStatementThrough || null;
  const from = through ? (through < to ? through : monthBounds(month)[0]) : FY_START(to);
  // This month's own lines are in, and the statement reaches its last trading day (a weekend after it has no lines)
  const done = !!settings?.kiteCash?.[month] && !!through && (through >= to || through >= lastTradingDayOf(to));
  const ledger = ledgerOf(settings);
  // The capital step belongs to the latest month: setting the next month's from its close
  const latest = month === shiftMonth(today().slice(0, 7), -1);
  const next = `${shiftMonth(month, 1)}-01`;
  const set = ledger.find(e => e.type === "capital-set" && e.date === next);
  const read = async (list) => {
    const files = [...(list || [])];
    if (!files.length) return;
    setErr(null); setMsg(null);
    try {
      const parsed = [];
      for (const f of files) {
        const r = parseStatement(await f.text());
        if (r.missing.length) { setErr(`"${f.name}" doesn't look like Kite's funds statement (no ${r.missing.join(", ")} column).`); return; }
        parsed.push(r);
      }
      const plan = book.onImportStatement(parsed);
      const fresh = plan.add.length + plan.match.length;
      const toSort = plan.add.filter(([, e]) => e.type === "unsorted").length;
      const text = !fresh ? `Statement read: all ${plan.lines} line${plan.lines !== 1 ? "s" : ""} already here.`
        : `${fresh} new line${fresh !== 1 ? "s" : ""}${plan.match.length ? ` · ${plan.match.length} matched to your own entries` : ""}${toSort ? ` · ${toSort} to sort below` : ""}${plan.settlements ? ` · ${plan.settlements} settlement${plan.settlements !== 1 ? "s" : ""} left out (the trades already count them)` : ""}.`;
      setMsg(text); notify?.(fresh ? `${fresh} statement line${fresh !== 1 ? "s" : ""} in` : "Statement read: nothing new");
      // A quiet end of month has no lines: asked, never assumed, before its closing balance counts
      const reach = [settings?.kiteStatementThrough, plan.last].filter(Boolean).sort().pop();
      setShort(plan.last && plan.last >= monthBounds(month)[0] && reach < lastTradingDayOf(to) ? plan.last : null);
    } catch (e) { setErr("Couldn't read these files: " + e.message); }
  };
  const offer = openingOffer(settings, ledger, trades || []);
  const sug = latest && !set ? suggestCapital({ settings, ledger, trades: trades || [], fills, kiteLive: book.kiteLive, model: book.capital, month, setDate: next }) : null;
  return (
    <div className="stack" style={{ gap: 10, marginTop: 4, paddingTop: 12, borderTop: "1px solid var(--border)" }} data-statement={done ? "done" : "due"}>
      <div className="between" style={{ gap: 10 }}>
        <h3 className="sub-head" style={{ margin: 0 }}>Funds statement</h3>
        {done && <span style={{ color: C.green, fontSize: 13, fontWeight: 600 }} data-statement-through={through}>✓ Through {fmtDay(through)}</span>}
      </div>
      {!done && <p className="nsf-hint" style={{ margin: 0 }} data-statement-what>Console → Funds → Statement · <b>equity and commodity</b> · {fmtDay(from, { day: "numeric", month: "short", year: "numeric" })} – {fmtDay(to, { day: "numeric", month: "short", year: "numeric" })}, then drop the CSV{"s"} here. Deposits, withdrawals and every account charge come in; settlements don't (the trades already count them).</p>}
      <label className="month-drop" style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", border: `1px dashed ${C.border}`, borderRadius: 12, cursor: "pointer" }}>
        <input type="file" multiple accept=".csv,.txt,text/csv" className="sr-only" data-statement-files onChange={(e) => { read(e.target.files); e.target.value = ""; }} />
        <Icon name="upload" size={18} /> <span style={{ fontWeight: 600 }}>Choose the funds statement{done ? " (again, or a later one)" : ""}</span>
      </label>
      {err && <p role="alert" style={{ margin: 0, color: C.red }}>{err}</p>}
      {msg && <p role="status" style={{ margin: 0 }} data-statement-result>{msg}</p>}
      {short && !done && (
        <div className="stack" style={{ gap: 6 }} data-statement-short={short}>
          <span>Its lines run to {fmtDay(short)}. Did you download all of {LONG(month).split(" ")[0]} (to {fmtDay(to)})?</span>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <Btn size="sm" variant="accent" onClick={() => { book.onStatementThrough(to); setShort(null); }}>Yes, all of {LONG(month).split(" ")[0]}</Btn>
            <Btn size="sm" variant="ghost" onClick={() => setShort(null)}>No, I'll download it</Btn>
          </div>
        </div>
      )}
      {offer && (
        <div className="inset stack" style={{ gap: 8 }} data-opening-offer={offer.date}>
          <span>Kite held <b className="tnum">{book.hidden ? "•••" : fmt(offer.amount)}</b> when this statement starts (its first line: {fmtDay(offer.first)}). Start Kite's trading capital from it on {fmtDay(offer.date, { day: "numeric", month: "short", year: "numeric" })}?</span>
          <span className="nsf-hint" style={{ margin: 0 }}>From then on: that, plus deposits less withdrawals (trading unless you mark one Investing), less what stocks and MTF take from trading money, plus P&amp;L, less charges. Trades before {fmtDay(offer.date)} keep theirs.</span>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <Btn size="sm" variant="accent" onClick={() => book.onSetCapital(offer.date, offer.amount, null)} data-opening-yes>Yes, from {fmtDay(offer.date)}</Btn>
            <Btn size="sm" variant="ghost" onClick={book.onDeclineOpening} data-opening-no>No</Btn>
          </div>
        </div>
      )}
      <NotSorted ledger={ledger} onSort={book.onSort} hidden={book.hidden} />
      {latest && (set
        ? <p style={{ margin: 0, color: C.green, fontWeight: 600 }} data-capital-set={next}>✓ Trading capital for {LONG(shiftMonth(month, 1)).split(" ")[0]} set</p>
        : <CapitalPanel sug={sug} title={`Trading capital for ${LONG(shiftMonth(month, 1)).split(" ")[0]}`} onSet={(v) => book.onSetCapital(next, v, sug)} hidden={book.hidden} />)}
    </div>
  );
}
