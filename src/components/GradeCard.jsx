import { costliestMisses, gradeOf } from "../lib/reviewV2.js";
import { fmtR, isClosed } from "../lib/trades.js";
import { Card } from "../ui/kit.jsx";
import { cx } from "../ui/theme.js";

// By grade (replaces "What your review says"): how many trades were A+ or A and what they made, against the B and C
// ones, in the unit you're looking in (money, or R); each grade's count and total; and the costliest miss, in R: of the
// new review's checklist, which row, when it was missed, cost the most. Ten misses that cost nothing rank below five
// that cost 2R.
const GRADES = ["A+", "A", "B", "C"];
const CLS = { "A+": "g-ap", A: "g-a", B: "g-b", C: "g-c" };
const plural = (n, w = "trade") => `${n} ${w}${n === 1 ? "" : "s"}`;

export function GradeCard({ trades, settings, net, money, pName }) {
  const graded = trades.filter(t => isClosed(t) && gradeOf(t, settings));
  const misses = costliestMisses(trades, settings);
  if (!graded.length && !misses.length) return null;
  const by = GRADES.map(g => {
    const list = graded.filter(t => gradeOf(t, settings) === g);
    return { g, n: list.length, pnl: list.reduce((s, t) => s + net(t), 0) };
  });
  const top = by.filter(x => x.g === "A+" || x.g === "A"), rest = by.filter(x => x.g === "B" || x.g === "C");
  const sum = (xs, k) => xs.reduce((s, x) => s + x[k], 0);
  const topN = sum(top, "n"), restN = sum(rest, "n");
  return (
    <Card title="By grade" sub={pName}>
      <div className="gc" data-grade-card>
        {graded.length > 0 && <>
          <p className="gc-lead" data-grade-lead>
            <b>{topN} of {plural(graded.length)} A+ or A:</b> <span className="tnum" style={{ color: sum(top, "pnl") >= 0 ? "var(--mint)" : "var(--coral)" }}>{money(sum(top, "pnl"), { signed: true })}</span>.
            {restN > 0 && <> The B and C ones: <span className="tnum" style={{ color: sum(rest, "pnl") >= 0 ? "var(--mint)" : "var(--coral)" }}>{money(sum(rest, "pnl"), { signed: true })}</span>.</>}
          </p>
          <div className="gc-bar" aria-hidden="true">{by.filter(x => x.n).map(x => <span key={x.g} className={CLS[x.g]} style={{ flex: x.n }} />)}</div>
          <div className="gc-rows">
            {by.filter(x => x.n).map(x => (
              <div key={x.g} className="gc-row" data-grade-row={x.g}>
                <b className={cx("gc-g", CLS[x.g])}>{x.g}</b>
                <span className="gc-n">{plural(x.n)}</span>
                <span className="tnum gc-p" style={{ color: x.pnl >= 0 ? "var(--mint)" : "var(--coral)" }}>{money(x.pnl, { signed: true })}</span>
              </div>
            ))}
          </div>
        </>}
        {misses.length > 0 && (
          <div className="gc-miss" data-costliest>
            <span className="gc-cap">Costliest miss</span>
            <span className="gc-miss-text">
              {misses.slice(0, 2).map((m, i) => (
                <span key={m.key} data-miss={m.key}>{i > 0 ? " " : ""}<b>{m.label}:</b> missed {m.n === 1 ? "once" : `${m.n} times`}, <span className="tnum" style={{ color: m.r < 0 ? "var(--coral)" : "var(--mint)" }}>{fmtR(m.r)}</span>.</span>
              ))}
            </span>
          </div>
        )}
      </div>
    </Card>
  );
}
