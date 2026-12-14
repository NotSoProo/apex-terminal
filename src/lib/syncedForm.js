// A form over one saved, synced entry (the day's check, the month's words): drafts kept on this device, field by field,
// so neither leaving the screen nor another device's save loses anything you typed, and Save never writes an old value
// back over another device's newer one. Pure, so it's tested without a browser (tests/unit/syncedForm.test.mjs).
//
// A draft holds only the fields you touched, each with the saved value you typed over (its base):
//   { fields: { [key]: { v, base } }, old?: { … }, _at }
// `old` keeps another form's text found in the same draft (the month's older questions) until it's saved.
// When it loads, a field is yours only while the saved value is still the one you typed over. If another device has
// saved that field since, its value wins and your draft of that field is dropped. Fields you never touched always follow
// what's saved.

const same = (a, b) => JSON.stringify(a ?? "") === JSON.stringify(b ?? "");
export const formOf = (saved, blank) => Object.fromEntries(Object.keys(blank).map(k => [k, saved?.[k] ?? blank[k]]));

/** A stored draft → { form, touched: { key: base }, old } against what's saved now */
export const loadDraft = (draft, saved, blank) => {
  const base = formOf(saved, blank), keys = Object.keys(blank), touched = {};
  let form = { ...base }, old = null;
  if (draft && typeof draft === "object") {
    if (draft.fields && typeof draft.fields === "object") {
      for (const k of keys) {
        const f = draft.fields[k];
        if (!f || !("v" in f)) continue;
        if (same(f.base, base[k]) && !same(f.v, base[k])) { form[k] = f.v; touched[k] = base[k]; }
      }
      old = draft.old && typeof draft.old === "object" && Object.keys(draft.old).length ? draft.old : null;
    } else {
      // a draft written before drafts kept fields (the whole form, flat): yours only if written after the last save
      const at = Date.parse(saved?.completedAt || "") || 0, newer = !at || +draft._at > at;
      for (const k of keys) if (newer && k in draft && !same(draft[k], base[k])) { form[k] = draft[k]; touched[k] = base[k]; }
      const rest = Object.fromEntries(Object.entries(draft).filter(([k, v]) => k !== "_at" && !keys.includes(k) && v));
      old = Object.keys(rest).length ? rest : null;
    }
  }
  return { form, touched, old };
};

/** A newer save arrived: every field you haven't touched takes it; yours stay yours (and keep their base) */
export const adoptSaved = (form, touched, saved, blank) => {
  const base = formOf(saved, blank), next = { ...form };
  for (const k of Object.keys(blank)) if (!(k in touched)) next[k] = base[k];
  return next;
};

/** After a change: which fields are yours now, and the draft to store (null when there's nothing to keep) */
export const afterChange = (prev, next, touched, saved, blank, old = null, now = Date.now()) => {
  const base = formOf(saved, blank), t = { ...touched };
  for (const k of Object.keys(blank)) {
    if (same(prev[k], next[k])) continue;
    if (same(next[k], base[k])) delete t[k];
    else if (!(k in t)) t[k] = base[k];
  }
  const fields = Object.fromEntries(Object.keys(t).map(k => [k, { v: next[k], base: t[k] }]));
  const draft = Object.keys(fields).length || old ? { fields, ...(old ? { old } : {}), _at: now } : null;
  return { touched: t, draft };
};
