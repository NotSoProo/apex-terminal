import { useState } from "react";
import { BIAS_EDGE_MIN, biasEdge } from "../lib/bias.js";
import { fmtR } from "../lib/trades.js";
import { Card } from "../ui/kit.jsx";
import { C, tone } from "../ui/theme.js";

// Does trading with your bias pay? One sentence, three bars, the detail a tap away (#51's payoff). In R, so ₹ and $
// trades compare fairly. Nothing shows until a trade has its daily bias.
const MIN = BIAS_EDGE_MIN;
const plural = (n) => `${n} trade${n === 1 ? "" : "s"}`;

function Bar({ label, g, scale }) {
  const few = g.n < MIN, w = g.avgR == null || !scale ? 0 : Math.min(1, Math.abs(g.avgR) / scale) * 50;
  return (
    <div className="be-row" data-bias-group={label} data-few={few || undefined}>
      <span className="be-label">{label}</span>
      <span className="be-track" aria-hidden="true">
        <i className="be-mid" />
        {g.n > 0 && <span className="be-fill" style={{ background: tone(g.avgR), width: `${w}%`, [g.avgR < 0 ? "right" : "left"]: "50%" }} />}
      </span>
      <span className="be-val tnum" style={{ color: g.n ? tone(g.avgR) : C.textD }}>{g.n ? fmtR(g.avgR) : "—"}</span>
      <span className="be-n tnum">{g.n}</span>
    </div>
  );
}

const cell = (g) => <span className="tnum"><b style={{ color: g.n ? tone(g.avgR) : C.textD }}>{fmtR(g.avgR)}</b> <span className="be-n">{g.n}</span></span>;
const pair = (label, x) => <div className="be-split-row" key={label} data-bias-split={label}><span>{label}</span>{cell(x.with)}{cell(x.against)}</div>;

export function BiasEdgeCard({ settings, trades, pName }) {
  const [open, setOpen] = useState(false);
  const e = biasEdge(settings, trades);
  const { all, mixed, against } = e;
  if (!all.n && !mixed.n && !against.n) return null;
  const scale = Math.max(0.5, ...[all, mixed, against].filter(g => g.n).map(g => Math.abs(g.avgR)));
  // the sentence: what trading against the daily does, beside what all three with you does
  const lead = against.n ? <><b>Against your daily: <span className="tnum" style={{ color: tone(against.avgR) }}>{fmtR(against.avgR)}</span> a trade</b> ({plural(against.n)}).</>
    : <><b>No trades against your daily yet.</b></>;
  const tail = all.n ? <> With all three: <b className="tnum" style={{ color: tone(all.avgR) }}>{fmtR(all.avgR)}</b>.</> : null;
  const thin = [["against the daily", against], ["with all three", all]].find(([, g]) => g.n > 0 && g.n < MIN);
  return (
    <Card title="Bias edge" sub={`Average R a trade, by how it sat with your monthly, weekly and daily · ${pName}`}>
      <div data-bias-edge>
        <p className="be-lead" data-bias-lead>{lead}{tail}</p>
        <div className="be-bars">
          <Bar label="All three" g={all} scale={scale} />
          <Bar label="Daily only" g={mixed} scale={scale} />
          <Bar label="Against daily" g={against} scale={scale} />
        </div>
        {thin && <p className="nsf-hint" data-bias-thin style={{ marginTop: 8 }}>{plural(thin[1].n)} {thin[0]} so far; it needs about {MIN} to tell.</p>}
        <button type="button" className="link-btn" style={{ marginTop: 10, fontSize: 13 }} aria-expanded={open} onClick={() => setOpen(o => !o)} data-bias-more>{open ? "Hide by market" : "By market and LTF"}</button>
        {open && (
          <div className="be-split" data-bias-detail>
            <div className="be-split-row be-split-head"><span>Daily bias</span><span>With</span><span>Against</span></div>
            {e.markets.map(x => pair(x.name, x))}
            {(e.ltf.with.n > 0 || e.ltf.against.n > 0) && <><div className="be-split-row be-split-head" style={{ marginTop: 6 }}><span>Your LTF bias</span><span>With</span><span>Against</span></div>{pair("LTF", e.ltf)}</>}
            {e.noDaily > 0 && <p className="nsf-hint" style={{ marginTop: 6 }}>{plural(e.noDaily)} with a neutral or no daily bias aren't in the bars.</p>}
          </div>
        )}
      </div>
    </Card>
  );
}
