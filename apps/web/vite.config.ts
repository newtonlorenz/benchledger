import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const path = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));
const server = process.env.BENCHLEDGER_DEV_SERVER ?? "http://127.0.0.1:8792";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^@benchledger\/core\/contract\/(entities|mesh|explode)$/u, replacement: path("../../packages/core/src/contract/$1.ts") },
      { find: /^@benchledger\/core\/(units|time|words|match)$/u, replacement: path("../../packages/core/src/rules/$1.ts") },
      { find: /^@\//u, replacement: path("./src/") }
    ]
  },
  build: {
    target: ["chrome120", "safari17.4", "firefox121"],
    sourcemap: false,
    // The 3D viewer is loaded only when a model is opened.
    chunkSizeWarningLimit: 700
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    // /connect itself is a screen; what is below it comes from the server.
    proxy: Object.fromEntries(["^/api/", "^/health$", "^/connect/.", "^/u/", "^/d/", "^/mcp$", "^/oauth/", "^/\\.well-known/"].map((route) => [route, { target: server }]))
  }
});
