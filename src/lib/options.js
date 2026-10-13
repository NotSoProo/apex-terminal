const bsNormCdf = (x) => {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
};
const bsNormPdf = (x) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
export const bsPrice = (S, K, T, sigma, isCall) => {
  if (T <= 0 || sigma <= 0 || S <= 0 || K <= 0) return isCall ? Math.max(0, S - K) : Math.max(0, K - S);
  const d1 = (Math.log(S / K) + (sigma * sigma / 2) * T) / (sigma * Math.sqrt(T));
  const d2 = d1 - sigma * Math.sqrt(T);
  return isCall ? S * bsNormCdf(d1) - K * bsNormCdf(d2) : K * bsNormCdf(-d2) - S * bsNormCdf(-d1);
};
export const bsGreeks = (S, K, T, sigma, isCall) => {
  if (T <= 0 || sigma <= 0 || S <= 0 || K <= 0) return { delta: isCall ? (S > K ? 1 : 0) : (S < K ? -1 : 0), gamma: 0, theta: 0, vega: 0 };
  const d1 = (Math.log(S / K) + (sigma * sigma / 2) * T) / (sigma * Math.sqrt(T));
  return {
    delta: isCall ? bsNormCdf(d1) : bsNormCdf(d1) - 1,
    gamma: bsNormPdf(d1) / (S * sigma * Math.sqrt(T)),
    vega: S * bsNormPdf(d1) * Math.sqrt(T) / 100,                // per 1% IV
    theta: (-S * bsNormPdf(d1) * sigma / (2 * Math.sqrt(T))) / 365, // per calendar day
  };
};
export const bsImpliedVol = (price, S, K, T, isCall) => {
  let lo = 0.01, hi = 3.0;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (bsPrice(S, K, T, mid, isCall) > price) hi = mid; else lo = mid; }
  return (lo + hi) / 2;
};
