import { createContext, useContext, useEffect, useRef, useId, useState } from "react";
import { showFirstError } from "./focus.js";
import { C, cx } from "./theme.js";

const ICONS = {
  minus: <path d="M6 12h12" />,
  plus: <path d="M12 5v14M5 12h14" />,
  more: <><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></>,
  book: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z" /><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" /></>,
  expand: <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />,
  x: <path d="M18 6 6 18M6 6l12 12" />,
  chevL: <path d="m15 18-6-6 6-6" />,
  chevR: <path d="m9 18 6-6-6-6" />,
  upRight: <><path d="M7 17 17 7" /><path d="M9 7h8v8" /></>,
  downRight: <><path d="m7 7 10 10" /><path d="M17 9v8H9" /></>,
  chevD: <path d="m6 9 6 6 6-6" />,
  grid: <><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>,
  list: <path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  calc: <><rect x="4" y="2" width="16" height="20" rx="2.5" /><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h.01M16 19h.01" /></>,
  upload: <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />,
  download: <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />,
  sliders: <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />,
  calendar: <><rect x="3" y="4" width="18" height="18" rx="2.5" /><path d="M16 2v4M8 2v4M3 10h18" /></>,
  review: <><rect x="8" y="2" width="8" height="4" rx="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /><path d="m9 14 2 2 4-4" /></>,
  eye: <><path d="M2 12s3.5-8 10-8 10 8 10 8-3.5 8-10 8S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
  eyeOff: <path d="M9.9 4.2A10 10 0 0 1 12 4c6.5 0 10 8 10 8a17 17 0 0 1-2.2 3.2M6.6 6.6C3.6 8.6 2 12 2 12s3.5 8 10 8a9.7 9.7 0 0 0 5.4-1.6M14.1 14.1A3 3 0 1 1 9.9 9.9M2 2l20 20" />,
  trash: <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6" />,
  edit: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></>,
  check: <path d="M20 6 9 17l-5-5" />,
  alert: <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01" />,
  shield: <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></>,
  file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h5" /></>,
  refresh: <><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></>,
  info: <><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></>,
  bell: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>,
  layers: <><path d="m12 2 10 5-10 5L2 7z" /><path d="m2 17 10 5 10-5M2 12l10 5 10-5" /></>,
  undo: <><path d="M3 7v6h6" /><path d="M21 17a9 9 0 0 0-15-6.7L3 13" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></>,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  zap: <path d="M13 2 3 14h9l-1 8 10-12h-9z" />,
  link: <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />,
  cloud: <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />,
  // the new layout's tabs and rail (#84 4a)
  today: <><rect x="3.5" y="5" width="17" height="15.5" rx="3.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  bars: <path d="M4 20h16M7 16v-5M12 16V7M17 16V8" />,
  kite: <><path d="M12 2.8l6.5 7.2L12 21.2 5.5 10z" /><path d="M5.5 10h13M12 2.8v18.4" /></>,
  bank: <path d="M3 20.5h18M3.5 9.5 12 4l8.5 5.5M6.5 10.5v7M10.5 10.5v7M13.5 10.5v7M17.5 10.5v7" />,
  checklist: <><path d="M10 6.5h10M10 12h10M10 17.5h10M3.8 6.6l1.4 1.4 2.6-2.8M3.8 12.1l1.4 1.4 2.6-2.8" /><circle cx="5.5" cy="17.5" r="1.3" /></>,
  ledger: <><rect x="5" y="3.5" width="14" height="17" rx="3" /><path d="M9 8.5h6M9 12.5h6M9 16.5h3" /></>,
  students: <><path d="M2.5 9.5 12 5l9.5 4.5L12 14z" /><path d="M6.5 11.6V16c0 1.4 2.5 3 5.5 3s5.5-1.6 5.5-3v-4.4M21.5 9.5v5" /></>,
  data: <><ellipse cx="12" cy="6" rx="7.5" ry="2.8" /><path d="M4.5 6v12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8" /></>,
  options: <path d="M3 19h18M4 15.5h6l8.5-9M14.5 6.5h4v4" />,
  cloudOff: <><path d="M2 2l20 20" /><path d="M5.8 5.8A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.3-.2M21.5 15.5A4.5 4.5 0 0 0 17.5 10h-1.8A7 7 0 0 0 10 5.1" /></>,
};
// NSF² mark: an "N" drawn as two candles joined by a rising stroke, with the "squared" dot
export const Logo = ({ size = 32 }) => (
  <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" focusable="false" style={{ display: "block", flexShrink: 0 }}>
    <defs><linearGradient id="nsfGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f3d2a2" /><stop offset="1" stopColor="#b98552" /></linearGradient></defs>
    <rect x="8" y="8" width="496" height="496" rx="116" fill="#141417" stroke="#2c2c33" strokeWidth="8" />
    <rect x="128" y="150" width="60" height="222" rx="16" fill="url(#nsfGold)" />
    <rect x="300" y="150" width="60" height="222" rx="16" fill="url(#nsfGold)" />
    <path d="M150 162 L198 150 L360 360 L312 372 Z" fill="url(#nsfGold)" />
    <rect x="384" y="104" width="44" height="44" rx="12" fill="#e2b47f" />
  </svg>
);
export const Icon = ({ name, size = 18, strokeWidth = 1.8, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" style={style}>{ICONS[name]}</svg>
);

export const Btn = ({ variant = "default", size = "md", icon, block, className, children, type = "button", ...rest }) => (
  <button type={type} className={cx("nsf-btn", `v-${variant}`, `s-${size}`, block && "block", className)} {...rest}>
    {icon && <Icon name={icon} size={size === "sm" ? 15 : 17} />}{children}
  </button>
);
export const IconBtn = ({ icon, label, className, size = 20, ...rest }) => (
  <button type="button" className={cx("nsf-icon-btn", className)} aria-label={label} title={label} {...rest}><Icon name={icon} size={size} /></button>
);
export const Chip = ({ on, color, children, className, ...rest }) => (
  <button type="button" className={cx("nsf-chip", className)} aria-pressed={!!on} style={color ? { "--c": color } : undefined} {...rest}>{children}</button>
);
export const Segmented = ({ options, value, onChange, label, variant, className }) => (
  <div className={cx("nsf-seg", variant, className)} role="group" aria-label={label}>
    {options.map(([v, l]) => <button type="button" key={v} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}
  </div>
);
// A small coloured choice (Yes / No, Plan / Impulse, Bull / Bear / Neutral): one tap picks, tapping the picked one
// clears it. options: [[value, colour (a C key or a colour), label?]]
export const Toggle = ({ label, value, options, onChange }) => (
  <div className="nsf-seg tone" role="group" aria-label={label}>
    {options.map(([v, col, l]) => <button key={v} type="button" aria-pressed={value === v} style={{ "--c": C[col] || col }} onClick={() => onChange(value === v ? null : v)}>{l || v}</button>)}
  </div>
);
export const Badge = ({ color = C.textM, children, title }) => <span className="badge" style={{ "--c": color }} title={title}>{children}</span>;

export const Card = ({ title, sub, aside, toneColor, className, style, children, id }) => {
  const auto = useId();
  const hid = id || auto;
  return (
    <section className={cx("nsf-card", toneColor && "tone", className)} style={{ ...(toneColor ? { "--tone": toneColor } : {}), ...style }} aria-labelledby={title ? hid : undefined}>
      {(title || aside) && (
        <div className="nsf-card-head">
          <div style={{ minWidth: 0 }}>{title && <h2 id={hid} className="nsf-card-title">{title}</h2>}{sub && <p className="nsf-card-sub">{sub}</p>}</div>
          {aside}
        </div>
      )}
      {children}
    </section>
  );
};
export const Stat = ({ label, value, sub, color, size = "md", className }) => (
  <div className={cx("nsf-stat", `s-${size}`, className)}>
    <div className="nsf-stat-label">{label}</div>
    <div className="nsf-stat-value tnum" style={color ? { color } : undefined}>{value}</div>
    {sub && <div className="nsf-stat-sub">{sub}</div>}
  </div>
);
export const Meter = ({ value, color = C.accent, label }) => (
  <div className="meter" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.max(0, Math.min(100, value)))}>
    <span style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />
  </div>
);
export const Alert = ({ color = C.amber, icon = "alert", children, role, style }) => (
  <div className="alert" style={{ "--c": color, ...style }} role={role}><Icon name={icon} size={17} /><div style={{ minWidth: 0 }}>{children}</div></div>
);
export const Empty = ({ icon = "file", title, children, action }) => (
  <div style={{ textAlign: "center", padding: "40px 16px", color: C.textM }}>
    <div style={{ width: 48, height: 48, margin: "0 auto 14px", borderRadius: 14, display: "grid", placeItems: "center", background: C.surface2, color: C.textD }}><Icon name={icon} size={22} /></div>
    <div style={{ fontSize: 15, fontWeight: 600, color: C.text, marginBottom: 4 }}>{title}</div>
    {children && <div style={{ fontSize: 13, lineHeight: 1.55, maxWidth: 380, margin: "0 auto" }}>{children}</div>}
    {action && <div style={{ marginTop: 18, display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>{action}</div>}
  </div>
);

// Form controls — every control gets a real <label>
const FieldWrap = ({ id, label, hint, children, className, style }) => (
  <div className={cx("nsf-field", className)} style={style}>
    {label && <label htmlFor={id} className="nsf-label">{label}</label>}
    {children}
    {hint && <div className="nsf-hint" id={id + "-hint"}>{hint}</div>}
  </div>
);
// Number boxes take decimals (step "any"): with the browser's default step of 1, a 0.5 or 2.5 typed last left the form
// invalid and Save, or the keyboard's Go key, silently did nothing.
export const Input = ({ label, hint, className, wrapClass, wrapStyle, value, type = "text", ...rest }) => {
  const id = useId();
  const el = (
    <input id={id} type={type} inputMode={type === "number" ? "decimal" : undefined} step={type === "number" ? "any" : undefined} className={cx("nsf-input", type === "text" && "text", className)}
      value={value ?? ""} aria-describedby={hint ? id + "-hint" : undefined} {...rest} />
  );
  return label ? <FieldWrap id={id} label={label} hint={hint} className={wrapClass} style={wrapStyle}>{el}</FieldWrap> : el;
};
export const Select = ({ label, hint, options, className, wrapClass, ...rest }) => {
  const id = useId();
  const el = (
    <select id={id} className={cx("nsf-select", className)} {...rest}>
      {(options || []).map(o => typeof o === "string" ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
  return label ? <FieldWrap id={id} label={label} hint={hint} className={wrapClass}>{el}</FieldWrap> : el;
};
export const Textarea = ({ label, hint, className, value, ...rest }) => {
  const id = useId();
  return <FieldWrap id={id} label={label} hint={hint}><textarea id={id} className={cx("nsf-textarea", className)} value={value ?? ""} {...rest} /></FieldWrap>;
};
// A labelled group of buttons (chips, segmented…)
export const Group = ({ label, hint, children, className, style }) => {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className={cx("nsf-field", className)} style={style}>
      <div id={id} className="nsf-label">{label}</div>
      {children}
      {hint && <div className="nsf-hint">{hint}</div>}
    </div>
  );
};

// Accessible dialog: focus moves in, Tab stays in, Esc closes, focus returns, page doesn't scroll behind.
// unsaved: { dirty(), save() } — closing (Escape, the x, a tap outside) with edits not saved asks first: save them,
// drop them, or keep editing. save() returns false when something typed isn't valid (its form shows why).
// The one way every dialog leaves with edits not saved: save them, drop them, or keep editing (ST1).
// save is left out where what's typed can't be saved yet (a trade half entered, a value that isn't valid).
export function UnsavedBar({ msg = "You have changes that aren't saved.", onSave, onDiscard, onKeep, className = "dialog-foot" }) {
  return (
    <div className={`${className} unsaved-bar`} data-unsaved>
      <span role="alert" className="unsaved-msg">{msg}</span>
      {onSave && <Btn variant="primary" autoFocus onClick={onSave}>Save</Btn>}
      <Btn variant={onSave ? "ghost" : "primary"} autoFocus={!onSave} onClick={onDiscard}>Discard</Btn>
      <Btn variant="quiet" onClick={onKeep}>Keep editing</Btn>
    </div>
  );
}

// unsaved.canSave(): false while what's typed isn't valid, so the bar offers Discard and Keep editing only.
// A <CloseButton> in the footer (a Later button, say) closes the way Escape does: asking first.
const CloseCtx = createContext(null);
export function CloseButton({ children, ...rest }) {
  const close = useContext(CloseCtx);
  return <Btn {...rest} onClick={() => close?.()}>{children}</Btn>;
}
export function Modal({ title, eyebrow, onClose, children, footer, width = 560, unsaved = null }) {
  const id = useId();
  const ref = useRef(null);
  const [asking, setAsking] = useState(false);
  const wasOn = useRef(null); // where you were when the bar asked: Keep editing puts you back there
  const keep = () => { setAsking(false); requestAnimationFrame(() => (wasOn.current?.isConnected ? wasOn.current : ref.current)?.focus?.()); };
  // Escape while asking = keep editing: a second Escape never drops what you typed
  const tryClose = () => {
    if (asking) keep();
    else if (unsaved?.dirty()) { wasOn.current = document.activeElement; setAsking(true); }
    else onClose();
  };
  const closeRef = useRef(tryClose);
  useEffect(() => { closeRef.current = tryClose; });
  useEffect(() => {
    const prev = document.activeElement;
    const el = ref.current;
    el?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); closeRef.current?.(); return; }
      if (e.key !== "Tab" || !el) return;
      const f = [...el.querySelectorAll("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")].filter(n => !n.disabled && n.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (!el.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; } // focus lost: back inside
      if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    const ov = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ov; prev?.focus?.(); };
  }, []);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) tryClose(); }}>
      <div ref={ref} className="dialog" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} style={{ maxWidth: width }}>
        <div className="dialog-head">
          <div>{eyebrow && <div className="dialog-eyebrow">{eyebrow}</div>}<h2 id={id} className="dialog-title">{title}</h2></div>
          <IconBtn icon="x" label="Close" onClick={tryClose} />
        </div>
        <div className="dialog-body">{children}</div>
        {asking ? (
          <UnsavedBar onSave={unsaved.canSave?.() === false ? null : () => { setAsking(false); if (unsaved.save() !== false) onClose(); else showFirstError(); }}
            msg={unsaved.canSave?.() === false ? "You have changes that aren't saved, and one isn't valid." : undefined}
            onDiscard={() => { setAsking(false); onClose(); }} onKeep={keep} />
        ) : footer && <div className="dialog-foot"><CloseCtx.Provider value={tryClose}>{footer}</CloseCtx.Provider></div>}
      </div>
    </div>
  );
}

/** A limit (#84 4a): 100% is the limit, notched at 50% and 80%; grey under 50% used, orange 50–80%, red over 80%.
 *  used and ifHit are shares (0–1+); ifHit draws the hatched stretch to where it would reach if every open stop hits.
 *  label says what the bar shows, for screen readers (the figures sit beside it in text). */
export function LimitBar({ used = 0, ifHit = null, label, className, style }) {
  const u = Math.max(0, +used || 0), h = ifHit == null ? null : Math.max(u, +ifHit || 0);
  const worst = Math.max(u, h ?? 0);
  const pc = (x) => `${Math.min(100, x * 100)}%`;
  return (
    <span className={cx("lbar", worst > 0.8 ? "r" : worst >= 0.5 ? "o" : null, className)} role="img" aria-label={label} style={style} data-lbar={Math.round(u * 100)}>
      <i className="f" style={{ width: pc(u) }} />
      {h != null && h > u && <i className="h" style={{ left: pc(u), width: `calc(${pc(h)} - ${pc(u)})` }} />}
      <i className="q" style={{ left: "50%" }} /><i className="q" style={{ left: "80%" }} />
    </span>
  );
}
