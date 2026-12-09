import { useMemo, useState } from "react";
import { InvestmentsCard, InvestmentsPanel } from "../components/Investments.jsx";
import { investYearOf, parseHoldingsStatement } from "../lib/investFy.js";
import { parseKiteCsv, splitCsvLine } from "../lib/kite.js";
import { readReportFile } from "../lib/mt5.js";
import { spanOfFills } from "../lib/coverage.js";
import { fyRange } from "../lib/periods.js";
import { addDays, fmtDay } from "../lib/dates.js";
import { amt } from "../lib/money.js";
import { Icon } from "../ui/kit.jsx";
import { C, tone } from "../ui/theme.js";

/**
 * Invest (#84 4e, first version): what your holdings made this financial year, after charges and MTF interest (lib/
 * investFy.js), and how it adds up: sold this year, the change on what you still hold, charges, interest. Then what you
 * hold (the summary card and the holdings and MTF panels), the round trips closed this year, and Bring in: Console's
 * equity tradebook (the buys and sales Kite's sync didn't see) and its holdings statement as on 31 March (what you held
 * when the year began). Never trading capital or trading P&L. The ₹ · R · Hide switch as everywhere.
 */
export function InvestPage({ settings, setSettings, kiteLive, mtfBuys, fills, trades, ignored, importTradebook, disp, hidden, onShow }) {
  const { inv, fy } = useMemo(() => investYearOf({ settings, kiteLive, mtfBuys, fills, trades, ignored }), [settings, kiteLive, mtfBuys, fills, trades, ignored]);
  const onMtf = (sym, patch) => setSettings(s => ({ ...s, mtf: { ...(s.mtf || {}), [sym]: { ...(s.mtf?.[sym] || {}), ...patch } } }));
  const m = (n, o) => amt(n, { ...disp, cur: "₹" }, { cur: "₹", ...o });
  const fyStart = fyRange().from, eve = addDays(fyStart, -1);
  const [msg, setMsg] = useState(null);

  // ── Bring in ──
  const readTradebook = async (list) => {
    const files = [...(list || [])];
    if (!files.length) return;
    try {
      const byKey = new Map(), spans = [];
      for (const f of files) {
        const r = parseKiteCsv(await f.text());
        if (r.missing.length) { setMsg({ tone: "err", text: `"${f.name}" isn't a Kite tradebook: no ${r.missing.join(", ")} column. Download it from Console → Reports → Tradebook, segment Equity.` }); return; }
        r.fills.forEach(x => byKey.has(x.key) || byKey.set(x.key, x));
        for (const [seg, [a, z]] of Object.entries(spanOfFills(r.fills))) spans.push([seg, a, z]);
      }
      const all = [...byKey.values()];
      if (!all.length) { setMsg({ tone: "err", text: "No trades could be read from it." }); return; }
      const added = importTradebook(all, spans);
      setMsg({ tone: "ok", text: added ? `${added} new fill${added !== 1 ? "s" : ""} brought in. This year's figures count them now.` : `All ${all.length} fills were already here.` });
    } catch (e) { setMsg({ tone: "err", text: "Couldn't read this file: " + e.message }); }
  };
  const readStatement = async (file) => {
    if (!file) return;
    try {
      const rows = /\.csv$/i.test(file.name) ? (await file.text()).replace(/^\uFEFF/, "").split(/\r?\n/).map(l => splitCsvLine(l).map(v => v.replace(/^"|"$/g, ""))) : await readReportFile(file);
      const p = parseHoldingsStatement(rows);
      if (p.error) { setMsg({ tone: "err", text: `This isn't a holdings statement: ${p.error}.` }); return; }
      if (p.asOf !== eve) { setMsg({ tone: "err", text: `This statement is as on ${fmtDay(p.asOf)}. The year starts from what you held on ${fmtDay(eve)}: pick that day in Console → Portfolio → Holdings, then download.` }); return; }
      setSettings(s => ({ ...s, investOpening: { asOf: p.asOf, lots: p.lots } }));
      const n = Object.keys(p.lots).length;
      setMsg({ tone: "ok", text: n ? `What you held on ${fmtDay(eve)}: ${n} stock${n !== 1 ? "s" : ""}, counted from that day's close.` : `Nothing held on ${fmtDay(eve)}: the year starts from zero.` });
    } catch (e) { setMsg({ tone: "err", text: "Couldn't read this file: " + e.message }); }
  };

  // What doesn't add up, each said with what it does to the figure and what fixes it
  const stmtAsk = `Console's holdings statement as on ${fmtDay(eve)}`;
  const gaps = [
    !fy.synced && { key: "sync", title: "Kite's holdings aren't in yet", sub: "Sync Kite: what you still hold, and its change, count from there." },
    fy.odd.length > 0 && { key: "odd", title: `Not what Kite holds: ${fy.odd.map(o => `${o.sym} (Kite ${o.kite}, here ${o.known})`).join(", ")}`,
      sub: `Shares from before this year${fy.start === "statement" ? "" : " (add " + stmtAsk + ")"}, a split or bonus, or shares moved out. ${fy.odd.some(o => o.kite > 0) ? "Its change counts from Kite's average price; one Kite no longer holds isn't counted." : "Not counted."}` },
    fy.preYear && { key: "pre", title: "Trades from before this year count from what you paid", sub: `So part of this year's figure is last year's change. Add ${stmtAsk}: the year then starts from that day's close.` },
    fy.unmatched.length > 0 && { key: "sold", title: `Sold more than is known here: ${fy.unmatched.join(", ")}`, sub: `The part sold beyond what's known isn't counted. Bring in the equity tradebook for the days before${fy.start === "statement" ? "" : `, or ${stmtAsk}`}; a split or bonus does this too.` },
  ].filter(Boolean);
  const startNote = fy.start === "statement" ? `From what you held on ${fmtDay(eve)} (Console's statement), at that day's close`
    : fy.start === "empty" ? `Nothing held on ${fmtDay(eve)}: this year's trades account for everything you hold`
      : null;
  const row = (label, sub, v, attr) => (
    <div className="bk-row" {...attr}>
      <span className="f1"><span className="rt">{label}</span>{sub && <span className="rs">{sub}</span>}</span>
      <span className="x tnum b" style={{ color: tone(v) }}>{m(v, { signed: true })}</span>
    </div>
  );

  return (
    <div className="bk inv" data-invest-page>
      {/* ── This financial year ── */}
      {fy.any && <>
        <section className="bk-card bk-status inv-fy" aria-label="This financial year" data-invest-fy>
          <div className="bk-fig" style={{ gridColumn: "1 / -1" }}>
            <span className="lb">After charges{fy.interest > 0 ? " and interest" : ""} · this FY, from {fmtDay(fyStart)}</span>
            <b className="tnum" style={{ color: tone(fy.net), fontSize: 30 }} data-invest-fy-net>{m(fy.net, { signed: true })}</b>
            <span className="lb mu">{startNote || "The year's start isn't known yet: see Bring in below"}</span>
          </div>
        </section>
        <div className="bk-card bk-money" data-invest-sum>
          {row("Sold this year", `${fy.closed.length} round trip${fy.closed.length !== 1 ? "s" : ""}: the sale less what the shares cost`, fy.realised, { "data-invest-realised": "" })}
          {row("On what you hold", fy.start === "statement" ? "its change since 31 March's close, or since you bought it" : "its change since you bought it", fy.unrealised, { "data-invest-unrealised": "" })}
          {row("Charges", "STT, stamp duty, exchange, DP, MTF brokerage and pledges: Zerodha's rate card", -fy.charges, { "data-invest-charges": "" })}
          {fy.interest > 0 && row("MTF interest", "this year, from 1 April: the funds statements', then the estimate", -fy.interest, { "data-invest-interest": "" })}
        </div>
        {gaps.map(g => (
          <div key={g.key} className="bk-card bk-alert t-amber" data-invest-gap={g.key}>
            <span className="bk-ic gold" aria-hidden="true"><Icon name="info" size={17} /></span>
            <span className="f1"><span className="rt">{g.title}</span><span className="rs">{g.sub}</span></span>
          </div>
        ))}
        <p className="nsf-hint" style={{ margin: "0 4px" }}>Not your taxable gain: tax counts from the price you paid, and in its own way. Charges are estimated from the rate card; the month's funds statement has the exact ones.</p>
      </>}

      {/* ── What you hold ── */}
      {/* the card adds what the panel doesn't: the MTF loan, pledged margin, the cash rule */}
      {inv.any && (inv.mtf.borrowed > 0 || inv.pledgedMargin > 0 || inv.debit > 0) && <InvestmentsCard inv={inv} disp={disp} onOpen={null} />}
      {hidden
        ? <p className="nsf-hint" data-invest-hidden>Amounts are hidden. <button type="button" className="link-btn" onClick={onShow}>Show them</button> to see your holdings.</p>
        : <InvestmentsPanel inv={inv} settings={settings} onMtf={onMtf} />}

      {/* ── Closed this year ── */}
      {fy.closed.length > 0 && <>
        <div className="bk-sh"><h2>Closed this year</h2><small className="tnum">{fy.closed.length}</small></div>
        <div className="bk-card bk-money" data-invest-closed>
          {fy.closed.map(c => (
            <div key={`${c.sym}|${c.date}`} className="bk-row" data-closed={c.sym}>
              <span className="f1"><span className="rt">{c.sym}</span><span className="rs tnum">{c.qty} sold {fmtDay(c.date)}{c.from ? ` · bought ${c.from === "1 Apr" ? "before 1 Apr" : fmtDay(c.from)}` : ""}</span></span>
              <span className="x tnum b" style={{ color: tone(c.pnl) }}>{m(c.pnl, { signed: true })}</span>
            </div>
          ))}
        </div>
        <p className="nsf-hint" style={{ margin: "0 4px" }}>Before charges, the oldest shares sold first (as Zerodha counts them).</p>
      </>}

      {/* ── Bring in ── */}
      <div className="bk-sh"><h2>Bring in</h2></div>
      <div className="bk-card bk-money" data-invest-bring>
        <label className="bk-row bk-file">
          <span className="f1"><span className="rt">Equity tradebook</span><span className="rs">Console → Reports → Tradebook, segment Equity, from {fmtDay(fyStart)}: the buys and sales Kite's daily sync didn't see</span></span>
          <span className="x gold"><Icon name="upload" size={17} /></span>
          <input type="file" accept=".csv,text/csv" multiple className="sr-only" onChange={(e) => { readTradebook(e.target.files); e.target.value = ""; }} data-invest-tradebook aria-label="Upload the equity tradebook (CSV)" />
        </label>
        <label className="bk-row bk-file">
          <span className="f1"><span className="rt">Holdings statement as on {fmtDay(eve)}</span><span className="rs">{settings?.investOpening?.asOf === eve ? `In: ${Object.keys(settings.investOpening.lots || {}).length} stocks held then` : "Console → Portfolio → Holdings, that day picked, then Download. Only needed if you held anything then"}</span></span>
          <span className="x gold"><Icon name="upload" size={17} /></span>
          <input type="file" accept=".xlsx,.csv" className="sr-only" onChange={(e) => { readStatement(e.target.files?.[0]); e.target.value = ""; }} data-invest-statement aria-label={`Upload the holdings statement as on ${fmtDay(eve)}`} />
        </label>
      </div>
      {msg && <p className="nsf-hint" role="status" style={{ margin: "0 4px", color: msg.tone === "err" ? C.red : C.green }} data-invest-msg={msg.tone}>{msg.text}</p>}
    </div>
  );
}
