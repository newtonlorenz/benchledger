/** Pictures that stand where a phone photo would. The files that use them say they are renders. */
import sharp from "sharp";
import { boundsOf } from "../../contract/index.js";
import type { MeshDocument } from "../../contract/index.js";
import { drawScene, fitFrame } from "../../files/cad/raster.js";
import type { Camera, Picture } from "../../files/cad/raster.js";
import { buildScene } from "../../files/cad/scene.js";
import { renderMesh } from "../../files/render.js";
import type { Piece } from "../shapes/pieces.js";

const [WIDTH, HEIGHT] = [1200, 900];

export interface Shot {
  /** Degrees round the object and above the bench. */
  turn: number;
  tilt: number;
  bench: string;
}

const asDocument = (pieces: readonly Piece[]): MeshDocument => {
  const parts = pieces.map(({ name, group, color, shape }, at) => ({ id: String(at + 1), name, group, color, ...shape }));
  return { parts, ...boundsOf(parts), warnings: [] };
};

/** The small picture a slicer keeps inside its project file. */
export async function platePicture(pieces: readonly Piece[]): Promise<Uint8Array> {
  const { thumb } = await renderMesh(asDocument(pieces));
  return new Uint8Array(await sharp(thumb).resize(512).png().toBuffer());
}

export async function takePicture(pieces: readonly Piece[], { turn, tilt, bench }: Shot): Promise<Uint8Array> {
  const document = asDocument(pieces);
  const scene = buildScene(document);
  const camera = cameraAt(turn, tilt, Math.hypot(...document.max.map((value, axis) => value - document.min[axis]!)) * 2.4);
  const frame = fitFrame(scene, camera, WIDTH, HEIGHT, 0.74);
  const object = drawScene(scene, camera, frame);

  // The shadow is the same object pressed flat on the bench, pushed away from the light.
  const flat = scene.positions.slice();
  for (let at = 0; at < flat.length; at += 3) {
    const high = flat[at + 2]! - document.min[2];
    flat[at] = flat[at]! + high * 0.42;
    flat[at + 1] = flat[at + 1]! - high * 0.16;
    flat[at + 2] = document.min[2];
  }
  const small = { width: WIDTH / 4, height: HEIGHT / 4, scale: frame.scale / 4, centerX: frame.centerX / 4, centerY: frame.centerY / 4 };
  const shadow = drawScene({ ...scene, positions: flat }, camera, small);
  const backdrop = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
    <defs><radialGradient id="light" cx="38%" cy="30%" r="95%">
      <stop offset="0" stop-color="#fff" stop-opacity=".42"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/>
    </radialGradient></defs>
    <rect width="100%" height="100%" fill="${bench}"/><rect width="100%" height="100%" fill="url(#light)"/>
  </svg>`);
  const soft = await sharp(shade(shadow), { raw: { width: shadow.width, height: shadow.height, channels: 4 } }).blur(4).resize(WIDTH, HEIGHT).png().toBuffer();
  const sharpEdged = await sharp(object.data, { raw: { width: WIDTH, height: HEIGHT, channels: 4, premultiplied: true } }).png({ compressionLevel: 1 }).toBuffer();
  return new Uint8Array(await sharp(backdrop).composite([{ input: soft }, { input: sharpEdged }]).flatten().jpeg({ quality: 86 }).toBuffer());
}

function cameraAt(turnDegrees: number, tiltDegrees: number, distance: number): Camera {
  const [turn, tilt] = [(turnDegrees * Math.PI) / 180, (tiltDegrees * Math.PI) / 180];
  return {
    right: [Math.cos(turn), Math.sin(turn), 0],
    up: [-Math.sin(turn) * Math.sin(tilt), Math.cos(turn) * Math.sin(tilt), Math.cos(tilt)],
    toward: [Math.sin(turn) * Math.cos(tilt), -Math.cos(turn) * Math.cos(tilt), Math.sin(tilt)],
    distance
  };
}

/** Black where the object was, about a third as strong. */
function shade({ data }: Picture): Uint8Array {
  const output = new Uint8Array(data.length);
  for (let at = 3; at < data.length; at += 4) output[at] = data[at]! * 0.36;
  return output;
}
