import type { Actor, OpName, OpOutput, OpParsed } from "../contract/index.js";
import type { FileStore } from "../files/store.js";
import type { Store, Tx } from "../store/store.js";

/** Addresses only the server knows. */
export interface Links {
  /** The app page for a code. */
  page(id: string): string;
  /** A short-lived link that returns the bytes of a file. */
  download(fileId: string): string;
  /** A short-lived link that accepts the bytes for a planned upload. */
  upload(ticketId: string): string;
}

export interface CallContext {
  actor: Actor;
  /** Repeating a write with the same key returns the first result instead of doing it twice. */
  requestId?: string;
  links?: Links;
  /** Called with the code of the activity a change was recorded as, so the caller can offer to undo it. */
  recorded?(activityId: string): void;
}

export interface OpContext {
  readonly actor: Actor;
  readonly store: Store;
  readonly files: FileStore;
  readonly links: Links;
  readonly op: OpName;
  /** Runs a change in one transaction and records it. */
  write<T>(work: (tx: Tx) => T): T;
}

export type Handler<N extends OpName> = (context: OpContext, input: OpParsed<N>) => OpOutput<N> | Promise<OpOutput<N>>;
export type Handlers = { readonly [N in OpName]: Handler<N> };
