/** Previews for photos and other pictures. */
import sharp from "sharp";
import type { Sharp } from "sharp";
import { BenchError } from "../contract/index.js";

export interface Picture {
  width: number;
  height: number;
  thumb: Uint8Array;
  view: Uint8Array;
}

/** Room for a 108 megapixel phone photo, small enough to unpack on a home server. */
const MAX_PIXELS = 120_000_000;
const THUMB_PX = 640;
const VIEW_PX = 1280;

/** Turns a picture the right way up and makes small copies without location or camera details. */
export async function readPicture(source: string | Uint8Array): Promise<Picture> {
  try {
    // Only the first frame or page is used. Small faults that cameras leave behind are let through.
    const image = (): Sharp => sharp(source, { limitInputPixels: MAX_PIXELS, failOn: "error" }).rotate();
    const { width, height, hasAlpha, autoOrient } = await image().metadata();
    const small = (size: number): Sharp => image().resize({ width: size, height: size, fit: "inside", withoutEnlargement: true });
    const thumb = await small(THUMB_PX).webp({ quality: 80 }).toBuffer();
    const view = await (hasAlpha ? small(VIEW_PX).png() : small(VIEW_PX).jpeg({ quality: 82, mozjpeg: true })).toBuffer();
    return { width: autoOrient.width ?? width, height: autoOrient.height ?? height, thumb: new Uint8Array(thumb), view: new Uint8Array(view) };
  } catch (error) {
    if (error instanceof Error && /pixel limit/iu.test(error.message)) throw new BenchError("too_large", "This picture has too many pixels to preview. Make a smaller copy and upload that as well.");
    throw new BenchError("unsupported", "This picture could not be opened. Save it as a JPEG or PNG and upload that.");
  }
}
