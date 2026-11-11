
import { netInr, closedDate, isOwnUsdTrade, isUsd, platformOf } from "./trades.js";
import { leanOf, thesisLabel, thesisLimits } from "./thesis.js";
import { combineGroups } from "./groups.js";

// When a trade's loss was actually booked: its last exit order's time (Kite fills carry it). Unknown → null,
// and rules that depend on ordering then stay quiet rather than guess.
const exitTimeOf = (t) => {
  const x = t.exitLegs || [];
  const tm = x.length ? x[x.length - 1].time : t.exitTime;
  return tm && tm !== "00:00" ? tm : null;
};

export const detectBehaviourFlags = (newTrades, existingTrades, settings = {}) => {
  // Run on all trades combined (new + existing) to detect cross-trade patterns.
  // Rules are TIGHTENED to minimise false positives — when data is ambiguous, we do NOT flag.
  // An entry logged as a P&L only (no side, no prices, no times) isn't a trade the rules can judge, and doesn't count
  // towards a day's trades either
  const all = [...existingTrades.filter(t => t.status === "Closed"), ...newTrades].filter(t => t.direction);
  // Every rule below only looks at trades from the same day, so index them by day once instead of scanning the
  // whole history for every trade (with years of trades that scan was millions of steps on each re-flag).
  const byClose = new Map(), byEntry = new Map();
  const add = (map, k, t) => { const a = map.get(k); if (a) a.push(t); else map.set(k, [t]); };
  // Exness (your own $, a small account for testing ideas) is judged on its own: its trades never count towards your
  // other accounts' day (overtrading, revenge, adding to a loser), nor theirs towards it. Revenge and adding to a loser
  // are about you, so a Kite loss and a prop entry right after it are judged together; the trade count is per world
  // (world()): Kite and Offline together, prop accounts together, each against its own limit (trades a day, Settings).
  const side = (t) => isOwnUsdTrade(t) ? platformOf(t) : "";
  const world = (t) => side(t) || (isUsd(t) ? "|prop" : "");
  // a position carried in from before your history has no real entry day: it isn't one of that day's trades
  for (const t of all) { add(byClose, closedDate(t) + side(t), t); if (!t.carriedIn) add(byEntry, t.date + world(t), t); }

  // A day's trades in the order you took them (#50): by entry time to the second (the seconds from the firm's clock
  // where there is one: firms sit whole or half hours from India, so the seconds match). Trades logged without a time
  // come after the timed ones, in the order you logged them. The list keeps the newest first, so further down it means
  // logged earlier. Each trade's place in that order is what overtrading judges, so only the trades past your limit
  // are flagged, not every trade that day.
  const placeOf = new Map(), order = new Map(all.map((t, i) => [t.id, i]));
  const keyOf = (t) => {
    const tm = t.entryTime && t.entryTime !== "00:00" ? String(t.entryTime) : null;
    if (!tm) return null;
    const sec = /\d{2}:\d{2}:(\d{2})/.exec(String(t.srvOpen || ""))?.[1];
    return tm.length === 5 ? `${tm}:${sec || "00"}` : tm;
  };
  for (const day of byEntry.values()) {
    [...day].sort((a, b) => {
      const ka = keyOf(a), kb = keyOf(b);
      if (ka && kb && ka !== kb) return ka < kb ? -1 : 1;
      if (!ka !== !kb) return ka ? -1 : 1;
      return order.get(b.id) - order.get(a.id);
    }).forEach((t, i) => placeOf.set(t.id, i + 1));
  }
  // The same order per idea (#54): the nth trade that day in one world leaning the same way on DXY, gold, oil or Nifty
  const thesisPlace = new Map();
  for (const day of byEntry.values()) {
    const n = new Map();
    [...day].sort((a, b) => placeOf.get(a.id) - placeOf.get(b.id)).forEach(t => {
      const l = leanOf(t);
      if (!l) return;
      const k = `${l.thesis}|${l.sign}`;
      n.set(k, (n.get(k) || 0) + 1);
      thesisPlace.set(t.id, { n: n.get(k), label: thesisLabel(l.thesis, l.sign) });
    });
  }
  const perThesis = thesisLimits(settings).trades;
  const nth = (n) => { const t = n % 100, u = n % 10; return n + (t >= 11 && t <= 13 ? "th" : ["th", "st", "nd", "rd"][u] || "th"); };

  const getNet = t => netInr(t);
  const personalMax = +settings.maxTradesDay > 0 ? +settings.maxTradesDay : 3;
  const propMax = +settings.propMaxTradesDay > 0 ? +settings.propMaxTradesDay : 3;
  const maxOf = (t) => world(t) === "|prop" ? propMax : personalMax;
  // Minutes between two HH:MM times (null if either missing)
  const minsBetween = (a, b) => {
    if (!a || !b || a === "00:00" || b === "00:00") return null;
    const [ah,am] = a.split(":").map(Number), [bh,bm] = b.split(":").map(Number);
    if ([ah,am,bh,bm].some(isNaN)) return null;
    return Math.abs((bh*60+bm) - (ah*60+am));
  };

  return newTrades.map(trade => {
    if (!trade.direction) return { ...trade, behaviourFlags: [] };
    const flags = [];
    const tradeDate = trade.date;
    const tradeTime = trade.entryTime || "00:00";
    const net = getNet(trade);
    const hasTimes = tradeTime !== "00:00";
    // Losses booked earlier today, before this entry: [{ t, mins }] with minutes between booking and this entry
    const bookedLossesBefore = hasTimes ? (byClose.get(tradeDate + side(trade)) || []).filter(t => t.id !== trade.id && getNet(t) < 0)
      .map(t => ({ t, xt: exitTimeOf(t) })).filter(({ xt }) => xt && xt <= tradeTime)
      .map(({ t, xt }) => ({ t, mins: minsBetween(xt, tradeTime) })) : [];

    // 1. REVENGE TRADE — a new entry within 30 min of BOOKING a loss (not of entering a trade that later lost).
    //    Needs real times on both sides; without them we do NOT flag.
    if (bookedLossesBefore.some(x => x.mins !== null && x.mins <= 30)) flags.push("Revenge trade");

    // 2. OVERTRADING — only the trades past your max trades/day (default 3), in the order you took them: with a limit
    //    of 2 and four trades, the 3rd and 4th. The count stays in the text; answers go by the name, so they carry over.
    const dayCount = (byEntry.get(tradeDate + world(trade)) || []).length;
    const place = placeOf.get(trade.id);
    if (!trade.carriedIn && place > maxOf(trade)) flags.push(`Overtrading (${nth(place)} of ${dayCount} trades)`);

    // 2b. SAME THESIS (#54) — past your trades a day on one idea leaning one way (default 2): the 3rd trade leaning
    //     dollar-down today across EURUSD, GBPUSD and short USDJPY. You say whether it was really the same idea.
    const tp = thesisPlace.get(trade.id);
    if (!trade.carriedIn && tp && tp.n > perThesis) flags.push(`Same thesis (${nth(tp.n)} on ${tp.label} today)`);

    // 3. ADDING TO LOSER — same symbol re-entered after a loss on it was booked earlier the same day.
    const sym0 = trade.stockName || trade.market;
    if (bookedLossesBefore.some(x => (x.t.stockName || x.t.market) === sym0)) flags.push("Added to loser");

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
          flags.push("Closed early"); // shown with what the trade made in your R (flagText)
        }
      }
    }

    // 5b. CUT BEFORE STOP — a loser closed before it reached its stop: out on a doubt, not on the plan. Needs a real
    //     stop on the right side and prices; a stop that was hit (moved to breakeven or trailed) isn't a cut.
    if (trade.stopLoss && +trade.stopLoss > 0 && trade.exitPrice && trade.entry && net < 0) {
      const isLong = trade.direction !== "Short";
      const entry_ = +trade.entry, sl = +trade.stopLoss, exit_ = +trade.exitPrice;
      const toStop = isLong ? entry_ - sl : sl - entry_, lost = isLong ? entry_ - exit_ : exit_ - entry_;
      const stopHit = trade.exitVia === "sl" || ["Stop", "Stopped at BE", "Trailed"].includes(trade.exitType);
      if (toStop > 0 && lost > 0 && lost < toStop * 0.8 && !stopHit) flags.push("Cut before stop"); // shown with the loss in your R
    }

    // 6. TILT RE-ENTRY (conservative) — flags ONLY aggressive revenge re-entries, not genuine ones.
    //    Conditions ALL required: same instrument, 3rd+ entry on it today, within ~60 min of a prior
    //    loss on the same instrument. User confirms Genuine vs Tilt during review (reentryVerdict).
    if (hasTimes) {
      const sym = trade.stockName || trade.market;
      const sameSymToday = (byEntry.get(tradeDate + world(trade)) || []).filter(t => (t.stockName||t.market) === sym); // the same symbol is in one world
      const priorSameSym = sameSymToday.filter(t => (t.entryTime||"00:00") < tradeTime && (t.entryTime||"00:00") !== "00:00");
      const entryIndex = priorSameSym.length; // 0 = first, so >=2 means this is the 3rd+ entry
      const recentLoss = bookedLossesBefore.some(x => (x.t.stockName || x.t.market) === sym && x.mins !== null && x.mins <= 60);
      if (entryIndex >= 2 && recentLoss) flags.push(`Tilt re-entry (${nth(entryIndex + 1)} today)`);
    }

    return { ...trade, behaviourFlags: flags };
  });
};

// Recompute behaviour flags for every closed trade (cross-trade patterns need the full set). Trades whose flags
// didn't change are returned as the very same objects (and the same list if nothing changed), so remembered
// per-trade numbers and unchanged rows on screen stay as they are.
const sameFlags = (a, b) => { const x = a || [], y = b || []; return x.length === y.length && x.every((f, i) => f === y[i]); };
// Orders combined into one trade are judged as that one trade (five lot-split orders aren't overtrading): its flags
// live on the group's primary order (whose id the combined trade has) and the other orders carry none.
export const reflagAll = (trades, settings) => {
  const view = combineGroups(trades), inView = new Set(view);
  const closed = view.filter(t => t.status === 'Closed' && !t.isPaper);
  const flagged = detectBehaviourFlags(closed, [], settings);
  const byId = new Map(flagged.map(t => [t.id, t]));
  let changed = false;
  const out = trades.map(t => {
    const f = byId.get(t.id);
    if (inView.has(t)) {
      if (!f || sameFlags(f.behaviourFlags, t.behaviourFlags)) return t;
      changed = true;
      return f;
    }
    const flags = f ? f.behaviourFlags : []; // in a group: the primary takes the combined trade's flags, the rest none
    if (sameFlags(flags, t.behaviourFlags)) return t;
    changed = true;
    return { ...t, behaviourFlags: flags };
  });
  return changed ? out : trades;
};
