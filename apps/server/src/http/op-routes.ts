/** Every operation in the contract, and the OpenAPI document that describes them. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { BenchError, OP_NAMES, OPS, isOpName } from "@benchledger/core";
import type { Bench, OpDefinition } from "@benchledger/core";
import type { ServerConfig } from "../config.js";
import type { SignedLinks } from "./links.js";
import { requireAccess } from "./protect.js";

/** Leaves room for add_file with its largest text or base64 content. */
const OPS_BODY = 8 * 1024 * 1024;

export interface OpRoutesOptions {
  bench: Bench;
  config: ServerConfig;
  links: SignedLinks;
  originOf: (request: FastifyRequest) => string;
}

export function opRoutes(app: FastifyInstance, { bench, config, links, originOf }: OpRoutesOptions): void {
  app.post<{ Params: { op: string } }>("/api/ops/:op", { config: { access: "read" }, bodyLimit: OPS_BODY }, async (request) => {
    const { op } = request.params;
    if (!isOpName(op)) throw new BenchError("not_found", `There is no operation called ${op}. See /api/openapi.json for the list.`);
    const principal = requireAccess(request.principal, OPS[op].effect === "read" ? "read" : "write");
    const requestId = request.headers["idempotency-key"];
    if (requestId !== undefined && (typeof requestId !== "string" || !/^[\x21-\x7e]{1,200}$/u.test(requestId))) {
      throw new BenchError("invalid", "Idempotency-Key should be 1 to 200 characters without spaces.");
    }
    const input = (request.body ?? {}) as Parameters<typeof bench.run<typeof op>>[1];
    let activity: string | null = null;
    const result = await bench.run(op, input, { actor: principal.actor, links: links.for(originOf(request)), recorded: (id) => void (activity = id), ...(requestId === undefined ? {} : { requestId }) });
    // The code lets the app offer to undo exactly this change.
    return { ok: true, result, activity };
  });

  const document = openApi(config.version);
  app.get("/api/openapi.json", { config: { access: "public" } }, async () => document);
}

/** Describes the HTTP interface from the same definitions the server validates with. */
export function openApi(version: string): Record<string, unknown> {
  const failure = { description: "What went wrong and what to do about it", content: { "application/json": { schema: { $ref: "#/components/schemas/Failure" } } } };
  const paths = Object.fromEntries(OP_NAMES.map((name) => {
    const definition: OpDefinition = OPS[name];
    const writes = definition.effect !== "read";
    return [`/api/ops/${name}`, {
      post: {
        operationId: name,
        summary: definition.title,
        description: definition.description,
        tags: [writes ? "Change" : "Read"],
        ...(writes ? { parameters: [{ $ref: "#/components/parameters/IdempotencyKey" }] } : {}),
        requestBody: { required: true, content: { "application/json": { schema: inputSchema(definition) } } },
        responses: {
          200: {
            description: "Done",
            content: { "application/json": { schema: { type: "object", required: ["ok", "result"], properties: { ok: { const: true }, result: { type: "object" } } } } }
          },
          default: failure
        }
      }
    }];
  }));
  return {
    openapi: "3.1.0",
    info: {
      title: "BenchLedger",
      version,
      description: "Every operation is a POST with a JSON body. Make a key on the Connect page and send it as a bearer token.",
      license: { name: "Apache-2.0", identifier: "Apache-2.0" }
    },
    security: [{ token: [] }],
    paths,
    components: {
      securitySchemes: { token: { type: "http", scheme: "bearer" } },
      parameters: {
        IdempotencyKey: { name: "Idempotency-Key", in: "header", required: false, schema: { type: "string", maxLength: 200 }, description: "Repeating a request with the same key returns the first result instead of doing it twice." }
      },
      schemas: {
        Failure: {
          type: "object",
          required: ["ok", "error"],
          properties: {
            ok: { const: false },
            error: { type: "object", required: ["code", "message"], properties: { code: { type: "string" }, message: { type: "string" }, details: {} } }
          }
        }
      }
    }
  };
}

function inputSchema(definition: OpDefinition): Record<string, unknown> {
  const { $schema: _dialect, ...schema } = z.toJSONSchema(definition.input, { io: "input", unrepresentable: "any" });
  return schema;
}
