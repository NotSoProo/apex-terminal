import { useEffect, useState } from "react";
import { leaveMembers, memberName, suggestPasscode, syncedWord } from "../lib/members.js";
import { Alert, Btn, Icon, Input } from "../ui/kit.jsx";
import { C, cx } from "../ui/theme.js";

// Members: people using your app for their own prop trading (Prop only, their own data). You add them here, give one
// a new passcode or remove one, and look at their journals from the Members tab (next to Personal and Prop).
// In NSF² Learn (onView null) they're the students and the admin only adds, re-keys and removes them: nobody there
// looks at another student's journal.
/** Settings → Cloud sync (you): your members, add one, give one a new passcode, remove one, look at one */
export function MembersPanel({ ctl, onView }) {
  const learn = !onView, who = learn ? "Student" : "Member";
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
    setMsg({ ok: true, text: <>{had ? `${memberName(id)} has a new passcode: the old one no longer works.` : learn ? `${memberName(id)} can sign in now.` : `${memberName(id)} can sign in now, and shows in your Members tab.`} Send them the link <b>{window.location.origin}</b> and their passcode <b className="tnum">{pass}</b>. They enter it in Settings → Cloud sync.</> });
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
        <div className="nsf-stat-label">{learn ? "Students · each with their own journal" : "Members · Prop only, each with their own data"}</div>
        <div className="nsf-hint" style={{ marginTop: 2 }}>{learn ? "Everyone who journals their prop trading in NSF² Learn. Each student sees only their own journal." : "People who journal their own prop trading here. Look at theirs from the Members tab, next to Personal and Prop: read-only, and they never see yours."}</div>
      </div>
      {ids.map(id => (
        <div key={id} className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }} data-member={id}>
          <span className="row-title" style={{ flex: "1 1 80px" }}>{memberName(id)}</span>
          {removing === id ? <>
            <span className="nsf-hint">Remove {memberName(id)}? Their data stays.</span>
            <Btn size="sm" variant="danger" onClick={() => remove(id)} disabled={busy}>Remove</Btn>
            <Btn size="sm" variant="quiet" onClick={() => setRemoving(null)}>Keep</Btn>
          </> : <>
            {onView && <Btn size="sm" variant="ghost" icon="eye" onClick={() => onView(id)}>View</Btn>}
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
        <Btn variant="accent" onClick={add} disabled={busy || !name.trim() || pass.length < 12}>{ids.includes(name.trim().toLowerCase()) ? "Set passcode" : `Add ${who.toLowerCase()}`}</Btn>
      </div>
      {msg && <Alert color={msg.ok ? C.green : C.red} icon={msg.ok ? "check" : "alert"} role="status">{msg.text}</Alert>}
    </div>
  );
}

/** Looking at a member's journal (the Members tab): each of them one tap away, read-only, and when they last synced.
 *  Under the World switch on a computer; above the tab bar on a phone (mobile). The World switch is the way back, so
 *  Back to mine shows only when it can't be: their journal couldn't load, or this device isn't yours (no switch). */
export function MemberBar({ viewing, mobile, onOpen }) {
  const { id: cur, members, error, owner, updatedAt } = viewing;
  // Chips when there's someone to switch to (or the one asked for isn't a member any more); just the name otherwise
  const chips = members.length > 1 || (members.length > 0 && !members.includes(cur));
  return (
    <div className={cx(mobile ? "view-bar" : "view-side", error && "err")} data-viewing={cur}>
      <Icon name={error ? "alert" : "eye"} size={16} />
      {chips ? (
        <div className="view-chips" role="group" aria-label="Members">
          {members.map(id => (
            <button key={id} type="button" className={cx("view-chip", id === cur && "on")} aria-pressed={id === cur} data-member-chip={id}
              onClick={() => id !== cur && onOpen(id)}>{memberName(id)}</button>
          ))}
        </div>
      ) : <b className="view-name">{memberName(cur)}</b>}
      <span className="view-note" role="status" data-view-note>
        {error ? <>Couldn't load {memberName(cur)}'s journal: {error}</>
          : <>Read-only · {updatedAt ? `synced ${syncedWord(updatedAt)}` : "hasn't synced anything yet"}</>}
      </span>
      {(error || !owner) && (
        <div className="view-actions">
          {error && owner && <Btn size="sm" variant="ghost" icon="refresh" onClick={() => window.location.reload()}>Try again</Btn>}
          <Btn size="sm" variant="ghost" onClick={() => leaveMembers()}>Back to mine</Btn>
        </div>
      )}
    </div>
  );
}
