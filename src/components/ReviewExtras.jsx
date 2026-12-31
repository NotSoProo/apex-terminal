import { useEffect, useMemo, useRef, useState } from "react";
import { store } from "../lib/storage.js";
import { adoptSaved, afterChange, formOf, loadDraft } from "../lib/syncedForm.js";
import { ReviewExtrasCtx as Ctx, useReviewExtras } from "../app/reviewExtrasContext.js";
import { BIAS_MARKET_NAMES, biasArrow } from "../lib/bias.js";
import { addDays, fmtDay, today } from "../lib/dates.js";
import { DAY, MISTAKE, MONTH_WORDS, OLD_MONTH_WORDS, SETUP, dayCheckOf, dayMarkets, listsOf, mistakesOnDay, monthNumbers, newEntryKey,
  setupGaps, setupROf, setupsOnDay } from "../lib/reviewExtras.js";
import { SETUPS_V2 } from "../lib/reviewV2.js";
import { fmtR } from "../lib/trades.js";
import { STUDENT } from "../lib/edition.js";
import { Btn, Card, Chip, Group, IconBtn, Input, Modal, Segmented, Textarea } from "../ui/kit.jsx";
import { C, tone } from "../ui/theme.js";

// The review's additions (#84, Dec 2026; data in lib/reviewExtras.js): mistakes in depth, setups you didn't take, the
// check after the session and the monthly performance review. One provider around the app holds what's open, so the
// review screen, the journal, Review and Quick add can each open the same two sheets.
const stamp = (v) => ({ ...v, completedAt: new Date().toISOString() });

export function ReviewExtrasProvider({ reviews, setReviews, settings, notify, children }) {
  const [sheet, setSheet] = useState(null); // { kind: "mistake", tradeId?, day, key? } | { kind: "setup", day?, key? }
  const value = useMemo(() => ({
    reviews: reviews || {}, lists: listsOf(settings), settings,
    openMistake: (o) => setSheet({ kind: "mistake", ...o }),
    openSetup: (o = {}) => setSheet({ kind: "setup", ...o }),
    save: (key, v) => setReviews(r => ({ ...r, [key]: stamp(v) })),
    remove: (key) => setReviews(r => { const n = { ...r }; delete n[key]; return n; }),
  }), [reviews, setReviews, settings]);
  const close = () => setSheet(null);
  return (
    <Ctx.Provider value={value}>
      {children}
      {/* above review mode and quick add (both full screen), so a mistake can be logged from either */}
      {sheet && <div className="extras-layer">
        {sheet.kind === "mistake" && <MistakeSheet key={sheet.key || "new"} at={sheet} x={value} notify={notify} onClose={close} />}
        {sheet.kind === "setup" && <SetupSheet key={sheet.key || "new"} at={sheet} x={value} notify={notify} onClose={close} />}
      </div>}
    </Ctx.Provider>
  );
}

function Pick({ label, options, value, onChange, color = C.accent }) {
  return (
    <Group label={label}>
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        {options.map(o => <Chip key={o} on={value === o} color={color} onClick={() => onChange(value === o ? "" : o)}>{o}</Chip>)}
      </div>
    </Group>
  );
}

/** Log a mistake (or edit one): on a trade or on the whole day. Yours (synced between your devices), never in the pool. */
function MistakeSheet({ at, x, notify, onClose }) {
  const was = at.key ? x.reviews[at.key] : null;
  const [m, setM] = useState(() => ({ scope: was ? (was.tradeId ? "trade" : "day") : at.tradeId ? "trade" : "day", mistake: was?.mistake || "",
    thought: was?.thought || "", mindset: was?.mindset || "", trigger: was?.trigger || "" }));
  const tradeId = was?.tradeId || at.tradeId || null, day = was?.day || at.day || today();
  const set = (k) => (v) => setM(s => ({ ...s, [k]: v }));
  const save = () => {
    x.save(at.key || newEntryKey(MISTAKE), { day, ...(m.scope === "trade" && tradeId ? { tradeId } : {}), mistake: m.mistake, thought: m.thought.trim(), mindset: m.mindset, trigger: m.trigger });
    notify?.(was ? "Mistake updated" : "Mistake logged"); onClose();
  };
  const dirty = was ? JSON.stringify(m) !== JSON.stringify({ scope: was.tradeId ? "trade" : "day", mistake: was.mistake, thought: was.thought || "", mindset: was.mindset || "", trigger: was.trigger || "" })
    : !!(m.mistake || m.thought || m.mindset || m.trigger);
  return (
    <Modal title={was ? "Edit mistake" : "Log a mistake"} eyebrow={fmtDay(day)} onClose={onClose} width={520}
      unsaved={{ dirty: () => dirty, canSave: () => !!m.mistake, save: () => { if (!m.mistake) return false; save(); return true; } }}
      footer={<>
        {was && <Btn variant="ghost" size="lg" onClick={() => { x.remove(at.key); notify?.("Mistake deleted"); onClose(); }} data-mistake-delete>Delete</Btn>}
        <Btn variant="primary" size="lg" style={{ flex: 2 }} disabled={!m.mistake} onClick={save} data-mistake-save>{was ? "Save changes" : "Save mistake"}</Btn>
      </>}>
      <div className="stack" style={{ gap: 16 }} data-mistake-sheet>
        {tradeId && <Segmented label="About" className="seg-auto" options={[["trade", "This trade"], ["day", "The whole day"]]} value={m.scope} onChange={set("scope")} />}
        <Pick label="The mistake" options={x.lists.mistakes} value={m.mistake} onChange={set("mistake")} color={C.red} />
        <Textarea label="My thought process" rows={3} value={m.thought} onChange={e => set("thought")(e.target.value)} placeholder="What you were thinking when you did it" />
        <Pick label="My mindset" options={x.lists.mindsets} value={m.mindset} onChange={set("mindset")} />
        <Pick label="What set it off" options={x.lists.triggers} value={m.trigger} onChange={set("trigger")} />
        <p className="nsf-hint" style={{ margin: 0 }}>Mistakes stay yours: never in the strategy pool. Edit these lists in Settings → Mistake lists.</p>
      </div>
    </Modal>
  );
}

const OUTCOMES = [["target", "Hit target"], ["stop", "Hit stop"], ["neither", "Neither"]];
/** A setup you didn't take: missed, or chose not to. Never money: it's measured in R from its own prices. */
function SetupSheet({ at, x, notify, onClose }) {
  const was = at.key ? x.reviews[at.key] : null;
  const fresh = { kind: "missed", day: at.day || today(), time: "", book: STUDENT ? "prop" : at.book || "", market: "", setup: "NSS 4H", direction: "", entry: "", stop: "", target: "", why: "", outcome: "" };
  const [s, setS] = useState(() => was ? { ...was, book: was.book || "prop" } : fresh);
  const up = (k) => (v) => setS(p => ({ ...p, [k]: v }));
  const gaps = setupGaps(s), r = setupROf(s);
  const save = () => {
    const { key: _k, completedAt: _c, ...v } = s; // eslint-disable-line no-unused-vars
    x.save(at.key || newEntryKey(SETUP), { ...v, market: v.market.trim().toUpperCase(), why: v.kind === "skipped" ? String(v.why || "").trim() : "" });
    notify?.(was ? "Setup updated" : "Setup saved"); onClose();
  };
  const dirty = JSON.stringify(s) !== JSON.stringify(was ? { ...was, book: was.book || "prop" } : fresh);
  return (
    <Modal title={was ? "Edit setup" : "Setup I didn't take"} eyebrow="Never counts as money" onClose={onClose} width={520}
      unsaved={{ dirty: () => dirty, canSave: () => !gaps.length, save: () => { if (gaps.length) return false; save(); return true; } }}
      footer={<>
        {was && <Btn variant="ghost" size="lg" onClick={() => { x.remove(at.key); notify?.("Setup deleted"); onClose(); }} data-setup-delete>Delete</Btn>}
        <Btn variant="primary" size="lg" style={{ flex: 2 }} disabled={gaps.length > 0} onClick={save} data-setup-save>{was ? "Save changes" : "Save setup"}</Btn>
      </>}>
      <div className="stack" style={{ gap: 14 }} data-setup-sheet>
        <Segmented label="Missed or skipped" className="seg-auto" options={[["missed", "Missed it"], ["skipped", "Chose not to take it"]]} value={s.kind} onChange={up("kind")} />
        {!STUDENT && <Group label="Book"><Segmented label="Book" className="seg-auto" options={[["kite", "Kite"], ["prop", "Prop"]]} value={s.book} onChange={up("book")} /></Group>}
        <div className="g2" style={{ gap: 10 }}>
          <Input label="Market" value={s.market} onChange={e => up("market")(e.target.value)} placeholder="EURUSD" autoCapitalize="characters" data-setup-market />
          <div className="row" style={{ gap: 8 }}>
            <Input label="Day" type="date" value={s.day} max={today()} onChange={e => up("day")(e.target.value)} wrapStyle={{ flex: 1.4 }} />
            <Input label="Time" type="time" value={s.time} onChange={e => up("time")(e.target.value)} wrapStyle={{ flex: 1 }} />
          </div>
        </div>
        <div className="g2" style={{ gap: 10 }}>
          <Group label="Setup"><Segmented label="Setup" className="seg-auto" options={SETUPS_V2.map(([v]) => [v, v])} value={s.setup} onChange={up("setup")} /></Group>
          <Group label="Direction"><Segmented label="Direction" className="seg-auto" options={[["Long", "Long"], ["Short", "Short"]]} value={s.direction} onChange={up("direction")} /></Group>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <Input label="Entry" type="number" value={s.entry} onChange={e => up("entry")(e.target.value)} wrapStyle={{ flex: 1 }} data-setup-entry />
          <Input label="Stop" type="number" value={s.stop} onChange={e => up("stop")(e.target.value)} wrapStyle={{ flex: 1 }} data-setup-stop />
          <Input label="Target" type="number" value={s.target} onChange={e => up("target")(e.target.value)} wrapStyle={{ flex: 1 }} data-setup-target />
        </div>
        {s.kind === "skipped" && <Input label="Why not" value={s.why} onChange={e => up("why")(e.target.value)} placeholder="What made you pass on it" />}
        <Group label="What price did">
          <div className="row" style={{ gap: 6 }}>
            {OUTCOMES.map(([v, l]) => <Chip key={v} className="square" style={{ flex: 1 }} on={s.outcome === v} color={v === "target" ? C.green : v === "stop" ? C.red : C.textM} onClick={() => up("outcome")(s.outcome === v ? "" : v)}>{l}</Chip>)}
          </div>
        </Group>
        <div className="bk-card bk-inset" style={{ padding: "14px 16px" }} data-setup-r>
          <div className="nsf-hint" style={{ margin: 0 }}>It would have made</div>
          <div className="tnum" style={{ fontSize: 28, fontWeight: 600, letterSpacing: "-.03em", color: r == null ? C.textM : tone(r) }}>{r == null ? "—" : fmtR(r)}</div>
          {gaps.length > 0 && <div className="nsf-hint" style={{ margin: "4px 0 0" }}>Still needed: {gaps.join(" · ")}</div>}
        </div>
      </div>
    </Modal>
  );
}

/** On the trade review, opened from its "Mistakes · n" button: the mistakes logged on the trade, then another */
export function TradeMistakes({ t, list }) {
  const x = useReviewExtras();
  if (!x || !list.length) return null;
  return (
    <div className="rv2-card rv2-mistakes" data-trade-mistakes>
      {list.map(m => <MistakeRow key={m.key} m={m} onOpen={() => x.openMistake({ key: m.key })} />)}
      <button type="button" className="rv2-mk rv2-mk-more" onClick={() => x.openMistake({ tradeId: t.id, day: t.exitDate || t.date })} data-log-mistake-more>+ Log another mistake</button>
    </div>
  );
}
function MistakeRow({ m, onOpen, note = null }) {
  return (
    <button type="button" className="rv2-mk" onClick={onOpen} data-mistake={m.key}>
      <span className="rv2-mk-t">{m.mistake}</span>
      <span className="rv2-faint">{[note, m.mindset, m.trigger && m.trigger.toLowerCase()].filter(Boolean).join(" · ") || "Edit"}</span>
    </button>
  );
}

/** A setup you didn't take, as a row (the journal's day, Review → Day): a tap opens it */
export function SetupRow({ s, onOpen }) {
  const r = setupROf(s);
  return (
    <button type="button" className="bk-row setup-row" onClick={onOpen} data-setup-row={s.key}>
      <span className="bk-ic" aria-hidden="true">—</span>
      <span className="f1"><span className="rt">{s.market} <span className="dim">{s.direction}</span> <span className="tag">Not taken</span></span>
        <span className="rs">{[s.setup, s.kind === "skipped" ? "chose not to" : "missed", { target: "hit target", stop: "hit stop", neither: "did neither" }[s.outcome], s.time].filter(Boolean).join(" · ")}</span></span>
      <span className="x tnum b dim">{r == null ? "—" : fmtR(r)}</span>
    </button>
  );
}
const CHOICES = { bias: [["right", "Right"], ["partly", "Partly"], ["wrong", "Wrong"]], dol: [["yes", "Yes"], ["partly", "Partly"], ["no", "No"]],
  scenario: [["main", "My main"], ["other", "The other"], ["neither", "Neither"]], plan: [["yes", "Yes"], ["no", "No"]] };
const pickTone = (v) => v === "right" || v === "yes" ? C.green : v === "wrong" || v === "no" ? C.red : v === "partly" ? C.amber : C.accent;
function Choice({ label, options, value, onChange, data }) {
  return (
    <div className="row" style={{ gap: 6 }} role="group" aria-label={label} data-day-choice={data}>
      {options.map(([v, l]) => <Chip key={v} className="square" style={{ flex: 1, minHeight: 40 }} on={value === v} color={pickTone(v)} onClick={() => onChange(value === v ? "" : v)}>{l}</Chip>)}
    </div>
  );
}

/**
 * A form over one saved, synced entry (the day's check, the month's words): drafts kept field by field on this device,
 * another device's save taken in for every field you haven't touched (lib/syncedForm.js has the rules and the tests).
 */
function useSyncedForm(draftKey, saved, blank) {
  const [start] = useState(() => {
    const l = loadDraft(store.get(draftKey, null), saved, blank);
    store.set(draftKey, afterChange(l.form, l.form, l.touched, saved, blank, l.old).draft); // in today's shape, or gone
    return l;
  });
  const [form, setForm] = useState(start.form);
  const touched = useRef(start.touched), old = useRef(start.old);
  const [hasOld, setHasOld] = useState(!!start.old);
  const savedAt = saved?.completedAt, seen = useRef(savedAt);
  useEffect(() => {
    if (savedAt === seen.current) return;
    seen.current = savedAt;
    if (savedAt) setForm(f => adoptSaved(f, touched.current, saved, blank));
  }, [savedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = (fn) => setForm(f => {
    const next = fn(f), r = afterChange(f, next, touched.current, saved, blank, old.current);
    touched.current = r.touched; store.set(draftKey, r.draft);
    return next;
  });
  const done = () => { store.set(draftKey, null); touched.current = {}; old.current = null; setHasOld(false); };
  const dirty = JSON.stringify(form) !== JSON.stringify(formOf(saved, blank)) || hasOld;
  return { form, change, dirty, done, old: start.old };
}

/** Review → Day: the check after the session (yours only), then the day's setups not taken */
export function DayCheck({ trades = [] }) {
  const x = useReviewExtras();
  const [day, setDay] = useState(today());
  const ids = useMemo(() => new Set(trades.flatMap(t => [t.id, ...(Array.isArray(t.parts) ? t.parts.map(p => p?.id) : [])]).filter(Boolean)), [trades]);
  if (!x) return null;
  return <DayCheckFor key={day} day={day} setDay={setDay} x={x} ids={ids} />;
}
// The day's check as flat fields, the bias one per market ("bias:XAUUSD"), so a draft and another device's save mix
// market by market
const flatDay = (v) => v ? { ...v, ...Object.fromEntries(Object.entries(v.bias || {}).map(([m, a]) => [`bias:${m}`, a])) } : null;
function DayCheckFor({ day, setDay, x, ids }) {
  const saved = dayCheckOf(x.reviews, day);
  const markets = dayMarkets(x.settings, day);
  const blank = { dol: "", scenario: "", plan: "", lesson: "", ...Object.fromEntries([...new Set([...markets.map(m => m.market), ...Object.keys(saved?.bias || {})])].map(m => [`bias:${m}`, ""])) };
  const { form, change, dirty, done } = useSyncedForm(`nsf_day_draft_${day}`, flatDay(saved), blank);
  const f = { ...form, bias: Object.fromEntries(Object.keys(blank).filter(k => k.startsWith("bias:")).map(k => [k.slice(5), form[k]]).filter(([, v]) => v)) };
  const setF = (fn) => change(cur => {
    const nextNested = fn({ ...cur, bias: Object.fromEntries(Object.keys(blank).filter(k => k.startsWith("bias:")).map(k => [k.slice(5), cur[k]])) });
    const { bias, ...rest } = nextNested;
    return { ...rest, ...Object.fromEntries(Object.keys(blank).filter(k => k.startsWith("bias:")).map(k => [k, bias?.[k.slice(5)] || ""])) };
  });
  const setups = setupsOnDay(x.reviews, day), dayMistakes = mistakesOnDay(x.reviews, day, ids);
  const empty = !Object.values(f.bias || {}).some(Boolean) && !f.dol && !f.scenario && !f.plan && !String(f.lesson || "").trim();
  const save = () => { x.save(DAY + day, { bias: f.bias, dol: f.dol, scenario: f.scenario, plan: f.plan, lesson: String(f.lesson || "").trim() }); done(); };
  return <>
    <div className="bk-sh"><h2>After the session</h2>
      <span className="row bk-sh-x" style={{ gap: 2 }}>
        <IconBtn icon="chevL" label="Day before" onClick={() => setDay(addDays(day, -1))} />
        <span className="tnum" style={{ fontSize: 13.5, fontWeight: 600 }} data-day-check-day={day}>{day === today() ? "Today" : fmtDay(day)}</span>
        <IconBtn icon="chevR" label="Next day" disabled={day >= today()} onClick={() => setDay(addDays(day, 1))} />
      </span>
    </div>
    <div className="bk-card day-check" data-day-check={saved ? "saved" : "open"}>
      <div className="stack" style={{ gap: 16, padding: 16 }}>
        <Group label="Was your daily bias right?">
          {markets.length ? markets.map(m => (
            <div key={m.market} className="day-bias-row" data-day-bias={m.market}>
              <span style={{ fontSize: 14 }}>{BIAS_MARKET_NAMES[m.market]} <span style={{ color: m.daily === "Bullish" ? C.green : m.daily === "Bearish" ? C.red : C.textM }}>{biasArrow(m.daily)}</span></span>
              <div><Choice label={`${BIAS_MARKET_NAMES[m.market]} bias`} options={CHOICES.bias} value={f.bias?.[m.market] || ""} onChange={(v) => setF(p => ({ ...p, bias: { ...p.bias, [m.market]: v } }))} /></div>
            </div>
          )) : <p className="nsf-hint" style={{ margin: 0 }}>No daily bias was set {day === today() ? "today" : "that day"} (Bias card, or a trade's review).</p>}
        </Group>
        <Group label="Did price reach your draw on liquidity?"><Choice label="Draw on liquidity" options={CHOICES.dol} value={f.dol} onChange={(v) => setF(p => ({ ...p, dol: v }))} data="dol" /></Group>
        <Group label="Which scenario played out?"><Choice label="Scenario" options={CHOICES.scenario} value={f.scenario} onChange={(v) => setF(p => ({ ...p, scenario: v }))} data="scenario" /></Group>
        <Group label="Did you follow your plan?">
          <Choice label="Followed the plan" options={CHOICES.plan} value={f.plan} onChange={(v) => setF(p => ({ ...p, plan: v }))} data="plan" />
          {f.plan === "no" && <button type="button" className="link-btn" style={{ marginTop: 8, alignSelf: "flex-start" }} onClick={() => x.openMistake({ day })} data-day-mistake>+ Log what went wrong as a mistake</button>}
        </Group>
        {dayMistakes.length > 0 && <Group label="The day's mistakes">
          <div className="rv2 rv2-mistakes-day" data-day-mistakes>{dayMistakes.map(m => <MistakeRow key={m.key} m={m} note={m.tradeId ? "its trade is gone" : null} onOpen={() => x.openMistake({ key: m.key })} />)}</div>
        </Group>}
        <Input label="What today taught you" value={f.lesson} onChange={e => setF(p => ({ ...p, lesson: e.target.value }))} placeholder="One line" data-day-lesson />
        <div className="row" style={{ gap: 10, alignItems: "center" }}>
          <Btn variant={saved && !dirty ? "ghost" : "primary"} onClick={save} disabled={(saved && !dirty) || (!saved && empty)} data-day-save>{saved ? (dirty ? "Save changes" : "Saved") : "Save the day"}</Btn>
          <span className="nsf-hint" style={{ margin: 0 }}>Yours only: never in the strategy pool</span>
        </div>
      </div>
    </div>
    <div className="bk-sh"><h2>Setups not taken</h2><small className="tnum">{setups.length}</small>
      <Btn size="sm" variant="ghost" className="bk-sh-x" icon="plus" onClick={() => x.openSetup({ day })} data-add-setup>Setup I didn't take</Btn></div>
    {setups.length > 0
      ? <div className="bk-card bk-money" data-day-setups>{setups.map(s => <SetupRow key={s.key} s={s} onOpen={() => x.openSetup({ key: s.key })} />)}</div>
      : <p className="nsf-hint" style={{ margin: "0 4px" }}>None {day === today() ? "today" : "that day"}. A setup you missed or passed on goes here, in R, never as money.</p>}
  </>;
}

const pct = (v) => v == null ? "—" : `${Math.round(v * 100)}%`;
/** Review → Month: the month in numbers (worked out), then in your words (replacing the five older questions) */
export function MonthPerformance({ month, trades, onSave }) {
  const x = useReviewExtras();
  if (!x) return null;
  return <MonthPerformanceOf key={month} month={month} trades={trades} x={x} onSave={onSave} />;
}
function MonthPerformanceOf({ month, trades, x, onSave }) {
  const m = monthNumbers(trades, x.reviews, x.settings, month);
  const saved = x.reviews[month] || null;
  const { form, change, dirty, done, old: draftOld } = useSyncedForm(`nsf_review_draft_${month}`, saved, Object.fromEntries(MONTH_WORDS.map(([k]) => [k, ""])));
  // answers to the older questions: saved, or a draft typed before they changed (kept, and saved with the month)
  const oldDraft = draftOld;
  const olderVal = (k) => saved?.[k] || oldDraft?.[k] || "";
  const older = OLD_MONTH_WORDS.filter(([k]) => olderVal(k));
  const top = m.mostOften;
  const hint = { weaknesses: top ? `Hint: ${top.mistake.toLowerCase()}, ${top.n}×${top.trigger ? `, mostly after: ${top.trigger.toLowerCase()}` : ""}` : null };
  const row = (g, label, color, data) => (
    <div className="bk-row" data-rules={data}>
      <span className="f1"><span className="rt">{label} · {g.n}</span>
        <span className="bk-bar" style={{ marginTop: 8 }} aria-hidden="true"><i style={{ width: pct(g.winRate ?? 0), background: color }} /></span>
        <span className="rs tnum">{g.avgR == null ? "no R yet" : `avg ${fmtR(g.avgR)} a trade`}</span></span>
      <span className="x tnum b" style={{ fontSize: 20, color: g.n ? color : C.textM }} data-rules-win>{g.n ? pct(g.winRate) : "—"}</span>
    </div>
  );
  return <>
    <div className="bk-sh"><h2>The numbers</h2></div>
    <div className="bk-tiles month-tiles" data-month-numbers>
      <div className="bk-card month-tile"><span className="lb">Trades</span><b className="tnum" data-month-trades>{m.all.n}</b></div>
      <div className="bk-card month-tile"><span className="lb">Win rate</span><b className="tnum" data-month-win>{pct(m.all.winRate)}</b></div>
      <div className="bk-card month-tile"><span className="lb">Net</span><b className="tnum" style={{ color: m.all.netR == null ? undefined : tone(m.all.netR) }} data-month-net>{m.all.netR == null ? "—" : fmtR(m.all.netR)}</b></div>
      <div className="bk-card month-tile"><span className="lb">Rules followed</span>
        {m.rules.pct == null ? <><b className="bk-none month-none" data-month-rules>No checklists yet</b></> : <>
          <b className="tnum" data-month-rules>{pct(m.rules.pct)}</b>
          <span className="bk-bar" style={{ marginTop: 8 }} aria-hidden="true"><i style={{ width: pct(m.rules.pct), background: "var(--accent)" }} /></span></>}</div>
    </div>
    <p className="nsf-hint" style={{ margin: "0 6px" }}>Rules followed: checklist lines aligned, out of every line answered. Win rate counts breakeven as a win. Net in R, as each trade's R.</p>
    <Card title="Following every rule pays?" sub="Every rule followed: all seven checklist lines aligned (A+ or A)">
      <div className="bk-money" data-rules-card>
        {row(m.followed, "Every rule followed", C.green, "followed")}
        {row(m.missed, "A rule missed", C.red, "missed")}
      </div>
    </Card>
    {!m.mistakes.length ? <p className="nsf-hint" style={{ margin: "0 6px" }} data-month-mistakes-none>No mistakes logged this month.</p> :
    <Card title="Mistakes" sub={m.topTrigger ? `Most common trigger: ${m.topTrigger.trigger.toLowerCase()}, behind ${m.topTrigger.n} of ${m.topTrigger.of}` : null}>
      {m.mistakes.length > 0 && <div className="bk-money" data-month-mistakes>
        {m.mistakes.map(g => (
          <div key={g.mistake} className="bk-row" data-month-mistake={g.mistake}>
            <span className="f1"><span className="rt">{g.mistake} · {g.n}×</span>
              <span className="rs">{[g.trigger && `${g.trigger.toLowerCase()} ${g.triggerN} of ${g.n}`, g.mindset && g.mindset.toLowerCase(), g.onDay && (g.onDay === g.n ? "on the day, not a trade" : `${g.onDay} on the day`), !g.trades && g.onDay < g.n && "not on this month's closed trades"].filter(Boolean).join(" · ") || " "}</span></span>
            <span className="x tnum b" style={{ color: g.costR == null ? C.textM : tone(g.costR) }}>{g.costR == null ? "—" : fmtR(g.costR)}</span>
          </div>
        ))}
      </div>}
    </Card>}
    {!(m.setups.missed.n + m.setups.skipped.n) ? <p className="nsf-hint" style={{ margin: "0 6px" }} data-month-setups-none>No setups logged as not taken this month.</p> :
    <Card title="Setups not taken" sub="What they'd have made, in R">
      {m.setups.missed.n + m.setups.skipped.n > 0 && <div className="bk-money" data-month-setups>
        {[["missed", "Missed"], ["skipped", "Chose not to"]].filter(([k]) => m.setups[k].n).map(([k, l]) => {
          const g = m.setups[k];
          return (
            <div key={k} className="bk-row" data-month-setup={k}>
              <span className="f1"><span className="rt">{l} · {g.n}</span><span className="rs">{[g.target && `${g.target} hit target`, g.stop && `${g.stop} hit stop`, g.neither && `${g.neither} did neither`].filter(Boolean).join(", ")}</span></span>
              <span className="x tnum b dim">{!g.r ? "—" : k === "missed" ? (g.r > 0 ? `${fmtR(g.r)} left` : `${fmtR(-g.r)} avoided`) : g.r < 0 ? `${fmtR(-g.r)} saved` : `${fmtR(g.r)} passed up`}</span>
            </div>
          );
        })}
      </div>}
    </Card>}
    <div className="bk-sh"><h2>In your words</h2></div>
    <form className="stack" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); onSave(month, { ...Object.fromEntries(older.map(([k]) => [k, olderVal(k)])), ...form }); done(); }} data-review-form data-month-words>
      {MONTH_WORDS.map(([k, label, ph]) => <Textarea key={k} label={label} rows={2} value={form[k]} onChange={e => { const v = e.target.value; change(f => ({ ...f, [k]: v })); }} placeholder={hint[k] || ph} />)}
      <div className="row" style={{ gap: 10, alignItems: "center" }}>
        <Btn variant={saved?.completedAt && !dirty ? "ghost" : "primary"} size="lg" type="submit" disabled={!!saved?.completedAt && !dirty} data-review-save>{saved?.completedAt ? (dirty ? "Save changes" : "Saved") : "Save the month"}</Btn>
        {saved?.completedAt && <span className="nsf-hint">Saved {new Date(saved.completedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}{dirty ? " · edited since" : ""}</span>}
      </div>
    </form>
    {older.length > 0 && <Card title="Your earlier answers" sub="From the month's older questions">
      {older.map(([k, l]) => <div key={k} className="list-row" style={{ alignItems: "flex-start" }}><span className="row-title">{l}{!saved?.[k] ? " (a draft, saved with the month)" : ""}</span><span className="row-meta" style={{ whiteSpace: "pre-wrap" }}>{olderVal(k)}</span></div>)}
    </Card>}
  </>;
}
