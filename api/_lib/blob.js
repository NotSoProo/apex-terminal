// Tiny text store on top of the private Vercel Blob store connected to this project.
import { get, put } from "@vercel/blob";

export const blobStore = {
  async read(path) {
    const r = await get(path, { access: "private", useCache: false });
    if (!r || r.statusCode !== 200 || !r.stream) return null;
    return await new Response(r.stream).text();
  },
  async write(path, text) {
    await put(path, text, { access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60 });
  },
};
