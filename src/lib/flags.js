
import { netInr } from "./trades.js";

const detectBehaviourFlags = (newTrades, existingTrades, settings = {}) => {
  // Run on all trades combined (new + existing) to detect cross-trade patterns.
  // Rules are TIGHTENED to minimise false positives — when data is ambiguous, we do NOT flag.
  const all = [...existingTrades.filter(t => t.status === "Closed"), ...newTrades]
    .sort((a,b) => (a.date+' '+(a.entryTime||'00:00')).localeCompare(b.date+' '+(b.entryTime||'00:00')));

  const getNet = t => netInr(t);
  const maxPerDay = +settings.maxTradesDay > 0 ? +settings.maxTradesDay : 3;
  // Minutes between two HH:MM times (null if either missing)
  const minsBetween = (a, b) => {
    if (!a || !b || a === "00:00" || b === "00:00") return null;
    const [ah,am] = a.split(":").map(Number), [bh,bm] = b.split(":").map(Number);
    if ([ah,am,bh,bm].some(isNaN)) return null;
    return Math.abs((bh*60+bm) - (ah*60+am));
  };

  return newTrades.map(trade => {
    const flags = [];
    const tradeDate = trade.date;
    const tradeTime = trade.entryTime || "00:00";
    const tradesOnDay = all.filter(t => t.date === tradeDate && t.id !== trade.id);
    const net = getNet(trade);
    const hasTimes = tradeTime !== "00:00";

    // 1. REVENGE TRADE — tightened: needs a real prior LOSS, entry within 30 min, and we have timestamps.
    //    Without timestamps we cannot tell ordering reliably -> do NOT flag.
    if (hasTimes) {
      const priorLosses = tradesOnDay.filter(t => {
        const tt = t.entryTime || "00:00";
        return getNet(t) < 0 && tt !== "00:00" && tt < tradeTime;
      });
      const recentRevenge = priorLosses.some(t => {
        const gap = minsBetween(t.entryTime, tradeTime);
        return gap !== null && gap <= 30;
      });
      if (recentRevenge) flags.push("Revenge trade");
    }

    // 2. OVERTRADING — strictly above the user's max trades/day (default 3).
    const dayCount = all.filter(t => t.date === tradeDate).length;
    if (dayCount > maxPerDay) flags.push(`Overtrading (${dayCount} trades)`);

    // 3. ADDING TO LOSER — same symbol re-entered same day after a prior loss (needs ordering).
    if (hasTimes) {
      const prevLossSameSym = tradesOnDay.filter(t =>
        (t.stockName||t.market) === (trade.stockName||trade.market) &&
        getNet(t) < 0 && (t.entryTime||"00:00") !== "00:00" && (t.entryTime||"00:00") < tradeTime
      );
      if (prevLossSameSym.length > 0) flags.push("Added to loser");
    }

    // 4. SL NOT FOLLOWED — ONLY when a real stop is recorded AND exit clearly breached it.
    //    Removed the inferred "exceeded planned risk / 1:3" variants (too many false positives on CSV imports).
    if (trade.stopLoss && +trade.stopLoss > 0 && trade.exitPrice && trade.entry) {
      const isLong = trade.direction === "Long";
      const sl = +trade.stopLoss, exit_ = +trade.exitPrice, entry_ = +trade.entry;
      const stopDist = Math.abs(entry_ - sl);
      // require breach beyond a 5% tolerance of the stop distance to avoid rounding noise
      const tol = stopDist * 0.05;
      const slViolated = isLong ? exit_ < (sl - tol) : exit_ > (sl + tol);
      if (slViolated && net < 0) flags.push("SL not followed");
    }

    // 5. CLOSED EARLY — winner that exited well short of its OWN planned target.
    //    Uses the trade's real target; only assumes 1:3 if no target recorded. Requires a clear gap.
    if (trade.entry && trade.stopLoss && +trade.stopLoss > 0 && trade.exitPrice && net > 0) {
      const isLong = trade.direction === "Long";
      const entry_ = +trade.entry, sl = +trade.stopLoss, exit_ = +trade.exitPrice;
      const stopDist = Math.abs(entry_ - sl);
      if (stopDist > 0) {
        const achievedR = isLong ? (exit_ - entry_) / stopDist : (entry_ - exit_) / stopDist;
        const hasTarget = trade.target && +trade.target > 0;
        const plannedR = hasTarget ? Math.abs(+trade.target - entry_) / stopDist : 3;
        // Only flag if planned target was meaningful (>=2R) and we captured <60% of it
        if (plannedR >= 2 && achievedR > 0 && achievedR < plannedR * 0.6) {
          flags.push(`Closed early (${achievedR.toFixed(1)}R of ${plannedR.toFixed(1)}R)`);
        }
      }
    }

    // 6. TILT RE-ENTRY (conservative) — flags ONLY aggressive revenge re-entries, not genuine ones.
    //    Conditions ALL required: same instrument, 3rd+ entry on it today, within ~60 min of a prior
    //    loss on the same instrument. User confirms Genuine vs Tilt during review (reentryVerdict).
    if (hasTimes) {
      const sym = trade.stockName || trade.market;
      const sameSymToday = all.filter(t => t.date === tradeDate && (t.stockName||t.market) === sym);
      const priorSameSym = sameSymToday.filter(t => (t.entryTime||"00:00") < tradeTime && (t.entryTime||"00:00") !== "00:00");
      const entryIndex = priorSameSym.length; // 0 = first, so >=2 means this is the 3rd+ entry
      const recentLoss = priorSameSym.some(t => {
        const gap = minsBetween(t.entryTime, tradeTime);
        return getNet(t) < 0 && gap !== null && gap <= 60;
      });
      if (entryIndex >= 2 && recentLoss) flags.push(`Tilt re-entry (${entryIndex+1}th today)`);
    }

    return { ...trade, behaviourFlags: flags };
  });
};

// Recompute behaviour flags for every closed trade (cross-trade patterns need the full set).
export const reflagAll = (trades, settings) => {
  const closed = trades.filter(t => t.status === 'Closed' && !t.isPaper);
  const flagged = detectBehaviourFlags(closed, [], settings);
  const byId = Object.fromEntries(flagged.map(t => [t.id, t]));
  return trades.map(t => byId[t.id] || t);
};
