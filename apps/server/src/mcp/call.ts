/** Runs one tool and turns the result, or what went wrong, into something a model can use. */
import { BenchError } from "@benchledger/core/contract";
import type { Bench, Links, OpInput, OpOutput } from "@benchledger/core";
import { ProtocolError, ProtocolErrorCode } from "@modelcontextprotocol/server";
import type { CallToolResult, ContentBlock } from "@modelcontextprotocol/server";
import type { Principal } from "../access/types.js";
import { readArguments } from "./arguments.js";
import { clip, fit, flat } from "./format.js";
import type { RenderContext } from "./records.js";
import { forChatGpt, RENDERERS } from "./render.js";
import { definitionOf, isToolName, TOOLS } from "./tools.js";
import type { ToolName } from "./tools.js";

/** Who is calling, and from which address. */
export interface Connection {
  principal: Principal;
  links: Links;
  /** Repeating a change with the same key returns the first result instead of doing it twice. */
  requestId?: string;
}

export interface ToolRunner {
  bench: Bench;
  /** Told about faults on our side. The assistant only learns that there was one. */
  report: (error: unknown) => void;
}

/** Tells the bridge where to send a local file. Apps do not show `_meta` to the model. */
export const UPLOAD_META = "benchledger/upload";
/** Apps drop results much over 1 MB, and base64 adds a third. */
const MAX_PICTURE_BYTES = 700_000;

export async function callTool(name: string, args: unknown, connection: Connection, { bench, report }: ToolRunner): Promise<CallToolResult> {
  if (!isToolName(name)) throw new ProtocolError(ProtocolErrorCode.InvalidParams, `There is no tool called ${clip(name, 80)}.`);
  const { principal, links, requestId } = connection;
  const { effect, input: schema } = definitionOf(name);
  if (effect !== "read" && principal.scope !== "write") {
    return failed("This connection can only read. To let you save things, the person can make a new connection with write access on the Connect page.");
  }
  const { input, ignored } = readArguments(TOOLS.find((tool) => tool.name === name)!.inputSchema, args);
  try {
    const call = { actor: principal.actor, links, ...(requestId === undefined ? {} : { requestId }) };
    const output = await bench.run(name, input as OpInput<ToolName>, call);
    const context: RenderContext = { links, now: new Date(bench.store.now()) };
    const shaped = /chatgpt|openai/iu.test(principal.actor.name) ? forChatGpt(name, output, context) : null;
    if (shaped) return { content: [{ type: "text", text: JSON.stringify(shaped) }], structuredContent: shaped };
    if (name === "add_file") context.dropPage = await dropPage(bench, input as OpInput<"add_file">, call);
    if (name === "search" && (output as OpOutput<"search">).results.length === 0) context.projects = await projectNames(bench, call);
    const text = (RENDERERS[name] as (output: unknown, context: RenderContext, input: unknown) => string)(output, context, schema.parse(input));
    const remark = ignored.length > 0 ? `\n\n${ignoredText(ignored)}` : "";
    // Whoever asks for a long file by its length gets it.
    const whole = name === "read_file" && (input as OpInput<"read_file">).maxChars !== undefined;
    return {
      content: [{ type: "text", text: `${whole ? text : fit(text)}${remark}` }, ...(await pictures(bench, name, input, output))],
      ...uploadMeta(name, output)
    };
  } catch (error) {
    if (error instanceof BenchError) return failed([explain(error), await noSuchProject(error, bench, { actor: principal.actor, links }), ignored.length > 0 && ignoredText(ignored)].filter(Boolean).join(" "));
    report(error);
    return failed("Something went wrong inside BenchLedger and nothing was returned. Read the record again before you retry, in case part of it was saved.");
  }
}

const failed = (text: string): CallToolResult => ({ isError: true, content: [{ type: "text", text }] });

const ignoredText = (ignored: readonly string[]): string =>
  `Not used, because this tool has no such field: ${ignored.slice(0, 12).map((path) => clip(path, 80)).join(", ")}. If it mattered, send it again under the right name.`;

function explain(error: BenchError): string {
  const listed = candidatesOf(error).filter(({ id }) => !error.message.includes(id));
  const { activity } = (error.details ?? {}) as { activity?: unknown };
  return [
    flat(error.message),
    typeof activity === "string" && `That is ${activity}.`,
    listed.length > 0 && `Did you mean ${listed.slice(0, 10).map(({ id, title }) => `${id} ${clip(title, 80)}`).join(", ")}?`,
    error.code === "not_found" && candidatesOf(error).length === 0 && !NO_PROJECT.test(error.message) && "Use search to find the right code.",
    error.code === "conflict" && error.message.includes("rev") && "Read it again, then send your change with the new rev."
  ].filter(Boolean).join(" ");
}

const NO_PROJECT = /^There is no project /u;
const PROJECTS_NAMED = 40;

/** Somebody who guesses a name is helped most by the names there are. */
async function noSuchProject(error: BenchError, bench: Bench, call: Parameters<Bench["run"]>[2]): Promise<string | null> {
  if (error.code !== "not_found" || !NO_PROJECT.test(error.message) || candidatesOf(error).length > 0) return null;
  const names = await projectNames(bench, call);
  return names.length ? `The projects are ${names.join(", ")}.` : "There are no projects yet. Use save_project to start one.";
}

async function projectNames(bench: Bench, call: Parameters<Bench["run"]>[2]): Promise<string[]> {
  const { projects } = await bench.run("list_projects", {}, call);
  const names = projects.slice(0, PROJECTS_NAMED).map(({ id, name }) => `${id} ${clip(name, 60)}`);
  return projects.length > PROJECTS_NAMED ? [...names, `and ${projects.length - PROJECTS_NAMED} more`] : names;
}

function candidatesOf({ details }: BenchError): { id: string; title: string }[] {
  const candidates = (details as { candidates?: unknown } | null | undefined)?.candidates;
  return Array.isArray(candidates) ? candidates.filter((entry): entry is { id: string; title: string } => typeof entry?.id === "string" && typeof entry.title === "string") : [];
}

/** What a model can look at instead of the file's bytes. */
async function pictures(bench: Bench, name: ToolName, input: unknown, output: unknown): Promise<ContentBlock[]> {
  if (name !== "read_file" || (input as OpInput<"read_file">).image === false) return [];
  const { sha256 } = (output as OpOutput<"read_file">).file;
  for (const derived of ["view.png", "thumb.webp"] as const) {
    const bytes = await bench.files.readDerived(sha256, derived);
    if (bytes && bytes.length <= MAX_PICTURE_BYTES) return [{ type: "image", data: bytes.toString("base64"), mimeType: pictureType(bytes) }];
  }
  return [];
}

function pictureType(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  return bytes[0] === 0x89 ? "image/png" : "image/webp";
}

function uploadMeta(name: ToolName, output: unknown): { _meta?: Record<string, unknown> } {
  const upload = name === "add_file" ? (output as OpOutput<"add_file">).upload : null;
  return upload ? { _meta: { [UPLOAD_META]: { url: upload.url, maxBytes: upload.maxBytes } } } : {};
}

/** The page where the person can add the file by hand. The place may have been given by name. */
async function dropPage(bench: Bench, input: OpInput<"add_file">, call: Parameters<Bench["run"]>[2]): Promise<string | null> {
  if (input.text !== undefined || input.base64 !== undefined) return null;
  if (input.project) return (await bench.run("get_project", { project: input.project, include: [] }, call)).id;
  if (input.item) return (await bench.run("get_item", { item: input.item }, call)).item.id;
  return [input.run, input.version].find((ref) => ref && /^[a-z]-\d+$/iu.test(ref)) ?? null;
}
