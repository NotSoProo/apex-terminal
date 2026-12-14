// GET /api/cohort — the strategy pool (#84 phase 7): totals of everyone's reviewed strategy trades, never anyone's rows.
// On NSF² Learn it adds the pool up; on Atul's server it asks Learn for it (and hands Learn his rows). See _lib/cohort.js.
import { handleCohort } from "./_lib/cohort.js";
import { blobStore } from "./_lib/blob.js";

const run = (request) => handleCohort(request, {
  store: blobStore, passcode: process.env.APP_PASSCODE, edition: process.env.NSF_EDITION, key: process.env.COHORT_KEY,
  ownerUrl: process.env.OWNER_URL || "https://apex-terminal-chi.vercel.app", learnUrl: process.env.LEARN_URL || "https://nsf-learn.vercel.app",
});
export const GET = run;
