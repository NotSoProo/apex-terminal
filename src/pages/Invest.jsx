import { InvestmentsCard, InvestmentsPanel } from "../components/Investments.jsx";
import { investmentsOf } from "../lib/investments.js";

// Invest (#84 4a): holdings and MTF on a tab of their own. Their new page, with its own return, is phase 4e; until then
// it shows the summary and the holdings panel from Accounts & capital. Hide mode keeps the amounts off the screen.
export function InvestPage({ settings, setSettings, kiteLive, mtfBuys, disp, hidden, onShow }) {
  const inv = investmentsOf(kiteLive, { settings, fills: mtfBuys });
  const onMtf = (sym, patch) => setSettings(s => ({ ...s, mtf: { ...(s.mtf || {}), [sym]: { ...(s.mtf?.[sym] || {}), ...patch } } }));
  return (
    <div className="stack" style={{ gap: 16, maxWidth: 860 }} data-invest-page>
      {inv.any && <InvestmentsCard inv={inv} disp={disp} onOpen={null} />}
      {hidden
        ? <p className="nsf-hint" data-invest-hidden>Amounts are hidden. <button type="button" className="link-btn" onClick={onShow}>Show them</button> to see your holdings.</p>
        : <InvestmentsPanel inv={inv} settings={settings} onMtf={onMtf} />}
    </div>
  );
}
