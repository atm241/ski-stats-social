import "server-only";
import sharp from "sharp";
import { sniffImageMime } from "./imageMagic";

/** Longest side of a stored ski-day photo; the web and phone clients shrink to this before sending. */
export const MAX_PHOTO_PX = 1400;

/**
 * Re-encodes an uploaded picture as a plain JPEG no larger than `maxPx`, or null if it isn't a JPEG,
 * PNG or WebP. Camera files carry where and when they were taken, and sometimes the phone's owner;
 * only the pixels survive this, so none of that can reach other people whichever client sent it.
 */
export async function cleanPhoto(input: Uint8Array, maxPx = MAX_PHOTO_PX) {
  if (!sniffImageMime(input)) return null;
  try {
    const { data, info } = await sharp(input, { limitInputPixels: 50_000_000 })
      .rotate() // turn it upright first: the orientation tag goes too
      .resize({ width: maxPx, height: maxPx, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 85 })
      .toBuffer({ resolveWithObject: true });
    return { bytes: new Uint8Array(data), mimeType: "image/jpeg", width: info.width, height: info.height };
  } catch {
    return null; // damaged, or far too many pixels
  }
}
