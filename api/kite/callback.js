// GET /api/kite/callback — Zerodha redirects here after you log in. See handleCallback.
import { handleCallback } from "../_lib/kite-handlers.js";
import { blobStore } from "../_lib/blob.js";

export const GET = (request) => handleCallback(request, { store: blobStore, env: process.env });
