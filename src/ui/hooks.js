import { useState, useEffect, useSyncExternalStore } from "react";
import { store } from "../lib/storage.js";

// Responsive breakpoint without resize listeners in every component
const MQ = "(max-width: 899px)";
const subscribeMQ = (cb) => { const m = window.matchMedia(MQ); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };
export const useIsMobile = () => useSyncExternalStore(subscribeMQ, () => window.matchMedia(MQ).matches, () => false);
export const usePersisted = (key, initial) => {
  const [v, setV] = useState(() => store.get(key, initial));
  useEffect(() => { store.set(key, v); }, [key, v]);
  return [v, setV];
};
