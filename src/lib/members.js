// NSF² Learn's students, as its admin manages them (Settings → Cloud sync; components/Members.jsx). Your own app had
// members until #84 phase 2, when they moved to NSF² Learn.
/** How a member's name shows: as you typed it, first letter capital ("bhai" → "Bhai") */
export const memberName = (id) => { const s = String(id || ""); return s ? s[0].toUpperCase() + s.slice(1) : s; };
/** A short passphrase to give a member: 12 random letters and digits (no look-alikes) in three groups */
export const suggestPasscode = () => {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789", r = new Uint8Array(12);
  crypto.getRandomValues(r);
  const s = [...r].map(x => abc[x % abc.length]).join("");
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
};
