export const C = {
  bg: "#0b0b0d", surface: "#131316", surface2: "#1a1a1e", surface3: "#222227",
  border: "#26262c", borderH: "#34343c",
  text: "#f4f4f5", textM: "#b5b5bd", textD: "#8b8b95",
  accent: "#e2b47f", accentInk: "#1b1205",
  green: "#3ecf8e", red: "#f47272", amber: "#f5b544", blue: "#8ab4f8",
};
export const F_MONO = "'Geist Mono', 'SF Mono', ui-monospace, Menlo, monospace";
export const GRADE_COLORS = { "A+": "#4fd1c5", A: C.green, B: C.amber, C: C.red };
export const tone = (n) => n > 0 ? C.green : n < 0 ? C.red : C.textM;


export const cx = (...a) => a.filter(Boolean).join(" ");
export const syncColor = (st) => ({ ok: C.green, syncing: C.textM, error: C.amber, auth: C.red, conflict: C.red })[st] || C.textD;
