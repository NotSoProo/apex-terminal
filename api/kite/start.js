// GET /api/kite/start → { url } of Zerodha's login page, with a signed state the callback checks. Needs your passcode.
import { handleStart } from "../_lib/kite-handlers.js";

export const GET = (request) => handleStart(request, { env: process.env });
