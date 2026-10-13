import { Chip } from "../ui/kit.jsx";
import { viewChoices } from "../lib/accounts.js";

// Personal (your own money, every ₹ account), each account, and prop firms together when there are several
// mixed: also offer "All accounts" (the journal lists every trade, each in its own currency)
export function AccountBar({ account, setAccount, settings, trades, mixed = false }) {
  return (
    <div className="scroll-x" role="group" aria-label="Account filter" style={{ marginBottom: 16 }}>
      {viewChoices(settings, trades, { mixed }).map(v => <Chip key={v.id} on={account === v.id} onClick={() => setAccount(v.id)}>{v.label}</Chip>)}
    </div>
  );
}
