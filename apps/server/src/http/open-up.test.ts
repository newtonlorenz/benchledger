import { describe, expect, it } from "vitest";
import { DEFAULT_DATA_DIR } from "../config.js";
import { openUp } from "./open-up.js";

const config = { host: "127.0.0.1", hostGiven: true, trustProxy: false as const, port: 8792, dataDir: DEFAULT_DATA_DIR, demo: false, publicBaseUrl: null };
const command = (change: Partial<typeof config>, npm?: string, script = "/usr/local/bin/benchledger"): string | undefined => openUp({ ...config, ...change }, { script, npm }, false)?.command;

describe("the command that lets other computers in", () => {
  it("fits the way it was started", () => {
    expect(command({}, "start", "/srv/bench/cli.js")).toBe("npm start -- --host 0.0.0.0");
    expect(command({}, "test")).toBe("benchledger --host 0.0.0.0");
    expect(command({}, undefined, "/srv/bench/dist/cli.js")).toBe("node /srv/bench/dist/cli.js --host 0.0.0.0");
  });

  it("opens the same workshop at the same port, also when its folder has spaces in its name", () => {
    expect(command({ port: 9000, dataDir: "/srv/my $shed" })).toBe('benchledger --port 9000 --data "/srv/my \\$shed" --host 0.0.0.0');
    expect(command({ demo: true, dataDir: "/tmp/x" })).toBe("benchledger --demo --host 0.0.0.0");
    expect(command({ demo: true }, "demo")).toBe("npm run demo -- --host 0.0.0.0");
  });

  it("is another one in Docker, and none when others get in already", () => {
    expect(openUp({ ...config, host: "0.0.0.0" }, undefined, true)).toEqual({ docker: true, command: "BENCHLEDGER_BIND_ADDRESS=0.0.0.0 docker compose -f deploy/compose.example.yml up -d" });
    expect(command({ host: "0.0.0.0" })).toBeUndefined();
    expect(command({ hostGiven: false })).toBeUndefined();
    expect(openUp({ ...config, publicBaseUrl: "https://bench.example" }, undefined, true)).toBeNull();
  });
});
