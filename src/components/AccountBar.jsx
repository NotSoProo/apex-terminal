import { Chip } from "../ui/kit.jsx";
import { PLATFORMS } from "../lib/constants.js";

export function AccountBar({ account, setAccount }) {
  return (
    <div className="scroll-x" role="group" aria-label="Account filter" style={{ marginBottom: 16 }}>
      {["All", ...PLATFORMS].map(a => <Chip key={a} on={account === a} onClick={() => setAccount(a)}>{a === "All" ? "All accounts" : a}</Chip>)}
    </div>
  );
}
