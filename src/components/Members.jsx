import { useEffect, useState } from "react";
import { fmtClock, istYmd } from "../lib/dates.js";
import { amt } from "../lib/money.js";
import { dayWord, loadMember, suggestPasscode } from "../lib/members.js";
import { Alert, Btn, Card, Input } from "../ui/kit.jsx";
import { C, tone } from "../ui/theme.js";

// Members: people using your app for their own prop trading (Prop only, their own data). You add them here, see them
// on your Prop dashboard, and look at each one's journal read-only. Looking opens it in this same tab (an iPhone
// home-screen app can't share its sign-in with a new browser tab); "Back to mine" returns.
const viewMember = (id) => { window.location.href = `/?view=${encodeURIComponent(id)}`; };
const synced = (iso) => { const ms = Date.parse(iso); return ms > 0 ? `synced ${dayWord(istYmd(ms))} ${fmtClock(ms)}` : null; };

/** Prop dashboard (you, when you have members): each one's week and month, trades to review, open trades, last sync */
export function MembersCard({ ids, passcode, disp }) {
  const [rows, setRows] = useState({});
  const [busy, setBusy] = useState(false);
  const key = ids.join(",");
  useEffect(() => {
    let live = true;
    (async () => {
      const out = {};
      for (const id of key.split(",").filter(Boolean)) out[id] = await loadMember(passcode, id);
      if (live) setRows(out);
    })();
    return () => { live = false; };
  }, [key, passcode]);
  const refresh = async () => {
    setBusy(true);
    const out = {};
    for (const id of ids) out[id] = await loadMember(passcode, id, { fresh: true });
    setRows(out); setBusy(false);
  };
  const m = (n) => amt(n, { ...disp, cur: "$" }, { cur: "$", signed: true });
  return (
    <Card title="Members" sub="Their own prop journals · tap one to look, read-only"
      aside={<Btn size="sm" variant="ghost" icon="refresh" onClick={refresh} disabled={busy}>{busy ? "Loading…" : "Refresh"}</Btn>}>
      <div data-members-card>
        {ids.map(id => {
          const r = rows[id], s = r?.summary;
          const meta = !r ? "Loading…" : r.error ? r.error : s.empty ? `No trades yet${s.updatedAt ? ` · ${synced(s.updatedAt)}` : " · hasn't synced"}`
            : [s.toReview ? `${s.toReview} to review` : "all reviewed", s.open ? `${s.open} open` : null, s.updatedAt ? synced(s.updatedAt) : null].filter(Boolean).join(" · ");
          return (
            <button key={id} type="button" className="list-row member-row" onClick={() => viewMember(id)} data-member-row={id}>
              <div style={{ minWidth: 0, textAlign: "left" }}>
                <div className="row-title">{id}</div>
                <div className="row-meta" style={{ color: s?.toReview ? C.amber : undefined }}>{meta}</div>
              </div>
              {s && !s.empty && (
                <div style={{ textAlign: "right", flex: "none" }}>
                  <div className="tnum" style={{ fontWeight: 650, color: tone(s.week) }}>{m(s.week)}</div>
                  <div className="row-meta">this week · month <span className="tnum" style={{ color: tone(s.month) }}>{m(s.month)}</span></div>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </Card>
  );
}

/** Settings → Cloud sync (you): your members, add one, give one a new passcode, remove one, look at one */
export function MembersPanel({ ctl }) {
  const ids = ctl.info?.members || [];
  const [name, setName] = useState("");
  const [pass, setPass] = useState("");
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(null);
  useEffect(() => { ctl.members.list(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const add = async (e) => {
    e?.preventDefault();
    if (busy || !name.trim() || pass.length < 12) return;
    const id = name.trim().toLowerCase(), had = ids.includes(id);
    setBusy(true); setMsg(null);
    const r = await ctl.members.add(id, pass);
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: r.error });
    setMsg({ ok: true, text: <>{had ? `${id} has a new passcode: the old one no longer works.` : `${id} can sign in now.`} Send them the link <b>{window.location.origin}</b> and their passcode <b className="tnum">{pass}</b>. They enter it in Settings → Cloud sync.</> });
    setName(""); setPass("");
  };
  const remove = async (id) => {
    setBusy(true); setMsg(null);
    const r = await ctl.members.remove(id);
    setBusy(false); setRemoving(null);
    setMsg(r.ok ? { ok: true, text: `${id} removed. Their data is kept: add them again with the same name to give it back.` } : { ok: false, text: r.error });
  };
  return (
    <div className="inset stack" style={{ gap: 10 }} data-members>
      <div>
        <div className="nsf-stat-label">Members · Prop only, each with their own data</div>
        <div className="nsf-hint" style={{ marginTop: 2 }}>People who journal their own prop trading here. You can look at theirs, read-only; they never see yours.</div>
      </div>
      {ids.map(id => (
        <div key={id} className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }} data-member={id}>
          <span className="row-title" style={{ flex: "1 1 80px" }}>{id}</span>
          {removing === id ? <>
            <span className="nsf-hint">Remove {id}? Their data stays.</span>
            <Btn size="sm" variant="danger" onClick={() => remove(id)} disabled={busy}>Remove</Btn>
            <Btn size="sm" variant="quiet" onClick={() => setRemoving(null)}>Keep</Btn>
          </> : <>
            <Btn size="sm" variant="ghost" icon="eye" onClick={() => viewMember(id)}>View</Btn>
            <Btn size="sm" variant="quiet" onClick={() => { setName(id); setPass(suggestPasscode()); setMsg(null); }}>New passcode</Btn>
            <Btn size="sm" variant="quiet" onClick={() => setRemoving(id)}>Remove</Btn>
          </>}
        </div>
      ))}
      {/* Not a <form>: this sits inside Settings' own form, and a form can't hold another */}
      <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "flex-end" }} data-member-add onKeyDown={e => { if (e.key === "Enter" && e.target.tagName === "INPUT") add(e); }}>
        <Input label="Name" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. bhai" wrapStyle={{ flex: "1 1 120px" }} hint="Letters, numbers, - or _" />
        <Input label="Their passcode" value={pass} onChange={e => setPass(e.target.value)} placeholder="12+ characters" wrapStyle={{ flex: "2 1 180px" }}
          hint={<button type="button" className="link-btn" onClick={() => setPass(suggestPasscode())}>Suggest one</button>} />
        <Btn variant="accent" onClick={add} disabled={busy || !name.trim() || pass.length < 12}>{ids.includes(name.trim().toLowerCase()) ? "Set passcode" : "Add member"}</Btn>
      </div>
      {msg && <Alert color={msg.ok ? C.green : C.red} icon={msg.ok ? "check" : "alert"} role="status">{msg.text}</Alert>}
    </div>
  );
}
