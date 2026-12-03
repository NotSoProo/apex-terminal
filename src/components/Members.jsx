import { useEffect, useState } from "react";
import { memberName, suggestPasscode } from "../lib/members.js";
import { LEARN_URL } from "../lib/edition.js";
import { Alert, Btn, Input } from "../ui/kit.jsx";
import { C } from "../ui/theme.js";

// NSF² Learn's students. The admin adds them here, gives one a new passcode or removes one; nobody looks at another
// student's journal. Your own app had members until #84 phase 2: they moved to NSF² Learn.
/** NSF² Learn, Settings → Cloud sync (the admin): the students, add one, give one a new passcode, remove one */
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
    setMsg({ ok: true, text: <>{had ? `${memberName(id)} has a new passcode: the old one no longer works.` : `${memberName(id)} can sign in now.`} Send them the link <b>{window.location.origin}</b> and their passcode <b className="tnum">{pass}</b>. They enter it in Settings → Cloud sync.</> });
    setName(""); setPass("");
  };
  const remove = async (id) => {
    setBusy(true); setMsg(null);
    const r = await ctl.members.remove(id);
    setBusy(false); setRemoving(null);
    setMsg(r.ok ? { ok: true, text: `${memberName(id)} removed. Their data is kept: add them again with the same name to give it back.` } : { ok: false, text: r.error });
  };
  return (
    <div className="inset stack" style={{ gap: 10 }} data-members>
      <div>
        <div className="nsf-stat-label">Students · each with their own journal</div>
        <div className="nsf-hint" style={{ marginTop: 2 }}>Everyone who journals their prop trading in NSF² Learn. Each student sees only their own journal.</div>
      </div>
      {ids.map(id => (
        <div key={id} className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }} data-member={id}>
          <span className="row-title" style={{ flex: "1 1 80px" }}>{memberName(id)}</span>
          {removing === id ? <>
            <span className="nsf-hint">Remove {memberName(id)}? Their data stays.</span>
            <Btn size="sm" variant="danger" onClick={() => remove(id)} disabled={busy}>Remove</Btn>
            <Btn size="sm" variant="quiet" onClick={() => setRemoving(null)}>Keep</Btn>
          </> : <>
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
        <Btn variant="accent" onClick={add} disabled={busy || !name.trim() || pass.length < 12}>{ids.includes(name.trim().toLowerCase()) ? "Set passcode" : "Add student"}</Btn>
      </div>
      {msg && <Alert color={msg.ok ? C.green : C.red} icon={msg.ok ? "check" : "alert"} role="status">{msg.text}</Alert>}
    </div>
  );
}

/** Your app, on a device that was a member's before the students moved to NSF² Learn (#84): where to go now. Their
 *  journal on this device stays as it was; a backup can come along to NSF² Learn (Settings → Your data). */
export function MovedNotice({ onExport }) {
  return (
    <div data-moved-notice><Alert color={C.blue} icon="info" role="status">
      <b>Students now journal in NSF² Learn.</b> This app is Atul's own, so it no longer syncs your journal. Open{" "}
      <a href={LEARN_URL} target="_blank" rel="noopener noreferrer">{LEARN_URL.replace(/^https:\/\//, "")}</a> and sign in with the passcode you get there.
      Your trades on this device are still here: export a backup and restore it in NSF² Learn to bring them along.
      <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
        <Btn size="sm" variant="ghost" icon="download" onClick={onExport}>Export backup</Btn>
      </div>
    </Alert></div>
  );
}
