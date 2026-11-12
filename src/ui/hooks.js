import { useState, useEffect, useRef, useCallback, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { store } from "../lib/storage.js";

// Responsive breakpoint without resize listeners in every component
const MQ = "(max-width: 899px)";
const subscribeMQ = (cb) => { const m = window.matchMedia(MQ); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };
export const useIsMobile = () => useSyncExternalStore(subscribeMQ, () => window.matchMedia(MQ).matches, () => false);
// Wide enough for the journal's split view (the list beside the open trade)
const WIDE = "(min-width: 1100px)";
const subscribeWide = (cb) => { const m = window.matchMedia(WIDE); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };
export const useIsWide = () => useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => false);
export const usePersisted = (key, initial) => {
  const [v, setV] = useState(() => store.get(key, initial));
  useEffect(() => { store.set(key, v); }, [key, v]);
  return [v, setV];
};

/**
 * A text field over your trade data. What you type shows at once and reaches your data a moment later: after a short
 * pause, when you leave the field, or when the app is hidden or closed (then synchronously, ahead of the app's own
 * save). A keystroke never redraws years of trades. Spread the result onto an <input> or <textarea>.
 */
export function useDraft(value, commit, delay = 300) {
  const [draft, setDraft] = useState(null); // null = show the saved value
  const pending = useRef(null);
  const timer = useRef(null);
  const commitRef = useRef(commit);
  useEffect(() => { commitRef.current = commit; });
  const flush = useCallback((sync = false) => {
    clearTimeout(timer.current); timer.current = null;
    if (pending.current === null) return;
    const v = pending.current;
    pending.current = null;
    const apply = () => { commitRef.current(v); setDraft(null); };
    if (sync) flushSync(apply); else apply();
  }, []);
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === "hidden") flush(true); };
    const onPageHide = () => flush(true);
    // Capture phase: runs before the app's own hidden/close handlers, which then save what was just typed
    document.addEventListener("visibilitychange", onVis, true);
    window.addEventListener("pagehide", onPageHide, true);
    return () => {
      document.removeEventListener("visibilitychange", onVis, true);
      window.removeEventListener("pagehide", onPageHide, true);
      flush();
    };
  }, [flush]);
  return {
    value: draft ?? value ?? "",
    onChange: (e) => {
      const v = e.target.value;
      pending.current = v;
      setDraft(v);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => flush(), delay);
    },
    onBlur: () => flush(),
  };
}
