// GET /api/kite/login — older versions of the app linked straight here. Logins now start inside the app (so they
// carry a signed state), so this hands over to the app, which starts the login properly.
export function GET() {
  return new Response(null, { status: 302, headers: { location: "/#kite=start", "cache-control": "no-store" } });
}
