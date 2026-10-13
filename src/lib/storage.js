export const store = {
  get(key, fallback) {
    let v;
    try { v = localStorage.getItem(key); } catch { return fallback; }
    if (v == null) return fallback;
    try { return JSON.parse(v); } catch { return v; } // a few old keys were saved as plain strings
  },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ } },
};
