// Invest: what you hold at Zerodha, MTF and pledged margin. Not an account of trades: it reads the holdings, margins
// and MTF borrowing that ride along with each Kite sync.
export default {
  id: "invest", label: "Invest", world: "personal", cur: "₹", accent: "personal",
  accounts: [],
  place: "tab", editions: ["owner"],
  sources: ["kite-sync"],
};
