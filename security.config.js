// Content Security Policy for the app: only this site's own scripts, styles, fonts, images and API. Inline style
// attributes are allowed (React and the charts set them); inline scripts are not, so injected markup can't run code.
// vite.config.js puts it in index.html at build time; vercel.json sends the same policy as a header and adds
// frame-ancestors (which only works as a header). tests/unit/security.test.mjs keeps the two in step.
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://s3.tradingview.com",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join("; ");
