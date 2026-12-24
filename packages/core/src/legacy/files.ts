/** Old uploads and item photos become files, with repeats of a name in one place as editions. */
import type { Actor, FileKind } from "../contract/index.js";
import { detectFile, safeFileName } from "../files/detect.js";
import type { Codes, Ready } from "./carry.js";
import { group, text } from "./fields.js";
import { OLD_APP } from "./ledger.js";
import type { OldImage, OldItem, OldWorkshop } from "./read.js";
import type { Kept, OldUpload } from "./uploads.js";
import { capital, clip, lines, plain, sentence } from "./wording.js";

/** Roles that say more than the file name does. */
const TELLING_ROLES: ReadonlySet<string> = new Set(["brief", "design_record", "cad_source", "source", "validation", "slicer_project", "firmware", "drawing"]);
const KIND_OF_ROLE: Record<string, FileKind> = {
  cad: "model", step: "model", stl: "model", three_mf: "model", cad_source: "model", slicer_project: "slice", gcode: "gcode", firmware: "firmware",
  drawing: "drawing", photo: "image", document: "document", brief: "document", design_record: "document", validation: "document", text: "document"
};
const AGENT_NAMES = /\b(?:codex|claude|chatgpt|gpt|gemini|copilot|cursor|agent|assistant|bot)\b/iu;

export interface KeptUpload extends Kept {
  upload: OldUpload;
}

export function convertUploads(kept: readonly KeptUpload[], old: OldWorkshop, codes: Codes): Ready<"files">[] {
  const chains = new Map<string, KeptUpload[]>();
  const chainOfArtifact = new Map<string, string>();
  for (const entry of kept) {
    const { upload } = entry;
    const place = upload.workId ? `work ${upload.workId}` : `project ${upload.projectId} ${upload.revisionId ?? ""}`;
    const key = chainOfArtifact.get(upload.artifactId) ?? `${place}\n${safeFileName(upload.name).toLowerCase()}`;
    chainOfArtifact.set(upload.artifactId, key);
    chains.set(key, [...(chains.get(key) ?? []), entry]);
  }
  return [...chains.values()].flatMap((chain) => convertChain(chain, old, codes));
}

function convertChain(chain: readonly KeptUpload[], old: OldWorkshop, codes: Codes): Ready<"files">[] {
  const retired = ({ upload }: KeptUpload): boolean => old.fileDetails.get(upload.artifactId)?.retired === true;
  // A withdrawn upload must never end up as the newest edition of a file still in use.
  const inOrder = [...chain.filter(retired), ...chain.filter((entry) => !retired(entry))];
  const rows: Ready<"files">[] = [];
  const newest = new Map<string, string>();
  let previousEntry: KeptUpload | undefined;
  for (const entry of inOrder) {
    const { upload, sha256, size, head } = entry;
    const previous = rows.at(-1);
    const row: Ready<"files"> = previous?.sha256 === sha256 ? previous : {
      id: codes.next("files"), name: safeFileName(upload.name), ...whatItIs(upload, head), size, sha256,
      projectId: codes.find("project", upload.projectId), versionId: upload.workId ? null : codes.find("revision", upload.revisionId), itemId: null, runId: null,
      note: null, edition: rows.length + 1, replacedBy: null, author: authorOf(text(old.fileDetails.get(upload.artifactId) ?? {}, "author")),
      createdAt: upload.createdAt, updatedAt: upload.createdAt
    };
    const note = noteFor(entry, retired(entry), old, codes);
    // The same bytes sent twice are one file. What was said about it both times is kept, unless it was withdrawn in between.
    row.note = row === previous && previousEntry && !retired(previousEntry) && row.note !== note ? lines(row.note, note) : note;
    if (row !== previous) {
      if (previous) previous.replacedBy = row.id;
      rows.push(row);
    }
    previousEntry = entry;
    codes.link("upload", upload.id, row.id);
    newest.set(upload.artifactId, row.id);
  }
  for (const [artifactId, id] of newest) codes.link("file", artifactId, id);
  return rows;
}

function whatItIs(upload: OldUpload, head: Uint8Array): { kind: FileKind; mediaType: string } {
  const detected = detectFile(safeFileName(upload.name), head);
  const byRole = KIND_OF_ROLE[upload.role ?? ""];
  if (detected.kind === "document" && upload.role === "drawing") return { ...detected, kind: "drawing" };
  // Trust the old label only where the name says nothing, and never let it turn other bytes into a picture.
  return detected.kind === "other" && byRole && byRole !== "image" ? { ...detected, kind: byRole } : detected;
}

function noteFor({ upload }: KeptUpload, retired: boolean, old: OldWorkshop, codes: Codes): string | null {
  const work = old.works.find((entry) => entry.id === upload.workId);
  const stage = old.workRevisions.find((entry) => entry.id === upload.revisionId);
  const machine = Object.entries(group(old.fileDetails.get(upload.artifactId) ?? {}, "machineBinding"))
    .flatMap(([key, value]) => (typeof value === "string" ? [`${bindingName(key)} ${codes.find("item", value) ?? value}`] : []));
  const setup = codes.find("setup", old.setupOfFile.get(upload.artifactId));
  return lines(
    retired && "Withdrawn in the old BenchLedger. Check for a newer file before using it.",
    upload.role && TELLING_ROLES.has(upload.role) && sentence(upload.role === "cad_source" ? "CAD source" : capital(plain(upload.role))),
    upload.description,
    work && `Part of ${work.name}${stage && stage.number > 1 ? `, ${stage.label}` : ""}.`,
    upload.source && sentence(`Source: ${upload.source}`),
    machine.length > 0 && sentence(`Made for ${machine.join(", ")}`),
    setup && `Print settings are in ${setup}.`,
    !codes.find("project", upload.projectId) && "Its old project no longer exists."
  );
}

/** "printerItemId" reads as "printer". */
function bindingName(key: string): string {
  return plain(key.replace(/([a-z])([A-Z])/gu, "$1 $2")).toLowerCase().replace(/(?: item)? id$/u, "");
}

function authorOf(name: string | null): Actor {
  if (name === null) return OLD_APP;
  // Sign-in names and addresses stay behind.
  if (name.includes("@")) return { kind: "person", name: "You" };
  return { kind: AGENT_NAMES.test(name) ? "agent" : "person", name: clip(name, 80) };
}

export function convertPhotos(item: OldItem, kept: ReadonlyMap<string, Kept>, codes: Codes): Ready<"files">[] {
  const taken = new Set<string>();
  return item.images.flatMap((image) => {
    const id = codes.find("image", image.id);
    const bytes = kept.get(image.id);
    if (!id || !bytes) return [];
    return [{
      id, name: photoName(image, taken), kind: "image" as const, mediaType: "image/webp", size: bytes.size, sha256: bytes.sha256,
      projectId: null, versionId: null, itemId: codes.find("item", item.id), runId: null,
      note: lines(image.caption, image.source === "reference" && "A reference picture, not a photo of this one.", image.source === "generated" && "A generated picture, not a photo of this one."),
      edition: 1, replacedBy: null, author: OLD_APP, createdAt: image.createdAt, updatedAt: image.createdAt
    }];
  });
}

/** Whatever was uploaded, the old app kept a WebP. Two photos with one name are two photos, not editions. */
function photoName(image: OldImage, taken: Set<string>): string {
  const base = safeFileName(image.name).replace(/\.[^.]*$/u, "") || "photo";
  let name = `${base}.webp`;
  for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${base} ${n}.webp`;
  taken.add(name.toLowerCase());
  return name;
}
