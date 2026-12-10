import { useState, useEffect } from "react";
import { usePersisted } from "../ui/hooks.js";

// Which page, sheet and quick-add form is open; the #add link and the N / ? keys (from App.jsx, #84 3a)
export function useNavState({ init }) {
  const [page, setPage] = usePersisted("nsf_page", "dashboard");
  // Review's tab and the week or month it shows (#84 4f); the calculator's tab (Calculator or Options)
  const [reviewAt, setReviewAt] = usePersisted("nsf_review_at", { tab: "day", at: null });
  const [calcTab, setCalcTab] = usePersisted("nsf_calc_tab", "size");
  // Invest's page or one a step down from it (#84 5: activity, ledger, insights), and its Bring in sheet
  const [investAt, setInvestAt] = usePersisted("nsf_invest_at", "home");
  const [investBring, setInvestBring] = useState(false);
  const [modal, setModal] = useState(init.modal); // null | "settings" | "weekly" | "monthly" | "accounts" | "notifications" | "more"
  const [quickAdd, setQuickAdd] = useState(() => window.location.hash === "#add" ? { prefill: null } : null);
  // #add opens the quick-add form directly (save it to your phone's home screen)
  useEffect(() => {
    const onHash = () => { if (window.location.hash === "#add") setQuickAdd(q => q || { prefill: null }); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  // Keyboard: N = new trade, ? = every shortcut (when not typing, nothing open on top). The journal adds its own (AX1).
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "n" && e.key !== "N" && e.key !== "?") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target.tagName || "").toLowerCase();
      if (["input", "textarea", "select"].includes(tag) || e.target.isContentEditable || document.querySelector("[role=dialog], .qa")) return;
      e.preventDefault();
      if (e.key === "?") setModal("keys"); else setQuickAdd({ prefill: null });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const closeQuickAdd = () => {
    setQuickAdd(null);
    if (window.location.hash === "#add") { try { history.replaceState(null, "", window.location.pathname + window.location.search); } catch { window.location.hash = ""; } }
  };
  return { page, setPage, reviewAt, setReviewAt, calcTab, setCalcTab, investAt, setInvestAt, investBring, setInvestBring, modal, setModal, quickAdd, setQuickAdd, closeQuickAdd };
}
