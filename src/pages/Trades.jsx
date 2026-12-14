import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, useId } from "react";
import { FinishBlock } from "../components/Finish.jsx";
import { ReviewSheets } from "../components/ReviewSheets.jsx";
import { PeriodTabs, RangeBar } from "../components/Period.jsx";
import { TradePlan } from "../components/Plans.jsx";
import { accountName, accountsOf, activeAccounts, isOwnUsd, PROP } from "../lib/accounts.js";
import { useReviewExtras } from "../app/reviewExtrasContext.js";
import { SetupRow } from "../components/ReviewExtras.jsx";
import { journalSetups } from "../lib/reviewExtras.js";
import { overDefault, riskLimits, tradeCapital } from "../lib/capital.js";
import { canCombine, groupSuggestions, groupTrades, ungroup } from "../lib/groups.js";
import { periodRange } from "../lib/periods.js";
import { flagAnswer, GRADES, isPremium, needsReview, pendingFlags, reviewGaps, reviewOn, reviewSinceOf } from "../lib/review.js";
import { isPlan, logEdit } from "../lib/plans.js";
import { OLD_NOTES, SETUP_TAGS } from "../lib/constants.js";
import { gradeOf, isV2, pickGrade, SETUPS_V2 } from "../lib/reviewV2.js";
import { BIAS_MARKET_NAMES, BIAS_OPTS, biasArrow, instrumentOf, leanSides, sidesWith, tradeBias, withBias } from "../lib/bias.js";
import { cmp, today, fmtDay, daysBetween, weekStart as weekOf } from "../lib/dates.js";
import { px, amt } from "../lib/money.js";
import { accountNetOf, chartOf, isUsd, platformOf, curOf, chargesOf, chargesInr, grossOf, netOf, shareOf, usdCostsOf, riskPctOf, rOf, fmtR, plannedRiskOf, isPropTrade, nameOf, closedDate, isClosed, isOpen, scalingFlagsOf, activeFlagsOf, allFlagsOf, flagLabel, flagText } from "../lib/trades.js";

import { Icon, Btn, IconBtn, Chip, Badge, Card, Stat, Alert, Empty, Input, Select, Textarea, Toggle } from "../ui/kit.jsx";
import { useDraft, useIsMobile, useIsWide, usePersisted } from "../ui/hooks.js";
import { C, GRADE_COLORS, cx, tone } from "../ui/theme.js";
import { codeOf, instrumentName, labelOf } from "../lib/instruments.js";

const PAGE_SIZE = 60;

const NONE = [];
const NOOP = () => {};
// Scroll a trade's header to just under the sticky top bar (8px of air), instantly or smoothly
const lineUp = (id, behavior = "auto") => {
  const row = document.querySelector(`[data-trade-id="${id}"]`);
  if (!row) return;
  const bar = document.querySelector(".topbar")?.getBoundingClientRect().bottom || 0;
  const top = row.getBoundingClientRect().top + window.scrollY - Math.max(0, bar) - 8;
  window.scrollTo({ top: Math.max(0, top), behavior });
};


export function Journal({ preset, trades, view, capital, setTrades, reflag, settings, setSettings, disp, udisp, plans, onDelete, onEdit, onAdd, onBias, go, onReviewMode = null, onReviewFilter = null }) {
  // The dashboard's period control, remembered on its own (JR7); opened for a review or for stops, it shows every date
  const [savedPeriod, setSavedPeriod] = usePersisted("nsf_trades_period", "all");
  const [period, setPeriodNow] = useState(() => preset?.reviewOnly || preset?.noStopOnly || preset?.focus ? "all" : savedPeriod);
  const setPeriod = (p) => { setPeriodNow(p); setSavedPeriod(p); };
  const aim = useRef(0); // which "Next to review" tap the page is still lining up for
  const [range, setRange] = usePersisted("nsf_trades_range", { from: "", to: "" });
  const extras = useReviewExtras(); // setups you didn't take, under their day (Dec 2026)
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
  // opened on one trade (a book page's Trades, #84 4b): that one open, lined up under the header
  const [expanded, setExpanded] = useState(preset?.focus || null);
  // Laptop (1100px and wider): the list beside the trade you're on, unless you've turned it off (then trades open in
  // place, as on a phone)
  const wide = useIsWide(), isMobileNow = useIsMobile();
  const [splitOn, setSplitOn] = usePersisted("nsf_split", true);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef(null);
  const filtersId = useId();
  // While Needs review is on, the list is the review: the app's review bar steps aside here (JR5)
  useEffect(() => { onReviewFilter?.(reviewOnly); }, [reviewOnly, onReviewFilter]);
  useEffect(() => () => onReviewFilter?.(false), [onReviewFilter]);

  // Edits apply to the latest list (not the one this screen last drew), and these functions never change, so a
  // trade row redraws only when that trade does.
  const update = useCallback((id, fields) => setTrades(prev => prev.map(t => t.id === id ? { ...t, ...fields } : t)), [setTrades]);
  const updateAndReflag = useCallback((id, fields) => reflag(prev => prev.map(t => t.id === id ? { ...t, ...fields } : t)), [reflag]);
  // A trade you tap open starts at the top of the screen, just under the top bar (#52). Closing the one above it shrinks
  // the page over where you're looking, and the phone keeps the same scroll position, so without this you'd land at the
  // bottom of the trade you tapped.
  const tapped = useRef(preset?.focus || null);
  const toggle = useCallback((id) => { tapped.current = id; setExpanded(e => e === id ? null : id); }, []);
  useLayoutEffect(() => {
    const id = tapped.current;
    tapped.current = null;
    if (!id || id !== expanded) return;
    lineUp(id);
    // Rows that go off-screen stop being drawn and keep a guessed height (content-visibility), so the page above can
    // still shift a frame or two later: aim again once it settles, unless you've started scrolling or typing yourself.
    const n = ++aim.current;
    const yours = ["wheel", "touchstart", "keydown"];
    const stop = () => { aim.current++; off(); };
    const off = () => yours.forEach(e => window.removeEventListener(e, stop));
    yours.forEach(e => window.addEventListener(e, stop, { passive: true }));
    const again = () => { if (aim.current === n) lineUp(id); };
    requestAnimationFrame(() => requestAnimationFrame(again));
    const late = setTimeout(() => { again(); off(); }, 250);
    return () => { clearTimeout(late); off(); };
  }, [expanded]);
  const pick = useCallback((id) => setPicked(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);
  const split = useCallback((groupId) => reflag(prev => ungroup(prev, groupId)), [reflag]);
  const remove = useCallback((t) => { setExpanded(null); onDelete(t); }, [onDelete]);

  // Everything that walks the whole history is remembered (see lastOf): not redone on a redraw (opening a row, a quick
  // grade) or when you come back from the dashboard to the same trades
  const closedTrades = closedIn(trades, view);
  const openCount = openIn(trades, view);
  const limitsOf = limitsFor(settings);
  const { riskPct, made, cap: capMap } = riskMapsOf(trades, settings, capital);
  const overDefault = overDefaultOf(riskPct, limitsOf);
  const plansById = plansOf(trades);
  // Each row in its own currency: ₹ rows as the view shows them, prop rows as % of their own account's size
  const usdDisps = usdDispsOf(udisp, settings, capital);
  // A $ trade's R is against its own account (as review mode and the trade's own R read it), not every prop account added up
  const dispOf = (t) => !isUsd(t) ? disp : usdDisps.get(platformOf(t)) || (view.cur === "$" ? disp : udisp);
  const usdDisp = view.cur === "$" ? disp : udisp;
  const total = (list) => totalOf(list, disp, usdDisp);

  const q = search.trim().toLowerCase();
  const [from, to] = periodRange(period, range);
  const keep = reviewOnly ? expanded : null; // the one you just finished stays in "Needs review" until you close it
  // the daily bias a prop trade needs (#51) is with the settings: a change there changes what needs review
  const list = listOf(closedTrades, q, filterSetup, filterResult, filterFlag, reviewOnly, keep, overRiskOnly, overDefault, noStopOnly, since, from, to, settings?.bias);
  const listTotal = totalFor(list, disp, usdDisp);
  // Split view: the trade picked (or the first on the list) open on the right; a click on the left picks another
  const splitView = wide && splitOn && !selecting && list.length > 0;
  const current = splitView ? list.find(t => t.id === expanded) || list[0] : null;
  // the trade shown is the trade you're on: picked as it shows, so Needs review keeps it while you finish it and the keys
  // act on it (set while drawing, as React allows for a component's own state)
  if (splitView && current && expanded !== current.id) setExpanded(current.id);
  const dayList = daysOf(list);
  const needsReviewCount = reviewCountOf(closedTrades, since, settings?.bias);
  // The chip counts every trade; the review bar counts from the day the daily review began: the chip says both (DB1)
  const dailySince = reviewOn(settings) && !since ? reviewSinceOf(settings) : "";
  const dailyCount = dailySince ? dailyCountOf(closedTrades, dailySince, settings?.bias) : null;
  const { overRiskCount, noStopCount, allFlags } = countsOf(closedTrades, overDefault);
  // Orders that look like one trade split by size limits (manual and pasted ones; Kite and MT5 merge their own)
  const suggestions = suggestionsOf(trades, view, settings.groupDismissed);
  const pickedTrades = picked.size ? closedTrades.filter(t => picked.has(t.id)) : NONE;
  const combineOk = canCombine(pickedTrades.flatMap(t => t.parts || [t]));
  const combine = (ids) => { reflag(prev => groupTrades(prev, ids)); setPicked(new Set()); setSelecting(false); };
  const filtersOn = q || filterSetup !== "All" || filterResult !== "All" || filterFlag !== "All" || reviewOnly || overRiskOnly || noStopOnly || since || period !== "all";
  // How many of the folded filters are on (Needs review and Since show on the bar themselves)
  const activeFilters = [q, filterSetup !== "All", filterResult !== "All", filterFlag !== "All", overRiskOnly, noStopOnly, period !== "all"].filter(Boolean).length;
  const clearFilters = () => { setSearch(""); setFilterSetup("All"); setFilterResult("All"); setFilterFlag("All"); setReviewOnly(false); setOverRiskOnly(false); setNoStopOnly(false); setSince(""); setPeriod("all"); };


  // Keys (AX1): j / k move between trades, Enter opens one, 1–4 grade it, s gives it the next setup, / searches.
  // On the trade you're on: the one with focus, else the open one. Not while typing or with a dialog open.
  const keysRef = useRef(null);
  useEffect(() => {
    keysRef.current = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || selecting) return;
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable || document.querySelector("[role=dialog], .qa")) return;
      if (e.key === "/") { e.preventDefault(); setSearchOpen(true); requestAnimationFrame(() => searchRef.current?.focus()); return; }
      const idOf = (el) => el?.closest?.("[data-trade-row]")?.getAttribute("data-trade-id") || null;
      // split view: ↑ ↓ move to the trade above or below
      if (splitView && (e.key === "ArrowDown" || e.key === "ArrowUp") && !e.target?.closest?.("[role=group], [role=radiogroup]")) {
        const i = list.findIndex(x => x.id === current?.id), n = list[e.key === "ArrowDown" ? i + 1 : i - 1];
        if (!n) return;
        e.preventDefault();
        if (list.indexOf(n) >= limit) setLimit(list.indexOf(n) + 1);
        setExpanded(n.id);
        requestAnimationFrame(() => document.querySelector(`.journal-split-list [data-trade-id="${n.id}"]`)?.scrollIntoView({ block: "nearest" }));
        return;
      }
      const cur = idOf(document.activeElement) || expanded;
      if (e.key === "j" || e.key === "k") {
        const toggles = [...document.querySelectorAll("[data-trade-row] .trade-toggle")];
        if (!toggles.length) return;
        e.preventDefault();
        const at = toggles.findIndex(b => idOf(b) === cur);
        const i = at < 0 ? 0 : e.key === "j" ? Math.min(toggles.length - 1, at + 1) : Math.max(0, at - 1);
        toggles[i].focus(); toggles[i].scrollIntoView({ block: "nearest" });
        // nearest ignores the sticky top bar: a trade moved up to behind it lines up just under it instead
        const bar = document.querySelector(".topbar")?.getBoundingClientRect().bottom || 0;
        if (toggles[i].getBoundingClientRect().top < bar) lineUp(idOf(toggles[i]));
        return;
      }
      const t = cur ? list.find(x => x.id === cur) : null;
      if (!t) return;
      const g = { 1: 0, 2: 1, 3: 2, 4: 3 }[e.key];
      if (g != null) { e.preventDefault(); update(t.id, isV2(t) ? pickGrade(t, GRADES[g]) : { grade: GRADES[g] }); return; }
      if (e.key === "s") { e.preventDefault(); const tags = isV2(t) ? SETUPS_V2.map(([x]) => x) : SETUP_TAGS, k = tags.indexOf(t.setupTag); update(t.id, { setupTag: tags[(k + 1) % tags.length] }); }
    };
  });
  useEffect(() => { const on = (e) => keysRef.current?.(e); document.addEventListener("keydown", on); return () => document.removeEventListener("keydown", on); }, []);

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
  // Split view: Done on the trade on the right picks the next one waiting (else the next down the list)
  const nextAfter = (id) => {
    const i = list.findIndex(t => t.id === id);
    const n = list.slice(i + 1).find(needsReview) || list.slice(0, Math.max(0, i)).find(needsReview) || list[i + 1];
    if (!n) return null;
    return () => {
      const k = list.indexOf(n);
      if (k >= limit) setLimit(k + 1);
      setExpanded(n.id);
      requestAnimationFrame(() => document.querySelector(`.journal-split-list [data-trade-id="${n.id}"]`)?.scrollIntoView({ block: "nearest" }));
    };
  };
  const openNext = () => {
    const i = list.findIndex(t => t.id === nextId);
    if (i < 0) return;
    if (i >= limit) setLimit(i + 1);
    setExpanded(nextId);
    // Rows passed on the way that were never drawn only had a guessed height (content-visibility), so the first aim can
    // land a little off once they're drawn: when the scroll ends, line up again (no movement if it's already right).
    // Only for the latest tap, and not once you scroll or type yourself.
    const n = ++aim.current;
    const go = () => { if (aim.current === n) lineUp(nextId, "smooth"); };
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
  const pickRow = (id) => setExpanded(id);
  // A trade full screen (phone): swipe through the list as it's shown, from that trade
  const fullScreen = onReviewMode ? (id) => onReviewMode(list.map(t => t.id), { start: id, asListed: true }) : null;
  // Group the visible slice by close date
  const shown = list.slice(0, limit);
  const groups = [];
  shown.forEach(t => { const d = closedDate(t); const g = groups[groups.length - 1]; if (g && g.date === d) g.items.push(t); else groups.push({ date: d, items: [t] }); });
  // Setups you didn't take (Dec 2026), under their day: on the book's own journal (Kite, or every prop account), with
  // its dates and setup filter; not under the filters a setup can't answer (result, flags, risk, review, search, Since)
  const propAll = view.id === PROP || (view.kind === "prop" && (view.accounts || []).length >= activeAccounts(settings).filter(a => a.kind === "prop").length);
  const setupBook = view.world === "prop" ? (propAll ? "prop" : null) : view.id === "Kite" || view.id === "All" ? "kite" : null;
  const setupsOn = extras && setupBook && !q && filterResult === "All" && filterFlag === "All" && !reviewOnly && !overRiskOnly && !noStopOnly && !since && !selecting;
  const setupDays = setupsOn ? journalSetups(extras.reviews, setupBook, from, to, filterSetup) : null;
  if (setupDays?.size) {
    // a setup-only day shows where it falls among the days in view (older than the last one shown: once it's reached)
    const oldest = list.length > limit && groups.length ? groups[groups.length - 1].date : "";
    for (const d of setupDays.keys()) if (d >= oldest && !groups.some(g => g.date === d)) groups.push({ date: d, items: [] });
    groups.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }

  return (
    <div className="stack" style={{ gap: 12 }}>
      {suggestions.length > 0 && !selecting && (
        <Card title="Looks like one trade?" sub="Same instrument and direction, entered minutes apart: orders split by size limits are one trade.">
          <div data-suggest="groups">
            {suggestions.slice(0, 3).map(sg => {
              const first = sg.trades[0], times = sg.trades.map(t => t.entryTime).filter(x => x && x !== "00:00");
              return (
                <div key={sg.key} className="list-row" style={{ flexWrap: "wrap" }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="row-title">{labelOf(first)} {first.direction} × {sg.trades.length}</div>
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

      {/* One line before the trades (JR5): Needs review, Filters with how many are on, search behind an icon */}
      <div className="journal-bar" role="toolbar" aria-label="Find trades">
        <Chip on={reviewOnly} onClick={() => setReviewOnly(!reviewOnly)} data-needs-review={needsReviewCount}>Needs review <span className="count">{needsReviewCount}{dailyCount != null && dailyCount !== needsReviewCount ? ` · ${dailyCount} since ${fmtDay(dailySince)}` : ""}</span></Chip>
        {since && <Chip on aria-label={`Remove filter: closed since ${fmtDay(since)}`} onClick={() => setSince("")}>Since {fmtDay(since)} <Icon name="x" size={12} /></Chip>}
        <Btn size="sm" variant={filtersOpen || activeFilters ? "accent" : "ghost"} icon="sliders" aria-expanded={filtersOpen} aria-controls={filtersId} onClick={() => setFiltersOpen(o => !o)} data-filters={activeFilters}>
          Filters{activeFilters ? ` · ${activeFilters}` : ""}
        </Btn>
        <IconBtn icon="search" label="Search trades" aria-expanded={searchOpen || !!q} onClick={() => { setSearchOpen(true); requestAnimationFrame(() => searchRef.current?.focus()); }} className={cx("sm", (searchOpen || q) && "on")} />
        {filtersOn && <Btn size="sm" variant="quiet" icon="x" onClick={clearFilters}>Clear</Btn>}
        <span className="journal-count faint tnum" aria-live="polite">{list.length} trade{list.length !== 1 ? "s" : ""} · {listTotal}</span>
        {wide && <IconBtn icon="layers" label={splitOn ? "Split view on: turn off" : "Split view: the list beside the trade"} aria-pressed={splitOn} onClick={() => setSplitOn(!splitOn)} className={cx("sm", splitOn && "on")} data-split-toggle />}
      </div>
      {(searchOpen || q) && (
        <div className="search" data-search>
          <Icon name="search" size={16} />
          <Input ref={searchRef} aria-label="Search by symbol" placeholder="Search a market or contract" value={search} onChange={e => { setSearch(e.target.value); setLimit(PAGE_SIZE); }} className="compact text" type="search"
            onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); setSearch(""); setSearchOpen(false); } }} />
          <IconBtn icon="x" label="Close search" className="sm" onClick={() => { setSearch(""); setSearchOpen(false); }} />
        </div>
      )}
      {filtersOpen && (
        <div id={filtersId} className="filters-panel" data-filters-panel>
          <PeriodTabs label="Dates" value={period} onChange={(p) => { setPeriod(p); setLimit(PAGE_SIZE); }} />
          {period === "custom" && <RangeBar range={range} setRange={setRange} />}
          <div className="filters">
            <Select aria-label="Filter by setup" className="compact" value={filterSetup} onChange={e => setFilterSetup(e.target.value)} options={[{ value: "All", label: "All setups" }, ...SETUPS_V2.map(([x]) => x), ...SETUP_TAGS.filter(x => !SETUPS_V2.some(([y]) => y === x)), { value: "None", label: "No setup" }]} />
            <Select aria-label="Filter by result" className="compact" value={filterResult} onChange={e => setFilterResult(e.target.value)} options={[{ value: "All", label: "All results" }, { value: "Win", label: "Wins" }, { value: "Loss", label: "Losses" }]} />
            {allFlags.length > 0 && <Select aria-label="Filter by flag" className="compact" value={filterFlag} onChange={e => setFilterFlag(e.target.value)} options={[{ value: "All", label: "All flags" }, ...allFlags]} />}
          </div>
          <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
            <Chip on={noStopOnly} onClick={() => setNoStopOnly(!noStopOnly)}>No stop <span className="count">{noStopCount}</span></Chip>
            <Chip on={overRiskOnly} color={C.amber} onClick={() => setOverRiskOnly(!overRiskOnly)}>Over risk <span className="count">{overRiskCount}</span></Chip>
            <Btn size="sm" variant={selecting ? "accent" : "ghost"} icon="layers" aria-pressed={selecting} onClick={() => { setSelecting(!selecting); setPicked(new Set()); setExpanded(null); }} style={{ marginLeft: "auto" }}>{selecting ? "Done" : "Combine trades"}</Btn>
          </div>
        </div>
      )}
      {selecting && (
        <Alert color={C.blue} icon="layers">
          <b>Pick the orders that were one trade.</b> Same account, instrument and direction. {pickedTrades.length ? `${pickedTrades.length} picked.` : ""}
          <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
            <Btn size="sm" variant="accent" disabled={!combineOk} onClick={() => combine(pickedTrades.flatMap(t => t.parts ? t.parts.map(x => x.id) : [t.id]))}>{pickedTrades.length ? `Combine ${pickedTrades.length} into one trade` : "Combine into one trade"}</Btn>
            {pickedTrades.length >= 2 && !combineOk && <span className="nsf-hint" style={{ alignSelf: "center" }}>Only the same account, instrument and direction can be one trade.</span>}
          </div>
        </Alert>
      )}
      {reviewOnly && onReviewMode && list.some(needsReview) && (
        <div className="review-start" data-review-start>
          <span className="nsf-hint" style={{ margin: 0 }}>{list.filter(needsReview).length} to finish. One per screen is quicker.</span>
          <Btn size="sm" variant="primary" icon="review" onClick={() => onReviewMode(list.filter(needsReview).map(t => t.id))}>Review one by one</Btn>
        </div>
      )}
      {openCount > 0 && <p className="nsf-hint">{openCount} open position{openCount !== 1 ? "s are" : " is"} on the <button type="button" className="link-btn" onClick={() => go("dashboard")}>Dashboard</button> until closed.</p>}

      {list.length === 0 ? (
        <Card><Empty icon="search" title="No trades match" action={<Btn onClick={clearFilters}>Clear filters</Btn>}>Try a different symbol or loosen the filters.</Empty></Card>
      ) : (
        <div className={cx(splitView && "journal-split")} data-split={splitView ? "on" : undefined}>
          <div className={cx(splitView && "journal-split-list")}>
          {groups.map(g => (
            <div key={g.date}>
              <h2 className="day-head">
                <span>{fmtDay(g.date, { weekday: "short", day: "numeric", month: "short", year: g.date.slice(0, 4) !== today().slice(0, 4) ? "numeric" : undefined })}</span>
                {g.items.length > 0 && <span style={{ fontWeight: 600 }}>{total(dayList[g.date])}</span>}
              </h2>
              {g.items.map(t => (
                <TradeRow key={t.id} t={t} setSettings={setSettings} open={!splitView && expanded === t.id} onToggle={splitView ? pickRow : toggle} splitRow={splitView} current={splitView && current?.id === t.id} onFull={isMobileNow ? fullScreen : null} riskPct={riskPct.get(t.id) ?? null} made={made.get(t.id) ?? null} cap={capMap.get(t.id) || 0} selecting={selecting} picked={picked.has(t.id)} onPick={pick} onSplit={split}
                  plan={t.planId ? plansById.get(t.planId) || null : null} candidates={NONE}
                  update={update} updateAndReflag={updateAndReflag} settings={settings} limits={limitsOf(t)} disp={dispOf(t)} onDelete={remove} onEdit={onEdit} onBias={onBias} plans={plans}
                  onNext={expanded === t.id && nextId ? openNext : null} />
              ))}
              {setupDays?.get(g.date)?.length > 0 && <div className="journal-setups" data-journal-setups={g.date}>{setupDays.get(g.date).map(s => <SetupRow key={s.key} s={s} onOpen={() => extras.openSetup({ key: s.key })} />)}</div>}
            </div>
          ))}
          {list.length > limit && <div style={{ textAlign: "center", marginTop: 16 }}><Btn onClick={() => setLimit(limit + PAGE_SIZE)}>Show {Math.min(PAGE_SIZE, list.length - limit)} more</Btn></div>}
          </div>
          {splitView && current && (
            <aside className="journal-split-pane" aria-label={`${labelOf(current)}, open`} data-split-pane={current.id}>
              <TradeRow key={`pane-${current.id}`} t={current} setSettings={setSettings} open onToggle={NOOP} inPane riskPct={riskPct.get(current.id) ?? null} made={made.get(current.id) ?? null} cap={capMap.get(current.id) || 0} selecting={false} picked={false} onPick={pick} onSplit={split}
                plan={current.planId ? plansById.get(current.planId) || null : null} candidates={NONE}
                update={update} updateAndReflag={updateAndReflag} settings={settings} limits={limitsOf(current)} disp={dispOf(current)} onDelete={remove} onEdit={onEdit} onBias={onBias} plans={plans}
                onNext={nextAfter(current.id)} />
            </aside>
          )}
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
  const capOf = tradeCapital(settings, capital), riskPct = new Map(), made = new Map(), cap = new Map();
  for (const t of trades) if (isClosed(t)) { riskPct.set(t.id, riskPctOf(t, capOf)); made.set(t.id, rOf(t)); cap.set(t.id, capOf(t) || 0); }
  return { riskPct, made, cap };
});
const overDefaultOf = lastOf((riskPct, limitsOf) => (t) => overDefault(riskPct.get(t.id) ?? null, limitsOf(t)));
const plansOf = lastOf((trades) => new Map(trades.filter(isPlan).map(p => [p.id, p])));
const usdDispsOf = lastOf((udisp, settings, capital) => new Map(accountsOf(settings).filter(a => a.cur === "$").map(a => [a.id, { ...udisp, cap: isOwnUsd(a) ? capital.of(a.id).now() : a.size || 0 }])));
const listOf = lastOf((closedTrades, q, filterSetup, filterResult, filterFlag, reviewOnly, keep, overRiskOnly, overDefault, noStopOnly, since, from, to) => closedTrades.filter(t => {
  if (q && ![nameOf(t), labelOf(t)].some(x => x.toLowerCase().includes(q))) return false; // the code or the market's name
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
  return {
    overRiskCount: closedTrades.filter(t => overDefault(t) && !isPremium(t)).length,
    noStopCount: closedTrades.filter(t => !(+t.stopLoss > 0)).length,
    allFlags: [...new Set(closedTrades.flatMap(t => activeFlagsOf(t).map(flagLabel)))].sort(),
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
const TradeRow = memo(function TradeRow({ t, open, onToggle, splitRow = false, current = false, inPane = false, onFull = null, riskPct, made = null, cap = 0, plan, candidates, update, updateAndReflag, settings, setSettings, limits = NO_LIMITS, disp, onDelete, onEdit, onBias, onNext = null, plans, selecting, picked, onPick, onSplit }) {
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
  const overDef = overDefault(riskPct, limits);
  const scaled = (t.entryLegs || []).length > 1 || (t.exitLegs || []).length > 1;
  // An exit typed by hand (not an expiry settlement): a guess until a tradebook covers that day (coverage.js)
  const typedExit = t.source === "kite_import" && (t.fillKeys || []).some(k => /^(settle|logged):/.test(k)) && !(t.expiry && t.exitDate && t.exitDate >= t.expiry);
  // traded against the day's bias on its market (#51): said on the trade, not a flag
  const tb = tradeBias(settings, t), againstDaily = tb && leanSides(tb.daily, tb.sign) === false ? BIAS_MARKET_NAMES[tb.market] : null;
  const held = t.exitDate && t.date ? daysBetween(t.date, t.exitDate) : null;
  const name = labelOf(t), code = codeOf(t); // Silver Mini · Nov fut, with SILVERM26NOVFUT underneath (JR1)
  const isLong = (t.direction || "Long") === "Long";
  const v2 = isV2(t, settings), grade = gradeOf(t, settings);
  const logged = (f, v) => t.planId ? { [f]: v, edits: logEdit(t.edits, f, v) } : { [f]: v };
  const stopDraft = useDraft(t.stopLoss, v => updateAndReflag(t.id, logged("stopLoss", v)));
  const targetDraft = useDraft(t.target, v => updateAndReflag(t.id, logged("target", v)));
  const plannedDraft = useDraft(t.plannedTarget, v => update(t.id, { plannedTarget: v }));
  // A prop trade's 1R (#84 3e): from its first stop, else 1% of the account size; you can set it when there's no stop
  const prop = isPropTrade(t), planned = prop ? plannedRiskOf(t) : null;
  const riskDraft = useDraft(t.plannedRisk ?? "", v => update(t.id, { plannedRisk: +v > 0 ? +v : "" }));
  const chart = chartOf(t.chart);
  // Each time the trade opens, More is open if its review is done (you're there for the rest), folded while answers
  // are missing; set as it opens, never while you're answering
  const [more, setMore] = useState(() => gaps.length === 0);
  const [openWas, setOpenWas] = useState(open);
  if (open !== openWas) { setOpenWas(open); if (open) setMore(gaps.length === 0); }
  const isMobile = useIsMobile();
  const moreId = useId();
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
    <article className={cx("trade", open && "open", current && "is-current", inPane && "in-pane")} data-trade-row data-trade-id={t.id} aria-label={`${name}, ${t.direction || "P&L only"}, ${money(net, { signed: true })}`}>
      <div className="trade-head">
        <button type="button" className="trade-toggle" {...(selecting ? { "aria-pressed": !!picked, onClick: () => onPick(t.id) } : splitRow ? { "aria-current": current ? "true" : undefined, onClick: () => onToggle(t.id) } : inPane ? { disabled: true } : { "aria-expanded": open, "aria-controls": bodyId, onClick: () => onToggle(t.id) })}>
          {selecting && <span className={cx("pick-box", picked && "on")} aria-hidden="true">{picked && <Icon name="check" size={14} />}</span>}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <span className="row-title" style={{ marginRight: 2 }}>{name}</span>
              {t.direction ? <Badge color={isLong ? C.green : C.red}>{t.direction}</Badge> : <Badge color={C.textM}>P&amp;L only</Badge>}
              {grade && <Badge color={GRADE_COLORS[grade]}>Grade {grade}</Badge>}
              {t.setupTag && <Badge color={C.textM}>{t.setupTag}</Badge>}
              {parts && <Badge color={C.blue} title="Orders combined into one trade">{parts.length} orders</Badge>}
              {confirmed.length > 0 && <Badge color={C.red} title={confirmed.map(f => flagText(t, f)).join(", ")}>{confirmed.length === 1 ? flagLabel(confirmed[0]) : `${confirmed.length} flags`}</Badge>}
              {pending.length > 0 && <Badge color={C.amber} title={`To answer: ${pending.map(f => flagText(t, f)).join(", ")}`}>{pending.length === 1 ? `${flagLabel(pending[0])}?` : `${pending.length} flags?`}</Badge>}
              {overDef && <Badge color={overMax ? C.red : C.amber}>{riskPct.toFixed(1)}% risk{premium && !overMax ? ` · ${grade}` : ""}</Badge>}
              {scaled && <Badge color={C.blue}>Scaled</Badge>}
              {typedExit && <Badge color={C.textM} title="Typed by hand: replaced by the real exit once a tradebook covers that day" data-typed-exit>Typed exit</Badge>}
              {plan && <Badge color={C.accent} title="Linked to a plan">Planned</Badge>}
              {chart && <Badge color={C.textM} title="Has a chart">Chart</Badge>}
              {againstDaily && <Badge color={C.amber} title={`Against your daily bias on ${againstDaily}`}>Against daily</Badge>}
            </div>
            <div className="row-meta tnum" style={{ marginTop: 4 }}>
              {code && <span data-code>{code} · </span>}{accountName(settings, platformOf(t))}{share < 1 ? ` (${Math.round(share * 100)}% yours)` : ""} · {t.qty} @ {px(t.entry, isUsd(t))}{t.exitPrice ? ` → ${px(t.exitPrice, isUsd(t))}` : ""}{t.entryTime && t.entryTime !== "00:00" ? ` · ${t.entryTime}` : ""}{held ? ` · ${held}d held` : ""}
            </div>
          </div>
          <div style={{ textAlign: "right", flexShrink: 0 }}>
            <div className="tnum" style={{ fontSize: 15, fontWeight: 650, color: tone(net) }} data-made={r == null ? "" : r.toFixed(2)}>{inR && r != null && !prop ? fmtR(r) : money(net, { signed: true })}</div>
            {(riskPct != null || (r != null && !inR)) && disp?.mode !== "hidden" && (
              <div className="tnum" style={{ fontSize: 12, marginTop: 2, color: C.textM }} data-risked={yourRisk == null ? "" : yourRisk.toFixed(2)}>
                {yourRisk != null && <span className="risked-part">risked {prop ? `${+yourRisk.toFixed(2)}%` : fmtR(yourRisk, false)}{r != null && !inR ? " → " : ""}</span>}{r != null && !inR && <span style={{ color: r >= 0 ? C.green : C.red }}>{fmtR(r)}</span>}
              </div>
            )}
          </div>
          {!selecting && !inPane && <Icon name={current ? "chevR" : "chevD"} size={18} style={{ flexShrink: 0 }} />}
        </button>
        {!grade && !v2 && !open && !selecting && (
          <div className="grade-group" role="group" aria-label={`Quick grade ${name}`}>
            <span className="grade-hint">Grade</span>
            {GRADES.map(g => <button key={g} type="button" className="grade-btn" style={{ "--c": GRADE_COLORS[g] }} aria-pressed={false} aria-label={`Grade ${g}`} onClick={() => update(t.id, { grade: g })}>{g}</button>)}
          </div>
        )}
      </div>

      {open && !selecting && (
        <div id={bodyId} className="trade-body">
          {onFull && <button type="button" className="full-btn" onClick={() => onFull(t.id)} data-full-screen><Icon name="expand" size={14} />Full screen · swipe through</button>}
          {/* Finish: the four answers that close the review, first; everything else under More (JR2) */}
          <FinishBlock t={t} gaps={gaps} pending={pending.length} allFlags={allFlags} update={update} updateAndReflag={updateAndReflag} stopDraft={stopDraft} setStop={(v) => updateAndReflag(t.id, logged("stopLoss", v))}
            settings={settings} setSettings={setSettings} riskPct={riskPct} yourRisk={yourRisk} share={share} cap={cap} onNext={onNext} docked={isMobile} />
          <button type="button" className="more-toggle" aria-expanded={more} aria-controls={moreId} onClick={() => setMore(m => !m)} data-more>
            <Icon name="chevD" size={16} style={{ transform: more ? "rotate(180deg)" : undefined }} />
            {more ? "Less" : "More"}<span className="faint">{more ? "" : v2 ? " · bias, risk, chart, details" : " · mistakes, bias, execution, mood, exit, risk, notes"}</span>
          </button>
          {more && <div id={moreId}>
          <div className="review-grid">
            {/* Mistakes, what failed, execution, mood, exit: only what's picked; a tap opens its sheet (#53) */}
            {!v2 && <ReviewSheets t={t} net={net} name={`${name} · ${t.direction || "P&L only"}`} update={update} updateAndReflag={updateAndReflag} />}
            {t.direction && <div className="stack" style={{ gap: 18, minWidth: 0 }}><BiasBlock t={t} settings={settings} setSettings={setSettings} update={update} onBias={onBias} /></div>}
          </div>

          <h3 className="sub-head">Risk</h3>
          <div className="stack" style={{ gap: 12 }}>
            <div className="risk-fields">
              <Input label="Target" type="number" {...targetDraft} placeholder="Your target"
                hint={rrOf(t.target) ? `${rrOf(t.target)}${r != null ? ` · made ${fmtR(r)}` : ""}` : r != null ? `Made ${fmtR(r)} (1R = ${prop ? "the risk planned at entry" : "1% of capital"})` : "Used to spot early exits"} />
              <Input label="Planned target" type="number" {...plannedDraft} placeholder="Your plan"
                hint={rrOf(t.plannedTarget) ? `${rrOf(t.plannedTarget)} planned` : "Reward:risk once the stop is in"} />
              {prop && planned && planned.from !== "stop" && (
                <Input label={<>Planned risk ($) <span className="opt">· 1R for this trade</span></>} type="number" {...riskDraft} placeholder={disp?.mode === "hidden" ? "1% of the account" : String(Math.round(plannedRiskOf({ ...t, plannedRisk: "" })?.amount || 0))}
                  hint={planned.from === "set" ? "Yours. Clear it to go back to 1% of the account" : planned.from === "unsure" ? "The MT5 report had this stop only on the position, so it may have moved after the entry: 1% of the account until you set the risk you planned" : "No stop: 1% of the account size until you set it"} data-planned-risk />
              )}
              {prop && planned?.from === "stop" && <p className="nsf-hint" data-planned-risk-stop>1R = {amt(planned.amount, { ...disp, mode: disp?.mode === "hidden" ? "hidden" : "numbers" }, { cur })}, from the entry to the first stop</p>}
            </div>
            {overDef && (
              <Alert color={overMax ? C.red : C.amber}>
                <b>{share < 1 ? "The position " : ""}{overMax ? `${share < 1 ? "risked" : "Risked"} ${riskPct.toFixed(1)}% — over your ${maxRisk}% max${limits.adds ? ` with ${limits.adds} add${limits.adds > 1 ? "s" : ""}` : ""}.` : `${share < 1 ? "risked" : "Risked"} ${riskPct.toFixed(1)}% — over your ${defRisk}% ${limits.adds ? `(risk per trade + ${limits.adds} add${limits.adds > 1 ? "s" : ""})` : "risk per trade"}.`}</b>{" "}
                {premium ? `Graded ${grade}, so it counts as a premium setup.` : "Was this an A+ setup worth the extra size? If yes, grade it A+. If not, it's a discipline leak."}
              </Alert>
            )}
          </div>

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

          </div>}
          <div className="between" style={{ marginTop: 20, paddingTop: 16, borderTop: `1px solid ${C.border}` }}>
            <span className="nsf-hint">{parts ? `Combined from ${parts.length} orders. Deleting removes all ${parts.length}${parts.some(p => p.source !== "manual") ? " and keeps them out of future imports" : ""}.` : t.source === "kite_import" ? (t.carriedIn ? `Imported from Kite. Opened before your synced history: the entry is Kite's price for the position you carried into ${fmtDay(t.date)}. Upload your tradebook CSV for the exact entry and date. Deleting keeps it out of future imports.` : "Imported from Kite. Deleting keeps it out of future imports.") : t.source === "mt5_import" ? `From the MT5 report${t.positions?.length > 1 ? ` (${t.positions.length} positions)` : ""}. Deleting keeps it out of future imports.` : t.source === "paste" ? `Pasted from the firm's dashboard${t.entryTime ? "" : " (its day only: paste the trade's details for its times)"}; the next MT5 report fills in your original stop. Deleting keeps it out of future pastes.` : "Added manually."}</span>
            <div className="row" style={{ gap: 8 }}>
              {t.source === "manual" && !parts && onEdit && <Btn size="sm" variant="ghost" icon="edit" onClick={() => onEdit(t)}>Edit</Btn>}
              <Btn size="sm" variant="danger" icon="trash" onClick={() => onDelete(t)}>Delete</Btn>
            </div>
          </div>
          {/* phone: Next pinned above the tab bar while any of this trade is on screen (JR4) */}
          {isMobile && onNext && !gaps.length && (
            <div className="next-dock is-docked" data-next-dock>
              <span className="review-status done" style={{ margin: 0 }}><Icon name="check" size={15} />Reviewed</span>
              <Btn variant="accent" onClick={onNext} data-next-review>Next to review<Icon name="chevR" size={15} /></Btn>
            </div>
          )}
        </div>
      )}
    </article>
  );
});

// The trade's bias (#51, #75): the market it reads from (DXY for GBPUSD, the other way round; EURUSD its own), the monthly and weekly as
// they stood on its day, each changeable here from that day on (forgot to change it mid-week? set it from the
// trade's day and every trade since reads it); the daily is asked in Finish. The LTF stays the trade's own.
const biasCol = (v) => v === "Bullish" ? C.green : v === "Bearish" ? C.red : C.textM;
function BiasBlock({ t, settings, setSettings, update, onBias }) {
  const b = tradeBias(settings, t);
  const [more, setMore] = useState(() => !!(t.ltfBias || t.ltfNote || t.dailyBias || t.dailyNote));
  const name = b ? BIAS_MARKET_NAMES[b.market] || b.market : "";
  const set = (patch) => setSettings?.(s => withBias(s, t.date, b.market, patch));
  const side = b ? leanSides(b.daily || b.weekly || b.macro, b.sign) : null;
  return (
    <div role="group" aria-label="Bias" data-bias={b?.market || ""}>
      <div className="row bias-summary" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <span className="nsf-label" style={{ margin: 0 }}>Bias</span>
        {b ? <span data-bias-summary style={{ fontSize: 14 }} className="tnum">{name} · <span style={{ color: biasCol(b.macro) }}>M {biasArrow(b.macro)}</span> <span style={{ color: biasCol(b.weekly) }}>W {biasArrow(b.weekly)}</span> <span style={{ color: biasCol(b.daily) }}>D {biasArrow(b.daily)}</span></span>
          : <span className="nsf-hint">No bias market for {instrumentName(instrumentOf(t)) || "this instrument"}</span>}
        {b && !b.macro && !b.weekly && !b.daily && onBias && t.date >= weekOf(today()) && <button type="button" className="link-btn" style={{ fontSize: 13 }} onClick={onBias} data-bias-set>Set {name} on the Bias card</button>}
        {side != null && <span className="bias-side" style={{ color: side ? C.green : C.amber }}>{side ? "✓ with the trade" : "against the trade"}</span>}
        <button type="button" className="link-btn" style={{ fontSize: 13, marginLeft: "auto" }} aria-expanded={more} onClick={() => setMore(m => !m)} data-bias-more>{more ? "Less" : b ? "Change, notes & LTF" : "LTF"}</button>
      </div>
      {more && (
        <div className="check-list" style={{ marginTop: 8 }}>
          {b && [["Macro", "macro", "macroNote", "Monthly"], ["Weekly", "weekly", "weeklyNote", "Weekly"]].map(([row, k, nk, long]) => (
            <div key={k} className="check-row bias-row" data-bias-row={row}>
              <div className="bias-head">
                <span className="bias-label">{long}</span>
                <Toggle label={`${long} bias for ${name}`} value={b[k]} options={BIAS_OPTS} onChange={v => set({ [k]: v })} />
              </div>
              <span className="bias-note">{b[nk] ? `${b[nk]} · ` : ""}{setSettings ? `A change here counts from ${fmtDay(t.date)} on` : ""}</span>
            </div>
          ))}
          {!b?.daily && t.dailyBias && <BiasLine label="Daily" value={t.dailyBias} note={t.dailyNote} direction={t.direction} locked empty="" />}
          <BiasLine label="LTF" value={t.ltfBias} note={t.ltfNote} direction={t.direction} onPick={v => update(t.id, { ltfBias: v })} onNote={v => update(t.id, { ltfNote: v })} placeholder="LTF in one line" />
          {onBias && <button type="button" className="link-btn" style={{ fontSize: 12, justifySelf: "start" }} onClick={onBias} data-bias-card-link>Monthly &amp; weekly for all seven markets: the Bias card</button>}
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
