import assert from "node:assert/strict";
import { test } from "vitest";
import { checkHealth } from "./healthcheck.mjs";

test("asks the public health address on the configured port", async () => {
  const asked = [];
  const answer = async (url) => {
    asked.push(url);
    return { ok: true, status: 200 };
  };
  await checkHealth(answer, { BENCHLEDGER_PORT: "9876" });
  await checkHealth(answer, {});
  assert.deepEqual(asked, ["http://127.0.0.1:9876/health", "http://127.0.0.1:8792/health"]);
});

test("fails when BenchLedger is not well", async () => {
  await assert.rejects(() => checkHealth(async () => ({ ok: false, status: 503 }), {}), /503/);
  await assert.rejects(() => checkHealth(async () => { throw new Error("connection refused"); }, {}), /refused/);
});
