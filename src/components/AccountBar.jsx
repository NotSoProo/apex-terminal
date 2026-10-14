import { Chip } from "../ui/kit.jsx";
import { viewChoices } from "../lib/accounts.js";

// The world's overview (All / All prop) and its accounts
export function AccountBar({ account, setAccount, settings, world, trades }) {
  return (
    <div className="scroll-x" role="group" aria-label="Account filter" style={{ marginBottom: 16 }}>
      {viewChoices(settings, world, account, trades).map(v => <Chip key={v.id} on={account === v.id} onClick={() => setAccount(v.id)}>{v.label}</Chip>)}
    </div>
  );
}
