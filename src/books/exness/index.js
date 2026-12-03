// Exness: your own $ on MT5, apart from your ₹. Archived (#84): while its account is archived, its trades and the old
// Exness account's are out of every view, kept in your data; restoring the account in Accounts brings the book back.
export default {
  id: "exness", label: "Exness", world: "personal", cur: "$", accent: "personal",
  accounts: ["ExnessUSD", "Exness"],
  switch: "ExnessUSD", // the book is on while this account isn't archived
  place: "tab", editions: ["owner"],
  sources: ["mt5-report", "manual"],
};
