/** Where files belong. The bytes themselves are the business of files/store.ts. */
import { createHash, randomBytes } from "node:crypto";
import { open } from "node:fs/promises";
import { BenchError } from "../contract/index.js";
import type { Actor, BenchFile, FileKind } from "../contract/index.js";
import { detectFile, extensionOf, safeFileName } from "../files/detect.js";
import type { AnalysisQueue } from "../files/queue.js";
import { ANALYSER_VERSION } from "../files/types.js";
import type { StoredBytes } from "../files/types.js";
import type { Store, Tx } from "../store/store.js";
import type { FileRow } from "../store/tables.js";
import type { Handler, OpContext } from "./context.js";
import { startDesigning } from "./projects.js";
import { fileOf, linkTo, resolve, resolveVersion } from "./resolve.js";
import { Views } from "./views.js";

/** Codes or names saying what a file is attached to. */
export interface FilePlace {
  project?: string | null | undefined;
  version?: string | null | undefined;
  item?: string | null | undefined;
  run?: string | null | undefined;
  note?: string | null | undefined;
  cover?: boolean | undefined;
  /** One more picture, whatever else has this name already. It then gets a number, and hides nothing. */
  another?: boolean | undefined;
}

interface Spot {
  projectId: string | null;
  versionId: string | null;
  itemId: string | null;
  runId: string | null;
}

const TICKET_MINUTES = 30;
const PICTURE_KINDS: ReadonlySet<FileKind> = new Set(["image", "model", "slice", "board"]);
const TEXT_ON_REQUEST: ReadonlySet<FileKind> = new Set(["board", "gcode", "model", "slice", "image"]);

/** Works out the exact rows a file belongs to. A run brings its project along; a project brings its current version, unless the version is null. */
export function spotFor(reader: Store | Tx, place: FilePlace): Spot {
  const run = place.run ? resolve(reader, "runs", place.run) : undefined;
  const loose = place.version && !place.project && !run ? resolve(reader, "versions", place.version) : undefined;
  const projectId = place.project ? resolve(reader, "projects", place.project).id : (run?.projectId ?? loose?.projectId ?? null);
  let versionId: string | null = loose?.id ?? null;
  if (projectId && !versionId && place.version !== null) {
    versionId = place.version
      ? resolveVersion(reader, projectId, place.version).id
      : ((run?.projectId === projectId ? run.versionId : null) ?? reader.get("projects", projectId)?.currentVersionId ?? null);
  }
  return { projectId, versionId, itemId: place.item ? resolve(reader, "items", place.item).id : null, runId: run?.id ?? null };
}

async function readHead(path: string): Promise<Uint8Array> {
  const handle = await open(path, "r");
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(4096), 0, 4096, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** Records stored bytes as a file: a new one, the next edition of one, or the one already there. */
function attach(tx: Tx, stored: StoredBytes, head: Uint8Array, name: string, place: FilePlace): FileRow {
  const spot = spotFor(tx, place);
  const beside = tx.list("files", { where: `"projectId" IS ? AND "versionId" IS ? AND "itemId" IS ? AND "runId" IS ?`, params: [spot.projectId, spot.versionId, spot.itemId, spot.runId] });
  const clean = place.another ? freeName(safeFileName(name), stored.sha256, beside) : safeFileName(name);
  const editions = beside.filter((file) => file.name.toLowerCase() === clean.toLowerCase() && file.replacedBy === null);
  const previous = editions.at(-1);
  const project = tx.get("projects", spot.projectId);
  const where = project?.name ?? tx.get("items", spot.itemId)?.name;

  let file: FileRow;
  if (previous && previous.sha256 === stored.sha256) {
    file = place.note === undefined ? previous : tx.update("files", previous.id, { note: place.note });
    if (file.kind === "image") showOn(tx, file, spot);
    tx.say(`Updated ${clean}`, { projectId: spot.projectId, refs: [file.id] });
  } else {
    const { kind, mediaType } = detectFile(clean, head);
    file = tx.insert("files", {
      name: clean, kind, mediaType, size: stored.size, sha256: stored.sha256, ...spot, note: place.note ?? previous?.note ?? null,
      edition: (previous?.edition ?? 0) + 1, replacedBy: null, author: tx.actor
    });
    if (previous) supersede(tx, previous, file);
    if (kind === "image") showOn(tx, file, spot);
    else startDesigning(tx, spot.projectId);
    tx.say(`${previous ? `Added edition ${file.edition} of` : "Added"} ${clean}${where ? ` to ${where}` : ""}`, { projectId: spot.projectId, refs: [file.id, spot.projectId, spot.itemId, spot.runId] });
  }
  const current = tx.get("projects", spot.projectId);
  if (current && (place.cover || (current.coverId === null && PICTURE_KINDS.has(file.kind)))) tx.update("projects", current.id, { coverId: file.id });
  return file;
}

/** "Wiring 2.jpg" when there is another "Wiring.jpg". The very same picture is not another one. */
function freeName(name: string, sha256: string, beside: readonly FileRow[]): string {
  const taken = new Set(beside.filter((file) => file.sha256 !== sha256).map((file) => file.name.toLowerCase()));
  const ending = extensionOf(name) && `.${extensionOf(name)}`;
  const stem = name.slice(0, name.length - ending.length);
  let free = name;
  for (let count = 2; taken.has(free.toLowerCase()); count += 1) free = `${stem} ${count}${name.slice(stem.length)}`;
  return free;
}

/** Everything that pointed at the older edition now shows the newer one. */
function supersede(tx: Tx, previous: FileRow, next: FileRow): void {
  tx.update("files", previous.id, { replacedBy: next.id });
  if (next.kind === "image") swapPhoto(tx, previous, next.id);
  if (!previous.projectId) return;
  if (tx.get("projects", previous.projectId)?.coverId === previous.id) tx.update("projects", previous.projectId, { coverId: next.id });
  for (const step of tx.list("steps", { where: `"projectId" = ? AND "fileId" = ?`, params: [previous.projectId, previous.id] })) tx.update("steps", step.id, { fileId: next.id });
}

/** Another edition in the very same place among the photos. What a print looked like is only changed by a photo of that print. */
export function swapPhoto(tx: Tx, was: FileRow, now: string): void {
  const swapped = (photoIds: readonly string[]): string[] => [...new Set(photoIds.map((id) => (id === was.id ? now : id)))];
  for (const item of tx.list("items", { where: `instr("photoIds", ?) > 0`, params: [`"${was.id}"`] })) tx.update("items", item.id, { photoIds: swapped(item.photoIds) }, { follows: true });
  const run = tx.get("runs", was.runId);
  if (run?.photoIds.includes(was.id)) tx.update("runs", run.id, { photoIds: swapped(run.photoIds) }, { follows: true });
}

function showOn(tx: Tx, file: FileRow, spot: Spot): void {
  for (const [table, id] of [["items", spot.itemId], ["runs", spot.runId]] as const) {
    const row = tx.get(table, id);
    // A photo shows what a print came to. Nobody worked on the print itself, so that can still be undone.
    if (row && !row.photoIds.includes(file.id)) tx.update(table, row.id, { photoIds: [...row.photoIds, file.id] }, table === "runs" ? { follows: true } : {});
  }
}

function takeOff(tx: Tx, table: "items" | "runs", id: string | null, fileId: string): void {
  const row = tx.get(table, id);
  if (row?.photoIds.includes(fileId)) tx.update(table, row.id, { photoIds: row.photoIds.filter((photo) => photo !== fileId) });
}

export async function registerFile(ctx: OpContext, stored: StoredBytes, place: FilePlace & { name: string }): Promise<BenchFile> {
  const head = await readHead(ctx.files.path(stored.sha256));
  const row = ctx.write((tx) => attach(tx, stored, head, place.name, place));
  return new Views(ctx.store).file(row);
}

// ------------------------------------------------------------ upload links

const ticketHash = (ticket: string): string => createHash("sha256").update(ticket).digest("hex");

function issueTicket(ctx: OpContext, place: FilePlace & { name: string }): { ticket: string; expiresAt: string } {
  const ticket = randomBytes(24).toString("base64url");
  const now = Date.parse(ctx.store.now());
  const expiresAt = new Date(now + TICKET_MINUTES * 60_000).toISOString();
  const { db } = ctx.store;
  db.run("DELETE FROM uploads WHERE expiresAt < ?", [new Date(now - 24 * 3_600_000).toISOString()]);
  db.run("INSERT INTO uploads (ticket, place, actor, expiresAt, usedAt) VALUES (?, ?, ?, ?, NULL)", [ticketHash(ticket), JSON.stringify(place), JSON.stringify(ctx.actor), expiresAt]);
  return { ticket, expiresAt };
}

/** What an upload link was issued for. Refuses links that are unknown, used or too old. */
export function openTicket(store: Store, ticketId: string): { place: FilePlace & { name: string }; actor: Actor } {
  const row = store.db.get<{ place: string; actor: string; expiresAt: string; usedAt: string | null }>("SELECT place, actor, expiresAt, usedAt FROM uploads WHERE ticket = ?", [ticketHash(ticketId)]);
  if (!row) throw new BenchError("not_found", "This upload link is not valid. Ask for a new one with add_file.");
  if (row.usedAt) throw new BenchError("conflict", "This upload link has already been used. Ask for a new one with add_file.");
  if (row.expiresAt < store.now()) throw new BenchError("not_found", "This upload link has expired. Ask for a new one with add_file.");
  return { place: JSON.parse(row.place) as FilePlace & { name: string }, actor: JSON.parse(row.actor) as Actor };
}

export async function completeUpload(ctx: OpContext, ticketId: string, stored: StoredBytes): Promise<BenchFile> {
  const head = await readHead(ctx.files.path(stored.sha256));
  const row = ctx.write((tx) => {
    const { place } = openTicket(ctx.store, ticketId);
    ctx.store.db.run("UPDATE uploads SET usedAt = ? WHERE ticket = ?", [tx.at, ticketHash(ticketId)]);
    return attach(tx, stored, head, place.name, place);
  });
  return new Views(ctx.store).file(row);
}

/** Queues files that were never read, or were read by an older analyser. */
export function scheduleAnalysis(store: Store, queue: AnalysisQueue): void {
  const waiting = store.db.all<{ sha256: string }>(
    `SELECT DISTINCT f.sha256 AS sha256 FROM files f LEFT JOIN file_analysis a ON a.sha256 = f.sha256
     WHERE f."deletedAt" IS NULL AND (a.sha256 IS NULL OR a.status = 'pending' OR a.analyser < ?)`,
    [ANALYSER_VERSION]
  );
  for (const { sha256 } of waiting) queue.add(sha256);
}

export const isUnread = (store: Store, sha256: string): boolean => store.db.get<{ status: string }>("SELECT status FROM file_analysis WHERE sha256 = ?", [sha256])?.status === "pending";

/** Waits briefly for a file that is still being read, so a just-uploaded slice can fill in a run. A slow computer may need longer, so ask `isUnread` afterwards. */
export async function whenRead(store: Store, sha256: string, limitMs = 8000): Promise<void> {
  if (!isUnread(store, sha256)) return;
  await new Promise<void>((done) => {
    const finish = (): void => {
      clearTimeout(timer);
      stop();
      done();
    };
    const timer = setTimeout(finish, limitMs);
    const stop = store.onChange((event) => {
      if (event.op === "file_analysis" && !isUnread(store, sha256)) finish();
    });
  });
}

// ------------------------------------------------------------ operations

export const add_file: Handler<"add_file"> = async (ctx, input) => {
  const { text, base64, ...rest } = input;
  if (text !== undefined && base64 !== undefined) throw new BenchError("invalid", "Send the content in text or in base64, not both.");
  const place: FilePlace & { name: string } = { ...rest, name: safeFileName(input.name) };
  const spot = spotFor(ctx.store, place);
  if (text === undefined && base64 === undefined) {
    const fixed: FilePlace & { name: string } = { name: place.name, project: spot.projectId, version: spot.versionId, item: spot.itemId, run: spot.runId, note: place.note, cover: place.cover };
    const { ticket, expiresAt } = issueTicket(ctx, fixed);
    const url = ctx.links.upload(ticket);
    const quoted = `'${place.name.replaceAll("'", `'\\''`)}'`;
    return { file: null, upload: { url, method: "PUT", curl: `curl --fail-with-body -T ${quoted} '${url}'`, expiresAt, maxBytes: ctx.files.maxFileBytes } };
  }
  const bytes = text === undefined ? fromBase64(base64!) : new TextEncoder().encode(text);
  const stored = await ctx.files.put(bytes);
  return { file: await registerFile(ctx, stored, place), upload: null };
};

function fromBase64(value: string): Uint8Array {
  const compact = value.replace(/^data:[^,]{0,100},/u, "").replace(/\s+/gu, "");
  if (!/^[A-Za-z0-9+/_-]*={0,2}$/u.test(compact) || compact.length === 0) throw new BenchError("invalid", "That is not valid base64.");
  return Buffer.from(compact, "base64");
}

export const save_file: Handler<"save_file"> = (ctx, input) => {
  const row = ctx.write((tx) => {
    const file = fileOf(tx, input.file);
    const projectId = linkTo(tx, "projects", input.project);
    const owner = projectId === undefined ? file.projectId : projectId;
    const moved = projectId !== undefined && projectId !== file.projectId;
    let versionId: string | null | undefined;
    if (input.version && !owner) throw new BenchError("invalid", "Say which project the version belongs to.");
    if (input.version) versionId = resolveVersion(tx, owner!, input.version).id;
    else if (input.version === null || (moved && owner === null)) versionId = null;
    else if (moved) versionId = tx.get("projects", owner)?.currentVersionId ?? null;
    const name = input.name === undefined ? undefined : safeFileName(input.name);
    // The end of the name says what a file is: shade.txt that becomes shade.stl is a model.
    const known = name !== undefined && extensionOf(name) !== extensionOf(file.name) ? detectFile(name) : undefined;
    const next = tx.update("files", file.id, {
      name, kind: input.kind ?? known?.kind, mediaType: known?.mediaType, note: input.note, projectId, versionId,
      itemId: linkTo(tx, "items", input.item), runId: linkTo(tx, "runs", input.run)
    }, { ifRev: input.ifRev });
    if (moved && file.projectId && tx.get("projects", file.projectId)?.coverId === file.id) tx.update("projects", file.projectId, { coverId: null });
    if (next.itemId !== file.itemId) takeOff(tx, "items", file.itemId, file.id);
    if (next.runId !== file.runId) takeOff(tx, "runs", file.runId, file.id);
    if (next.kind === "image") showOn(tx, next, next);
    else if (moved) startDesigning(tx, next.projectId);
    tx.say(moved && owner ? `Moved ${next.name} to ${tx.get("projects", owner)!.name}` : `Updated ${next.name}`, { projectId: owner, refs: [next.id, owner] });
    return next;
  });
  return { file: new Views(ctx.store).file(row) };
};

export const read_file: Handler<"read_file"> = async (ctx, input) => {
  const row = fileOf(ctx.store, input.file);
  await whenRead(ctx.store, row.sha256);
  const file = new Views(ctx.store).file(row);
  const wantsText = input.maxChars !== undefined || !TEXT_ON_REQUEST.has(file.kind);
  const limit = input.maxChars ?? 20_000;
  const { text, truncated } = wantsText ? await readText(ctx.files.path(row.sha256), row.size, limit) : { text: null, truncated: false };
  return { file, text, truncated, downloadUrl: ctx.links.download(row.id) };
};

/** The start of a text file, or null when the bytes are not text. */
async function readText(path: string, size: number, maxChars: number): Promise<{ text: string | null; truncated: boolean }> {
  const handle = await open(path, "r");
  try {
    const wanted = Math.min(size, maxChars * 4);
    const buffer = Buffer.alloc(wanted);
    let filled = 0;
    while (filled < wanted) {
      const { bytesRead } = await handle.read(buffer, filled, wanted - filled, filled);
      if (bytesRead === 0) break;
      filled += bytesRead;
    }
    const bytes = buffer.subarray(0, filled);
    if (bytes.includes(0)) return { text: null, truncated: false };
    let decoded: string;
    try {
      // `stream` forgives a character cut in half at the limit.
      decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: filled < size });
    } catch {
      return { text: null, truncated: false };
    }
    return { text: decoded.slice(0, maxChars), truncated: filled < size || decoded.length > maxChars };
  } finally {
    await handle.close();
  }
}
