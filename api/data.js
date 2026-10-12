// GET/PUT /api/data — passcode-protected cloud copy of your NSF² data, stored in a private Vercel Blob store.
import { handle } from "./_lib/sync.js";
import { blobStore } from "./_lib/blob.js";

const run = (request) => handle(request, { store: blobStore, passcode: process.env.APP_PASSCODE });
export const GET = run;
export const PUT = run;
