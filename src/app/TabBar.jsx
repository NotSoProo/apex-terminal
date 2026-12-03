import { Icon } from "../ui/kit.jsx";
import { PAGES } from "./boot.js";

// The phone's tabs (from App.jsx, #84 3a)
export function TabBar({ a }) {
  const { page, setQuickAdd, go, biasDue } = a;
  return (
    <nav className="tabbar" aria-label="Main">
      {["dashboard", "trades"].map(id => (
        <button key={id} type="button" className="tab" aria-current={page === id ? "page" : undefined} onClick={() => go(id)}><Icon name={PAGES[id].icon} size={21} />{PAGES[id].label}</button>
      ))}
      <button type="button" className="tab-add" aria-label="Add a trade" onClick={() => setQuickAdd({ prefill: null })}><Icon name="plus" size={24} strokeWidth={2.2} /></button>
      {["calculator", "review"].map(id => (
        <button key={id} type="button" className="tab" aria-current={page === id ? "page" : undefined} onClick={() => go(id)}><Icon name={PAGES[id].icon} size={21} />{id === "calculator" ? "Calc" : PAGES[id].label}
          {id === "review" && biasDue && <span className="bias-due-dot" role="img" aria-label="bias not set" title="Bias for the week or month not set" data-bias-dot />}</button>
      ))}
    </nav>
  );
}
