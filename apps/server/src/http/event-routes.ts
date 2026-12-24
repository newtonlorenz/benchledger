/** Live updates for the app: a small message for every committed change. */
import type { ServerResponse } from "node:http";
import type { FastifyInstance } from "fastify";
import type { Bench } from "@benchledger/core";
import type { Principal } from "../access/types.js";

const HEARTBEAT_MS = 20_000;
/** Who wants more loses the oldest. Keys are counted one by one and never take a person's place. */
const MAX_FOR_PEOPLE = 60;
const MAX_FOR_A_KEY = 6;
/** A reader this far behind is dropped. Browsers reconnect by themselves. */
const MAX_WAITING_BYTES = 1024 * 1024;

interface Stream {
  response: ServerResponse;
  /** The key that opened it. Null for a person. */
  tokenId: string | null;
  stillAllowed: () => boolean;
}

export interface EventRoutesOptions {
  bench: Bench;
  /** Checks the same credentials again, so that signing out also ends live updates. */
  recheck: (headers: { authorization: string | undefined; cookie: string | undefined }) => Principal | null;
  heartbeatMs?: number;
}

export function eventRoutes(app: FastifyInstance, { bench, recheck, heartbeatMs = HEARTBEAT_MS }: EventRoutesOptions): void {
  const streams = new Set<Stream>();

  const send = (text: string): void => {
    for (const stream of streams) {
      if (stream.stillAllowed() && stream.response.writableLength < MAX_WAITING_BYTES) stream.response.write(text);
      else stream.response.destroy();
    }
  };

  const stopListening = bench.onChange((event) => send(`event: change\ndata: ${JSON.stringify(event)}\n\n`));
  const heartbeat = setInterval(() => send(": still here\n\n"), heartbeatMs);
  heartbeat.unref();

  app.addHook("preClose", async () => {
    clearInterval(heartbeat);
    stopListening();
    for (const { response } of streams) response.end();
  });

  app.get("/api/events", { config: { access: "read" }, exposeHeadRoute: false }, async (request, reply) => {
    const { tokenId } = request.principal!;
    const theirs = [...streams].filter((stream) => stream.tokenId === tokenId);
    const [oldest] = theirs;
    if (oldest && theirs.length >= (tokenId === null ? MAX_FOR_PEOPLE : MAX_FOR_A_KEY)) {
      streams.delete(oldest);
      oldest.response.destroy();
    }
    const { authorization, cookie } = request.headers;
    const response = reply.raw;
    const stream: Stream = { response, tokenId, stillAllowed: () => recheck({ authorization, cookie }) !== null };
    reply.hijack();
    response.on("close", () => streams.delete(stream));
    streams.add(stream);
    response.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
      "x-content-type-options": "nosniff",
      "cross-origin-resource-policy": "same-origin"
    });
    response.write("retry: 2000\n\n");
  });
}
