// Kite (Zerodha): your ₹ trading. Its trades are rebuilt from fills (daily sync, tradebook uploads), with its own
// capital set month by month from the funds statement (#77).
export default {
  id: "kite", label: "Kite", world: "personal", cur: "₹", accent: "personal",
  accounts: ["Kite"],
  place: "tab", editions: ["owner"],
  sources: ["kite-sync", "kite-tradebook", "kite-statement", "manual"],
};
