// Kite's book as the funds statement's drop needs it (#77): read the statement, sort its lines, set the month's trading
// capital. One place for Data's statement card and Review → Month's close (#84 6).
export const kiteBookActionsOf = (a) => {
  const { importStatement, sortLedger, capital, kiteLive, setTradingCapital, hideMode, setSettings } = a;
  return {
    onImportStatement: importStatement, onSort: sortLedger, capital: capital.account("Kite"), kiteLive, onSetCapital: setTradingCapital, hidden: hideMode === "hidden",
    onStatementThrough: (d) => setSettings(prev => ({ ...prev, kiteStatementThrough: [prev.kiteStatementThrough, d].filter(Boolean).sort().pop() })),
    onDeclineOpening: () => setSettings(prev => ({ ...prev, kiteOpening: { ...(prev.kiteOpening || {}), declined: prev.kiteOpening?.first || true } })),
  };
};
