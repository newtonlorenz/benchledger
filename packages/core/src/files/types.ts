/** The seam between file rows (ops/files.ts) and file bytes and analysis (the rest of this folder). */
import type { FileKind, FileMeta } from "../contract/index.js";

/** Small derived files kept beside the original bytes and always safe to delete. */
export type DerivedName = "thumb.webp" | "view.png" | "mesh.bin";

export interface StoredBytes {
  sha256: string;
  size: number;
}

export interface AnalysisInput {
  /** Absolute path of the stored bytes. */
  path: string;
  name: string;
  kind: FileKind;
  size: number;
  sha256: string;
}

export interface AnalysisResult {
  status: "ready" | "none" | "failed";
  meta: FileMeta;
  /** Square-ish preview, at most 640 px, WebP. */
  thumb?: Uint8Array;
  /** Larger picture for an assistant to look at: four views for a model, the board, or the image. PNG or JPEG bytes. */
  view?: Uint8Array;
  /** Geometry for the browser viewer, in the format of contract/mesh.ts. */
  mesh?: Uint8Array;
}

/** Bump when analysis learns something new, so existing files are read again. */
export const ANALYSER_VERSION = 1;
