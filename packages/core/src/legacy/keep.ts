/** Copies the old files and photos over, checking every one against its checksum. */
import { BenchError } from "../contract/index.js";
import type { FileStore } from "../files/store.js";
import type { Tally } from "./carry.js";
import type { KeptUpload } from "./files.js";
import type { OldWorkshop } from "./read.js";
import type { OldSource } from "./source.js";
import { blobPath, explained, keepBlob, keepBytes, readUploads } from "./uploads.js";
import type { Kept, OldUpload } from "./uploads.js";
import { count } from "./wording.js";

const PROGRESS_EVERY = 50;

export interface KeptFiles {
  uploads: KeptUpload[];
  /** By the old photo's ID. */
  photos: Map<string, Kept>;
  /** How many uploads there were, readable or not. */
  found: number;
  /** Uploads of projects that had been removed. */
  ofRemoved: number;
}

/** One bad file is reported and never stops the rest. Without somewhere to put them, files are only checked. */
export async function keepFiles({ dir, db }: OldSource, old: OldWorkshop, files: FileStore | null, now: string, tally: Tally, onProgress: (message: string) => void): Promise<KeptFiles> {
  let unreadable = 0;
  const uploads = await readUploads(dir, now, (record) => {
    unreadable += 1;
    tally.warn(`An old file could not be brought over, because its record ${record} is damaged.`);
  });
  const removed = new Set(old.projects.filter((project) => project.removed).map((project) => project.id));
  const wanted = uploads.filter((upload) => !removed.has(upload.projectId));
  const kept: KeptFiles = { uploads: [], photos: new Map(), found: uploads.length + unreadable, ofRemoved: uploads.length - wanted.length };

  let checked = 0;
  const photos = old.items.flatMap((item) => item.images.map((image) => ({ item, image })));
  const total = wanted.length + photos.length;
  if (total > 0) onProgress(`Checking ${count(total, "file")}`);
  const attempt = async (what: string, keep: () => Promise<void>): Promise<void> => {
    try {
      await keep();
    } catch (cause) {
      const error = cause instanceof BenchError ? cause : explained(cause);
      if (!(error instanceof BenchError)) throw error;
      if (error.code === "busy") throw new BenchError("busy", "The disk is full, so nothing was brought over. Free some space, then run this again. It carries on from the files already copied.");
      tally.warn(`${what} could not be brought over: ${error.message.charAt(0).toLowerCase()}${error.message.slice(1).replace(/\.$/u, "")}.`);
    }
    checked += 1;
    if (checked % PROGRESS_EVERY === 0 && checked < total) onProgress(`Checked ${checked} of ${count(total, "file")}`);
  };

  for (const upload of wanted) {
    await attempt(`The file ${upload.name}${inProject(upload, old)}`, async () => {
      kept.uploads.push({ upload, ...(await keepBlob(blobPath(dir, upload.sha256), upload.sha256, files)) });
    });
  }
  for (const { item, image } of photos) {
    await attempt(`A photo of ${item.name}`, async () => {
      const bytes = db.bytes("inventory_images", "content", image.id);
      if (!bytes) throw new BenchError("not_found", "it is missing from the old database");
      kept.photos.set(image.id, await keepBytes(bytes, image.sha256, files));
    });
  }
  return kept;
}

function inProject(upload: OldUpload, old: OldWorkshop): string {
  const project = old.projects.find((entry) => entry.id === upload.projectId);
  return project ? ` of ${project.name}` : "";
}
