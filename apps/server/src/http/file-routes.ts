/** Uploading, downloading and previewing files. */
import type { Readable } from "node:stream";
import type { FastifyInstance, FastifyReply, FastifyRequest, RouteOptions } from "fastify";
import { BenchError } from "@benchledger/core";
import type { Bench, BenchFile } from "@benchledger/core";
import type { ServerConfig } from "../config.js";
import type { SignedLinks } from "./links.js";
import { requireAccess } from "./protect.js";
import { contentDisposition, isPicture, safeMediaType, sendFile } from "./send-file.js";

/** The content behind a file code never changes, but a preview may appear or improve. */
const CONTENT_CACHE = "private, max-age=3600";
const PREVIEW_CACHE = "private, max-age=60, stale-while-revalidate=86400";

type StoredFile = NonNullable<ReturnType<Bench["store"]["get"]>> & { name: string; mediaType: string; sha256: string };
type ById = { Params: { id: string } };

export interface FileRoutesOptions {
  bench: Bench;
  config: ServerConfig;
  links: SignedLinks;
}

export async function fileRoutes(app: FastifyInstance, { bench, config, links }: FileRoutesOptions): Promise<void> {
  // The body goes straight to disk as it arrives, whatever its type says.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", (_request, payload, done) => done(null, payload));

  const fileFor = (id: string): StoredFile => {
    const file = bench.store.get("files", id);
    if (!file) throw new BenchError("not_found", `There is no file ${id}.`);
    return file;
  };

  const sendContent = (request: FastifyRequest, reply: FastifyReply, file: StoredFile, how: "attachment" | "inline"): Promise<FastifyReply> =>
    sendFile(request, reply, {
      path: bench.files.path(file.sha256),
      mediaType: safeMediaType(file.mediaType),
      disposition: contentDisposition(how, file.name),
      tag: file.sha256,
      cacheControl: CONTENT_CACHE
    });

  // -------------------------------------------------------------- upload

  const upload = { bodyLimit: config.maxUploadBytes };

  const receive = async (request: FastifyRequest, store: (body: AsyncIterable<Uint8Array>) => Promise<BenchFile>): Promise<{ ok: true; result: BenchFile }> => {
    const body = request.body as Readable | undefined;
    try {
      return { ok: true, result: await store(contentsOf(body)) };
    } catch (error) {
      if (body) await dropRest(body, config.maxUploadBytes);
      throw error;
    }
  };

  app.put("/api/files", { ...upload, config: { access: "write" } }, async (request) => {
    const { actor } = requireAccess(request.principal, "write");
    const query = request.query as Record<string, string | string[] | undefined>;
    const value = (key: string): string | undefined => [query[key]].flat()[0]?.trim() || undefined;
    const name = value("name");
    if (name === undefined || name.length > 200) throw new BenchError("invalid", "Give the file a name: PUT /api/files?name=lid.stl");
    const place = {
      name, project: value("project"), version: query.version === "" ? null : value("version"), item: value("item"), run: value("run"), note: value("note"),
      cover: isYes(value("cover")), another: isYes(value("another"))
    };
    return receive(request, (body) => bench.addFile(body, place, actor));
  });

  app.route<{ Params: { ticket: string } }>({
    method: ["PUT", "POST"],
    url: "/u/:ticket",
    ...upload,
    handler: async (request) => {
      const { ticket } = request.params;
      // Somebody without a good link does not get to send anything.
      bench.uploadTicket(ticket);
      const { ok, result } = await receive(request, (body) => bench.completeUpload(ticket, body));
      // An assistant sends this with curl and reads the reply, so it says what to do next.
      const place = result.projectId ? ` on ${result.projectId}` : "";
      return { ok, message: `Stored as ${result.id} ${result.name}${place}. Use read_file with ${result.id} to see what is in it.`, result };
    }
  });

  // ------------------------------------------------------------ download

  // HEAD is listed because the automatic version would report a length of zero.
  const reading = { method: ["GET", "HEAD"], config: { access: "read" } } satisfies Partial<RouteOptions>;

  app.route<ById>({ ...reading, url: "/api/files/:id/content", handler: async (request, reply) => {
    const file = fileFor(request.params.id);
    const { inline } = request.query as { inline?: string };
    return sendContent(request, reply, file, inline === "1" && file.mediaType === "application/pdf" ? "inline" : "attachment");
  } });

  app.route<{ Params: { signed: string } }>({ method: ["GET", "HEAD"], url: "/d/:signed", handler: async (request, reply) => {
    const id = links.fileOf(request.params.signed);
    if (id === null) throw new BenchError("not_found", "This download link has expired. Ask for a new one with read_file.");
    return sendContent(request, reply, fileFor(id), "attachment");
  } });

  app.route<ById>({ ...reading, url: "/api/files/:id/image", handler: async (request, reply) => {
    const file = fileFor(request.params.id);
    if (!isPicture(file.mediaType)) throw new BenchError("unsupported", `${file.name} is not a picture a browser can show.`);
    return sendContent(request, reply, file, "inline");
  } });

  // ------------------------------------------------------------- preview

  const previews = [
    ["thumb", "thumb.webp", "image/webp"],
    ["view", "view.png", pictureType],
    ["mesh", "mesh.bin", "application/octet-stream"]
  ] as const;
  for (const [address, name, mediaType] of previews) {
    app.route<ById>({ ...reading, url: `/api/files/:id/${address}`, handler: async (request, reply) => {
      const file = fileFor(request.params.id);
      try {
        return await sendFile(request, reply, {
          path: bench.files.derivedPath(file.sha256, name),
          mediaType,
          disposition: "inline",
          tag: `${file.sha256}-${address}`,
          cacheControl: PREVIEW_CACHE
        });
      } catch (error) {
        // Asked for too early is not missing. Whoever listens for changes hears when it is there.
        if (bench.analysis.isReading(file.sha256)) return reply.code(204).header("cache-control", "no-store").send();
        throw error;
      }
    } });
  }
}

const isYes = (value: string | undefined): boolean => value === "1" || value === "true";

/** The larger preview is stored as PNG or JPEG, whichever was smaller. */
function pictureType(head: Uint8Array): string {
  return head[0] === 0xff && head[1] === 0xd8 ? "image/jpeg" : "image/png";
}

/** The request body as it arrives. The file store stops it at the size limit when no length was declared. */
async function* contentsOf(body: Readable | undefined): AsyncGenerator<Uint8Array> {
  let empty = true;
  for await (const chunk of body?.iterator({ destroyOnReturn: false }) ?? []) {
    empty = false;
    yield chunk as Buffer;
  }
  if (empty) throw new BenchError("invalid", "That file is empty. Send its contents as the body of the request.");
}

/** Reads the rest of a refused file and drops it. Most senders only look at the answer once they have sent everything. */
async function dropRest(body: Readable, maxBytes: number): Promise<void> {
  let left = maxBytes;
  try {
    for await (const chunk of body.iterator({ destroyOnReturn: false })) {
      left -= (chunk as Buffer).length;
      if (left < 0) return;
    }
  } catch {
    // The sender is gone, so nobody is waiting for the answer.
  }
}
