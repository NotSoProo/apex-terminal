// Tiny byte store on top of the private Vercel Blob store connected to this project.
// Each read is one "simple operation" and each write one "advanced operation" on Vercel's free-plan meter.
import { get, put, list, BlobPreconditionFailedError } from "@vercel/blob";
import { bytesToText } from "./codec.js";

export const blobStore = {
  /** → null when missing; { status: 304, etag } when unchanged since `ifNoneMatch`; else { status: 200, bytes, etag } */
  async read(path, { ifNoneMatch } = {}) {
    const r = await get(path, { access: "private", useCache: false, ...(ifNoneMatch ? { ifNoneMatch } : {}) });
    if (!r) return null;
    if (r.statusCode === 304) return { status: 304, etag: r.blob.etag };
    if (r.statusCode !== 200 || !r.stream) return null;
    return { status: 200, bytes: Buffer.from(await new Response(r.stream).arrayBuffer()), etag: r.blob.etag };
  },
  /** → { etag }. With `ifMatch`, fails with err.precondition when the blob changed since it was read. */
  async write(path, bytes, { ifMatch } = {}) {
    try {
      const r = await put(path, bytes, {
        access: "private", contentType: "application/octet-stream", addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60,
        ...(ifMatch ? { ifMatch } : {}),
      });
      return { etag: r.etag };
    } catch (err) {
      if (err instanceof BlobPreconditionFailedError) { const e = new Error("changed since it was read"); e.precondition = true; throw e; }
      throw err;
    }
  },
  /** Pathnames under a prefix. Each page of up to 1,000 is one advanced operation, so this is used sparingly. */
  async list(prefix) {
    const out = [];
    let cursor;
    do {
      const r = await list({ prefix, cursor, limit: 1000 });
      out.push(...r.blobs.map(b => b.pathname));
      cursor = r.hasMore ? r.cursor : undefined;
    } while (cursor);
    return out;
  },
  async readText(path) {
    const r = await this.read(path);
    return r?.status === 200 ? bytesToText(r.bytes) : null;
  },
};
