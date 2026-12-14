import { useEffect, useMemo, useState } from "react";
import { cloudCall } from "../lib/cloud.js";
import { STUDENT } from "../lib/edition.js";
import { fmtDay } from "../lib/dates.js";
import { store } from "../lib/storage.js";
import { strategyRowsOf } from "../lib/strategy.js";
import { cleanTotals, MIN_TRADES, POOL_FROM, POOL_SETUPS, poolFigures, poolTotals } from "../lib/strategyPool.js";
import { fmtR } from "../lib/trades.js";
import { Card, Segmented } from "../ui/kit.jsx";
import { C, tone } from "../ui/theme.js";

// The strategy (#84 phase 7), at the top of Prop's All insights in both apps: Pool, everyone trading the strategy
// (Atul and every student) added up on NSF² Learn's server, or Mine, your own trades worked out on this device. Same
// rules for both (strategyPool.js), so the two read side by side. Quantitative only: how you entered, fear exits,
// mistakes and notes stay yours and never reach the pool.
const POOL_KEY = "nsf_pool";
// Ask again only once the pool could have changed: NSF² Learn adds it up at most every 6 hours, so not before its asOf
// + 6 hours, and never more often than every 30 minutes (each new adding-up reads every journal)
const POOL_EVERY_MS = 6 * 3600e3, MIN_GAP_MS = 30 * 60e3;
// (asOf is the server's clock: a device clock far behind it still asks within 6 hours of its last look)
const fresh = (c, now = Date.now()) => !!c?.body && (now - c.at < MIN_GAP_MS || (now < Date.parse(c.body.asOf || "") + POOL_EVERY_MS && now - c.at < POOL_EVERY_MS));
// A failed ask is remembered too, so a pool that's down is asked again at most every 30 minutes, not on every visit
const ERR_KEY = "nsf_pool_err";
// which passcode a remembered error was for (a short hash, not the passcode): a corrected passcode asks again at once
const tagOf = (p) => { let h = 5381; for (const ch of String(p)) h = (h * 33 + ch.charCodeAt(0)) >>> 0; return h.toString(36); };
const pct = (x) => `${Math.round(x * 100)}%`;
const monthName = (m) => new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
const tradesWord = (n) => `${n} trade${n === 1 ? "" : "s"}`;
const needs = (n) => `${tradesWord(n)} · figures at ${MIN_TRADES}`;

/** The pool from the cloud: { status: "off" | "loading" | "ok" | "error", body?, error?, notSetUp? } */
function usePool(cloud) {
  const [got, setGot] = useState(() => {
    const c = store.get(POOL_KEY, null), e = store.get(ERR_KEY, null);
    const p = cloud?.enabled ? cloud.passcode : null;
    return { ...(c?.body ? { body: c.body } : {}), ...(e?.error && p && e.tag === tagOf(p) ? { error: e.error, notSetUp: !!e.notSetUp } : {}) };
  });
  const passcode = cloud?.enabled ? cloud.passcode : null;
  useEffect(() => {
    if (!passcode) return;
    const c = store.get(POOL_KEY, null);
    const e = store.get(ERR_KEY, null);
    const errAge = e?.at && e.tag === tagOf(passcode) ? Date.now() - e.at : -1;
    if (fresh(c) || (errAge >= 0 && errAge < MIN_GAP_MS)) return;
    let live = true;
    cloudCall("GET", passcode, null, "/api/data?cohort").then(res => {
      if (!live) return;
      if (res.status === 200 && res.pool) {
        const body = { pool: cleanTotals(res.pool), people: +res.people || 0, asOf: res.asOf || null, owner: !!res.owner, stale: !!res.stale };
        store.set(POOL_KEY, { at: Date.now(), body }); store.set(ERR_KEY, null);
        setGot({ body });
      } else {
        const error = res.error || "Couldn't reach the pool", notSetUp = !!res.notSetUp;
        store.set(ERR_KEY, { at: Date.now(), error, notSetUp, tag: tagOf(passcode) });
        setGot(g => ({ body: g.body, error, notSetUp }));
      }
    });
    return () => { live = false; };
  }, [passcode]);
  // the last pool this device saw stays readable offline; without one: off, asking, or why not
  if (got.body) return { status: "ok", ...got };
  if (!passcode) return { status: "off" };
  return got.error ? { status: "error", ...got } : { status: "loading" };
}

function SetupRows({ f }) {
  return (
    <Card title="Does the setup work?" sub="A+ and A trades: the strategy, apart from how it was traded">
      <div className="bk-money" data-strategy-setups>
        {f.setups.map(s => (
          <div key={s.setup} className="bk-row" data-strategy-setup={s.setup}>
            <span className="f1"><span className="rt">{s.setup}</span>
              <span className="rs tnum">{s.exp != null ? `${pct(s.winRate)} won · avg win ${fmtR(s.avgWin)} · avg loss ${fmtR(s.avgLoss)} · ${tradesWord(s.n)}` : needs(s.n)}</span></span>
            <span className="x tnum b" style={{ color: s.exp != null ? tone(s.exp) : C.textM }} data-strategy-exp>{s.exp != null ? fmtR(s.exp) : "—"}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

function LineRows({ f }) {
  return (
    <Card title="Which lines carry the edge?" sub="Average R with each line aligned vs not, and the difference">
      <div className="bk-money" data-strategy-lines>
        {f.lines.map(l => (
          <div key={l.key} className="bk-row" data-strategy-line={l.key}>
            <span className="f1"><span className="rt">{l.label}</span>
              <span className="rs tnum">{l.edge != null ? `aligned ${fmtR(l.yes.avg)} · not ${fmtR(l.no.avg)} · ${l.yes.n} + ${l.no.n} trades`
                : `${l.yes.n} aligned · ${l.no.n} not · figures at ${MIN_TRADES} each`}</span></span>
            <span className="x tnum b" style={{ color: l.edge != null ? tone(l.edge) : C.textM }} data-strategy-edge>{l.edge != null ? fmtR(l.edge) : "—"}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

function MonthRows({ f }) {
  return (
    <Card title="By the book, month by month" sub="A+ and A trades out of every graded trade">
      {f.months.length ? (
        <div className="bk-money" data-strategy-months>
          {f.months.map(m => (
            <div key={m.month} className="bk-row" data-strategy-month={m.month}>
              <span className="f1"><span className="rt">{monthName(m.month)}</span>
                {m.share != null
                  ? <span className="bk-bar" style={{ marginTop: 8 }} role="img" aria-label={`${pct(m.share)} by the book`}><i style={{ width: pct(m.share), background: "var(--accent)" }} /></span>
                  : <span className="rs tnum">{needs(m.n)}</span>}</span>
              <span className="x tnum b" data-strategy-share>{m.share != null ? pct(m.share) : "—"}</span>
            </div>
          ))}
        </div>
      ) : <p className="nsf-hint" style={{ margin: 0 }}>No graded trades yet.</p>}
    </Card>
  );
}

export function StrategyPool({ trades, settings, cloud }) {
  const [which, setWhich] = useState(() => store.get("nsf_pool_view", "pool") === "mine" ? "mine" : "pool");
  const pick = (v) => { setWhich(v); store.set("nsf_pool_view", v); };
  const mine = useMemo(() => poolFigures(poolTotals(strategyRowsOf(trades, settings))), [trades, settings]);
  const pool = usePool(cloud);
  const body = pool.body;
  const f = which === "mine" ? mine : body ? poolFigures(body.pool) : null;
  const from = fmtDay(POOL_FROM, { day: "numeric", month: "short", year: "numeric" });
  const asOf = body?.asOf ? new Date(body.asOf) : null;
  const scope = which === "mine"
    ? `Your ${POOL_SETUPS.join(" and ")} trades closed from ${from}, review done · ${tradesWord(mine.trades)}`
    : body ? `Everyone on the strategy: ${body.people} trader${body.people === 1 ? "" : "s"} · ${tradesWord(f.trades)} from ${from}${asOf && Number.isFinite(asOf.getTime()) ? ` · as of ${asOf.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : ""}${body.stale ? " · NSF² Learn didn't answer, so this is the last pool" : ""}${!body.owner ? (STUDENT ? " · Atul's trades aren't in it this time" : " · your trades aren't in it this time") : ""}`
    : null;
  const why = pool.status === "off" ? "Turn on cloud sync to see the pool: it's added up from everyone's synced reviews."
    : pool.status === "loading" ? "Asking the pool…"
    : pool.notSetUp ? `${pool.error}. Mine still works.` : `Couldn't reach the pool (${pool.error}). Mine still works.`;
  return (
    <section className="stack ins-q" style={{ gap: 12, marginBottom: 8 }} aria-labelledby="ins-strategy" data-strategy={which}>
      <div className="bk-sh" style={{ margin: "0 4px 0 6px" }}>
        <h2 id="ins-strategy">The strategy</h2>
        <Segmented label="Whose trades" options={[["pool", "Pool"], ["mine", "Mine"]]} value={which} onChange={pick} />
      </div>
      {scope && <p className="nsf-hint" style={{ margin: "0 6px" }} data-strategy-scope>{scope}</p>}
      {!f ? <p className="nsf-hint" style={{ margin: "0 6px" }} data-strategy-why>{why}</p> : (
        <>
          <div className="g2" style={{ alignItems: "start" }}>
            <SetupRows f={f} />
            <LineRows f={f} />
          </div>
          <MonthRows f={f} />
          {f.left > 0 && <p className="nsf-hint" style={{ margin: "0 6px" }} data-strategy-left>{tradesWord(f.left)} left out: the checklist was saved more than 24 hours after the exit, so its grade could be hindsight.</p>}
          <p className="nsf-hint" style={{ margin: "0 6px" }}>Only the numbers are shared: setup, market, direction, the checklist, the grade, the exit, R, hold time and hour. How you entered, fear exits, mistakes and notes stay on your device.</p>
        </>
      )}
    </section>
  );
}
