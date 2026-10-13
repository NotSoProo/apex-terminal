// Sync data travels and is stored gzip-compressed (JSON shrinks ~10×). Older copies are plain JSON; both read the same.
import { gzipSync, gunzipSync } from "node:zlib";

const MAX_TEXT = 60_000_000; // decompressed size cap, so a corrupt or hostile upload can't exhaust memory
export const isGzip = (buf) => buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b;
export const bytesToText = (buf) => (isGzip(buf) ? gunzipSync(buf, { maxOutputLength: MAX_TEXT }) : Buffer.from(buf)).toString("utf8");
export const jsonToGzip = (value) => gzipSync(Buffer.from(JSON.stringify(value)));
