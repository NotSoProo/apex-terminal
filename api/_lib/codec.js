// Uploads and daily backups are gzip-compressed (JSON shrinks ~10×); the live copy and older files are plain JSON.
// Both read the same.
import { gunzipSync } from "node:zlib";

const MAX_TEXT = 60_000_000; // decompressed size cap, so a corrupt or hostile upload can't exhaust memory
export const isGzip = (buf) => buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b;
/** Bytes → text, unpacking gzip. Over `max` bytes unpacked (or plain), it throws. */
export const bytesToText = (buf, max = MAX_TEXT) => {
  const out = isGzip(buf) ? gunzipSync(buf, { maxOutputLength: max }) : Buffer.from(buf);
  if (out.length > max) throw new RangeError("too large");
  return out.toString("utf8");
};
