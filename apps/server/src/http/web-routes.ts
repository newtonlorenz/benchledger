/** The web app: its built files, and its front page for every address inside the app. */
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import fastifyStatic from "@fastify/static";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ServerConfig } from "../config.js";
import { failure } from "./errors.js";

/** Addresses that belong to programs, and hidden files. A wrong one gets an error, not the app. /connect is a page, what is under it is not. */
const NOT_PAGES = /^\/(?:api|mcp|oauth|d|u|assets)(?:\/|$)|^\/connect\/|\/\./u;

const NOT_BUILT = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>BenchLedger</title>
<h1>BenchLedger is running</h1>
<p>The web app has not been built yet. In the BenchLedger folder, run <code>npm run build</code>, then start it again.</p>
<p>Assistants can already connect.</p>
</html>
`;

function isPage(request: FastifyRequest): boolean {
  const path = request.url.split("?", 1)[0]!;
  return ["GET", "HEAD"].includes(request.method) && !NOT_PAGES.test(path) && extname(path) === "";
}

export async function webRoutes(app: FastifyInstance, { webDir }: Pick<ServerConfig, "webDir">): Promise<void> {
  const page = webDir === null ? null : await readFile(join(webDir, "index.html"));
  const sendPage = (reply: FastifyReply): FastifyReply =>
    reply.code(page === null ? 503 : 200).type("text/html; charset=utf-8").header("cache-control", "no-cache").send(page ?? NOT_BUILT);

  app.setNotFoundHandler((request, reply) =>
    isPage(request) ? sendPage(reply) : reply.code(404).send(failure("not_found", "There is nothing at this address."))
  );
  app.get("/", async (_request, reply) => sendPage(reply));
  if (webDir === null) return;
  await app.register(fastifyStatic, {
    root: webDir,
    index: false,
    redirect: false,
    dotfiles: "ignore",
    decorateReply: false,
    cacheControl: false,
    // Built files have a fingerprint in their name, so a changed file is a new address.
    setHeaders: (reply, path) => {
      reply.header("cache-control", /[\\/]assets[\\/][^\\/]+$/u.test(path) ? "public, max-age=31536000, immutable" : "no-cache");
    }
  });
}
