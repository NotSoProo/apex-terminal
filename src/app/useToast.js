import { useState, useEffect, useRef } from "react";

// The message at the bottom, with an optional action (from App.jsx, #84 3a)
export function useToast() {
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  const notify = (msg, action) => {
    clearTimeout(toastTimer.current);
    setToast({ msg, action, key: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), action ? 6000 : 2800);
  };
  return { toast, setToast, notify };
}
