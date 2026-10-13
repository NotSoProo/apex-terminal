import { memo, useCallback, useState, useId } from "react";
import { MOODS, REVIEW_FIELDS, JOURNAL_QUESTIONS, MISTAKE_TAGS, SETUP_TAGS } from "../lib/constants.js";
import { cmp, today, fmtDay, daysBetween } from "../lib/dates.js";
import { USD_INR, px, fmt, amt } from "../lib/money.js";
import { isUsd, platformOf, curOf, chargesInr, grossInr, netInr, riskPctOf, rMultipleOf, nameOf, closedDate, isClosed, scalingFlagsOf, activeFlagsOf, flagLabel } from "../lib/trades.js";

import { Icon, Btn, Chip, Badge, Card, Stat, Alert, Empty, Input, Select, Textarea, Group } from "../ui/kit.jsx";
import { useDraft } from "../ui/hooks.js";
import { C, GRADE_COLORS, cx, tone } from "../ui/theme.js";

const PAGE_SIZE = 60;

export function Journal({ preset, trades, account, setTrades, reflag, settings, disp, onDelete, onEdit, onAdd, go }) {
  const [search, setSearch] = useState("");
  const [filterSetup, setFilterSetup] = useState("All");
  const [filterResult, setFilterResult] = useState("All");
  const [filterFlag, setFilterFlag] = useState("All");
  const [reviewOnly, setReviewOnly] = useState(!!preset?.reviewOnly);
  const [noStopOnly, setNoStopOnly] = useState(!!preset?.noStopOnly);
  const [overRiskOnly, setOverRiskOnly] = useState(false);
  const [since, setSince] = useState(preset?.since || "");
  const [expanded, setExpanded] = useState(null);
  const [limit, setLimit] = useState(PAGE_SIZE);

  // Edits apply to the latest list (not the one this screen last drew), and these functions never change, so a
  // trade row redraws only when that trade does.
  const update = useCallback((id, fields) => setTrades(prev => prev.map(t => t.id === id ? { ...t, ...fields } : t)), [setTrades]);
  const updateAndReflag = useCallback((id, fields) => reflag(prev => prev.map(t => t.id === id ? { ...t, ...fields } : t)), [reflag]);
  const toggle = useCallback((id) => setExpanded(e => e === id ? null : id), []);
  const remove = useCallback((t) => { setExpanded(null); onDelete(t); }, [onDelete]);

  const inAccount = (t) => account === "All" || platformOf(t) === account;
  const closedTrades = trades.filter(t => isClosed(t) && inAccount(t));
  const openCount = trades.filter(t => t.status === "Open" && !t.isPaper && inAccount(t)).length;
  const defRisk = settings.defaultRiskPct ?? 1;
  const overDefault = (t) => { const r = riskPctOf(t, settings); return r != null && r > defRisk + 0.05; };

  const q = search.trim().toLowerCase();
  const list = closedTrades.filter(t => {
    if (q && !nameOf(t).toLowerCase().includes(q)) return false;
    if (filterSetup !== "All" && (t.setupTag || "") !== (filterSetup === "None" ? "" : filterSetup)) return false;
    if (filterResult === "Win" && netInr(t) <= 0) return false;
    if (filterResult === "Loss" && netInr(t) >= 0) return false;
    if (filterFlag !== "All" && !activeFlagsOf(t).some(f => flagLabel(f) === filterFlag)) return false;
    if (reviewOnly && t.grade) return false;
    if (overRiskOnly && !overDefault(t)) return false;
    if (noStopOnly && +t.stopLoss > 0) return false;
    if (since && closedDate(t) < since) return false;
    return true;
  }).sort((a, b) => cmp(closedDate(b), closedDate(a)) || cmp(b.entryTime || "", a.entryTime || ""));

  const needsReviewCount = closedTrades.filter(t => !t.grade).length;
  const overRiskCount = closedTrades.filter(t => overDefault(t) && t.grade !== "A").length;
  const allFlags = [...new Set(closedTrades.flatMap(t => activeFlagsOf(t).map(flagLabel)))].sort();
  const mistakeCounts = {};
  closedTrades.forEach(t => { if (t.mistakeTag) mistakeCounts[t.mistakeTag] = (mistakeCounts[t.mistakeTag] || 0) + 1; });
  const topMistakes = Object.entries(mistakeCounts).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const filtersOn = q || filterSetup !== "All" || filterResult !== "All" || filterFlag !== "All" || reviewOnly || overRiskOnly || noStopOnly || since;
  const clearFilters = () => { setSearch(""); setFilterSetup("All"); setFilterResult("All"); setFilterFlag("All"); setReviewOnly(false); setOverRiskOnly(false); setNoStopOnly(false); setSince(""); };
  const listNet = list.reduce((s, t) => s + netInr(t), 0);

  if (closedTrades.length === 0) {
    return (
      <Card>
        <Empty icon="list" title={account === "All" ? "No closed trades yet" : `No closed ${account} trades yet`} action={<>
          <Btn variant="primary" icon="upload" onClick={() => go("import")}>Import Kite tradebook</Btn>
          <Btn icon="plus" onClick={onAdd}>Add a trade</Btn>
        </>}>Closed trades land here for review: grade them, tag the setup, add your stop, and the dashboard does the rest.{openCount > 0 ? ` You have ${openCount} open position${openCount !== 1 ? "s" : ""} on the Dashboard.` : ""}</Empty>
      </Card>
    );
  }

  // Group the visible slice by close date
  const shown = list.slice(0, limit);
  const groups = [];
  shown.forEach(t => { const d = closedDate(t); const g = groups[groups.length - 1]; if (g && g.date === d) g.items.push(t); else groups.push({ date: d, items: [t] }); });
  const dayNet = {};
  list.forEach(t => { dayNet[closedDate(t)] = (dayNet[closedDate(t)] || 0) + netInr(t); });

  return (
    <div className="stack" style={{ gap: 12 }}>
      {topMistakes.length > 0 && (
        <Alert color={C.red} icon="alert">
          <span style={{ fontWeight: 650, color: C.red }}>Top mistakes: </span>
          {topMistakes.map(([tag, n], i) => <span key={tag}>{i > 0 && " · "}{tag} <span className="tnum faint">×{n}</span></span>)}
        </Alert>
      )}

      <div className="filters">
        <div className="search">
          <Icon name="search" size={16} />
          <Input aria-label="Search by symbol" placeholder="Search symbol" value={search} onChange={e => { setSearch(e.target.value); setLimit(PAGE_SIZE); }} className="compact text" type="search" />
        </div>
        <Select aria-label="Filter by setup" className="compact" value={filterSetup} onChange={e => setFilterSetup(e.target.value)} options={[{ value: "All", label: "All setups" }, ...SETUP_TAGS, { value: "None", label: "No setup" }]} />
        <Select aria-label="Filter by result" className="compact" value={filterResult} onChange={e => setFilterResult(e.target.value)} options={[{ value: "All", label: "All results" }, { value: "Win", label: "Wins" }, { value: "Loss", label: "Losses" }]} />
        {allFlags.length > 0 && <Select aria-label="Filter by flag" className="compact" value={filterFlag} onChange={e => setFilterFlag(e.target.value)} options={[{ value: "All", label: "All flags" }, ...allFlags]} />}
      </div>
      <div className="between" style={{ flexWrap: "wrap", rowGap: 8 }}>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <Chip on={reviewOnly} onClick={() => setReviewOnly(!reviewOnly)}>Needs review <span className="count">{needsReviewCount}</span></Chip>
          <Chip on={noStopOnly} onClick={() => setNoStopOnly(!noStopOnly)}>No stop <span className="count">{closedTrades.filter(t => !(+t.stopLoss > 0)).length}</span></Chip>
          <Chip on={overRiskOnly} color={C.amber} onClick={() => setOverRiskOnly(!overRiskOnly)}>Over risk <span className="count">{overRiskCount}</span></Chip>
          {since && <Chip on aria-label={`Remove filter: closed since ${fmtDay(since)}`} onClick={() => setSince("")}>Since {fmtDay(since)} <Icon name="x" size={12} /></Chip>}
          {filtersOn && <Btn size="sm" variant="quiet" icon="x" onClick={clearFilters}>Clear</Btn>}
        </div>
        <div className="faint" style={{ fontSize: 13 }} aria-live="polite">{list.length} trade{list.length !== 1 ? "s" : ""} · <span className="tnum" style={{ color: tone(listNet) }}>{amt(listNet, disp, { signed: true })}</span></div>
      </div>
      {openCount > 0 && <p className="nsf-hint">{openCount} open position{openCount !== 1 ? "s are" : " is"} on the <button type="button" onClick={() => go("dashboard")} style={{ background: "none", border: 0, padding: 0, color: C.accent, textDecoration: "underline", font: "inherit", cursor: "pointer" }}>Dashboard</button> until closed.</p>}

      {list.length === 0 ? (
        <Card><Empty icon="search" title="No trades match" action={<Btn onClick={clearFilters}>Clear filters</Btn>}>Try a different symbol or loosen the filters.</Empty></Card>
      ) : (
        <div>
          {groups.map(g => (
            <div key={g.date}>
              <h2 className="day-head">
                <span>{fmtDay(g.date, { weekday: "short", day: "numeric", month: "short", year: g.date.slice(0, 4) !== today().slice(0, 4) ? "numeric" : undefined })}</span>
                <span className="tnum" style={{ color: tone(dayNet[g.date]), fontWeight: 600 }}>{amt(dayNet[g.date], disp, { signed: true })}</span>
              </h2>
              {g.items.map(t => (
                <TradeRow key={t.id} t={t} open={expanded === t.id} onToggle={toggle}
                  update={update} updateAndReflag={updateAndReflag} settings={settings} disp={disp} onDelete={remove} onEdit={onEdit} />
              ))}
            </div>
          ))}
          {list.length > limit && <div style={{ textAlign: "center", marginTop: 16 }}><Btn onClick={() => setLimit(limit + PAGE_SIZE)}>Show {Math.min(PAGE_SIZE, list.length - limit)} more</Btn></div>}
        </div>
      )}
    </div>
  );
}

const TradeRow = memo(function TradeRow({ t, open, onToggle, update, updateAndReflag, settings, disp, onDelete, onEdit }) {
  const bodyId = useId();
  const net = netInr(t);
  const flags = activeFlagsOf(t);
  const r = rMultipleOf(t);
  const riskPct = riskPctOf(t, settings);
  const defRisk = settings.defaultRiskPct ?? 1, maxRisk = settings.maxRiskPct ?? 2.5;
  const overMax = riskPct != null && riskPct > maxRisk;
  const overDef = riskPct != null && riskPct > defRisk + 0.05;
  const scaled = (t.entryLegs || []).length > 1 || (t.exitLegs || []).length > 1;
  const held = t.exitDate && t.date ? daysBetween(t.date, t.exitDate) : null;
  const name = nameOf(t);
  const isLong = (t.direction || "Long") === "Long";
  const stopDraft = useDraft(t.stopLoss, v => updateAndReflag(t.id, { stopLoss: v }));
  const targetDraft = useDraft(t.target, v => updateAndReflag(t.id, { target: v }));

  return (
    <article className={cx("trade", open && "open")} data-trade-row aria-label={`${name}, ${t.direction}, ${amt(net, disp, { signed: true })}`}>
      <div className="trade-head">
        <button type="button" className="trade-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => onToggle(t.id)}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <span className="row-title" style={{ marginRight: 2 }}>{name}</span>
              <Badge color={isLong ? C.green : C.red}>{t.direction}</Badge>
              {t.grade && <Badge color={GRADE_COLORS[t.grade]}>Grade {t.grade}</Badge>}
              {t.setupTag && <Badge color={C.textM}>{t.setupTag}</Badge>}
              {flags.length > 0 && <Badge color={C.red} title={flags.join(", ")}>{flags.length === 1 ? flagLabel(flags[0]) : `${flags.length} flags`}</Badge>}
              {overDef && <Badge color={overMax ? C.red : C.amber}>{riskPct.toFixed(1)}% risk{t.grade === "A" && !overMax ? " · A" : ""}</Badge>}
              {scaled && <Badge color={C.blue}>Scaled</Badge>}
            </div>
            <div className="row-meta tnum" style={{ marginTop: 4 }}>
              {platformOf(t)} · {t.qty} @ {px(t.entry, isUsd(t))}{t.exitPrice ? ` → ${px(t.exitPrice, isUsd(t))}` : ""}{t.entryTime && t.entryTime !== "00:00" ? ` · ${t.entryTime}` : ""}{held ? ` · ${held}d held` : ""}
            </div>
          </div>
          <div style={{ textAlign: "right", flexShrink: 0 }}>
            <div className="tnum" style={{ fontSize: 15, fontWeight: 650, color: tone(net) }}>{amt(net, disp, { signed: true })}</div>
            {r != null && <div className="tnum" style={{ fontSize: 12, marginTop: 2, color: r >= 0 ? C.green : C.red }}>{r >= 0 ? "+" : "−"}{Math.abs(r).toFixed(1)}R</div>}
          </div>
          <Icon name="chevD" size={18} style={{ flexShrink: 0 }} />
        </button>
        {!t.grade && !open && (
          <div className="grade-group" role="group" aria-label={`Quick grade ${name}`}>
            <span className="grade-hint">Grade</span>
            {["A", "B", "C"].map(g => <button key={g} type="button" className="grade-btn" style={{ "--c": GRADE_COLORS[g] }} aria-pressed={false} aria-label={`Grade ${g}`} onClick={() => update(t.id, { grade: g })}>{g}</button>)}
          </div>
        )}
      </div>

      {open && (
        <div id={bodyId} className="trade-body">
          <h3 className="sub-head">Review</h3>
          <div className="g3" style={{ gap: 12 }}>
            <Select label="Setup" value={t.setupTag || ""} onChange={e => update(t.id, { setupTag: e.target.value })} options={[{ value: "", label: "Pick a setup" }, ...SETUP_TAGS]} />
            <Select label="Mistake" value={t.mistakeTag || ""} onChange={e => update(t.id, { mistakeTag: e.target.value || null })} options={[{ value: "", label: "None" }, ...MISTAKE_TAGS]} />
            <Group label="Grade">
              <div className="row" style={{ gap: 6 }}>
                {["A", "B", "C"].map(g => <button key={g} type="button" className="grade-btn" style={{ "--c": GRADE_COLORS[g], flex: 1, height: 44 }} aria-pressed={t.grade === g} onClick={() => update(t.id, { grade: t.grade === g ? null : g })}>{g}</button>)}
              </div>
            </Group>
          </div>
          <Group label="How I felt" style={{ marginTop: 16 }}>
            <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
              {MOODS.map(([m, col]) => <Chip key={m} className="square" on={t.mood === m} color={C[col]} onClick={() => update(t.id, { mood: t.mood === m ? null : m })}>{m}</Chip>)}
            </div>
          </Group>
          <div className="g2" style={{ gap: 16, marginTop: 16 }}>
            {REVIEW_FIELDS.map(rf => (
              <Group key={rf.key} label={rf.label}>
                <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                  {rf.options.map(([opt, colKey]) => { const on = t[rf.key] === opt; return <Chip key={opt} className="square" on={on} color={C[colKey] || C.accent} onClick={() => update(t.id, { [rf.key]: on ? null : opt })}>{opt}</Chip>; })}
                </div>
              </Group>
            ))}
          </div>

          <h3 className="sub-head">Risk</h3>
          {(() => {
            const entry = +t.entry || 0;
            const presets = settings.stopPresets?.length ? settings.stopPresets : [0.25, 0.5, 1];
            const curPct = entry && +stopDraft.value > 0 ? Math.abs(entry - +stopDraft.value) / entry * 100 : null;
            const stopFor = (p) => Math.round((isLong ? entry * (1 - p / 100) : entry * (1 + p / 100)) * 100) / 100;
            return (
              <div className="stack" style={{ gap: 12 }}>
                <div className="g2-fixed" style={{ gap: 12 }}>
                  <Input label="Stop loss" type="number" {...stopDraft} placeholder="Your stop"
                    hint={curPct != null ? `${curPct.toFixed(2)}% from entry${riskPct != null ? ` · ${riskPct.toFixed(2)}% of capital` : ""}` : "Unlocks R and risk %"} />
                  <Input label="Planned target" type="number" {...targetDraft} placeholder="Your target"
                    hint={r != null ? `Got ${r >= 0 ? "+" : "−"}${Math.abs(r).toFixed(2)}R` : "Used to spot early exits"} />
                </div>
                {entry > 0 && (
                  <Group label="Quick stop">
                    <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                      {presets.map(p => <Chip key={p} className="square" on={+t.stopLoss > 0 && Math.abs(+t.stopLoss - stopFor(p)) < 0.01} onClick={() => updateAndReflag(t.id, { stopLoss: String(stopFor(p)) })}><span className="tnum">{p}%</span></Chip>)}
                      {t.stopLoss && <Btn size="sm" variant="quiet" onClick={() => updateAndReflag(t.id, { stopLoss: "" })}>Clear stop</Btn>}
                    </div>
                  </Group>
                )}
                {overDef && (
                  <Alert color={overMax ? C.red : C.amber}>
                    <b>{overMax ? `Risked ${riskPct.toFixed(1)}% — over your ${maxRisk}% max.` : `Risked ${riskPct.toFixed(1)}% — over your ${defRisk}% default.`}</b>{" "}
                    {t.grade === "A" ? "Graded A, so it counts as a premium setup." : "Was this an A+ setup worth the extra size? If yes, grade it A. If not, it's a discipline leak."}
                  </Alert>
                )}
                {(t.behaviourFlags || []).some(f => f.startsWith("Tilt re-entry")) && (
                  <Alert color={t.reentryVerdict === "genuine" ? C.green : C.red}>
                    <b>Possible tilt re-entry.</b> Third or later entry on this instrument soon after a stop. Was it a fresh setup?
                    <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: "wrap" }}>
                      <Chip className="square" on={t.reentryVerdict === "genuine"} color={C.green} onClick={() => update(t.id, { reentryVerdict: "genuine" })}>Genuine setup</Chip>
                      <Chip className="square" on={t.reentryVerdict === "tilt"} color={C.red} onClick={() => update(t.id, { reentryVerdict: "tilt" })}>It was tilt</Chip>
                    </div>
                  </Alert>
                )}
              </div>
            );
          })()}

          {(t.behaviourFlags || []).length > 0 && (
            <>
              <h3 className="sub-head">Behaviour flags</h3>
              <div>
                {(t.behaviourFlags || []).map(f => {
                  const dismissed = (t.dismissedFlags || []).includes(f);
                  return (
                    <div key={f} className="list-row">
                      <span style={{ fontSize: 14, color: dismissed ? C.textD : C.red, textDecoration: dismissed ? "line-through" : "none" }}>{f}</span>
                      <Btn size="sm" variant={dismissed ? "ghost" : "danger"} icon={dismissed ? "undo" : "x"} onClick={() => {
                        const dis = t.dismissedFlags || [];
                        update(t.id, { dismissedFlags: dismissed ? dis.filter(x => x !== f) : [...dis, f] });
                      }}>{dismissed ? "Restore" : "Not a mistake"}</Btn>
                    </div>
                  );
                })}
              </div>
              {(t.dismissedFlags || []).length > 0 && <p className="nsf-hint" style={{ marginTop: 8 }}>Dismissed flags don't count against your adherence.</p>}
            </>
          )}

          {scaled && <ScaledLadder t={t} update={update} />}

          <h3 className="sub-head">Details</h3>
          <div className="g4" style={{ gap: 8 }}>
            {[
              ["Entry", px(t.entry, isUsd(t)), `${fmtDay(t.date, { day: "numeric", month: "short", year: "numeric" })}${t.entryTime && t.entryTime !== "00:00" ? " · " + t.entryTime : ""}`],
              ["Exit", px(t.exitPrice, isUsd(t)), fmtDay(t.exitDate, { day: "numeric", month: "short", year: "numeric" })],
              ["Quantity", `${t.qty || "—"}`, +t.multiplier > 1 ? `× ${t.multiplier} per point` : null],
              ["Net P&L", amt(net, disp, { signed: true }), `Gross ${amt(grossInr(t), disp, { signed: true })} · charges ${amt(chargesInr(t), disp)}`],
            ].map(([k, v, sub]) => <div key={k} className="inset"><Stat size="sm" label={k} value={v} sub={sub} color={k === "Net P&L" ? tone(net) : undefined} /></div>)}
          </div>
          {isUsd(t) && <p className="nsf-hint" style={{ marginTop: 8 }}>Broker P&L {fmt(+t.pnl || 0, curOf(t))} · converted at ₹{USD_INR}/$.</p>}

          <h3 className="sub-head">Notes</h3>
          <div className="stack" style={{ gap: 12 }}>
            {JOURNAL_QUESTIONS.map(jq => <DraftTextarea key={jq.key} label={jq.label} value={t[jq.key]} onCommit={v => update(t.id, { [jq.key]: v })} rows={2} placeholder={jq.placeholder} />)}
          </div>

          <div className="between" style={{ marginTop: 20, paddingTop: 16, borderTop: `1px solid ${C.border}` }}>
            <span className="nsf-hint">{t.source === "kite_import" ? "Imported from Kite. Deleting keeps it out of future imports." : "Added manually."}</span>
            <div className="row" style={{ gap: 8 }}>
              {t.source === "manual" && onEdit && <Btn size="sm" variant="ghost" icon="edit" onClick={() => onEdit(t)}>Edit</Btn>}
              <Btn size="sm" variant="danger" icon="trash" onClick={() => onDelete(t)}>Delete</Btn>
            </div>
          </div>
        </div>
      )}
    </article>
  );
});

function DraftTextarea({ value, onCommit, ...rest }) {
  const d = useDraft(value, onCommit);
  return <Textarea {...rest} {...d} />;
}

const Rule = ({ ok, label }) => <div className="row" style={{ gap: 8, fontSize: 13, color: ok ? C.green : C.red }}><Icon name={ok ? "check" : "x"} size={15} /><span>{label}</span></div>;

function ScaledLadder({ t, update }) {
  const isLong = (t.direction || "Long") === "Long";
  const eLegs = t.entryLegs || [], xLegs = t.exitLegs || [];
  const sFlags = scalingFlagsOf(t);
  const scaledIn = eLegs.length > 1;
  const trailed = !!t.pyramidTrailed;
  const allGood = sFlags.filter(f => !(t.dismissedFlags || []).includes(f)).length === 0;
  const fmtP = (p) => px(p, isUsd(t));
  return (
    <>
      <h3 className="sub-head">Scaled position · {eLegs.length} in / {xLegs.length} out</h3>
      <div className="inset" style={{ borderLeft: `3px solid ${allGood ? C.green : C.amber}` }}>
        <div className="g2" style={{ gap: 16 }}>
          <div>
            <div className="nsf-stat-label" style={{ marginBottom: 6 }}>Entries ({isLong ? "long" : "short"})</div>
            {eLegs.map((l, i) => {
              const smaller = i === 0 || l.qty < eLegs[i - 1].qty;
              const better = i === 0 || (isLong ? l.price > eLegs[i - 1].price : l.price < eLegs[i - 1].price);
              return (
                <div key={i} className="between tnum" style={{ fontSize: 13, padding: "3px 0" }}>
                  <span className="faint" style={{ width: 52 }}>{i === 0 ? "Base" : `Add ${i}`}</span>
                  <span style={{ flex: 1 }}>{l.qty} @ {fmtP(l.price)}</span>
                  {i > 0 && <span style={{ fontSize: 12, color: smaller && better ? C.green : C.red }}>{better ? "in profit" : "in loss"} · {smaller ? "smaller" : "bigger"}</span>}
                </div>
              );
            })}
          </div>
          {xLegs.length > 0 && (
            <div>
              <div className="nsf-stat-label" style={{ marginBottom: 6 }}>Exits{xLegs.length > 1 ? " (scaled out)" : ""}</div>
              {xLegs.map((l, i) => (
                <div key={i} className="between tnum" style={{ fontSize: 13, padding: "3px 0" }}>
                  <span className="faint" style={{ width: 64 }}>{xLegs.length === 1 ? "Exit" : i === xLegs.length - 1 ? "Final" : `Partial ${i + 1}`}</span>
                  <span style={{ flex: 1 }}>{l.qty} @ {fmtP(l.price)}</span>
                  <span className="faint" style={{ fontSize: 12 }}>{fmtDay(l.date)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="stack" style={{ gap: 6, marginTop: 12, paddingTop: 12, borderTop: `1px solid ${C.border}` }}>
          {scaledIn && <Rule ok={!sFlags.includes("Added in loss")} label="Every add was in profit (never averaged down)" />}
          {scaledIn && <Rule ok={!sFlags.includes("Size not decreasing")} label="Each add smaller than the last" />}
          {scaledIn && (
            <div className="between">
              <Rule ok={trailed} label="Trailed the stop after adding" />
              <Chip className="square" on={trailed} color={C.green} onClick={() => update(t.id, { pyramidTrailed: !trailed })}>{trailed ? "Trailed" : "Mark trailed"}</Chip>
            </div>
          )}
          {xLegs.length > 1 && <Rule ok label={`Took ${xLegs.length - 1} partial${xLegs.length > 2 ? "s" : ""}`} />}
        </div>
      </div>
    </>
  );
}
