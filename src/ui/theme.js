import { STUDENT } from "../lib/edition.js";

// The Final mockups' colours (#84 4a), as index.css has them. NSF² Learn (4g) is silver throughout: its accent too
export const C = {
  bg: "#0b0b0e", surface: "#141419", surface2: "#1c1c23", surface3: "#26262e",
  border: "#25252d", borderH: "#34343e",
  text: "#f3f3f6", textM: "#a9a9b4", textD: "#8e8e9a",
  accent: STUDENT ? "#c9cdd6" : "#e2b47f", accentInk: STUDENT ? "#15161a" : "#16130f", silver: "#c7ccd6",
  green: "#3fd68f", red: "#ff6a61", amber: "#ff9f45", blue: "#8ab4f8",
};
export const F_MONO = "'Inter Variable', 'Inter', system-ui, sans-serif";
export const GRADE_COLORS = { "A+": "#4fd1c5", A: C.green, B: C.amber, C: C.red };
export const tone = (n) => n > 0 ? C.green : n < 0 ? C.red : C.textM;


export const cx = (...a) => a.filter(Boolean).join(" ");
export const syncColor = (st) => ({ ok: C.green, syncing: C.textM, error: C.amber, auth: C.red, conflict: C.red })[st] || C.textD;
