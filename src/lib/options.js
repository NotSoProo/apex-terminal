// Black-76: options on a future (MCX options are on futures; NSE index and stock options price off the future too).
// F = futures price, K = strike, T = years to expiry, sigma = implied volatility. Rates are left out: the future already
// carries them, and discounting the premium over a few weeks moves it by well under 1%.
const normCdf = (x) => {
  // Abramowitz–Stegun 7.1.26 via erf, accurate to ~1e-7
  const z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + 0.3275911 * z);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
};
const normPdf = (x) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
export { normCdf };
export const bsPrice = (F, K, T, sigma, isCall) => {
  if (T <= 0 || sigma <= 0 || F <= 0 || K <= 0) return isCall ? Math.max(0, F - K) : Math.max(0, K - F);
  const sd = sigma * Math.sqrt(T);
  const d1 = (Math.log(F / K) + sd * sd / 2) / sd, d2 = d1 - sd;
  return isCall ? F * normCdf(d1) - K * normCdf(d2) : K * normCdf(-d2) - F * normCdf(-d1);
};
export const bsGreeks = (F, K, T, sigma, isCall) => {
  if (T <= 0 || sigma <= 0 || F <= 0 || K <= 0) return { delta: isCall ? (F > K ? 1 : 0) : (F < K ? -1 : 0), gamma: 0, theta: 0, vega: 0 };
  const sd = sigma * Math.sqrt(T);
  const d1 = (Math.log(F / K) + sd * sd / 2) / sd;
  return {
    delta: isCall ? normCdf(d1) : normCdf(d1) - 1,
    gamma: normPdf(d1) / (F * sd),
    vega: F * normPdf(d1) * Math.sqrt(T) / 100,                // per 1 point of IV
    theta: (-F * normPdf(d1) * sigma / (2 * Math.sqrt(T))) / 365, // per calendar day
  };
};
/** The volatility that prices the option at `price`, or null when no volatility can (below intrinsic, above the future). */
export const impliedVol = (price, F, K, T, isCall) => {
  if (!(price > 0) || !(F > 0) || !(K > 0) || !(T > 0)) return null;
  const intrinsic = isCall ? Math.max(0, F - K) : Math.max(0, K - F);
  const cap = isCall ? F : K;
  if (price <= intrinsic + 1e-9 || price >= cap) return null;
  let lo = 1e-4, hi = 5;
  for (let i = 0; i < 100; i++) { const mid = (lo + hi) / 2; if (bsPrice(F, K, T, mid, isCall) > price) hi = mid; else lo = mid; }
  return (lo + hi) / 2;
};
