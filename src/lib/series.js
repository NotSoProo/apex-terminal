// Helpers for P&L over time.

// Charts never need more points than the screen has pixels. Keeps the first and last point and, for each slice in
// between, its highest and lowest point (in time order), so peaks and drawdowns still draw exactly.
export const thinSeries = (points, key, max = 400) => {
  const n = points.length;
  if (n <= max) return points;
  const buckets = Math.max(1, Math.floor((max - 2) / 2));
  const size = (n - 2) / buckets;
  const out = [points[0]];
  for (let b = 0; b < buckets; b++) {
    const from = 1 + Math.floor(b * size), to = Math.min(n - 1, 1 + Math.floor((b + 1) * size));
    if (from >= to) continue;
    let lo = from, hi = from;
    for (let i = from + 1; i < to; i++) {
      if (points[i][key] < points[lo][key]) lo = i;
      if (points[i][key] > points[hi][key]) hi = i;
    }
    if (lo === hi) out.push(points[lo]);
    else out.push(points[Math.min(lo, hi)], points[Math.max(lo, hi)]);
  }
  out.push(points[n - 1]);
  return out;
};

// The deepest fall of cumulative P&L from an earlier high (the start counts as a high of 0).
// equity: [{ date, pnl }] in time order → { amount, peak, peakDate, troughDate, current, recovered }
export const maxDrawdown = (equity, key = "pnl") => {
  let peak = 0, peakDate = null, best = { amount: 0, peak: 0, peakDate: null, troughDate: null, troughAt: -1 };
  equity.forEach((p, i) => {
    if (p[key] > peak) { peak = p[key]; peakDate = p.date; }
    const dd = peak - p[key];
    if (dd > best.amount) best = { amount: dd, peak, peakDate, troughDate: p.date, troughAt: i };
  });
  const last = equity.length ? equity[equity.length - 1][key] : 0;
  const current = Math.max(0, peak - last);
  // Recovered = some later point got back to that high (by position, not date: a high and a low can share a day)
  const recovered = best.amount > 0 && equity.some((p, i) => i > best.troughAt && p[key] >= best.peak);
  return { amount: best.amount, peak: best.peak, peakDate: best.peakDate, troughDate: best.troughDate, current, recovered };
};
