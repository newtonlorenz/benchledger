/** Turns anything thrown into one JSON shape: { ok: false, error: { code, message, details? } }. */
import type { FastifyError, FastifyInstance } from "fastify";
import { BenchError, HTTP_STATUS } from "@benchledger/core";
import type { BenchErrorBody } from "@benchledger/core";
import { SignInNeeded } from "../access/access.js";
import { TooManyTries } from "../access/guard.js";

/** What was wrong with a request the server could not serve, for its log. */
export type ReportProblem = (error: unknown, where: { correlationId: string; request: string }) => void;

/** Codes are those of BenchError, plus `internal` for a fault on our side. */
export interface FailureBody {
  ok: false;
  error: Omit<BenchErrorBody, "code"> & { code: BenchErrorBody["code"] | "internal" };
}

export function failure(code: FailureBody["error"]["code"], message: string, details?: unknown): FailureBody {
  return { ok: false, error: details === undefined ? { code, message } : { code, message, details } };
}

function statusOf(error: BenchError): number {
  if (error instanceof SignInNeeded) return 401;
  if (error instanceof TooManyTries) return 429;
  return HTTP_STATUS[error.code];
}

/** Problems Fastify finds in the request itself, before any of our code runs. */
function frameworkFailure(status: number): FailureBody {
  if (status === 413) return failure("too_large", "That is too much to send in one request.");
  if (status === 415) return failure("unsupported", "Send the request as application/json.");
  return failure("invalid", "The request could not be read. Check that it is valid JSON.");
}

export function handleErrors(app: FastifyInstance, report: ReportProblem): void {
  app.setErrorHandler<FastifyError | Error>((error, request, reply) => {
    // The rest of a refused upload is not wanted, so the connection cannot be used again.
    if (!request.raw.complete) reply.header("connection", "close");
    if (error instanceof BenchError) {
      if (error instanceof TooManyTries) reply.header("retry-after", error.retryAfterSeconds);
      return reply.code(statusOf(error)).send({ ok: false, error: error.toBody() } satisfies FailureBody);
    }
    const status = "statusCode" in error ? error.statusCode : undefined;
    if (status !== undefined && status >= 400 && status < 500) return reply.code(status).send(frameworkFailure(status));
    const { correlationId } = request;
    report(error, { correlationId, request: `${request.method} ${request.routeOptions.url ?? "unknown address"}` });
    return reply.code(500).send(failure("internal", `Something went wrong on the server. Its log has the details under ${correlationId}.`, { correlationId }));
  });
}
