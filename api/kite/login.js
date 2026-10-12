// GET /api/kite/login → Zerodha's login page. Zerodha sends you back to /api/kite/callback.
import { loginUrl } from "../_lib/kite.js";

export function GET() {
  const key = process.env.KITE_API_KEY;
  if (!key) return new Response(null, { status: 302, headers: { location: "/#kite=error:" + encodeURIComponent("Kite isn't set up yet"), "cache-control": "no-store" } });
  return new Response(null, { status: 302, headers: { location: loginUrl(key), "cache-control": "no-store" } });
}
