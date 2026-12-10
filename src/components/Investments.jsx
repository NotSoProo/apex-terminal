import { fmtClock, fmtDay } from "../lib/dates.js";
import { amt, fmt, px } from "../lib/money.js";
import { useState } from "react";
import { Alert, Badge, Btn, Card, Input, Segmented } from "../ui/kit.jsx";
import { C, tone } from "../ui/theme.js";

// Long-term holdings from Kite and what pledging them gives you (lib/investments.js). Never trading P&L.
const signed = (n, f) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${f(Math.abs(n))}`;

// The 50:50 rule (lib/investments.js cashRule): half the F&O margin in cash, pledged stocks may fund the rest. Shows
// its working (Kite's own numbers) so it can be checked against Kite's Funds page. No margin in use or nothing
// pledged: nothing to say.
export function CashRule({ inv, m }) {
  if (!inv.hasMargins || ((!(inv.fo > 0) || !(inv.stockMargin > 0)) && !(inv.debit > 0))) return null;
  const n = (v) => <span className="tnum">{m(v)}</span>;
  const working = <>F&amp;O margin in use {n(inv.fo)} · cash {inv.ownCash < 0 ? <span className="tnum">−{m(-inv.ownCash)}</span> : n(inv.ownCash)}{inv.liquid > 0 ? <> · liquid funds {n(inv.liquid)}</> : ""}</>;
  // A negative cash balance: owed to Zerodha, at 0.05% a day, on top of any shortfall
  const debit = inv.debit > 0 ? <div data-cash-rule="debit" style={{ marginTop: 4 }}>Your cash is <b>−{m(inv.debit)}</b>: Zerodha charges about {m(inv.debitPerDay)} a day on it (0.05%) until it's paid in{inv.shortfall > 0 ? "; that part of the shortfall isn't charged twice" : ""}.</div> : null;
  if (!(inv.fo > 0) || !(inv.stockMargin > 0)) return <Alert color={C.amber} role="status">{debit}<div className="nsf-hint" style={{ marginTop: 4 }}>From Kite: {working}</div></Alert>;
  if (inv.shortfall > 0) return (
    <Alert color={C.amber} role="status">
      <div data-cash-rule="short">Pledged stocks are funding {m(inv.collateralUsed)} of your {m(inv.fo)} F&amp;O margin; only half ({m(inv.cashNeeded)}) may come from them. <b>Add {m(inv.shortfall)} in cash</b> (or liquid funds). Held overnight, it costs about {m(inv.interestPerDay)} a day in interest (0.035% + GST){inv.extraPerOrder ? <>, and ₹{inv.extraPerOrder} more on each F&amp;O order while it's over ₹5L</> : ""}.</div>
      {debit}
      <div className="nsf-hint" style={{ marginTop: 4 }}>From Kite: {working}</div>
    </Alert>
  );
  return (
    <div className="nsf-hint" data-cash-rule="ok">
      <div>✓ {inv.collateralUsed > 0 ? <>Your cash covers at least half of the F&amp;O margin, so pledged margin costs no interest.</> : <>Your cash covers all of the F&amp;O margin; pledged stocks aren't funding any of it.</>}</div>
      {debit}
      <div className="faint" style={{ marginTop: 2 }}>From Kite: {working}</div>
    </div>
  );
}

// ── MTF (lib/mtf.js, investments.js mtfOf) ──
// Its own tab: what you hold on MTF together (value, your money, borrowed, leverage, P&L on your money, interest, and
// after interest), then each holding with the same plus its breakeven with interest and where the loss would equal your
// margin. Each says when you bought it (interest counts from the day after) and, while Kite hasn't said the margin you
// put up, its leverage.
// Prices to the paisa here: the interest moves a breakeven by paise, which whole rupees would hide
const p2 = (v) => v == null || !isFinite(v) ? "—" : (+v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pctText = (p) => p == null || !isFinite(p) ? "—" : `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p).toFixed(1)}%`;
function Fig({ label, children, color, sub, ...rest }) {
  return (
    <div className="mtf-fig" {...rest}>
      <div className="nsf-stat-label">{label}</div>
      <div className="tnum mtf-fig-v" style={color ? { color } : undefined}>{children}</div>
      {sub ? <div className="nsf-hint mtf-fig-sub">{sub}</div> : null}
    </div>
  );
}

function MtfHolding({ x, mtf, settings, onMtf, m }) {
  const since = settings?.mtf?.[x.sym]?.since || x.bought || "";
  return (
    <div className="inset" data-mtf-row={x.sym}>
      <div className="between" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 6 }}><span className="row-title">{x.sym}</span>{x.lev ? <Badge color={C.amber}>{x.lev.toFixed(1)}×</Badge> : null}</div>
          <div className="row-meta"><span className="tnum">{x.qty}</span> × <span className="tnum">{p2(x.avg)} → {p2(x.last)}</span>{x.bought ? <> · bought {fmtDay(x.bought)}</> : ""}</div>
        </div>
        <div style={{ textAlign: "right", marginLeft: "auto" }}>
          <div className="tnum" style={{ fontWeight: 700 }}>{m(x.value)}</div>
          {x.borrowed != null && <div className="row-meta"><span className="tnum" style={{ color: tone(x.net) }}>{signed(x.net, m)}</span> after interest</div>}
        </div>
      </div>
      {x.borrowed != null ? (
        <div className="mtf-figs">
          <Fig label="Your money">{m(x.margin)}</Fig>
          <Fig label="Borrowed">{m(x.borrowed)}</Fig>
          <Fig label="P&L" color={tone(x.pnl)} sub={`${pctText(x.pnlPct)} on your money`}>{signed(x.pnl, m)}</Fig>
          <Fig label="Interest paid" sub={`${m(x.perDay)} a day`}>{m(x.paid)}</Fig>
          <Fig label="Breakeven" sub="with the interest so far">{p2(x.breakeven)}</Fig>
          {x.needsPct
            ? <Fig label="Call at" sub={<span style={{ color: C.amber }}>Set the stock's margin % below to see where the broker calls</span>} data-mtf="call" data-mtf-needs-pct>—</Fig>
            : <Fig label="Call at" sub={x.pastCall ? (mtf.shortfall > 0 ? `past its call · the account is short by ${m(mtf.shortfall)}: add cash or it may be squared off` : `past its call · covered by ${m(mtf.free)} free in the account`) : `${pctText(x.callFromHere)} from here · ${Math.round((x.toCall || 0) * 100)}% of the way`}
              color={x.toCall == null ? undefined : x.pastCall && !(mtf.shortfall > 0) ? C.amber : x.toCall >= 0.8 ? C.red : x.toCall >= 0.5 ? C.amber : undefined} data-mtf="call">{p2(x.callAt)}</Fig>}
          <Fig label="Margin gone at" sub={`${pctText(x.goneFromHere)} from here`} data-mtf="gone">{p2(x.goneAt)}</Fig>
        </div>
      ) : <p className="nsf-hint" style={{ margin: "8px 0 0" }}>Kite hasn't said the margin you put up yet: set its leverage, or wait for the next sync.</p>}
      <div className="mtf-row">
        <Input label="Bought on" type="date" value={since} max={new Date().toISOString().slice(0, 10)} onChange={e => onMtf?.(x.sym, { since: e.target.value || undefined })} wrapStyle={{ width: 150 }} />
        <Input label="Broker's margin %" type="number" step="1" min="1" max="99" value={settings?.mtf?.[x.sym]?.callPct || ""} placeholder="e.g. 25" aria-invalid={x.needsPct || undefined} onChange={e => onMtf?.(x.sym, { callPct: +e.target.value > 0 && +e.target.value < 100 ? +e.target.value : undefined })} wrapStyle={{ width: 130 }} />
        {!x.fromKite && <Input label="Leverage ×" type="number" step="0.1" min="1" value={settings?.mtf?.[x.sym]?.lev || ""} placeholder="4.4" onChange={e => onMtf?.(x.sym, { lev: +e.target.value > 1 ? +e.target.value : undefined })} wrapStyle={{ width: 100 }} />}
        <span className="nsf-hint" style={{ flex: "1 1 180px", alignSelf: "center" }}>{since ? <>Interest from {fmtDay(x.from || since)}, the day after you bought.</> : <span style={{ color: C.amber }}>Set when you bought it to count the interest before it was first synced.</span>}</span>
      </div>
    </div>
  );
}

function MtfView({ mtf, settings, onMtf, m }) {
  const paid = mtf.paid, n = mtf.list.length;
  return (
    <div className="stack" style={{ gap: 12 }} data-mtf="panel">
      <div className="inset">
        <div className="nsf-stat-label">MTF · {n} holding{n !== 1 ? "s" : ""} · borrowed from Zerodha at 0.04% a day</div>
        <div className="between" style={{ alignItems: "baseline", flexWrap: "wrap", gap: "4px 12px", marginTop: 2 }}>
          <div className="tnum" style={{ fontSize: 22, fontWeight: 700 }}>{m(mtf.value)}</div>
          <div style={{ fontSize: 14 }}><span className="tnum" style={{ color: tone(mtf.net), fontWeight: 650 }}>{signed(mtf.net, m)}</span> <span className="faint">after interest · <span className="tnum">{pctText(mtf.netPct)}</span> on your money</span></div>
        </div>
        <div className="mtf-figs">
          <Fig label="Your money">{m(mtf.margin)}</Fig>
          <Fig label="Borrowed">{m(mtf.borrowed)}</Fig>
          <Fig label="Leverage">{mtf.lev ? `${mtf.lev.toFixed(1)}×` : "—"}</Fig>
          <Fig label="P&L" color={tone(mtf.pnl)} sub={`${pctText(mtf.pnlPct)} on your money`}>{signed(mtf.pnl, m)}</Fig>
          <Fig label="Interest a day" sub={<>about <span className="tnum">{m(mtf.perYear)}</span> a year</>} data-mtf="interest">{m(mtf.perDay)}</Fig>
          <Fig label="Interest paid" sub={<><span className="tnum">{m(paid.month)}</span> this month</>}>{m(mtf.paidNow)}</Fig>
        </div>
        <div className="nsf-hint" style={{ marginTop: 10 }}>
          {mtf.yearPct != null ? <>At this size the interest is about <span className="tnum">{mtf.yearPct.toFixed(0)}%</span> of your money a year. </> : ""}
          {paid.total - mtf.paidNow > 1 ? <>All MTF interest{paid.actualThrough ? "" : ` since ${fmtDay(paid.start)}`}, holdings sold included: <span className="tnum">{m(paid.total)}</span>.</> : ""}
          {paid.actualThrough ? <> <span data-mtf="actual">Actual from Kite's statement through {fmtDay(paid.actualThrough)}{paid.estimatedSince > 0 ? " · estimate since" : ""}.</span></> : ""}
        </div>
        {mtf.charges && <div className="nsf-hint" style={{ marginTop: 6 }} data-mtf="charges">Charges from the statement: DP <span className="tnum">{m(mtf.charges.dp)}</span> · pledge <span className="tnum">{m(mtf.charges.pledge)}</span>.</div>}
      </div>
      {mtf.list.map(x => <MtfHolding key={x.sym} x={x} mtf={mtf} settings={settings} onMtf={onMtf} m={m} />)}
      <p className="nsf-hint" style={{ margin: 0 }}>Your money is the margin Kite says you put up; P&amp;L on your money is what leverage multiplies. Margin gone at: the price where the loss equals your margin (Zerodha collects losses from your cash each day well before that).</p>
    </div>
  );
}

/** Accounts & capital → Investments: MTF (when you hold any) and all holdings */
export function InvestmentsPanel({ inv, settings, onMtf }) {
  const m = (n) => fmt(n);
  const [tab, setTab] = useState(inv.mtf.any ? "mtf" : "all");
  if (!inv.any) return <p className="nsf-hint" data-investments="empty">Your Kite holdings show here after the next Kite sync: what you hold, what it's worth, and how much is pledged.</p>;
  const view = inv.mtf.any ? tab : "all";
  return (
    <div className="stack" style={{ gap: 12 }} data-investments="panel">
      <CashRule inv={inv} m={m} />
      {inv.mtf.any && <Segmented label="Investments view" options={[["mtf", "MTF"], ["all", "All holdings"]]} value={view} onChange={setTab} />}
      {view === "mtf" ? <MtfView mtf={inv.mtf} settings={settings} onMtf={onMtf} m={m} /> : <>
      <div className="inset">
        <div className="nsf-stat-label">Investments · Kite holdings</div>
        <div className="tnum" style={{ fontSize: 22, fontWeight: 700, marginTop: 2 }}>{fmt(inv.value)}</div>
        {inv.mtf.borrowed > 0 && <div className="nsf-hint" style={{ marginTop: 2 }} data-mtf="own">Yours <b className="tnum" style={{ color: C.text }}>{fmt(inv.yours)}</b> after <span className="tnum">{fmt(inv.mtf.borrowed)}</span> borrowed on MTF{inv.owed > 0 ? <> and <span className="tnum">{fmt(inv.owed)}</span> interest not yet debited</> : ""}</div>}
        <div className="nsf-hint" style={{ marginTop: 4 }}>
          Invested <span className="tnum">{fmt(inv.invested)}</span> · P&amp;L <span className="tnum" style={{ color: tone(inv.pnl), whiteSpace: "nowrap" }}>{signed(inv.pnl, fmt)}{inv.pnlPct != null ? ` (${signed(inv.pnlPct, x => x.toFixed(1) + "%")})` : ""}</span> · today <span className="tnum" style={{ color: tone(inv.today), whiteSpace: "nowrap" }}>{signed(inv.today, fmt)}</span>
        </div>
      </div>
      {(inv.pledgedMargin > 0 || inv.pledgedCount > 0) && <div className="inset">
        <div className="nsf-stat-label">Pledged{inv.pledgedCount ? ` · ${inv.pledgedCount} stock${inv.pledgedCount !== 1 ? "s" : ""}, worth ${fmt(inv.pledgedValue)}` : ""}</div>
        <div style={{ fontSize: 18, fontWeight: 650, marginTop: 2 }}><span className="tnum">{fmt(inv.pledgedMargin)}</span> <span className="faint" style={{ fontSize: 13, fontWeight: 500 }}>margin after the haircut</span></div>
        <div className="nsf-hint" style={{ marginTop: 4 }}>{inv.collateralUsed > 0 ? <><span className="tnum">{fmt(inv.collateralUsed)}</span> of it funding trades · </> : ""}Counts in your risk per trade on Kite and Personal.</div>
      </div>}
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
      </>}
      <p className="nsf-hint" style={{ margin: 0 }}>From Kite{inv.syncedAt ? ` · synced ${fmtClock(inv.syncedAt)}` : ""}. Delivery and MTF buys and sales stay out of your trade journal: they're investments, not trades.</p>
    </div>
  );
}

/** Dashboard (Personal, Kite). With MTF it leads with what's yours: the holdings less the loan and the interest so far
 *  (shown as a sum you can check), and the P&L on your own money; the full value is one of the figures in that sum. */
export function InvestmentsCard({ inv, disp, onOpen }) {
  const m = (n, o) => amt(n, { ...disp, cur: "₹" }, { cur: "₹", ...o });
  const lev = inv.mtf.borrowed > 0, n = (v) => <span className="tnum">{m(v)}</span>;
  return (
    <Card title="Investments" sub={`Kite holdings${inv.syncedAt ? ` · synced ${fmtClock(inv.syncedAt)}` : ""} · never in your trading P&L`}
      aside={lev ? <div style={{ textAlign: "right", lineHeight: 1.2 }} data-investments="yours">
          <div className="tnum" style={{ fontSize: 15, fontWeight: 700, color: inv.yours < 0 ? C.red : undefined }}>{m(inv.yours)}</div>
          <div className="faint" style={{ fontSize: 11.5, fontWeight: 500 }}>yours</div>
        </div> : <div className="tnum" style={{ fontSize: 15, fontWeight: 700 }}>{m(inv.value)}</div>}>
      <div className="stack" style={{ gap: 8 }} data-investments="card">
        {lev && <div className="between" style={{ fontSize: 13, gap: 12 }} data-investments="sum">
          <span className="faint">{n(inv.value)} holdings − {n(inv.mtf.borrowed)} borrowed{inv.owed > 0 ? <> − {n(inv.owed)} interest not yet debited</> : ""}</span>
          {inv.exposure ? <span className="faint" style={{ whiteSpace: "nowrap" }} title="Holdings per rupee of yours"><span className="tnum">{inv.exposure.toFixed(1)}×</span> exposure</span> : null}
        </div>}
        {lev && inv.mtf.unknown > 0 && <div className="nsf-hint" style={{ color: C.amber }} data-investments="unknown">Not counting the loan on {inv.mtf.unknown} MTF holding{inv.mtf.unknown !== 1 ? "s" : ""}: Kite hasn't given its margin yet. Set its leverage in Holdings → MTF.</div>}
        <div className="between" style={{ fontSize: 14 }}><span className="faint">Today</span><span className="tnum" style={{ color: tone(inv.today), fontWeight: 650 }}>{m(inv.today, { signed: true })}</span></div>
        {lev ? <div className="between" style={{ fontSize: 14, gap: 12 }} data-investments="pnl">
          <span className="faint">P&amp;L after interest{inv.yoursPct != null ? <> · <span className="tnum">{pctText(inv.yoursPct)}</span></> : ""} on your {n(inv.ownIn)}</span>
          <span className="tnum" style={{ color: tone(inv.yoursPnl), fontWeight: 650, whiteSpace: "nowrap" }}>{m(inv.yoursPnl, { signed: true })}</span>
        </div>
          : <div className="between" style={{ fontSize: 14 }}><span className="faint">P&amp;L on <span className="tnum">{m(inv.invested)}</span> invested</span><span className="tnum" style={{ color: tone(inv.pnl), fontWeight: 650 }}>{m(inv.pnl, { signed: true })}</span></div>}
        {inv.pledgedMargin > 0 && <div className="between" style={{ fontSize: 14 }}><span className="faint">Pledged margin{inv.collateralUsed > 0 ? <> · <span className="tnum">{m(inv.collateralUsed)}</span> funding trades</> : ""}</span><span className="tnum" style={{ fontWeight: 650 }}>{m(inv.pledgedMargin)}</span></div>}
        {lev && <div className="between" style={{ fontSize: 14, gap: 12 }} data-mtf="card"><span className="faint">MTF interest · <span className="tnum">{m(inv.mtf.perDay)}</span> a day{inv.mtf.paid.actualThrough ? <> · actual through {fmtDay(inv.mtf.paid.actualThrough, { month: "short" })}{inv.mtf.paid.estimatedSince > 0 ? ", estimate since" : ""}</> : ""}</span><span style={{ textAlign: "right", whiteSpace: "nowrap" }}><span className="tnum" style={{ fontWeight: 650 }}>{m(inv.mtf.paid.month)}</span> <span className="faint" style={{ fontSize: 12 }}>this month</span></span></div>}
        {inv.mtf.charges && <div className="between" style={{ fontSize: 14, gap: 12 }} data-investments="charges"><span className="faint">Charges · DP and pledge</span><span className="tnum" style={{ fontWeight: 650 }}>{m(inv.mtf.charges.dp + inv.mtf.charges.pledge)}</span></div>}
        <CashRule inv={inv} m={(n) => m(n)} />
        {onOpen && <Btn size="sm" variant="ghost" onClick={onOpen} style={{ alignSelf: "flex-start" }}>Holdings</Btn>}
      </div>
    </Card>
  );
}
