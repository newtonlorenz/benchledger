/** Exits with 0 when BenchLedger answers on this machine. Used by the container's health check. */
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

export async function checkHealth(fetchImpl = fetch, env = process.env) {
  const response = await fetchImpl(`http://127.0.0.1:${env.BENCHLEDGER_PORT || "8792"}/health`, { signal: AbortSignal.timeout(4000) });
  if (!response.ok) throw new Error(`BenchLedger answered with status ${response.status}`);
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    await checkHealth();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "BenchLedger does not answer");
    process.exitCode = 1;
  }
}
