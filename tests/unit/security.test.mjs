// The Content Security Policy in index.html (built) and in vercel.json's headers must say the same thing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { CSP } from "../../security.config.js";

const vercel = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"));
const header = (key) => vercel.headers.find(h => h.source === "/(.*)").headers.find(h => h.key === key)?.value;

test("vercel.json sends the same CSP as the page, plus frame-ancestors", () => {
  assert.equal(header("Content-Security-Policy"), `${CSP}; frame-ancestors 'none'`);
});
test("no inline scripts, no third-party origins (except chart pictures)", () => {
  assert.match(CSP, /script-src 'self'(;|$)/);
  // The one outside source: TradingView snapshot images a trade links to (pictures only: no scripts, no connections)
  const outside = CSP.split("; ").filter(d => /https?:/.test(d));
  assert.deepEqual(outside, ["img-src 'self' data: blob: https://s3.tradingview.com"], "every other source is this site");
  for (const k of ["X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Permissions-Policy"]) assert.ok(header(k), k);
});
test("hashed assets are cached for a year; the service worker never is", () => {
  const cc = (src) => vercel.headers.find(h => h.source === src)?.headers.find(h => h.key === "Cache-Control")?.value;
  assert.match(cc("/assets/(.*)"), /immutable/);
  assert.equal(cc("/sw.js"), "no-cache");
});
