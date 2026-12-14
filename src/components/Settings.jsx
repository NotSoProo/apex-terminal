import { DEFAULT_LISTS, listFromText, listsOf } from "../lib/reviewExtras.js";
import { useEffect, useState } from "react";
import { hiddenAccountIds } from "../lib/accounts.js";
import { SYNC_LABELS, cloudError, whoseLabel } from "../lib/cloud.js";
import { presetsOf } from "../lib/trades.js";
import { THESES, THESIS_IDS, thesisLimits } from "../lib/thesis.js";
import { DEFAULT_SETTINGS, DISPLAY_MODES, DISPLAY_NAMES } from "../lib/constants.js";
import { fmtDay, fmtClock, today } from "../lib/dates.js";
import { reviewOn, reviewSinceOf } from "../lib/review.js";
import { fmt } from "../lib/money.js";
import { Icon, Btn, Segmented, Alert, Input, Group, Modal, Textarea } from "../ui/kit.jsx";
import { C, syncColor } from "../ui/theme.js";
import { RestoreBackup } from "./RestoreBackup.jsx";
import { DataTools } from "./DataTools.jsx";
import { showFirstError } from "../ui/focus.js";
import { MembersPanel } from "./Members.jsx";
import { STUDENT } from "../lib/edition.js";
import { memberName } from "../lib/members.js";
import { CapitalToggle } from "./RiskBar.jsx";

export function SettingsModal({ at = null, member = false, cloudCtl, settings, capitalNow, oneR = null, data = null, weekCapital, dayCapital = 0, onSave, hideMode, setHideMode, onClose, onExport, backup, notify, openAccounts, capShown, setCapShown }) {
  const str = (v) => v == null || v === 0 ? "" : String(v);
  const exnessOn = !hiddenAccountIds(settings).length; // archived Exness isn't mentioned (#84)
  const [init] = useState(() => ({
    weeklyCeilingPct: str(settings.weeklyCeilingPct),
    dailyDDLimit: String(+settings.dailyDDLimit > 0 ? +settings.dailyDDLimit : 3), monthlyDDLimit: String(+settings.monthlyDDLimit > 0 ? +settings.monthlyDDLimit : 10),
    defaultRiskPct: String(settings.defaultRiskPct ?? 1), maxRiskPct: String(settings.maxRiskPct ?? 2.5), addRiskPct: str(settings.addRiskPct),
    stopPresets: presetsOf(settings).join(", "),
    maxTradesDay: String(+settings.maxTradesDay > 0 ? +settings.maxTradesDay : 3),
    propMaxTradesDay: String(+settings.propMaxTradesDay > 0 ? +settings.propMaxTradesDay : 3),
    thesisMaxRiskPct: String(thesisLimits(settings).riskPct),
    ...Object.fromEntries(THESIS_IDS.map(id => [`lev_${id}`, str(settings.thesisMaxLev?.[id])])),
    reviewReminder: reviewOn(settings) ? "on" : "off",
    investLevLine: str(settings.investLevLine),
    // the lists a mistake is picked from (Dec 2026): one per line
    ...Object.fromEntries(Object.entries(listsOf(settings)).map(([k, l]) => [`list_${k}`, l.join("\n")])),
  }));
  const [s, setS] = useState(init);
  // Opened at a section (Import's link to Your data): that section in view
  useEffect(() => {
    const id = at === "data" ? "your-data" : at === "investments" ? "investments" : null;
    if (id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "start" }));
  }, [at]);
  const up = (k) => (e) => setS({ ...s, [k]: e.target.value });
  const presets = s.stopPresets.split(",").map(x => parseFloat(x.trim())).filter(x => !isNaN(x) && x > 0).slice(0, 4);
  const riskBad = +s.defaultRiskPct > +s.maxRiskPct;
  // The day's limit can't be bigger than the week's: the week would bind first, and the daily limit says nothing
  const dayAmt = (+s.dailyDDLimit > 0 ? +s.dailyDDLimit : 3) / 100 * dayCapital, weekAmt = +s.weeklyCeilingPct > 0 ? +s.weeklyCeilingPct / 100 * weekCapital : 0;
  const dayOverWeek = weekAmt > 0 && dayCapital > 0 && dayAmt > weekAmt + 0.5;
  const capText = hideMode !== "hidden" && capShown;
  const per = +s.defaultRiskPct > 0 ? +s.defaultRiskPct : 1;
  const add = s.addRiskPct === "" ? per : +s.addRiskPct || 0;
  // Rupees beside a % of your capital only while your capital is shown (ST4); 1R is the sidebar's: at the open (ST3)
  const rupees = hideMode !== "hidden" && capShown && oneR?.amount > 0;
  // Only send the fields you changed, so a cloud update that landed while this was open isn't overwritten
  const commit = () => {
    const ch = (k) => s[k] !== init[k];
    const patch = {};
    if (ch("weeklyCeilingPct")) patch.weeklyCeilingPct = +s.weeklyCeilingPct || 0;
    // your own leverage line on Invest (#84 5): holdings per rupee of yours; empty or 1 or less: none
    if (ch("investLevLine")) patch.investLevLine = +s.investLevLine > 1 ? +s.investLevLine : 0;
    // loss limits (#84 3e): % of the day's base and of capital on the 1st; empty or 0 keeps the default
    if (ch("dailyDDLimit")) patch.dailyDDLimit = +s.dailyDDLimit > 0 ? +s.dailyDDLimit : 3;
    if (ch("monthlyDDLimit")) patch.monthlyDDLimit = +s.monthlyDDLimit > 0 ? +s.monthlyDDLimit : 10;
    if (ch("defaultRiskPct")) patch.defaultRiskPct = +s.defaultRiskPct || 1;
    if (ch("maxRiskPct")) patch.maxRiskPct = +s.maxRiskPct || 2.5;
    if (ch("addRiskPct")) patch.addRiskPct = s.addRiskPct === "" ? "" : Math.max(0, +s.addRiskPct || 0);
    // trades a day: whole numbers, at least 1 (empty or 0 keeps the default of 3)
    const perDay = (v) => Math.max(1, Math.round(+v) || 3);
    if (ch("maxTradesDay")) patch.maxTradesDay = perDay(s.maxTradesDay);
    if (ch("propMaxTradesDay")) patch.propMaxTradesDay = perDay(s.propMaxTradesDay);
    // thesis exposure (#54): risk % if every stop on one idea hits, optional leverage per idea
    if (ch("thesisMaxRiskPct")) patch.thesisMaxRiskPct = +s.thesisMaxRiskPct > 0 ? +s.thesisMaxRiskPct : 2;
    if (THESIS_IDS.some(id => ch(`lev_${id}`))) patch.thesisMaxLev = Object.fromEntries(THESIS_IDS.map(id => [id, +s[`lev_${id}`] > 0 ? +s[`lev_${id}`] : null]));
    if (ch("stopPresets")) { patch.stopPresets = presets.length ? presets : DEFAULT_SETTINGS.stopPresets; patch.stopPresetsRisk = true; } // saved as % risked
    // Turned back on: it counts from today, not from everything that closed while it was off
    if (ch("reviewReminder")) Object.assign(patch, s.reviewReminder === "on" ? { reviewReminder: true, reviewSince: today() } : { reviewReminder: false });
    // an emptied list goes back to the starting one
    if (Object.keys(DEFAULT_LISTS).some(k => ch(`list_${k}`))) patch.reviewLists = Object.fromEntries(Object.keys(DEFAULT_LISTS).map(k => [k, listFromText(s[`list_${k}`])]));
    onSave(patch);
  };
  const save = () => { commit(); onClose(); };
  // Escape, the x or a tap outside with changes typed: ask (Cancel stays an explicit "drop them")
  const unsaved = { dirty: () => JSON.stringify(s) !== JSON.stringify(init), canSave: () => !riskBad, save: () => { if (riskBad) return false; commit(); return true; } };
  // Leaving for Accounts & capital saves what's typed; with a risk that isn't valid you stay, and it says why
  const toAccounts = () => { if (riskBad) { showFirstError(); return; } save(); openAccounts(); };
  return (
    <Modal title="Settings" eyebrow="NSF² · v3.1" onClose={onClose} unsaved={unsaved} footer={<>
      <Btn variant="ghost" size="lg" onClick={onClose} style={{ flex: 1 }}>Cancel</Btn>
      <Btn variant="primary" size="lg" onClick={save} disabled={riskBad} style={{ flex: 2 }}>Save settings</Btn>
    </>}>
      <form onSubmit={(e) => { e.preventDefault(); if (!riskBad) save(); }} className="stack" style={{ gap: 16 }}>
        {member ? <>
          <h3 className="sub-head" style={{ marginTop: 0 }}>Prop accounts</h3>
          <div className="inset between" style={{ flexWrap: "wrap", gap: 10 }}>
            <p className="nsf-hint" style={{ margin: 0, flex: "1 1 200px" }}>Your prop accounts, their rules, payouts and fees live in Accounts &amp; capital.</p>
            <Btn variant="ghost" icon="layers" onClick={toAccounts}>Accounts &amp; capital</Btn>
          </div>
        </> : <>
        <h3 className="sub-head" style={{ marginTop: 0 }}>Capital</h3>
          <div className="inset between" style={{ flexWrap: "wrap", gap: 10 }}>
            <div style={{ minWidth: 0 }}>
              <div className="nsf-stat-label">Capital now · your money</div>
              <CapitalToggle capital={capitalNow} shown={capShown} setShown={setCapShown} hidden={hideMode === "hidden"} compact />
            </div>
            <Btn variant="ghost" icon="layers" onClick={toAccounts}>Accounts &amp; capital</Btn>
          </div>
          <p className="nsf-hint" style={{ marginTop: -6 }}>Starting capital, deposits and withdrawals, prop accounts, payouts and fees live in Accounts &amp; capital.</p>
          <Input label={<>Weekly loss ceiling (%) <span className="opt">· optional</span></>} type="number" value={s.weeklyCeilingPct} onChange={up("weeklyCeilingPct")} placeholder="e.g. 2"
            hint={+s.weeklyCeilingPct > 0 && weekCapital > 0 ? (hideMode === "hidden" || !capShown ? "Of your capital on Monday" : `= ${fmt(weekCapital * s.weeklyCeilingPct / 100)} this week (of your capital on Monday)`) : "Leave empty to hide the card"} />
          <div className="g2-fixed" style={{ gap: 14 }}>
            <Input label="Daily loss limit (%)" type="number" value={s.dailyDDLimit} onChange={up("dailyDDLimit")} placeholder="3" data-daily-limit
              hint={capText && dayCapital > 0 ? `= ${fmt(dayAmt)} today (of your capital at today's start, no pledged margin)` : "Of your capital at the day's start, no pledged margin"} />
            <Input label="Monthly loss limit (%)" type="number" value={s.monthlyDDLimit} onChange={up("monthlyDDLimit")} placeholder="10" data-monthly-limit
              hint="Past 40% of it risk per trade halves, past 70% it quarters" />
          </div>
          {dayOverWeek && <Alert color={C.amber} data-day-over-week>Your daily limit{capText ? ` (${fmt(dayAmt)})` : ""} is bigger than your weekly ceiling{capText ? ` (${fmt(weekAmt)})` : ""}. The week would stop you first.</Alert>}
        </>}

        <h3 className="sub-head">Risk per trade</h3>
        <p className="nsf-hint" style={{ marginTop: -6 }}>{member ? "Each prop account (every phase) can have its own risk per trade, in Accounts & capital (above). These are the defaults for accounts without their own: % of the account's size. 1R = 1%, so 2.5% is 2.5R." : <>Kite, Offline and each prop account (every phase) can have their own risk per trade, changed whenever you like, in Accounts &amp; capital (above). These are the defaults for accounts without their own. 1R = 1% of capital, so 2.5% is 2.5R.</>}</p>
        <div className="g2-fixed" style={{ gap: 14 }}>
          <Input label="Default risk per trade (%)" type="number" value={s.defaultRiskPct} onChange={up("defaultRiskPct")} placeholder="1" aria-invalid={riskBad}
            hint={member ? "Of each prop account's size" : !oneR ? "Of your capital at the open" : rupees ? `= ${fmt(oneR.amount * per)} a trade · 1R today ${fmt(oneR.amount)} (${oneR.name} at the open)` : `Of ${oneR.name}'s capital at the open · 1R = 1%`} />
          <Input label={<>Default per add (%) <span className="opt">· optional</span></>} type="number" value={s.addRiskPct} onChange={up("addRiskPct")} placeholder={String(per)}
            hint={add > 0 ? `Each add risks ${+add.toFixed(2)}% more${!rupees || member ? "" : ` (${fmt(oneR.amount * add)})`}` : "0 = you don't add"} />
          <Input label="Max risk (%)" type="number" value={s.maxRiskPct} onChange={up("maxRiskPct")} placeholder="2.5" aria-invalid={riskBad}
            hint="A single entry over this is flagged red. Each add allows its own share on top." />
        </div>
        {riskBad && <Alert color={C.red} role="alert">Default risk can't be higher than max risk.</Alert>}
        <Input label="Quick-stop presets (% of capital risked)" value={s.stopPresets} onChange={up("stopPresets")} placeholder="0.25, 0.5, 1, 2" hint={`One-tap buttons when reviewing a trade: each sets the stop that risked that much of the account. Up to 4 · now: ${presets.length ? presets.map(p => p + "%").join(" · ") : "default"}`} />

        <h3 className="sub-head">Trades a day</h3>
        <p className="nsf-hint" style={{ marginTop: -6 }}>Past this many in a day, a trade is flagged as overtrading (only the ones past it, in the order you took them). {member ? "All your prop accounts count together." : `Each world has its own day: Kite and Offline count together, prop accounts together.${exnessOn ? " Exness counts on its own." : ""}`}</p>
        <div className="g2-fixed" style={{ gap: 14 }}>
          {!member && <Input label="Personal: Kite & Offline" type="number" inputMode="numeric" min="1" step="1" value={s.maxTradesDay} onChange={up("maxTradesDay")} placeholder="3" />}
          <Input label={member ? "Trades a day" : "Prop: all prop accounts"} type="number" inputMode="numeric" min="1" step="1" value={s.propMaxTradesDay} onChange={up("propMaxTradesDay")} placeholder="3" />
        </div>

        <h3 className="sub-head">Exposure by idea</h3>
        <p className="nsf-hint" style={{ marginTop: -6 }}>Trades leaning the same way on DXY, gold, oil or the Nifty 50 count as one idea: EURUSD and GBPUSD bought and USDJPY sold all lean dollar-down. Take as many trades on an idea as you like: the Dashboard adds up what every open stop on it would lose (a stop at breakeven or better counts nothing) and warns past your limit, here and in the 🔔.</p>
        <div className="g2-fixed" style={{ gap: 14 }}>
          <Input label="Risk on one idea (%)" type="number" value={s.thesisMaxRiskPct} onChange={up("thesisMaxRiskPct")} placeholder="2" hint="If every open stop on it hits. Prop: of your funded accounts together" />
        </div>
        <div className="g2-fixed" style={{ gap: 14 }}>
          {THESIS_IDS.map(id => <Input key={id} label={<>{THESES[id].name} leverage (×) <span className="opt">· optional</span></>} type="number" value={s[`lev_${id}`]} onChange={up(`lev_${id}`)} placeholder="no limit" />)}
        </div>

        {!member && <>
          <h3 className="sub-head" id="investments">Investments</h3>
          <Input label={<>Your leverage line (×) <span className="opt">· optional</span></>} type="number" step="0.1" min="1" value={s.investLevLine} onChange={up("investLevLine")} placeholder="no line" data-invest-lev-line
            hint="On Invest: holdings per rupee of yours. The leverage bar fills toward it, orange past half the way, red past 80%. Never part of your trading risk." />
        </>}

        <h3 className="sub-head">Daily review</h3>
        <Group label="Daily review reminder" hint={s.reviewReminder === "on"
          ? `A bar on every screen until each trade is reviewed: grade, setup, draw on liquidity, your stop and every flag answered. Counting trades closed since ${fmtDay(init.reviewReminder === "on" ? reviewSinceOf(settings) : today())}.`
          : "Off: no bar and no review count on the bell. The Trades page still marks what's left."}>
          <Segmented label="Daily review reminder" options={[["on", "On"], ["off", "Off"]]} value={s.reviewReminder} onChange={(v) => setS({ ...s, reviewReminder: v })} className="seg-auto" />
        </Group>
        <h3 className="sub-head" id="review-lists">Mistake lists</h3>
        <p className="nsf-hint" style={{ marginTop: -4 }}>What you pick from when you log a mistake. One per line; an emptied list goes back to the starting one.</p>
        <div className="g3" data-review-lists>
          <Textarea label="Mistakes" rows={6} value={s.list_mistakes} onChange={up("list_mistakes")} />
          <Textarea label="Mindsets" rows={6} value={s.list_mindsets} onChange={up("list_mindsets")} />
          <Textarea label="Triggers" rows={6} value={s.list_triggers} onChange={up("list_triggers")} />
        </div>

        <h3 className="sub-head">Cloud sync</h3>
        <CloudSection ctl={cloudCtl} backup={backup} />

        <h3 className="sub-head">Display</h3>
        <Group label="Show amounts as" hint={member ? "Switches instantly. R is your unit, 1% of the account's size: +$2,500 on a $100K account reads +2.5R." : "Switches instantly. R is your unit, 1% of the selected account's capital: +₹25K on ₹10L reads +2.5R."}>
          <Segmented label="Show amounts as" options={DISPLAY_MODES.map(([k]) => [k, member && k === "numbers" ? "Dollars" : member && k === "R" ? "R (1% of the account)" : DISPLAY_NAMES[k]])} value={hideMode} onChange={setHideMode} />
        </Group>

        <h3 className="sub-head" id="your-data">Your data</h3>
        {data ? <DataTools {...data} onExport={onExport} backup={backup} notify={notify} member={member} /> : <>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <Btn icon="download" onClick={onExport} style={{ flex: "1 1 160px" }}>Export backup</Btn>
            <RestoreBackup backup={backup} notify={notify} style={{ flex: "1 1 160px" }} />
          </div>
          <p className="nsf-hint" style={{ marginTop: -6 }}>Your data lives in this browser. Export a backup before clearing browser data or switching phones. The cloud also keeps a copy of each day.</p>
        </>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

const nTrades = (n) => `${n} trade${n !== 1 ? "s" : ""}`;
function CloudSection({ ctl, backup }) {
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null); // { ok, error?, msg?, choice? }
  const { cloud, sync, info } = ctl;
  const run = async (fn) => { setBusy(true); const r = await fn(); setBusy(false); setResult(r); if (r?.ok && !r.choice) setPass(""); };
  // The passcode opens a different person's journal from the one on this device: never combined, only swapped
  if (result?.choice?.other) {
    const ch = result.choice;
    return (
      <div className="stack" style={{ gap: 10 }} data-other-journal>
        <Alert color={C.amber} icon="alert" role="alert"><b>This passcode opens {whoseLabel(ch.theirs)}</b>{ch.data ? ` (${nTrades(ch.cloudCount)})` : ", which is empty so far"}. This device holds {whoseLabel(ch.mine)} ({nTrades(ch.localCount)}). Two people's journals are never combined, and nothing has been uploaded.</Alert>
        <Btn variant="ghost" icon="download" disabled={busy} onClick={() => run(() => ctl.choose(ch, "swap"))}>Switch this device to {whoseLabel(ch.theirs)}</Btn>
        <Btn variant="accent" disabled={busy} onClick={() => setResult(null)}>Cancel, keep {whoseLabel(ch.mine)}</Btn>
        <p className="nsf-hint">Switching replaces what's on this device with theirs. A backup file of this device's journal downloads first.</p>
      </div>
    );
  }
  if (result?.choice) {
    const ch = result.choice;
    return (
      <div className="stack" style={{ gap: 10 }}>
        <Alert color={C.amber} icon="cloud"><b>Both have data.</b> {ch.whose ? <>This passcode opens <b>{whoseLabel(ch.whose)}</b>. </> : null}The cloud has {ch.cloudCount} trades{ch.updatedAt ? ` (updated ${fmtDay(ch.updatedAt.slice(0, 10))} ${fmtClock(Date.parse(ch.updatedAt))})` : ""}; this device has {ch.localCount}. How should they come together?</Alert>
        <Btn variant="accent" icon="check" disabled={busy} onClick={() => run(() => ctl.choose(ch, "merge"))}>Combine both (recommended)</Btn>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <Btn variant="ghost" disabled={busy} onClick={() => run(() => ctl.choose(ch, "cloud"))} style={{ flex: "1 1 180px" }}>Use cloud only ({ch.cloudCount})</Btn>
          <Btn variant="ghost" disabled={busy} onClick={() => run(() => ctl.choose(ch, "device"))} style={{ flex: "1 1 180px" }}>Use this device only ({ch.localCount})</Btn>
        </div>
        <p className="nsf-hint">Combine keeps every trade, fill and review from both, and uses the cloud's settings. The other two overwrite one side, so export a backup first if you pick them.</p>
      </div>
    );
  }
  if (cloud.enabled) {
    const u = info?.usage;
    return (
      <div className="stack" style={{ gap: 10 }}>
        <div className="inset row" style={{ gap: 10 }}>
          <span style={{ color: syncColor(sync.state), display: "flex" }}><Icon name="cloud" /></span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{SYNC_LABELS[sync.state]}{sync.state === "ok" && cloud.syncedAt ? ` · ${fmtClock(cloud.syncedAt)}` : ""}</div>
            <div className="nsf-hint">{sync.msg || "Changes upload a few seconds after you stop editing (or when you leave the app) and download when you open it. If two devices changed things at once, both sets of changes are kept."}</div>
          </div>
        </div>
        {u && (
          <div className="nsf-hint" style={{ color: u.stopped ? C.red : u.slow ? C.amber : undefined }}>
            Free cloud use, last 30 days: <b className="tnum">{u.writes30.toLocaleString("en-IN")}</b> of {u.allowance.toLocaleString("en-IN")} writes
            {u.reads30 != null && <>, about <b className="tnum">{u.reads30.toLocaleString("en-IN")}</b> of {(u.readAllowance || 10000).toLocaleString("en-IN")} reads</>}.
            {u.stopped ? " Uploads are paused until older days drop out of the 30 days; your data stays safe on each device." : u.slow ? " Syncing is being spaced out to stay inside the free limits." : ""}
          </div>
        )}
        {info?.role === "member" && <p className="nsf-hint" style={{ margin: 0 }} data-member-of>Signed in as <b>{memberName(info.member)}</b>: your own journal, Prop only.</p>}
        {STUDENT && info?.role === "owner" && ctl.members && <MembersPanel ctl={ctl} />}
        {sync.state === "auth" && <UpdatePasscode ctl={ctl} onDone={setResult} />}
        {result && <Alert color={result.ok ? C.green : C.red} icon={result.ok ? "check" : "alert"} role="status">{result.msg || result.error}</Alert>}
        <div className="row" style={{ flexWrap: "wrap" }}>
          <Btn icon="refresh" disabled={busy || sync.state === "syncing"} onClick={() => { setResult(null); ctl.syncNow(); }} style={{ flex: "1 1 160px" }}>Sync now</Btn>
          <Btn variant="ghost" onClick={() => { ctl.disconnect(); setResult({ ok: true, msg: "Sync turned off on this device. Your data here stays." }); }} style={{ flex: "1 1 160px" }}>Turn off on this device</Btn>
        </div>
        <CloudBackups ctl={ctl} backup={backup} />
      </div>
    );
  }
  return (
    <div className="stack" style={{ gap: 10 }}>
      <p className="nsf-hint" style={{ fontSize: 13 }}>Keep the same trades on your phone and computer. Data is stored privately in your own Vercel account.</p>
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <Input label="Passcode" type="password" className="text" autoComplete="current-password" value={pass} onChange={e => setPass(e.target.value)} placeholder="Your sync passcode" wrapStyle={{ flex: "1 1 200px" }} aria-invalid={result && !result.ok}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (pass && !busy) run(() => ctl.connect(pass)); } }} />
        <Btn variant="accent" icon="cloud" disabled={!pass || busy} onClick={() => run(() => ctl.connect(pass))}>{busy ? "Connecting…" : "Connect"}</Btn>
      </div>
      {result && <Alert color={result.ok ? C.green : C.red} icon={result.ok ? "check" : "alert"} role={result.ok ? "status" : "alert"}>{result.msg || result.error}</Alert>}
    </div>
  );
}

// The cloud keeps how your data looked at the end of each day you used the app. Bringing one back is two steps,
// like restoring a backup file, and what it replaces downloads first.
function CloudBackups({ ctl, backup }) {
  const [days, setDays] = useState(null); // null until loaded
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [pending, setPending] = useState(null); // { day, data, trades }
  const nice = (d) => fmtDay(d, { day: "numeric", month: "short", year: "numeric" });
  const load = async () => {
    setBusy(true); setErr("");
    const r = await ctl.loadBackups();
    setBusy(false);
    if (r.status === 200) setDays(r.days || []); else setErr(cloudError(r));
  };
  const pick = async (day) => {
    setBusy(true); setErr("");
    const r = await ctl.readBackup(day);
    setBusy(false);
    if (r.status === 200 && r.data) setPending({ day, data: r.data, trades: (r.data.trades || []).length }); else setErr(cloudError(r));
  };
  if (days === null) {
    return (
      <div className="stack" style={{ gap: 8 }}>
        <Btn variant="quiet" icon="calendar" disabled={busy} onClick={load} style={{ alignSelf: "flex-start" }}>{busy ? "Loading…" : "Daily cloud backups"}</Btn>
        {err && <Alert color={C.red} role="alert">{err}</Alert>}
      </div>
    );
  }
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="nsf-hint">{days.length ? "End-of-day copies kept in the cloud. Pick a day to bring it back." : "No daily copies yet. The first one appears the day after your first sync."}</div>
      {days.length > 0 && (
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          {days.slice(0, 30).map(d => <Btn key={d} size="sm" variant="ghost" disabled={busy} onClick={() => pick(d)}>{fmtDay(d, { day: "numeric", month: "short" })}</Btn>)}
        </div>
      )}
      {err && <Alert color={C.red} role="alert">{err}</Alert>}
      {pending && (
        <Alert color={C.amber} role="alert">
          <b>Go back to {nice(pending.day)}?</b> That copy has {pending.trades} trade{pending.trades !== 1 ? "s" : ""}. It replaces your data on this device and in the cloud. A copy of what you have now downloads first, so you can undo this.
          <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
            <Btn size="sm" variant="accent" onClick={() => { backup.apply(pending.data); setPending(null); }}>Bring back {nice(pending.day)}</Btn>
            <Btn size="sm" variant="ghost" onClick={() => setPending(null)}>Cancel</Btn>
          </div>
        </Alert>
      )}
    </div>
  );
}

// When APP_PASSCODE changes in Vercel, a connected device just needs the new one (no disconnect, nothing re-merged)
function UpdatePasscode({ ctl, onDone }) {
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  // On success this form goes away (the passcode works again), so the confirmation is shown by the section around it
  const run = async () => { setBusy(true); const r = await ctl.updatePasscode(pass); setBusy(false); if (r.ok) onDone(r); else setResult(r); };
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <Input label="New passcode" type="password" className="text" autoComplete="current-password" value={pass} onChange={e => setPass(e.target.value)} wrapStyle={{ flex: "1 1 200px" }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (pass && !busy) run(); } }} />
        <Btn variant="accent" disabled={!pass || busy} onClick={run}>{busy ? "Checking…" : "Update passcode"}</Btn>
      </div>
      {result && <Alert color={result.ok ? C.green : C.red} role={result.ok ? "status" : "alert"}>{result.msg || result.error}</Alert>}
    </div>
  );
}
