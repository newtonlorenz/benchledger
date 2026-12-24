import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const path = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig({
  resolve: {
    // Tests run against source, so nothing has to be built first.
    alias: [
      { find: /^@benchledger\/core$/u, replacement: path("packages/core/src/index.ts") },
      { find: /^@benchledger\/core\/(contract|demo|legacy)$/u, replacement: path("packages/core/src/$1/index.ts") },
      { find: /^@benchledger\/core\/contract\/(entities|mesh|explode)$/u, replacement: path("packages/core/src/contract/$1.ts") },
      { find: /^@benchledger\/core\/(units|time|words|match)$/u, replacement: path("packages/core/src/rules/$1.ts") }
    ]
  },
  test: {
    projects: [
      { extends: true, test: { name: "node", environment: "node", include: ["packages/**/*.test.ts", "apps/server/**/*.test.ts", "scripts/**/*.test.mjs", "deploy/**/*.test.mjs"], exclude: ["**/node_modules/**", "**/dist/**"], testTimeout: 20_000 } },
      { extends: true, test: { name: "web", environment: "jsdom", include: ["apps/web/src/**/*.test.{ts,tsx}"], testTimeout: 20_000 } }
    ],
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.ts", "apps/server/src/**/*.ts", "apps/web/src/**/*.{ts,tsx}"],
      exclude: ["**/*.test.*", "**/testing/**", "**/*.d.ts"],
      reporter: ["text-summary", "json-summary"],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 }
    }
  }
});
