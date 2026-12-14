// GET/PUT /api/data — passcode-protected cloud copy of your NSF² data, stored in a private Vercel Blob store.
// POST/DELETE ?members: NSF² Learn's students, added by its admin (see README "NSF² Learn"); the owner's app answers 410.
// GET ?cohort: the strategy pool (#84 phase 7, _lib/cohort.js). Served by this same function so the pool's Blob reads land
// on the same meter as the sync's (each api/*.js is its own function, with its own memory).
import { handle } from "./_lib/sync.js";
import { handleCohort } from "./_lib/cohort.js";
import { blobStore } from "./_lib/blob.js";

// NSF_EDITION=student on NSF² Learn's own Vercel project (issue #84): students share its allowance evenly
const env = process.env;
const run = (request) => new URL(request.url).searchParams.has("cohort")
  ? handleCohort(request, { store: blobStore, passcode: env.APP_PASSCODE, edition: env.NSF_EDITION, key: env.COHORT_KEY,
    ownerUrl: env.OWNER_URL || "https://apex-terminal-chi.vercel.app", learnUrl: env.LEARN_URL || "https://nsf-learn.vercel.app" })
  : handle(request, { store: blobStore, passcode: env.APP_PASSCODE, edition: env.NSF_EDITION });
export const GET = run;
export const PUT = run;
export const POST = run;
export const DELETE = run;
