import { useEffect, useRef, useState } from "react";
import { accountName } from "../lib/accounts.js";
import { tradeCapital } from "../lib/capital.js";
import { fmtDay } from "../lib/dates.js";
import { codeOf, labelOf } from "../lib/instruments.js";
import { amt, px } from "../lib/money.js";
import { logEdit } from "../lib/plans.js";
import { GRADES, pendingFlags, reviewGaps } from "../lib/review.js";
import { SETUP_TAGS } from "../lib/constants.js";
import { isV2, pickGrade, SETUPS_V2 } from "../lib/reviewV2.js";
import { allFlagsOf, chartOf, curOf, fmtR, isPropTrade, isUsd, netOf, platformOf, riskPctOf, rOf, shareOf } from "../lib/trades.js";
import { useDraft } from "../ui/hooks.js";
import { Badge, Btn, Icon, IconBtn, Meter } from "../ui/kit.jsx";
import { C, cx, tone } from "../ui/theme.js";
import { FinishBlock } from "./Finish.jsx";
import { KeyCombo } from "./Keys.jsx";

// Review mode (BI1): one trade per screen, the four answers that finish it, then the next one by itself. Keys on a
// laptop: 1–4 grade, s the next setup, y / n draw on liquidity, → or Enter next, ← back, Esc done. Swipe on a phone.
// ids: the trades to review, fixed when it opens (a finished one stays, so Back still finds it); trades: the live list.
const KEYS = [["1–4", "Grade A+ · A · B · C"], ["s", "Next setup"], ["y / n", "Clear draw on liquidity"], ["→ or Enter", "Next trade"], ["←", "Back"], ["Esc", "Close"]];
const ADVANCE_MS = 900;

export function ReviewMode({ ids, start = null, trades, settings, setSettings, capital, dispOf, update, updateAndReflag, onClose, onWeekly }) {
  const [i, setI] = useState(() => Math.max(0, start ? ids.indexOf(start) : 0));
  const [stay, setStay] = useState(null); // the trade you asked to stay on: no moving on by itself
  const byId = new Map(trades.map(t => [t.id, t]));
  const list = ids.map(id => byId.get(id)).filter(Boolean);
  const t = i < list.length ? list[i] : null;
  const done = list.filter(x => !reviewGaps(x).length || x.reviewSkipped).length;
  const go = (n) => { setStay(null); setI(Math.max(0, Math.min(list.length, n))); };
  const next = () => go(i + 1), back = () => go(i - 1);

  // The last answer in: on to the next trade by itself, a moment later (unless you stay)
  const gapsNow = t ? reviewGaps(t).length : -1;
  const prevGaps = useRef({ id: null, n: -1 });
  const [advancing, setAdvancing] = useState(false);
  useEffect(() => {
    const p = prevGaps.current;
    const justDone = t && p.id === t.id && p.n > 0 && gapsNow === 0 && stay !== t.id;
    prevGaps.current = { id: t?.id ?? null, n: gapsNow };
    if (!justDone) return;
    setAdvancing(true);
    const timer = setTimeout(() => { setAdvancing(false); setI(n => n + 1); }, ADVANCE_MS);
    return () => { clearTimeout(timer); setAdvancing(false); };
  }, [t, gapsNow, stay]);

  const headRef = useRef(null);
  // A modal: Tab stays inside it, and focus goes back to where you were (the Review button) when it closes
  const boxRef = useRef(null);
  const trap = (e) => {
    const box = boxRef.current;
    if (!box) return;
    const els = [...box.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(el => el.offsetParent !== null || el === document.activeElement);
    if (!els.length) { e.preventDefault(); return; }
    const first = els[0], last = els[els.length - 1], at = document.activeElement;
    if (!box.contains(at)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    else if (e.shiftKey && at === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
  };
  // Keys and swipes
  const keyRef = useRef(null);
  useEffect(() => {
    keyRef.current = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // a mistake sheet opened from this review sits on top: its keys are its own (Escape closes it, not the review)
      if (document.querySelector(".extras-layer [role=dialog]")) return;
      const tag = e.target?.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable;
      if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
      if (e.key === "Tab") { trap(e); return; }
      if (typing) return;
      // Enter on a button or a link (the chart) does what it says; anywhere else it moves on
      if (e.key === "ArrowRight" || (e.key === "Enter" && !e.target?.closest?.("button, a[href]"))) { e.preventDefault(); next(); return; }
      if (e.key === "ArrowLeft") { e.preventDefault(); back(); return; }
      if (!t) return;
      const g = { 1: 0, 2: 1, 3: 2, 4: 3 }[e.key];
      if (g != null) { e.preventDefault(); update(t.id, isV2(t) ? pickGrade(t, GRADES[g]) : { grade: GRADES[g] }); return; }
      if (e.key === "s") { e.preventDefault(); const tags = isV2(t) ? SETUPS_V2.map(([x]) => x) : SETUP_TAGS, k = tags.indexOf(t.setupTag); update(t.id, { setupTag: tags[(k + 1) % tags.length] }); return; }
      if (e.key === "y" || e.key === "n") { e.preventDefault(); update(t.id, { liquidity: e.key === "y" ? "Yes" : "No" }); }
    };
  });
  useEffect(() => {
    const onKey = (e) => keyRef.current?.(e);
    const was = document.activeElement;
    document.addEventListener("keydown", onKey);
    const ov = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey); document.body.style.overflow = ov;
      // Back where you were, straight away (as the kit's Modal does), so a dialog opened as this one closes (the weekly
      // review from the finish screen) records that as where to return, and keeps focus. Only if nothing else has it.
      const now = document.activeElement;
      if (was?.isConnected && typeof was.focus === "function" && (!now || now === document.body || !now.isConnected)) was.focus({ preventScroll: true });
    };
  }, []);
  const touch = useRef(null);
  const onTouchStart = (e) => { const p = e.touches[0]; touch.current = { x: p.clientX, y: p.clientY }; };
  const onTouchEnd = (e) => {
    const s = touch.current; touch.current = null;
    if (!s) return;
    const p = e.changedTouches[0], dx = p.clientX - s.x, dy = p.clientY - s.y;
    if (Math.abs(dx) > 70 && Math.abs(dy) < 50) { if (dx < 0) next(); else back(); }
  };
  useEffect(() => { headRef.current?.focus({ preventScroll: true }); }, [i]);

  return (
    <div className="qa review-mode" role="dialog" aria-modal="true" aria-label="Review mode" data-review-mode ref={boxRef}>
      <div className="qa-inner" style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px" }}>
        <IconBtn icon="x" label="Close review mode" onClick={onClose} />
        <div style={{ flex: 1 }}><Meter value={list.length ? done / list.length * 100 : 0} label={`${done} of ${list.length} reviewed`} /></div>
        <div className="tnum faint" style={{ fontSize: 13, minWidth: 48, textAlign: "right" }} data-review-pos>{t ? `${i + 1} of ${list.length}` : `${list.length} of ${list.length}`}</div>
      </div>
      <div className="qa-inner review-mode-body" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {t ? <ReviewCard key={t.id} t={t} settings={settings} setSettings={setSettings} capital={capital} disp={dispOf(t)} update={update} updateAndReflag={updateAndReflag} headRef={headRef}
          onNext={next} advancing={advancing} onStay={() => setStay(t.id)} />
          : <ReviewDone list={list} onClose={onClose} onWeekly={onWeekly} onBack={back} headRef={headRef} />}
      </div>
      {t && (
        <div className="qa-inner review-mode-foot">
          <Btn variant="ghost" size="lg" onClick={back} disabled={i === 0}><Icon name="chevL" size={16} />Back</Btn>
          <Btn variant={reviewGaps(t).length ? "ghost" : "primary"} size="lg" onClick={next} data-review-next style={{ flex: 1 }}>{reviewGaps(t).length ? "Later" : i === list.length - 1 ? "Finish" : "Next trade"}<Icon name="chevR" size={16} /></Btn>
        </div>
      )}
      <p className="qa-inner review-keys" aria-hidden="true">{KEYS.map(([k, l]) => <span key={k}><KeyCombo k={k} /> {l}</span>)}</p>
    </div>
  );
}

function ReviewCard({ t, settings, setSettings, capital, disp, update, updateAndReflag, headRef, onNext, advancing, onStay }) {
  const cur = curOf(t), net = netOf(t), r = rOf(t), share = shareOf(t);
  const capOf = tradeCapital(settings, capital), riskPct = riskPctOf(t, capOf), yourRisk = riskPct != null ? riskPct * share : null;
  const money = (n, o) => amt(n, disp, { cur, ...o }); // as the journal shows it: R in R mode, ••• when hidden
  const logged = (f, v) => t.planId ? { [f]: v, edits: logEdit(t.edits, f, v) } : { [f]: v };
  const stopDraft = useDraft(t.stopLoss, v => updateAndReflag(t.id, logged("stopLoss", v)));
  const gaps = reviewGaps(t), pending = pendingFlags(t), chart = chartOf(t.chart), code = codeOf(t);
  const isLong = (t.direction || "Long") === "Long";
  return (
    <article className={cx("review-card", isV2(t, settings) && "is-v2")} data-review-card={t.id}>
      <div className="between" style={{ gap: 12, alignItems: "flex-start" }}>
        <div style={{ minWidth: 0 }}>
          <h2 ref={headRef} tabIndex={-1} className="review-card-title">{labelOf(t)} <Badge color={isLong ? C.green : C.red}>{t.direction}</Badge></h2>
          <div className="row-meta tnum">{code && <>{code} · </>}{accountName(settings, platformOf(t))} · {fmtDay(t.exitDate || t.date, { weekday: "short", day: "numeric", month: "short" })}
            {t.entryTime && t.entryTime !== "00:00" ? ` · ${t.entryTime}` : ""} · {t.qty} @ {px(t.entry, isUsd(t))}{t.exitPrice ? ` → ${px(t.exitPrice, isUsd(t))}` : ""}</div>
        </div>
        <div style={{ textAlign: "right", flexShrink: 0 }}>
          <div className="tnum" style={{ fontSize: 22, fontWeight: 700, color: tone(net) }} data-review-net>{money(net, { signed: true })}</div>
          {disp.mode !== "hidden" && (yourRisk != null || r != null) && <div className="tnum faint" style={{ fontSize: 13 }}>{yourRisk != null ? `risked ${isPropTrade(t) ? `${+yourRisk.toFixed(2)}%` : fmtR(yourRisk, false)}` : ""}{yourRisk != null && r != null ? " → " : ""}{r != null ? <span style={{ color: tone(r) }}>{fmtR(r)}</span> : ""}</div>}
        </div>
      </div>
      {chart && !isV2(t, settings) && (
        <a href={chart.href} target="_blank" rel="noopener noreferrer" className="chart-link review-chart">
          {chart.img ? <img src={chart.img} alt={`Chart for ${labelOf(t)}`} loading="lazy" referrerPolicy="no-referrer" /> : <span className="row" style={{ gap: 6 }}><Icon name="link" size={15} />Open chart</span>}
        </a>
      )}
      <FinishBlock t={t} gaps={gaps} pending={pending.length} allFlags={allFlagsOf(t)} update={update} updateAndReflag={updateAndReflag} stopDraft={stopDraft} setStop={(v) => updateAndReflag(t.id, logged("stopLoss", v))}
        settings={settings} setSettings={setSettings} riskPct={riskPct} yourRisk={yourRisk} share={share} cap={capOf(t)} onNext={null} />
      {advancing && (
        <div className="review-advancing" role="status" data-advancing>
          <span><Icon name="check" size={15} /> Reviewed. Next trade…</span>
          <Btn size="sm" variant="quiet" onClick={onStay}>Stay on this one</Btn>
          <Btn size="sm" variant="accent" onClick={onNext}>Next now</Btn>
        </div>
      )}
    </article>
  );
}

function ReviewDone({ list, onClose, onWeekly, onBack, headRef }) {
  const open = list.filter(x => reviewGaps(x).length && !x.reviewSkipped).length;
  return (
    <div className="review-card review-finished" data-review-finished>
      <h2 ref={headRef} tabIndex={-1} className="review-card-title">{open ? `${list.length - open} of ${list.length} reviewed` : `All ${list.length} reviewed`}</h2>
      <p className="nsf-hint" style={{ margin: "6px 0 18px" }}>{open ? `${open} still ${open === 1 ? "needs" : "need"} an answer or two. They stay in the review bar.` : "That's the day's review done."}</p>
      <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
        <Btn variant="primary" size="lg" onClick={onClose}>Done</Btn>
        {onWeekly && <Btn variant="ghost" size="lg" onClick={onWeekly}>Weekly review</Btn>}
        <Btn variant="quiet" size="lg" onClick={onBack}><Icon name="chevL" size={16} />Back</Btn>
      </div>
    </div>
  );
}
