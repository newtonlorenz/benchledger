/** Talks to the server. Every operation is POST /api/ops/<name>, typed from the shared contract. */
import type { OpInput, OpName, OpOutput } from "@benchledger/core/contract";
import { signature } from "./me.js";

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: unknown;

  constructor(message: string, code: string, status: number, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

interface Envelope<T> {
  ok: boolean;
  result?: T;
  /** The activity a change was recorded as, for undo. */
  activity?: string | null;
  error?: { code: string; message: string; details?: unknown };
}

const OFFLINE = "The workshop cannot be reached. Check that BenchLedger is running and that you are on the same network.";

export async function send<T>(path: string, init: RequestInit = {}): Promise<Envelope<T>> {
  let response: Response;
  try {
    response = await fetch(path, { credentials: "same-origin", ...init, headers: { "X-BenchLedger": "1", ...signature(), ...init.headers } });
  } catch {
    throw new ApiError(OFFLINE, "offline", 0);
  }
  if (response.status === 204) return { ok: true };
  const body = (await response.json().catch(() => null)) as Envelope<T> | null;
  if (!body || !response.ok || body.ok === false) {
    if (response.status === 401) window.dispatchEvent(new Event("benchledger:signed-out"));
    throw new ApiError(body?.error?.message ?? `Something went wrong on the server (${response.status}). Try again.`, body?.error?.code ?? "internal", response.status, body?.error?.details);
  }
  return body;
}

/** Runs operations so that pressing Save again after an answer got lost saves it once. */
export interface Surely {
  run: <N extends OpName>(op: N, input: OpInput<N>) => ReturnType<typeof run<N>>;
  /** All of it was saved, so saying the same again means a second one. */
  settled: () => void;
}

export function surely(): Surely {
  const unsure = new Map<string, string>();
  return {
    settled: () => unsure.clear(),
    async run(op, input) {
      const said = JSON.stringify([op, input]);
      const key = unsure.get(said) ?? (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);
      try {
        return await run(op, input, { key });
      } catch (error) {
        // It may have been saved and only the answer got lost.
        if (error instanceof ApiError && (error.status === 0 || error.status >= 500)) unsure.set(said, key);
        throw error;
      }
    }
  };
}

/** Told to the window whenever something was changed from here, with the moment it was asked for. */
export const SAVED = "benchledger:saved";

export async function run<N extends OpName>(op: N, input: OpInput<N>, options: { key?: string; signal?: AbortSignal } = {}): Promise<{ result: OpOutput<N>; activity: string | null }> {
  const asked = performance.now();
  const { result, activity } = await send<OpOutput<N>>(`/api/ops/${op}`, {
    method: "POST",
    body: JSON.stringify(input),
    headers: { "Content-Type": "application/json", ...(options.key ? { "Idempotency-Key": options.key } : {}) },
    ...(options.signal ? { signal: options.signal } : {})
  });
  if (activity) window.dispatchEvent(new CustomEvent(SAVED, { detail: asked }));
  return { result: result as OpOutput<N>, activity: activity ?? null };
}

export const fileUrl = (id: string, form: "content" | "thumb" | "view" | "mesh" | "image"): string => `/api/files/${id}/${form}`;
