import { memo, useCallback, useRef, useState, useId } from "react";
import { PeriodTabs, RangeBar } from "../components/Period.jsx";
import { TradePlan } from "../components/Plans.jsx";
import { accountName, accountsOf, isOwnUsd } from "../lib/accounts.js";
import { riskLimits, tradeCapital } from "../lib/capital.js";
import { canCombine, groupSuggestions, groupTrades, ungroup } from "../lib/groups.js";
import { periodRange } from "../lib/periods.js";
import { AFTER_EXIT, EARLY_FLAGS, flagAnswer, flagWhy, GAP_LABEL, GRADES, isPremium, needsReview, pendingFlags, reviewGaps, reviewOn, reviewSinceOf } from "../lib/review.js";
import { isPlan, logEdit, openPlans as openPlansOf, planFits } from "../lib/plans.js";
import { CHECKS, EXIT_TYPES, FAILED_PARTS, MOODS, MISTAKE_TAGS, NOTHING_FAILED, OLD_NOTES, SETUP_TAGS } from "../lib/constants.js";
import { BIASES, biasFor, instrumentOf, sidesWith } from "../lib/bias.js";
import { cmp, today, fmtDay, daysBetween, weekStart as weekOf } from "../lib/dates.js";
import { px, amt } from "../lib/money.js";
import { accountNetOf, chartOf, isUsd, platformOf, curOf, chargesOf, chargesInr, grossOf, netOf, shareOf, usdCostsOf, riskPctOf, rOf, fmtR, nameOf, closedDate, isClosed, isOpen, scalingFlagsOf, activeFlagsOf, allFlagsOf, flagLabel, flagText } from "../lib/trades.js";

import { Icon, Btn, Chip, Badge, Card, Stat, Alert, Empty, Input, Select, Textarea, Group, Toggle } from "../ui/kit.jsx";
import { useDraft, usePersisted } from "../ui/hooks.js";
import { C, GRADE_COLORS, cx, tone } from "../ui/theme.js";

const PAGE_SIZE = 60;

const NONE = [];


export function Journal({ preset, trades, view, capital, setTrades, reflag, settings, setSettings, disp, udisp, plans, onDelete, onEdit, onAdd, onWeekly, go }) {
  // The dashboard's period control, remembered on its own (JR7); opened for a review or for stops, it shows every date
  const [savedPeriod, setSavedPeriod] = usePersisted("nsf_trades_period", "all");
  const [period, setPeriodNow] = useState(() => preset?.reviewOnly || preset?.noStopOnly ? "all" : savedPeriod);
  const setPeriod = (p) => { setPeriodNow(p); setSavedPeriod(p); };
  const aim = useRef(0); // which "Next to review" tap the page is still lining up for
  const [range, setRange] = usePersisted("nsf_trades_range", { from: "", to: "" });
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState(() => new Set());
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
  const pick = useCallback((id) => setPicked(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);
  const split = useCallback((groupId) => reflag(prev => ungroup(prev, groupId)), [reflag]);
  const remove = useCallback((t) => { setExpanded(null); onDelete(t); }, [onDelete]);

  // Everything that walks the whole history is remembered (see lastOf): not redone on a redraw (opening a row, a quick
  // grade) or when you come back from the dashboard to the same trades
  const closedTrades = closedIn(trades, view);
  const openCount = openIn(trades, view);
  const limitsOf = limitsFor(settings);
  const { riskPct, made } = riskMapsOf(trades, settings, capital);
  const overDefault = overDefaultOf(riskPct, limitsOf);
  const plansById = plansOf(trades);
  // Each row in its own currency: ₹ rows as the view shows them, prop rows as % of their own account's size
  const usdDisps = usdDispsOf(udisp, settings, capital);
  const dispOf = (t) => !isUsd(t) || view.cur === "$" ? disp : usdDisps.get(platformOf(t)) || udisp;
  const usdDisp = view.cur === "$" ? disp : udisp;
  const total = (list) => totalOf(list, disp, usdDisp);
  const waiting = waitingOf(trades);

  const q = search.trim().toLowerCase();
  const [from, to] = periodRange(period, range);
  const keep = reviewOnly ? expanded : null; // the one you just finished stays in "Needs review" until you close it
  const list = listOf(closedTrades, q, filterSetup, filterResult, filterFlag, reviewOnly, keep, overRiskOnly, overDefault, noStopOnly, since, from, to);
  const listTotal = totalFor(list, disp, usdDisp);
  const dayList = daysOf(list);
  const needsReviewCount = reviewCountOf(closedTrades, since);
  // The chip counts every trade; the review bar counts from the day the daily review began: the chip says both (DB1)
  const dailySince = reviewOn(settings) && !since ? reviewSinceOf(settings) : "";
  const dailyCount = dailySince ? dailyCountOf(closedTrades, dailySince) : null;
  const { overRiskCount, noStopCount, allFlags, topMistakes } = countsOf(closedTrades, overDefault);
  // Orders that look like one trade split by size limits (manual and pasted ones; Kite and MT5 merge their own)
  const suggestions = suggestionsOf(trades, view, settings.groupDismissed);
  const pickedTrades = picked.size ? closedTrades.filter(t => picked.has(t.id)) : NONE;
  const combineOk = canCombine(pickedTrades.flatMap(t => t.parts || [t]));
  const combine = (ids) => { reflag(prev => groupTrades(prev, ids)); setPicked(new Set()); setSelecting(false); };
  const filtersOn = q || filterSetup !== "All" || filterResult !== "All" || filterFlag !== "All" || reviewOnly || overRiskOnly || noStopOnly || since || period !== "all";
  const clearFilters = () => { setSearch(""); setFilterSetup("All"); setFilterResult("All"); setFilterFlag("All"); setReviewOnly(false); setOverRiskOnly(false); setNoStopOnly(false); setSince(""); setPeriod("all"); };


  if (closedTrades.length === 0) {
    return (
      <Card>
        <Empty icon="list" title={view.id === "All" || view.id === "Prop" ? "No closed trades yet" : `No closed ${view.label} trades yet`} action={<>
          <Btn variant="primary" icon="upload" onClick={() => go("import")}>{view.world === "prop" ? "Import an MT5 report" : "Import Kite tradebook"}</Btn>
          <Btn icon="plus" onClick={onAdd}>Add a trade</Btn>
        </>}>Closed trades land here for review: grade them, tag the setup, add your stop, and the dashboard does the rest.{openCount > 0 ? ` You have ${openCount} open position${openCount !== 1 ? "s" : ""} on the Dashboard.` : ""}</Empty>
      </Card>
    );
  }

  // Reviewing in a row: once the open trade is done, "Next to review" opens the next one still waiting (further down the
  // list, else from the top), showing more of the list if it's beyond what's shown
  const openIdx = expanded ? list.findIndex(t => t.id === expanded) : -1;
  const nextId = openIdx < 0 ? null : (list.slice(openIdx + 1).find(needsReview) || list.slice(0, openIdx).find(needsReview))?.id || null;
  const openNext = () => {
    const i = list.findIndex(t => t.id === nextId);
    if (i < 0) return;
    if (i >= limit) setLimit(i + 1);
    setExpanded(nextId);
    // Rows passed on the way that were never drawn only had a guessed height (content-visibility), so the first aim can
    // land a little off once they're drawn: when the scroll ends, line up again (no movement if it's already right).
    // Only for the latest tap, and not once you scroll or type yourself.
    const n = ++aim.current;
    const go = () => { if (aim.current === n) document.querySelector(`[data-trade-id="${nextId}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" }); };
    const yours = ["wheel", "touchstart", "keydown"];
    const stop = () => { if (aim.current === n) aim.current++; off(); };
    const off = () => yours.forEach(e => window.removeEventListener(e, stop));
    requestAnimationFrame(() => {
      go();
      yours.forEach(e => window.addEventListener(e, stop, { passive: true }));
      let again = setTimeout(() => { again = null; go(); off(); }, 700);
      window.addEventListener("scrollend", () => { if (again) { clearTimeout(again); again = null; go(); off(); } }, { once: true });
    });
  };
  // Group the visible slice by close date
  const shown = list.slice(0, limit);
  const groups = [];
  shown.forEach(t => { const d = closedDate(t); const g = groups[groups.length - 1]; if (g && g.date === d) g.items.push(t); else groups.push({ date: d, items: [t] }); });

  return (
    <div className="stack" style={{ gap: 12 }}>
      {topMistakes.length > 0 && (
        <Alert color={C.red} icon="alert">
          <span style={{ fontWeight: 650, color: C.red }}>Top mistakes: </span>
          {topMistakes.map(([tag, n], i) => <span key={tag}>{i > 0 && " · "}{tag} <span className="tnum faint">×{n}</span></span>)}
        </Alert>
      )}

      {suggestions.length > 0 && !selecting && (
        <Card title="Looks like one trade?" sub="Same instrument and direction, entered minutes apart: orders split by size limits are one trade.">
          <div data-suggest="groups">
            {suggestions.slice(0, 3).map(sg => {
              const first = sg.trades[0], times = sg.trades.map(t => t.entryTime).filter(x => x && x !== "00:00");
              return (
                <div key={sg.key} className="list-row" style={{ flexWrap: "wrap" }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="row-title">{nameOf(first)} {first.direction} × {sg.trades.length}</div>
                    <div className="row-meta tnum">{accountName(settings, platformOf(first))} · {fmtDay(closedDate(first))}{times.length ? ` · ${times[0]}–${times[times.length - 1]}` : ""}</div>
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    <Btn size="sm" variant="accent" onClick={() => combine(sg.trades.map(t => t.id))}>Combine</Btn>
                    <Btn size="sm" variant="quiet" onClick={() => setSettings(prev => ({ ...prev, groupDismissed: { ...(prev.groupDismissed || {}), [sg.key]: 1 } }))}>Not one trade</Btn>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <PeriodTabs label="Dates" value={period} onChange={(p) => { setPeriod(p); setLimit(PAGE_SIZE); }} />
        <Btn size="sm" variant={selecting ? "accent" : "ghost"} icon="layers" aria-pressed={selecting} onClick={() => { setSelecting(!selecting); setPicked(new Set()); setExpanded(null); }}>{selecting ? "Done" : "Combine trades"}</Btn>
      </div>
      {period === "custom" && <RangeBar range={range} setRange={setRange} />}
      {selecting && (
        <Alert color={C.blue} icon="layers">
          <b>Pick the orders that were one trade.</b> Same account, instrument and direction. {pickedTrades.length ? `${pickedTrades.length} picked.` : ""}
          <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
            <Btn size="sm" variant="accent" disabled={!combineOk} onClick={() => combine(pickedTrades.flatMap(t => t.parts ? t.parts.map(x => x.id) : [t.id]))}>{pickedTrades.length ? `Combine ${pickedTrades.length} into one trade` : "Combine into one trade"}</Btn>
            {pickedTrades.length >= 2 && !combineOk && <span className="nsf-hint" style={{ alignSelf: "center" }}>Only the same account, instrument and direction can be one trade.</span>}
          </div>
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
          <Chip on={reviewOnly} onClick={() => setReviewOnly(!reviewOnly)} data-needs-review={needsReviewCount}>Needs review <span className="count">{needsReviewCount}{dailyCount != null && dailyCount !== needsReviewCount ? ` · ${dailyCount} since ${fmtDay(dailySince)}` : ""}</span></Chip>
          <Chip on={noStopOnly} onClick={() => setNoStopOnly(!noStopOnly)}>No stop <span className="count">{noStopCount}</span></Chip>
          <Chip on={overRiskOnly} color={C.amber} onClick={() => setOverRiskOnly(!overRiskOnly)}>Over risk <span className="count">{overRiskCount}</span></Chip>
          {since && <Chip on aria-label={`Remove filter: closed since ${fmtDay(since)}`} onClick={() => setSince("")}>Since {fmtDay(since)} <Icon name="x" size={12} /></Chip>}
          {filtersOn && <Btn size="sm" variant="quiet" icon="x" onClick={clearFilters}>Clear</Btn>}
        </div>
        <div className="faint" style={{ fontSize: 13 }} aria-live="polite">{list.length} trade{list.length !== 1 ? "s" : ""} · {listTotal}</div>
      </div>
      {openCount > 0 && <p className="nsf-hint">{openCount} open position{openCount !== 1 ? "s are" : " is"} on the <button type="button" className="link-btn" onClick={() => go("dashboard")}>Dashboard</button> until closed.</p>}

      {list.length === 0 ? (
        <Card><Empty icon="search" title="No trades match" action={<Btn onClick={clearFilters}>Clear filters</Btn>}>Try a different symbol or loosen the filters.</Empty></Card>
      ) : (
        <div>
          {groups.map(g => (
            <div key={g.date}>
              <h2 className="day-head">
                <span>{fmtDay(g.date, { weekday: "short", day: "numeric", month: "short", year: g.date.slice(0, 4) !== today().slice(0, 4) ? "numeric" : undefined })}</span>
                <span style={{ fontWeight: 600 }}>{total(dayList[g.date])}</span>
              </h2>
              {g.items.map(t => (
                <TradeRow key={t.id} t={t} open={expanded === t.id} onToggle={toggle} riskPct={riskPct.get(t.id) ?? null} made={made.get(t.id) ?? null} selecting={selecting} picked={picked.has(t.id)} onPick={pick} onSplit={split}
                  plan={t.planId ? plansById.get(t.planId) || null : null} candidates={expanded === t.id && !t.planId ? waiting.filter(p => planFits(p, t)) : NONE}
                  update={update} updateAndReflag={updateAndReflag} settings={settings} limits={limitsOf(t)} disp={dispOf(t)} onDelete={remove} onEdit={onEdit} onWeekly={onWeekly} plans={plans}
                  onNext={expanded === t.id && nextId ? openNext : null} />
              ))}
            </div>
          ))}
          {list.length > limit && <div style={{ textAlign: "center", marginTop: 16 }}><Btn onClick={() => setLimit(limit + PAGE_SIZE)}>Show {Math.min(PAGE_SIZE, list.length - limit)} more</Btn></div>}
        </div>
      )}
    </div>
  );
}

// The journal's work over the whole history. Each remembers its last answer, so a redraw (opening a row, a quick grade)
// or coming back from the dashboard to the same trades and filters doesn't walk years of trades again. They're pure:
// an edit makes a new trades list (and new trade objects), which gets new answers.
const lastOf = (fn) => {
  let args = null, out;
  return (...a) => {
    if (!args || a.length !== args.length || a.some((x, i) => !Object.is(x, args[i]))) { out = fn(...a); args = a; }
    return out;
  };
};
const closedIn = lastOf((trades, view) => trades.filter(t => isClosed(t) && view.has(t)));
const openIn = lastOf((trades, view) => trades.filter(t => isOpen(t) && view.has(t)).length);
const limitsFor = lastOf(riskLimits);
// Risk % against the capital behind each trade at the time (capital.js), and what each made in R (1% of that same
// capital, so the % risked is also the R risked). Both redone when settings or capital change.
const riskMapsOf = lastOf((trades, settings, capital) => {
  const capOf = tradeCapital(settings, capital), riskPct = new Map(), made = new Map();
  for (const t of trades) if (isClosed(t)) { riskPct.set(t.id, riskPctOf(t, capOf)); made.set(t.id, rOf(t)); }
  return { riskPct, made };
});
const overDefaultOf = lastOf((riskPct, limitsOf) => (t) => { const r = riskPct.get(t.id); return r != null && r > limitsOf(t).def + 0.05; });
const plansOf = lastOf((trades) => new Map(trades.filter(isPlan).map(p => [p.id, p])));
const waitingOf = lastOf(openPlansOf);
const usdDispsOf = lastOf((udisp, settings, capital) => new Map(accountsOf(settings).filter(a => a.cur === "$").map(a => [a.id, { ...udisp, cap: isOwnUsd(a) ? capital.of(a.id).now() : a.size || 0 }])));
const listOf = lastOf((closedTrades, q, filterSetup, filterResult, filterFlag, reviewOnly, keep, overRiskOnly, overDefault, noStopOnly, since, from, to) => closedTrades.filter(t => {
  if (q && !nameOf(t).toLowerCase().includes(q)) return false;
  if (filterSetup !== "All" && (t.setupTag || "") !== (filterSetup === "None" ? "" : filterSetup)) return false;
  if (filterResult === "Win" && netOf(t) <= 0) return false;
  if (filterResult === "Loss" && netOf(t) >= 0) return false;
  if (filterFlag !== "All" && !activeFlagsOf(t).some(f => flagLabel(f) === filterFlag)) return false;
  if (reviewOnly && !needsReview(t) && t.id !== keep) return false;
  if (overRiskOnly && !overDefault(t)) return false;
  if (noStopOnly && +t.stopLoss > 0) return false;
  if (since && closedDate(t) < since) return false;
  if (closedDate(t) < from || closedDate(t) > to) return false;
  return true;
}).sort((a, b) => cmp(closedDate(b), closedDate(a)) || cmp(b.entryTime || "", a.entryTime || "")));
// Each day's trades (all of them, not only the ones shown), for the day's total
const daysOf = lastOf((list) => {
  const out = {};
  list.forEach(t => { (out[closedDate(t)] = out[closedDate(t)] || []).push(t); });
  return out;
});
const countReview = (closedTrades, since) => closedTrades.filter(t => needsReview(t) && (!since || closedDate(t) >= since)).length;
const reviewCountOf = lastOf(countReview);
const dailyCountOf = lastOf(countReview); // its own memory, so the two counts don't push each other out
const countsOf = lastOf((closedTrades, overDefault) => {
  const mistakes = {};
  closedTrades.forEach(t => { if (t.mistakeTag) mistakes[t.mistakeTag] = (mistakes[t.mistakeTag] || 0) + 1; });
  return {
    overRiskCount: closedTrades.filter(t => overDefault(t) && !isPremium(t)).length,
    noStopCount: closedTrades.filter(t => !(+t.stopLoss > 0)).length,
    allFlags: [...new Set(closedTrades.flatMap(t => activeFlagsOf(t).map(flagLabel)))].sort(),
    topMistakes: Object.entries(mistakes).sort((a, b) => b[1] - a[1]).slice(0, 3),
  };
});
const NO_DISMISSED = {};
const suggestionsOf = lastOf((trades, view, dismissed) => groupSuggestions(trades.filter(t => view.has(t)), { dismissed: dismissed || NO_DISMISSED }));
const totalFor = lastOf((list, disp, usdDisp) => totalOf(list, disp, usdDisp));

// Totals: one per currency (the "All accounts" list has both)
function totalOf(list, disp, usdDisp) {
  let inr = 0, usd = 0, hasInr = false, hasUsd = false;
  for (const t of list) { if (isUsd(t)) { usd += netOf(t); hasUsd = true; } else { inr += netOf(t); hasInr = true; } }
  const parts = [hasInr && [inr, amt(inr, disp, { signed: true, cur: "₹" })], hasUsd && [usd, amt(usd, usdDisp, { signed: true, cur: "$" })]].filter(Boolean);
  return parts.length ? parts.map(([v, s], i) => <span key={i} className="tnum" style={{ color: tone(v) }}>{i ? " · " : ""}{s}</span>) : <span className="tnum">{amt(0, disp)}</span>;
}

const NO_LIMITS = { def: 1, max: 2.5 };
const TradeRow = memo(function TradeRow({ t, open, onToggle, riskPct, made = null, plan, candidates, update, updateAndReflag, settings, limits = NO_LIMITS, disp, onDelete, onEdit, onWeekly, onNext = null, plans, selecting, picked, onPick, onSplit }) {
  const bodyId = useId();
  const net = netOf(t);
  const cur = curOf(t);
  const money = (n, o) => amt(n, disp, { cur, ...o });
  // Flags are questions: amber until you answer, red once you say it was a mistake, gone when you had a reason
  const allFlags = allFlagsOf(t);
  const pending = pendingFlags(t);
  const confirmed = allFlags.filter(f => flagAnswer(t, f) === "yes");
  const gaps = reviewGaps(t);
  const parts = t.parts || null;
  const premium = isPremium(t);
  const r = made; // in R: 1% of the capital behind the trade; riskPct is what it risked, in the same R
  // An account you own part of: the position's risk judges sizing (riskPct); your R risked is your share of it
  const share = shareOf(t), yourRisk = riskPct != null ? riskPct * share : null;
  const inR = disp?.mode === "R";
  const defRisk = +limits.def.toFixed(2), maxRisk = +limits.max.toFixed(2);
  const overMax = riskPct != null && riskPct > maxRisk;
  const overDef = riskPct != null && riskPct > defRisk + 0.05;
  const scaled = (t.entryLegs || []).length > 1 || (t.exitLegs || []).length > 1;
  const held = t.exitDate && t.date ? daysBetween(t.date, t.exitDate) : null;
  const name = nameOf(t);
  const isLong = (t.direction || "Long") === "Long";
  const logged = (f, v) => t.planId ? { [f]: v, edits: logEdit(t.edits, f, v) } : { [f]: v };
  const stopDraft = useDraft(t.stopLoss, v => updateAndReflag(t.id, logged("stopLoss", v)));
  const targetDraft = useDraft(t.target, v => updateAndReflag(t.id, logged("target", v)));
  const plannedDraft = useDraft(t.plannedTarget, v => update(t.id, { plannedTarget: v }));
  const chart = chartOf(t.chart);
  // Reward:risk of a price from the entry, against the stop: "1:3" (null without a stop)
  const rrOf = (price) => {
    const e = +t.entry, s = +t.stopLoss, p = +price;
    if (!(e > 0 && s > 0 && p > 0) || e === s) return null;
    const rr = (isLong ? p - e : e - p) / Math.abs(e - s);
    return rr > 0 ? `1:${+rr.toFixed(rr >= 10 ? 0 : 1)}` : null;
  };
  // A TradingView (or any https) link pasted into the key lesson becomes the trade's chart, not part of the text
  const onLessonPaste = (e) => {
    const text = (e.clipboardData?.getData("text") || "").trim();
    if (/^https:\/\/\S+$/.test(text) && chartOf(text)) { e.preventDefault(); update(t.id, { chart: text }); }
  };

  return (
    <article className={cx("trade", open && "open")} data-trade-row data-trade-id={t.id} aria-label={`${name}, ${t.direction || "P&L only"}, ${money(net, { signed: true })}`}>
      <div className="trade-head">
        <button type="button" className="trade-toggle" {...(selecting ? { "aria-pressed": !!picked, onClick: () => onPick(t.id) } : { "aria-expanded": open, "aria-controls": bodyId, onClick: () => onToggle(t.id) })}>
          {selecting && <span className={cx("pick-box", picked && "on")} aria-hidden="true">{picked && <Icon name="check" size={14} />}</span>}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <span className="row-title" style={{ marginRight: 2 }}>{name}</span>
              {t.direction ? <Badge color={isLong ? C.green : C.red}>{t.direction}</Badge> : <Badge color={C.textM}>P&amp;L only</Badge>}
              {t.grade && <Badge color={GRADE_COLORS[t.grade]}>Grade {t.grade}</Badge>}
              {t.setupTag && <Badge color={C.textM}>{t.setupTag}</Badge>}
              {parts && <Badge color={C.blue} title="Orders combined into one trade">{parts.length} orders</Badge>}
              {confirmed.length > 0 && <Badge color={C.red} title={confirmed.map(f => flagText(t, f)).join(", ")}>{confirmed.length === 1 ? flagLabel(confirmed[0]) : `${confirmed.length} flags`}</Badge>}
              {pending.length > 0 && <Badge color={C.amber} title={`To answer: ${pending.map(f => flagText(t, f)).join(", ")}`}>{pending.length === 1 ? `${flagLabel(pending[0])}?` : `${pending.length} flags?`}</Badge>}
              {overDef && <Badge color={overMax ? C.red : C.amber}>{riskPct.toFixed(1)}% risk{premium && !overMax ? ` · ${t.grade}` : ""}</Badge>}
              {scaled && <Badge color={C.blue}>Scaled</Badge>}
              {plan && <Badge color={C.accent} title="Linked to a plan">Planned</Badge>}
              {chart && <Badge color={C.textM} title="Has a chart">Chart</Badge>}
            </div>
            <div className="row-meta tnum" style={{ marginTop: 4 }}>
              {accountName(settings, platformOf(t))}{share < 1 ? ` (${Math.round(share * 100)}% yours)` : ""} · {t.qty} @ {px(t.entry, isUsd(t))}{t.exitPrice ? ` → ${px(t.exitPrice, isUsd(t))}` : ""}{t.entryTime && t.entryTime !== "00:00" ? ` · ${t.entryTime}` : ""}{held ? ` · ${held}d held` : ""}
            </div>
          </div>
          <div style={{ textAlign: "right", flexShrink: 0 }}>
            <div className="tnum" style={{ fontSize: 15, fontWeight: 650, color: tone(net) }} data-made={r == null ? "" : r.toFixed(2)}>{inR && r != null ? fmtR(r) : money(net, { signed: true })}</div>
            {(riskPct != null || (r != null && !inR)) && disp?.mode !== "hidden" && (
              <div className="tnum" style={{ fontSize: 12, marginTop: 2, color: C.textM }} data-risked={yourRisk == null ? "" : yourRisk.toFixed(2)}>
                {yourRisk != null && <span className="risked-part">risked {fmtR(yourRisk, false)}{r != null && !inR ? " → " : ""}</span>}{r != null && !inR && <span style={{ color: r >= 0 ? C.green : C.red }}>{fmtR(r)}</span>}
              </div>
            )}
          </div>
          {!selecting && <Icon name="chevD" size={18} style={{ flexShrink: 0 }} />}
        </button>
        {!t.grade && !open && !selecting && (
          <div className="grade-group" role="group" aria-label={`Quick grade ${name}`}>
            <span className="grade-hint">Grade</span>
            {GRADES.map(g => <button key={g} type="button" className="grade-btn" style={{ "--c": GRADE_COLORS[g] }} aria-pressed={false} aria-label={`Grade ${g}`} onClick={() => update(t.id, { grade: g })}>{g}</button>)}
          </div>
        )}
      </div>

      {open && !selecting && (
        <div id={bodyId} className="trade-body">
          <h3 className="sub-head">Review</h3>
          <ReviewStatus t={t} gaps={gaps} pending={pending.length} update={update} onNext={onNext} />
          <div className="review-grid">
            <div className="stack" style={{ gap: 18, minWidth: 0 }}>
              <Group label={<Need on={gaps.includes("grade")}>Grade</Need>}>
                <div className="row" style={{ gap: 6 }}>
                  {GRADES.map(g => <button key={g} type="button" className="grade-btn" style={{ "--c": GRADE_COLORS[g], flex: 1, height: 44 }} aria-pressed={t.grade === g} onClick={() => update(t.id, { grade: t.grade === g ? null : g })}>{g}</button>)}
                </div>
              </Group>
              <Group label={<Need on={gaps.includes("setup")}>Setup</Need>}>
                <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                  {SETUP_TAGS.map(s => <Chip key={s} className="square fill" on={t.setupTag === s} color={C.blue} onClick={() => update(t.id, { setupTag: t.setupTag === s ? "" : s })}>{s}</Chip>)}
                </div>
              </Group>
              <Select label="Mistake" value={t.mistakeTag || ""} onChange={e => update(t.id, { mistakeTag: e.target.value || null })} options={[{ value: "", label: "None" }, ...MISTAKE_TAGS]} />
              {t.direction && <BiasBlock t={t} settings={settings} update={update} onWeekly={onWeekly} />}
              {t.direction && (
                <Group label={<>What failed? <span className="opt">· tap all that did</span></>}>
                  <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                    {FAILED_PARTS.map(f => { const on = (t.failed || []).includes(f); return <Chip key={f} className="square" on={on} color={C.red} onClick={() => update(t.id, { failed: on ? (t.failed || []).filter(x => x !== f) : [...(t.failed || []).filter(x => x !== NOTHING_FAILED), f] })}>{f}</Chip>; })}
                    {(() => { const on = (t.failed || []).includes(NOTHING_FAILED); return <Chip className="square" on={on} color={C.green} onClick={() => update(t.id, { failed: on ? [] : [NOTHING_FAILED] })}>Nothing failed</Chip>; })()}
                  </div>
                </Group>
              )}
            </div>
            <div className="stack" style={{ gap: 18, minWidth: 0 }}>
              <div role="group" aria-label="Execution">
                <div className="nsf-label" style={{ marginBottom: 6 }}>Execution</div>
                <div className="check-list">
                  {CHECKS.filter(q => (!q.loss || net < 0) && (!q.win || net > 0)).map(q => (
                    <div key={q.key} className="check-row" data-check={q.key}>
                      <span className="check-q"><Need on={q.key === "liquidity" && gaps.includes("liquidity")}>{q.label}</Need></span>
                      <Toggle label={q.label} value={t[q.key]} options={q.options} onChange={v => update(t.id, { [q.key]: v })} />
                    </div>
                  ))}
                </div>
              </div>
              <Group label="How I felt">
                <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                  {MOODS.map(([m, col]) => <Chip key={m} className="square" on={t.mood === m} color={C[col]} onClick={() => update(t.id, { mood: t.mood === m ? null : m })}>{m}</Chip>)}
                </div>
              </Group>
              <Group label="Exit reason">
                <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                  {EXIT_TYPES.map(([opt, col]) => { const on = t.exitType === opt; return <Chip key={opt} className="square" on={on} color={C[col] || C.accent} onClick={() => updateAndReflag(t.id, { exitType: on ? null : opt })}>{opt}</Chip>; })}
                </div>
              </Group>
            </div>
          </div>

          {allFlags.length > 0 && (
            <>
              <h3 className="sub-head">Flags · was it a mistake?</h3>
              <div className="stack" style={{ gap: 10 }}>
                {allFlags.map(f => <FlagQuestion key={f} t={t} f={f} update={update} />)}
              </div>
              <p className="nsf-hint" style={{ marginTop: 8 }}>A flag counts against your adherence until you say you had a reason.</p>
            </>
          )}

          <h3 className="sub-head">Risk</h3>
          {(() => {
            const entry = +t.entry || 0;
            const presets = settings.stopPresets?.length ? settings.stopPresets : [0.25, 0.5, 1];
            const curPct = entry && +stopDraft.value > 0 ? Math.abs(entry - +stopDraft.value) / entry * 100 : null;
            const stopFor = (p) => Math.round((isLong ? entry * (1 - p / 100) : entry * (1 + p / 100)) * 100) / 100;
            return (
              <div className="stack" style={{ gap: 12 }}>
                <div className="risk-fields">
                  <Input label="Stop loss" type="number" {...stopDraft} placeholder="Your stop"
                    hint={curPct != null ? `${curPct.toFixed(2)}% from entry${riskPct != null ? ` · risked ${fmtR(yourRisk, false)} (${share < 1 ? `your ${Math.round(share * 100)}%; the position ${riskPct.toFixed(2)}% of capital` : `${riskPct.toFixed(2)}% of capital`})` : ""}` : "Shows what you risked, in R"} />
                  <Input label="Target" type="number" {...targetDraft} placeholder="Your target"
                    hint={rrOf(t.target) ? `${rrOf(t.target)}${r != null ? ` · made ${fmtR(r)}` : ""}` : r != null ? `Made ${fmtR(r)} (1R = 1% of capital)` : "Used to spot early exits"} />
                  <Input label="Planned target" type="number" {...plannedDraft} placeholder="Your plan"
                    hint={rrOf(t.plannedTarget) ? `${rrOf(t.plannedTarget)} planned` : "Reward:risk once the stop is in"} />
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
                    <b>{share < 1 ? "The position " : ""}{overMax ? `${share < 1 ? "risked" : "Risked"} ${riskPct.toFixed(1)}% — over your ${maxRisk}% max${limits.adds ? ` with ${limits.adds} add${limits.adds > 1 ? "s" : ""}` : ""}.` : `${share < 1 ? "risked" : "Risked"} ${riskPct.toFixed(1)}% — over your ${defRisk}% ${limits.adds ? `(risk per trade + ${limits.adds} add${limits.adds > 1 ? "s" : ""})` : "risk per trade"}.`}</b>{" "}
                    {premium ? `Graded ${t.grade}, so it counts as a premium setup.` : "Was this an A+ setup worth the extra size? If yes, grade it A+. If not, it's a discipline leak."}
                  </Alert>
                )}
              </div>
            );
          })()}

          <TradePlan t={t} plan={plan} candidates={candidates} disp={disp} onLink={plans.link} onUnlink={plans.unlink} onEditPlan={plans.edit} />

          {scaled && <ScaledLadder t={t} update={update} />}

          {parts && (
            <>
              <h3 className="sub-head">One trade · {parts.length} orders</h3>
              <div className="inset" data-parts={parts.length}>
                {parts.map(p => (
                  <div key={p.id} className="between tnum" style={{ fontSize: 13, padding: "4px 0", gap: 10 }}>
                    <span className="faint" style={{ minWidth: 48 }}>{p.entryTime && p.entryTime !== "00:00" ? p.entryTime : fmtDay(p.date)}</span>
                    <span style={{ flex: 1, minWidth: 0 }}>{p.qty} @ {px(p.entry, isUsd(t))}{p.exitPrice ? ` → ${px(p.exitPrice, isUsd(t))}` : ""}</span>
                    <span style={{ color: tone(netOf(p)) }}>{money(netOf(p), { signed: true })}</span>
                  </div>
                ))}
                <div className="between" style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${C.border}`, gap: 10, flexWrap: "wrap" }}>
                  <span className="nsf-hint">Average entry {px(t.entry, isUsd(t))}{t.exitPrice ? `, exit ${px(t.exitPrice, isUsd(t))}` : ""}. One stop, target and review for all of them.</span>
                  <Btn size="sm" variant="ghost" icon="undo" onClick={() => onSplit(t.groupId)}>Split back into {parts.length} trades</Btn>
                </div>
              </div>
            </>
          )}

          <h3 className="sub-head">Details</h3>
          <div className="g4" style={{ gap: 8 }}>
            {[
              ["Entry", px(t.entry, isUsd(t)), `${fmtDay(t.date, { day: "numeric", month: "short", year: "numeric" })}${t.entryTime && t.entryTime !== "00:00" ? " · " + t.entryTime : ""}`],
              ["Exit", px(t.exitPrice, isUsd(t)), `${fmtDay(t.exitDate, { day: "numeric", month: "short", year: "numeric" })}${t.exitTime && t.exitTime !== "00:00" ? " · " + t.exitTime : ""}`],
              ["Quantity", `${t.qty || "—"}`, +t.multiplier > 1 ? `× ${t.multiplier} per point` : null],
              [isUsd(t) ? "Account P&L" : "Net P&L", money(net, { signed: true }), share < 1 ? `Your ${Math.round(share * 100)}% of the account's ${money(accountNetOf(t), { signed: true })} · ${isUsd(t) ? "after commission & swap" : `${chargesOf(t)?.flat ? "commission" : "charges"} ${money(chargesInr(t))} yours`}` : isUsd(t) ? (usdCostsOf(t) ? `Gross ${money(grossOf(t), { signed: true })} · commission & swap ${money(usdCostsOf(t))}` : "No commission recorded") : `Gross ${money(grossOf(t), { signed: true })} · ${chargesOf(t)?.flat ? "commission" : "charges"} ${money(chargesInr(t))}${chargesOf(t)?.exact ? " (exact)" : chargesOf(t)?.flat ? " (flat per lot)" : ""}`],
            ].map(([k, v, sub]) => <div key={k} className="inset"><Stat size="sm" label={k} value={v} sub={sub} color={k === "Net P&L" ? tone(net) : undefined} /></div>)}
          </div>
          {isUsd(t) && <p className="nsf-hint" style={{ marginTop: 8 }}>In $, as the prop account reports it. It stays the firm's money until a payout.</p>}

          <h3 className="sub-head">Notes</h3>
          <div className="stack" style={{ gap: 12 }}>
            <DraftTextarea label="Key lesson" value={t.whatLearned} onCommit={v => update(t.id, { whatLearned: v })} rows={2} placeholder="One thing to do differently" onPaste={onLessonPaste}
              hint={chart ? null : "Paste a TradingView link here to attach the chart"} />
            {chart && (
              <div className="stack" style={{ gap: 6 }} data-chart>
                <a href={chart.href} target="_blank" rel="noopener noreferrer" className="chart-link">
                  {chart.img ? <img src={chart.img} alt={`Chart for ${name}`} loading="lazy" referrerPolicy="no-referrer" /> : <span className="row" style={{ gap: 6 }}><Icon name="link" size={15} />Open chart</span>}
                </a>
                <Btn size="sm" variant="quiet" icon="x" style={{ alignSelf: "flex-start" }} onClick={() => update(t.id, { chart: "" })}>Remove chart</Btn>
              </div>
            )}
            {OLD_NOTES.filter(([k]) => t[k]).map(([k, label]) => (
              <div key={k} className="inset" data-old-note={k}><div className="nsf-stat-label">{label} · earlier note</div><p style={{ margin: "4px 0 0", fontSize: 14, whiteSpace: "pre-wrap" }}>{t[k]}</p></div>
            ))}
          </div>

          <div className="between" style={{ marginTop: 20, paddingTop: 16, borderTop: `1px solid ${C.border}` }}>
            <span className="nsf-hint">{parts ? `Combined from ${parts.length} orders. Deleting removes all ${parts.length}${parts.some(p => p.source !== "manual") ? " and keeps them out of future imports" : ""}.` : t.source === "kite_import" ? (t.carriedIn ? `Imported from Kite. Opened before your synced history: the entry is Kite's price for the position you carried into ${fmtDay(t.date)}. Upload your tradebook CSV for the exact entry and date. Deleting keeps it out of future imports.` : "Imported from Kite. Deleting keeps it out of future imports.") : t.source === "mt5_import" ? `From the MT5 report${t.positions?.length > 1 ? ` (${t.positions.length} positions)` : ""}. Deleting keeps it out of future imports.` : t.source === "paste" ? `Pasted from the firm's dashboard${t.entryTime ? "" : " (its day only: paste the trade's details for its times)"}; the next MT5 report fills in your original stop. Deleting keeps it out of future pastes.` : "Added manually."}</span>
            <div className="row" style={{ gap: 8 }}>
              {t.source === "manual" && !parts && onEdit && <Btn size="sm" variant="ghost" icon="edit" onClick={() => onEdit(t)}>Edit</Btn>}
              <Btn size="sm" variant="danger" icon="trash" onClick={() => onDelete(t)}>Delete</Btn>
            </div>
          </div>
        </div>
      )}
    </article>
  );
});

// Where the review stands: what's left, skipped, or done
function ReviewStatus({ t, gaps, pending, update, onNext }) {
  // The stop is always asked for (it's what you risked) but never holds a review open
  const ask = t.direction && !(+t.stopLoss > 0) ? <p className="nsf-hint" data-review-ask="stop" style={{ margin: "-8px 0 14px" }}>No stop yet: add it under Risk to see how many R you risked for what you made.</p> : null;
  if (!gaps.length) return <><div className="between review-done-row"><p className="review-status done" data-review="done"><Icon name="check" size={15} />Reviewed</p>{onNext && <Btn size="sm" variant="accent" onClick={onNext} data-next-review>Next to review<Icon name="chevR" size={15} /></Btn>}</div>{ask}</>;
  const left = gaps.map(g => g === "flags" ? `${pending} flag${pending !== 1 ? "s" : ""} to answer` : GAP_LABEL[g]).join(" · ");
  if (t.reviewSkipped) return <><p className="review-status" data-review="skipped">Skipped in a daily review · still open: {left}. <button type="button" className="link-btn" onClick={() => update(t.id, { reviewSkipped: undefined })}>Back in the review</button></p>{ask}</>;
  return <><p className="review-status" data-review="todo">To finish: {left}</p>{ask}</>;
}

// A label with an amber dot while it's still needed to finish the review
const Need = ({ on, children }) => <>{children}{on && <><span className="review-need" aria-hidden="true" /><span className="sr-only"> (needed)</span></>}</>;

// Your bias, top down. Macro and weekly come from the weekly review (set once for the instrument, Sundays); daily and
// LTF are this trade's, with a line each. Each says whether it sided with the trade.
const BIAS_OPTS = BIASES.map(([v, l]) => [v, v === "Bullish" ? "green" : v === "Bearish" ? "red" : "textM", l]);
// One line: the bias you set for this instrument and week (and the day's, if you gave one), whether the trade went with
// it, and the rest a tap away; a link to the weekly review when nothing is set (JR8)
const biasWord = (v) => BIASES.find(([b]) => b === v)?.[1] || v;
function BiasBlock({ t, settings, update, onWeekly }) {
  const sym = instrumentOf(t), b = biasFor(settings, sym, t.date);
  const [more, setMore] = useState(() => !!(t.dailyBias || t.ltfBias || t.dailyNote || t.ltfNote));
  const parts = [[b?.macro, "macro"], [b?.weekly, "weekly"], [t.dailyBias, "daily"], [t.ltfBias, "LTF"]].filter(([v]) => v).map(([v, k]) => `${biasWord(v)} ${k}`);
  const side = sidesWith(b?.weekly || b?.macro || t.dailyBias, t.direction);
  return (
    <div role="group" aria-label="Bias" data-bias={sym}>
      <div className="row bias-summary" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <span className="nsf-label" style={{ margin: 0 }}>Bias</span>
        {parts.length ? <span data-bias-summary style={{ fontSize: 14 }}>{parts.join(" · ")}</span>
          : onWeekly ? <button type="button" className="link-btn" style={{ fontSize: 13 }} onClick={onWeekly} data-bias-set>Not set for {sym || "this instrument"}: set it in the weekly review</button>
            : <span className="nsf-hint">Not set for {sym || "this instrument"}</span>}
        {side != null && <span className="bias-side" style={{ color: side ? C.green : C.amber }}>{side ? "✓ with the trade" : "against the trade"}</span>}
        <button type="button" className="link-btn" style={{ fontSize: 13, marginLeft: "auto" }} aria-expanded={more} onClick={() => setMore(m => !m)} data-bias-more>{more ? "Less" : "Notes, daily & LTF"}</button>
      </div>
      {more && (
        <div className="check-list" style={{ marginTop: 8 }}>
          <BiasLine label="Macro" value={b?.macro} note={b?.macroNote} direction={t.direction} locked empty={`Not set for ${sym || "this instrument"}`} />
          <BiasLine label="Weekly" value={b?.weekly} note={b?.weeklyNote} direction={t.direction} locked empty={`Not set for the week of ${fmtDay(t.date ? weekOf(t.date) : today())}`} />
          <BiasLine label="Daily" value={t.dailyBias} note={t.dailyNote} direction={t.direction} onPick={v => update(t.id, { dailyBias: v })} onNote={v => update(t.id, { dailyNote: v })} placeholder="Daily in one line" />
          <BiasLine label="LTF" value={t.ltfBias} note={t.ltfNote} direction={t.direction} onPick={v => update(t.id, { ltfBias: v })} onNote={v => update(t.id, { ltfNote: v })} placeholder="LTF in one line" />
          {onWeekly && <button type="button" className="link-btn" style={{ fontSize: 12, justifySelf: "start" }} onClick={onWeekly}>Macro &amp; weekly: set in the weekly review</button>}
        </div>
      )}
    </div>
  );
}
function BiasLine({ label, value, note, direction, locked, empty, onPick, onNote, placeholder }) {
  const d = useDraft(note, v => onNote?.(v.trim()));
  const side = sidesWith(value, direction);
  const col = value === "Bullish" ? C.green : value === "Bearish" ? C.red : C.textM;
  return (
    <div className="check-row bias-row" data-bias-row={label}>
      <div className="bias-head">
        <span className="bias-label">{label}</span>
        {locked ? (value ? <Badge color={col}>{value}</Badge> : <span className="nsf-hint">{empty}</span>) : <Toggle label={`${label} bias`} value={value} options={BIAS_OPTS} onChange={onPick} />}
        {side != null && <span className="bias-side" style={{ color: side ? C.green : C.amber }}>{side ? "✓ with the trade" : "against the trade"}</span>}
      </div>
      {locked ? (note ? <span className="bias-note">{note}</span> : null)
        : <input className="nsf-input text bias-input" type="text" aria-label={`${label} in one line`} placeholder={placeholder} {...d} />}
    </div>
  );
}

// One behaviour flag, asked: was it a mistake, or did you have a reason? Early exits also ask what price did next.
function FlagQuestion({ t, f, update }) {
  const label = flagLabel(f), a = flagAnswer(t, f), early = EARLY_FLAGS.has(label);
  const save = (patch) => {
    const answers = { ...(t.flagAnswers || {}) };
    const next = { ...(a ? { a } : {}), ...(answers[label] || {}), ...patch };
    if (next.a) answers[label] = next; else delete answers[label];
    const fields = { flagAnswers: answers };
    // An old "Not a mistake" (or tilt verdict) becomes this answer
    if ((t.dismissedFlags || []).some(x => flagLabel(x) === label)) fields.dismissedFlags = t.dismissedFlags.filter(x => flagLabel(x) !== label);
    if (label === "Tilt re-entry" && "a" in patch) fields.reentryVerdict = patch.a === "yes" ? "tilt" : patch.a === "no" ? "genuine" : undefined;
    update(t.id, fields);
  };
  const why = useDraft(t.flagAnswers?.[label]?.why, v => save({ why: v.trim() }));
  return (
    <div className={cx("flag-q", a)} data-flag={label}>
      <div className="between" style={{ gap: 8, alignItems: "flex-start" }}>
        <div style={{ minWidth: 0 }}>
          <div className="flag-q-title">{flagText(t, f)}</div>
          <div className="nsf-hint" style={{ marginTop: 2 }}>{flagWhy(f)}{a ? "" : " Was it a mistake?"}</div>
        </div>
        {!a && <Badge color={C.amber}>To answer</Badge>}
      </div>
      <div className="row" role="group" aria-label={`${label}: was it a mistake?`} style={{ gap: 6, marginTop: 10, flexWrap: "wrap" }}>
        <Chip className="square" on={a === "yes"} color={C.red} onClick={() => save({ a: a === "yes" ? null : "yes" })}>Yes, it was</Chip>
        <Chip className="square" on={a === "no"} color={C.green} onClick={() => save({ a: a === "no" ? null : "no" })}>No, I had a reason</Chip>
      </div>
      {a === "no" && <Input label="The reason" className="text" {...why} placeholder="What made it the right call?" wrapStyle={{ marginTop: 10 }} />}
      {a && early && (
        <Group label={`After you got out, price…${a === "no" ? " (optional)" : ""}`} style={{ marginTop: 12 }}>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {AFTER_EXIT.map(([k, l]) => <Chip key={k} className="square" on={t.afterExit === k} onClick={() => update(t.id, { afterExit: t.afterExit === k ? undefined : k })}>{l}</Chip>)}
          </div>
        </Group>
      )}
    </div>
  );
}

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
  const allGood = sFlags.filter(f => flagAnswer(t, f) !== "no").length === 0;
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
