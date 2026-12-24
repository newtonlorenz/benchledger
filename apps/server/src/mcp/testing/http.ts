/** The real server on a real port, for the parts of the protocol that need one. */
import type { AddressInfo } from "node:net";
import { openTestServer } from "../../testing/server.js";
import type { TestServer } from "../../testing/server.js";

export interface ListeningServer extends TestServer {
  origin: string;
  /** Makes an access token and returns its secret. */
  secret(scope?: "read" | "write"): string;
}

export async function listen(overrides: Parameters<typeof openTestServer>[0] = {}, port = 0): Promise<ListeningServer> {
  const server = await openTestServer(overrides);
  await server.app.listen({ port, host: "127.0.0.1" });
  const { port: chosen } = server.app.server.address() as AddressInfo;
  return {
    ...server,
    origin: `http://127.0.0.1:${chosen}`,
    secret: (scope = "write") => server.access.tokens.create({ name: "Test agent", client: "test", scope }).secret
  };
}
