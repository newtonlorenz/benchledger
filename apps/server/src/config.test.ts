import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./config.js";

describe("loadConfig", () => {
  it("needs nothing", () => {
    expect(loadConfig({})).toMatchObject({
      host: "127.0.0.1", port: 8792, dataDir: join(homedir(), ".benchledger"), demo: false, publicBaseUrl: null, publicIsOnInternet: false,
      allowedHosts: [], trustProxy: false, secureCookies: null, adminPasswordHash: null, sessionSecret: null
    });
    expect(loadConfig({}).version).toMatch(/^\d+\.\d+\.\d+/u);
  });

  it("treats empty settings as not set", () => {
    const names = ["HOST", "PORT", "DATA_DIR", "PUBLIC_BASE_URL", "ALLOWED_HOSTS", "MAX_UPLOAD_BYTES", "MAX_STORAGE_BYTES", "TRUST_PROXY", "SECURE_COOKIES", "SESSION_SECRET", "ADMIN_PASSWORD_HASH"];
    expect(loadConfig(Object.fromEntries(names.map((name) => [`BENCHLEDGER_${name}`, " "])))).toEqual(loadConfig({}));
  });

  it("lets command-line options win", () => {
    const config = loadConfig({ BENCHLEDGER_HOST: "127.0.0.1", BENCHLEDGER_PORT: "9000", BENCHLEDGER_DATA_DIR: "/data/a" }, { host: "0.0.0.0", port: "0", data: "~/bench" });
    expect(config).toMatchObject({ host: "0.0.0.0", port: 0, dataDir: join(homedir(), "bench") });
    expect(loadConfig({}, { host: "[::1]" }).host).toBe("::1");
  });

  it.each([
    ["BENCHLEDGER_HOST", "http://bench"], ["BENCHLEDGER_HOST", "bench:80"],
    ["BENCHLEDGER_PORT", "80a"], ["BENCHLEDGER_PORT", "70000"], ["BENCHLEDGER_PORT", "-1"],
    ["BENCHLEDGER_MAX_UPLOAD_BYTES", "0"], ["BENCHLEDGER_MAX_UPLOAD_BYTES", "1.5"], ["BENCHLEDGER_MAX_UPLOAD_BYTES", "1e3"], ["BENCHLEDGER_MAX_STORAGE_BYTES", "9007199254740992"],
    ["BENCHLEDGER_SECURE_COOKIES", "yes"],
    ["BENCHLEDGER_ALLOWED_HOSTS", "http://bench.lan"], ["BENCHLEDGER_ALLOWED_HOSTS", "bench.lan:8792"],
    ["BENCHLEDGER_ADMIN_PASSWORD_HASH", "hunter2"], ["BENCHLEDGER_ADMIN_PASSWORD_HASH", "$argon2id$v=19$m=65536,t=3,p=1$c2FsdA$aGFzaA"],
    ["BENCHLEDGER_SESSION_SECRET", "short"], ["BENCHLEDGER_SESSION_SECRET", "a".repeat(64)], ["BENCHLEDGER_SESSION_SECRET", "replace-with-at-least-32-random-bytes"]
  ])("refuses %s=%s and names the setting", (name, value) => {
    expect(() => loadConfig({ [name]: value })).toThrow(ConfigError);
    expect(() => loadConfig({ [name]: value })).toThrow(name);
  });

  it("never repeats a refused secret", () => {
    expect(() => loadConfig({ BENCHLEDGER_SESSION_SECRET: "hunter2hunter2hunter2hunter2hunter2" })).toThrow(/^(?!.*hunter2)/u);
  });
});

describe("an address to listen on", () => {
  it("is only given when somebody said one, also when it is the usual one", () => {
    expect([loadConfig({}), loadConfig({ BENCHLEDGER_HOST: " " }), loadConfig({ BENCHLEDGER_HOST: "127.0.0.1" }), loadConfig({}, { host: "0.0.0.0" })].map(({ hostGiven }) => hostGiven)).toEqual([false, false, true, true]);
  });
});

describe("public address", () => {
  it("keeps only an origin", () => {
    expect(loadConfig({ BENCHLEDGER_PUBLIC_BASE_URL: "https://Maker.example:8443/" }).publicBaseUrl).toBe("https://maker.example:8443");
    for (const wrong of ["https://maker.example/workspace", "https://user:pass@maker.example", "https://maker.example?to=evil", "https://maker.example?", "https://maker.example#", "file:///tmp/bench", "maker.example", "http://"]) {
      expect(() => loadConfig({ BENCHLEDGER_PUBLIC_BASE_URL: wrong }), wrong).toThrow(/BENCHLEDGER_PUBLIC_BASE_URL/u);
    }
  });

  it("knows an internet address from one at home", () => {
    const onInternet = (url: string): boolean => loadConfig({ BENCHLEDGER_PUBLIC_BASE_URL: url }).publicIsOnInternet;
    for (const home of ["http://192.168.1.20:8792", "http://10.0.0.2", "http://bench.local:8792", "http://workshop:8792", "http://127.0.0.1:8792", "http://[fd00::1]:8792", "https://bench.home.arpa"]) expect(onInternet(home), home).toBe(false);
    for (const away of ["https://maker.example", "http://203.0.113.9", "https://bench.tail1234.ts.net", "https://[2001:db8::1]"]) expect(onInternet(away), away).toBe(true);
  });
});

describe("proxies", () => {
  const trust = (value: string) => loadConfig({ BENCHLEDGER_TRUST_PROXY: value }).trustProxy;

  it("believes nobody unless told to", () => {
    expect(trust("false")).toBe(false);
    expect(trust("0")).toBe(false);
    expect(trust("true")).toBe(1);
    expect(trust("2")).toBe(2);
    expect(trust("10.0.0.0/8, 127.0.0.1")).toEqual(["10.0.0.0/8", "127.0.0.1"]);
    expect(trust("fd00::/8, ::1, loopback")).toEqual(["fd00::/8", "::1", "loopback"]);
  });

  it.each(["everyone", "abc", "dead:beef:zz", "999.1.1.1", "10.0.0.0/33", "::1/129", "10.0.0.1/", "fd00::/x", "10.0.0.0/8/8"])("refuses %s", (value) => {
    expect(() => trust(value)).toThrow(/BENCHLEDGER_TRUST_PROXY/u);
  });
});
