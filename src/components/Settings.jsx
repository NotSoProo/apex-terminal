import { useState, useRef } from "react";
import { SYNC_LABELS } from "../lib/cloud.js";
import { DISPLAY_MODES, DISPLAY_NAMES } from "../lib/constants.js";
import { fmtDay, fmtClock } from "../lib/dates.js";
import { USD_INR, fmt } from "../lib/money.js";
import { personalCapital } from "../lib/trades.js";
import { Icon, Btn, Segmented, Alert, Input, Group, Modal } from "../ui/kit.jsx";
import { C, syncColor } from "../ui/theme.js";

export function SettingsModal({ cloudCtl, settings, onSave, hideMode, setHideMode, onClose, onExport, onImport }) {
  const str = (v) => v == null || v === 0 ? "" : String(v);
  const [init] = useState(() => ({
    totalCapital: str(personalCapital(settings)),
    weeklyCeilingPct: str(settings.weeklyCeilingPct),
    fp: str((settings.propSizes || {}).FundingPips), fn: str((settings.propSizes || {}).FundedNext),
    defaultRiskPct: String(settings.defaultRiskPct ?? 1), maxRiskPct: String(settings.maxRiskPct ?? 2.5),
    stopPresets: (settings.stopPresets || [0.25, 0.5, 1]).join(", "),
  }));
  const [s, setS] = useState(init);
  const fileRef = useRef(null);
  const up = (k) => (e) => setS({ ...s, [k]: e.target.value });
  const presets = s.stopPresets.split(",").map(x => parseFloat(x.trim())).filter(x => !isNaN(x) && x > 0).slice(0, 4);
  const riskBad = +s.defaultRiskPct > +s.maxRiskPct;
  // Only send the fields you changed, so a cloud update that landed while this was open isn't overwritten
  const save = () => {
    const ch = (k) => s[k] !== init[k];
    const patch = {}, props = {};
    if (ch("totalCapital")) { const cap = +s.totalCapital || 0; Object.assign(patch, { totalCapital: cap, inrCapital: cap, usdCapital: 0 }); }
    if (ch("weeklyCeilingPct")) patch.weeklyCeilingPct = +s.weeklyCeilingPct || 0;
    if (ch("fp")) props.FundingPips = +s.fp || 0;
    if (ch("fn")) props.FundedNext = +s.fn || 0;
    if (ch("defaultRiskPct")) patch.defaultRiskPct = +s.defaultRiskPct || 1;
    if (ch("maxRiskPct")) patch.maxRiskPct = +s.maxRiskPct || 2.5;
    if (ch("stopPresets")) patch.stopPresets = presets.length ? presets : [0.25, 0.5, 1];
    onSave(patch, props);
    onClose();
  };
  return (
    <Modal title="Settings" eyebrow="NSF² · v3.1" onClose={onClose} footer={<>
      <Btn variant="ghost" size="lg" onClick={onClose} style={{ flex: 1 }}>Cancel</Btn>
      <Btn variant="primary" size="lg" onClick={save} disabled={riskBad} style={{ flex: 2 }}>Save settings</Btn>
    </>}>
      <form onSubmit={(e) => { e.preventDefault(); if (!riskBad) save(); }} className="stack" style={{ gap: 16 }}>
        <h3 className="sub-head" style={{ marginTop: 0 }}>Capital</h3>
        <div className="g2" style={{ gap: 14 }}>
          <Input label="Total capital (₹) · Kite + Offline" type="number" value={s.totalCapital} onChange={up("totalCapital")} placeholder="e.g. 1200000" hint={+s.totalCapital > 0 ? `= ${fmt(+s.totalCapital)}` : "Used for % returns and risk %"} />
          <Input label={<>Weekly loss ceiling (%) <span className="opt">· optional</span></>} type="number" value={s.weeklyCeilingPct} onChange={up("weeklyCeilingPct")} placeholder="e.g. 2" hint={+s.weeklyCeilingPct > 0 && +s.totalCapital > 0 ? `= ${fmt(+s.totalCapital * s.weeklyCeilingPct / 100)} a week` : "Leave empty to hide the card"} />
        </div>

        <h3 className="sub-head">Prop accounts ($)</h3>
        <div className="g2-fixed" style={{ gap: 14 }}>
          <Input label="FundingPips size" type="number" value={s.fp} onChange={up("fp")} placeholder="e.g. 100000" />
          <Input label="FundedNext size" type="number" value={s.fn} onChange={up("fn")} placeholder="e.g. 50000" />
        </div>
        <p className="nsf-hint" style={{ marginTop: -6 }}>Used for risk % on prop trades. Prop P&L converts at a fixed ₹{USD_INR} per $.</p>

        <h3 className="sub-head">Risk per trade</h3>
        <div className="g2-fixed" style={{ gap: 14 }}>
          <Input label="Default risk (%)" type="number" value={s.defaultRiskPct} onChange={up("defaultRiskPct")} placeholder="1" aria-invalid={riskBad} />
          <Input label="Max risk (%)" type="number" value={s.maxRiskPct} onChange={up("maxRiskPct")} placeholder="2.5" aria-invalid={riskBad} />
        </div>
        {riskBad && <Alert color={C.red} role="alert">Default risk can't be higher than max risk.</Alert>}
        <Input label="Quick-stop presets (% from entry)" value={s.stopPresets} onChange={up("stopPresets")} placeholder="0.25, 0.5, 1" hint={`One-tap stop buttons when reviewing a trade. Up to 4 · now: ${presets.length ? presets.map(p => p + "%").join(" · ") : "default"}`} />

        <h3 className="sub-head">Cloud sync</h3>
        <CloudSection ctl={cloudCtl} />

        <h3 className="sub-head">Display</h3>
        <Group label="Show amounts as" hint="Switches instantly. R uses your average risk per trade; % uses the selected account's capital.">
          <Segmented label="Show amounts as" options={DISPLAY_MODES.map(([k]) => [k, DISPLAY_NAMES[k]])} value={hideMode} onChange={setHideMode} />
        </Group>

        <h3 className="sub-head">Backup</h3>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <Btn icon="download" onClick={onExport} style={{ flex: "1 1 160px" }}>Export backup</Btn>
          <Btn icon="upload" onClick={() => fileRef.current?.click()} style={{ flex: "1 1 160px" }}>Restore backup</Btn>
          <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-hidden="true"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) onImport(f); e.target.value = ""; }} />
        </div>
        <p className="nsf-hint" style={{ marginTop: -6 }}>Your data lives in this browser. Export a backup before clearing browser data or switching phones.</p>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function CloudSection({ ctl }) {
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null); // { ok, error?, msg?, choice? }
  const { cloud, sync } = ctl;
  const run = async (fn) => { setBusy(true); const r = await fn(); setBusy(false); setResult(r); if (r?.ok && !r.choice) setPass(""); };
  if (result?.choice) {
    const ch = result.choice;
    return (
      <div className="stack" style={{ gap: 10 }}>
        <Alert color={C.amber} icon="cloud"><b>Both have data.</b> The cloud has {ch.cloudCount} trades{ch.updatedAt ? ` (updated ${fmtDay(ch.updatedAt.slice(0, 10))} ${fmtClock(Date.parse(ch.updatedAt))})` : ""}; this device has {ch.localCount}. Which should every device use from now on?</Alert>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <Btn variant="accent" disabled={busy} onClick={() => run(() => ctl.choose(ch, "cloud"))} style={{ flex: "1 1 180px" }}>Use cloud ({ch.cloudCount})</Btn>
          <Btn disabled={busy} onClick={() => run(() => ctl.choose(ch, "device"))} style={{ flex: "1 1 180px" }}>Use this device ({ch.localCount})</Btn>
        </div>
        <p className="nsf-hint">Tip: export a backup first if you're unsure — the other copy gets overwritten.</p>
      </div>
    );
  }
  if (cloud.enabled) {
    return (
      <div className="stack" style={{ gap: 10 }}>
        <div className="inset row" style={{ gap: 10 }}>
          <span style={{ color: syncColor(sync.state), display: "flex" }}><Icon name="cloud" /></span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{SYNC_LABELS[sync.state]}{sync.state === "ok" && cloud.syncedAt ? ` · ${fmtClock(cloud.syncedAt)}` : ""}</div>
            <div className="nsf-hint">{sync.msg || "Changes upload a second after you make them and download when you open the app."}</div>
          </div>
        </div>
        {result && <Alert color={result.ok ? C.green : C.red} icon={result.ok ? "check" : "alert"} role="status">{result.msg || result.error}</Alert>}
        <div className="row" style={{ flexWrap: "wrap" }}>
          <Btn icon="refresh" disabled={busy || sync.state === "syncing"} onClick={() => { setResult(null); ctl.syncNow(); }} style={{ flex: "1 1 160px" }}>Sync now</Btn>
          <Btn variant="ghost" onClick={() => { ctl.disconnect(); setResult({ ok: true, msg: "Sync turned off on this device. Your data here stays." }); }} style={{ flex: "1 1 160px" }}>Turn off on this device</Btn>
        </div>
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
