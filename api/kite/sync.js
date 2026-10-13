// GET /api/kite/sync — today's fills + open positions from Kite. Needs your passcode. See makeSyncHandler.
import { makeSyncHandler } from "../_lib/kite-handlers.js";
import { blobStore } from "../_lib/blob.js";

const handleSync = makeSyncHandler(); // one per server instance: remembers today's session between calls
export const GET = (request) => handleSync(request, { store: blobStore, env: process.env });
