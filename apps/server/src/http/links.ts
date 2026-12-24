/** Addresses handed to assistants: pages, one-time uploads and short-lived downloads. */
import type { FastifyRequest } from "fastify";
import type { Links } from "@benchledger/core";
import { Signer } from "../access/secret.js";
import type { ServerConfig } from "../config.js";

const DOWNLOAD_MINUTES = 15;

export class SignedLinks {
  readonly #signer: Signer;
  readonly #now: () => number;

  constructor(secret: string, now: () => number = Date.now) {
    this.#signer = new Signer(secret, "download");
    this.#now = now;
  }

  for(origin: string): Links {
    return {
      page: (id) => `${origin}/go/${encodeURIComponent(id)}`,
      download: (fileId) => `${origin}/d/${this.#signer.sign(`${fileId}.${(this.#now() + DOWNLOAD_MINUTES * 60_000).toString(36)}`)}`,
      upload: (ticketId) => `${origin}/u/${encodeURIComponent(ticketId)}`
    };
  }

  /** The file a download link was made for, or null when the link is altered or too old. */
  fileOf(signed: string): string | null {
    const match = /^(F-\d+)\.([0-9a-z]+)$/u.exec(this.#signer.open(signed) ?? "");
    return match && Number.parseInt(match[2]!, 36) > this.#now() ? match[1]! : null;
  }
}

/** Where the caller reached us. The Host header has already been checked against our own names. */
export function originReader(config: ServerConfig): (request: Pick<FastifyRequest, "headers">) => string {
  return (request) => config.publicBaseUrl ?? `http://${(request.headers.host ?? `localhost:${config.port}`).toLowerCase()}`;
}
