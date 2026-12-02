// GET/PUT /api/data — passcode-protected cloud copy of your NSF² data, stored in a private Vercel Blob store.
// POST/DELETE ?members: your members (added in the app; see README "Members").
import { handle } from "./_lib/sync.js";
import { blobStore } from "./_lib/blob.js";

// NSF_EDITION=student on NSF² Learn's own Vercel project (issue #84): students share its allowance evenly
const run = (request) => handle(request, { store: blobStore, passcode: process.env.APP_PASSCODE, edition: process.env.NSF_EDITION });
export const GET = run;
export const PUT = run;
export const POST = run;
export const DELETE = run;
