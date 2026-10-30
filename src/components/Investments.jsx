import { fmtClock, fmtDay } from "../lib/dates.js";
import { amt, fmt, px } from "../lib/money.js";
import { Alert, Badge, Btn, Card, Input } from "../ui/kit.jsx";
import { C, tone } from "../ui/theme.js";

// Long-term holdings from Kite and what pledging them gives you (lib/investments.js). Never trading P&L.
const signed = (n, f) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${f(Math.abs(n))}`;

// The 50:50 rule (lib/investments.js cashRule): half the F&O margin in cash, pledged stocks may fund the rest. Shows
// its working (Kite's own numbers) so it can be checked against Kite's Funds page. No margin in use or nothing
// pledged: nothing to say.
function CashRule({ inv, m }) {
  if (!inv.hasMargins || !(inv.fo > 0) || !(inv.stockMargin > 0)) return null;
  const n = (v) => <span className="tnum">{m(v)}</span>;
  const working = <>F&amp;O margin in use {n(inv.fo)} · cash {n(inv.ownCash)}{inv.liquid > 0 ? <> · liquid funds {n(inv.liquid)}</> : ""}</>;
  if (inv.shortfall > 0) return (
    <Alert color={C.amber} role="status">
      <div data-cash-rule="short">Pledged stocks are funding {m(inv.collateralUsed)} of your {m(inv.fo)} F&amp;O margin; only half ({m(inv.cashNeeded)}) may come from them. <b>Add {m(inv.shortfall)} in cash</b> (or liquid funds). Held overnight, it costs about {m(inv.interestPerDay)} a day in interest (0.035% + GST){inv.extraPerOrder ? <>, and ₹{inv.extraPerOrder} more on each F&amp;O order while it's over ₹5L</> : ""}.</div>
      <div className="nsf-hint" style={{ marginTop: 4 }}>From Kite: {working}</div>
    </Alert>
  );
  return (
    <div className="nsf-hint" data-cash-rule="ok">
      <div>✓ {inv.collateralUsed > 0 ? <>Your cash covers at least half of the F&amp;O margin, so pledged margin costs no interest.</> : <>Your cash covers all of the F&amp;O margin; pledged stocks aren't funding any of it.</>}</div>
      <div className="faint" style={{ marginTop: 2 }}>From Kite: {working}</div>
    </div>
  );
}

// MTF (lib/mtf.js): what's borrowed from Zerodha, the interest it costs a day, and what it has cost so far. Each MTF
// holding can say when you bought it (interest counts from the day after), and its leverage while Kite hasn't said
// the margin you put up.
function MtfPanel({ mtf, settings, onMtf, m }) {
  const n = (v) => <span className="tnum">{m(v)}</span>, paid = mtf.paid;
  return (
    <div className="inset" data-mtf="panel">
      <div className="nsf-stat-label">MTF · borrowed from Zerodha</div>
      <div style={{ fontSize: 18, fontWeight: 650, marginTop: 2 }}>{n(mtf.borrowed)} <span className="faint" style={{ fontSize: 13, fontWeight: 500 }}>at 0.04% a day</span></div>
      <div className="nsf-hint" style={{ marginTop: 4 }} data-mtf="interest">
        Interest {n(mtf.perDay)} a day, about {n(mtf.perDay * 365)} a year at this size{paid.total > 0 ? <>. Paid so far: {n(paid.total)} since {fmtDay(paid.start)} · {n(paid.month)} this month</> : ""}.
      </div>
      <div className="stack" style={{ gap: 10, marginTop: 10 }}>
        {mtf.list.map(x => {
          const known = mtf.paid.bySym?.[x.sym], since = settings?.mtf?.[x.sym]?.since || known?.bought || "";
          return (
            <div key={x.sym} className="mtf-row" data-mtf-row={x.sym}>
              <div style={{ minWidth: 0, flex: "1 1 200px" }}>
                <div className="row-title">{x.sym}{x.lev ? <span className="faint tnum" style={{ fontWeight: 500 }}> · {x.lev.toFixed(1)}×</span> : ""}</div>
                <div className="nsf-hint">{x.borrowed != null ? <>Borrowed {n(x.borrowed)} · {n(x.perDay)} a day</> : <>Kite hasn't said the margin yet: set its leverage, or wait for the next sync.</>}
                  {!since && x.borrowed != null ? <> · <span style={{ color: C.amber }}>set when you bought it</span> to count the interest before today</> : ""}</div>
              </div>
              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                <Input label="Bought on" type="date" value={since} max={new Date().toISOString().slice(0, 10)} onChange={e => onMtf?.(x.sym, { since: e.target.value || undefined })} wrapStyle={{ width: 150 }} />
                {!x.fromKite
                  ? <Input label="Leverage ×" type="number" step="0.1" min="1" value={settings?.mtf?.[x.sym]?.lev || ""} placeholder="4.4" onChange={e => onMtf?.(x.sym, { lev: +e.target.value > 1 ? +e.target.value : undefined })} wrapStyle={{ width: 100 }} />
                  : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Accounts & capital → Investments */
export function InvestmentsPanel({ inv, settings, onMtf }) {
  const m = (n) => fmt(n);
  if (!inv.any) return <p className="nsf-hint" data-investments="empty">Your Kite holdings show here after the next Kite sync: what you hold, what it's worth, and how much is pledged.</p>;
  return (
    <div className="stack" style={{ gap: 12 }} data-investments="panel">
      <div className="inset">
        <div className="nsf-stat-label">Investments · Kite holdings</div>
        <div className="tnum" style={{ fontSize: 22, fontWeight: 700, marginTop: 2 }}>{fmt(inv.value)}</div>
        {inv.mtf.borrowed > 0 && <div className="nsf-hint" style={{ marginTop: 2 }} data-mtf="own">Yours <span className="tnum">{fmt(inv.own)}</span> after <span className="tnum">{fmt(inv.mtf.borrowed)}</span> borrowed on MTF</div>}
        <div className="nsf-hint" style={{ marginTop: 4 }}>
          Invested <span className="tnum">{fmt(inv.invested)}</span> · P&amp;L <span className="tnum" style={{ color: tone(inv.pnl), whiteSpace: "nowrap" }}>{signed(inv.pnl, fmt)}{inv.pnlPct != null ? ` (${signed(inv.pnlPct, x => x.toFixed(1) + "%")})` : ""}</span> · today <span className="tnum" style={{ color: tone(inv.today), whiteSpace: "nowrap" }}>{signed(inv.today, fmt)}</span>
        </div>
      </div>
      <div className="inset">
        <div className="nsf-stat-label">Pledged{inv.pledgedCount ? ` · ${inv.pledgedCount} stock${inv.pledgedCount !== 1 ? "s" : ""}, worth ${fmt(inv.pledgedValue)}` : ""}</div>
        <div style={{ fontSize: 18, fontWeight: 650, marginTop: 2 }}><span className="tnum">{fmt(inv.pledgedMargin)}</span> <span className="faint" style={{ fontSize: 13, fontWeight: 500 }}>margin after the haircut</span></div>
        <div className="nsf-hint" style={{ marginTop: 4 }}>{inv.collateralUsed > 0 ? <><span className="tnum">{fmt(inv.collateralUsed)}</span> of it funding trades · </> : ""}Counts in your risk per trade on Kite and Personal.</div>
      </div>
      <CashRule inv={inv} m={m} />
      {inv.mtf.any && <MtfPanel mtf={inv.mtf} settings={settings} onMtf={onMtf} m={m} />}
      <div>
        {inv.holdings.map(h => (
          <div key={h.sym} className="list-row" data-holding={h.sym}>
            <div style={{ minWidth: 0 }}>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}><span className="row-title">{h.sym}</span>{+h.pledged > 0 && <Badge color={C.blue}>{+h.pledged >= +h.qty ? "Pledged" : `${h.pledged} pledged`}</Badge>}{+h.mtf > 0 && <Badge color={C.amber}>{+h.mtf >= +h.qty ? "MTF" : `${h.mtf} on MTF`}</Badge>}</div>
              <div className="row-meta tnum">{h.qty} × {px(h.avg)} → {px(h.last)}</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="tnum" style={{ fontWeight: 650 }}>{fmt(h.value)}</div>
              <div className="row-meta tnum"><span style={{ color: tone(h.value - h.cost) }}>{signed(h.value - h.cost, fmt)}</span> · today <span style={{ color: tone(h.today) }}>{signed(h.today, fmt)}</span></div>
            </div>
          </div>
        ))}
      </div>
      <p className="nsf-hint" style={{ margin: 0 }}>From Kite{inv.syncedAt ? ` · synced ${fmtClock(inv.syncedAt)}` : ""}. Delivery buys and sales stay out of your trade journal: they're investments, not trades.</p>
    </div>
  );
}

/** Dashboard (Personal, Kite) */
export function InvestmentsCard({ inv, disp, onOpen }) {
  const m = (n, o) => amt(n, { ...disp, cur: "₹" }, { cur: "₹", ...o });
  return (
    <Card title="Investments" sub={`Kite holdings${inv.syncedAt ? ` · synced ${fmtClock(inv.syncedAt)}` : ""} · never in your trading P&L`}
      aside={<div className="tnum" style={{ fontSize: 15, fontWeight: 700 }}>{m(inv.value)}</div>}>
      <div className="stack" style={{ gap: 8 }} data-investments="card">
        <div className="between" style={{ fontSize: 14 }}><span className="faint">Today</span><span className="tnum" style={{ color: tone(inv.today), fontWeight: 650 }}>{m(inv.today, { signed: true })}</span></div>
        <div className="between" style={{ fontSize: 14 }}><span className="faint">P&amp;L on <span className="tnum">{m(inv.invested)}</span> invested</span><span className="tnum" style={{ color: tone(inv.pnl), fontWeight: 650 }}>{m(inv.pnl, { signed: true })}</span></div>
        {inv.pledgedMargin > 0 && <div className="between" style={{ fontSize: 14 }}><span className="faint">Pledged margin{inv.collateralUsed > 0 ? <> · <span className="tnum">{m(inv.collateralUsed)}</span> funding trades</> : ""}</span><span className="tnum" style={{ fontWeight: 650 }}>{m(inv.pledgedMargin)}</span></div>}
        {inv.mtf.borrowed > 0 && <div className="between" style={{ fontSize: 14, gap: 12 }} data-mtf="card"><span className="faint">MTF · <span className="tnum">{m(inv.mtf.borrowed)}</span> borrowed · <span className="tnum">{m(inv.mtf.perDay)}</span> a day</span><span style={{ textAlign: "right", whiteSpace: "nowrap" }}><span className="tnum" style={{ fontWeight: 650 }}>{m(inv.mtf.paid.month)}</span> <span className="faint" style={{ fontSize: 12 }}>this month</span></span></div>}
        <CashRule inv={inv} m={(n) => m(n)} />
        <Btn size="sm" variant="ghost" onClick={onOpen} style={{ alignSelf: "flex-start" }}>Holdings</Btn>
      </div>
    </Card>
  );
}
