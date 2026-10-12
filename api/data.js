// GET/PUT /api/data — passcode-protected cloud copy of your NSF² data, stored in a private Vercel Blob store.
import { get, put } from "@vercel/blob";
import { handle } from "./_lib/sync.js";

const blobStore = {
  async read(path) {
    const r = await get(path, { access: "private", useCache: false });
    if (!r || r.statusCode !== 200 || !r.stream) return null;
    return await new Response(r.stream).text();
  },
  async write(path, text) {
    await put(path, text, { access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60 });
  },
};

const run = (request) => handle(request, { store: blobStore, passcode: process.env.APP_PASSCODE });
export const GET = run;
export const PUT = run;
