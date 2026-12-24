import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Store } from "@benchledger/core";
import { loadConfig } from "../config.js";
import type { ServerConfig } from "../config.js";
import { Access, resetPassword } from "./access.js";
import { GuessGuard } from "./guard.js";
import { hashPassword } from "./password.js";
import { loadSecret, Signer } from "./secret.js";

const SECRET = "k3Jf9-Qw2LzX8pV0bN4mR7tY1uE6sA5dG_hC";
const DAY = 24 * 60 * 60 * 1000;
let clock = 0;
let store: Store;

beforeEach(() => {
  clock = Date.parse("2026-12-24T09:00:00Z");
  store = new Store(":memory:", { now: () => new Date(clock) });
});
afterEach(() => store.close());

function open(env: Record<string, string> = {}, secret = SECRET): Access {
  const config: ServerConfig = loadConfig(env);
  return new Access({ store, config, secret, guard: new GuessGuard({ slowMs: 0 }) });
}
const LAN = { BENCHLEDGER_HOST: "0.0.0.0" };
const INTERNET = { BENCHLEDGER_PUBLIC_BASE_URL: "https://bench.example" };
const asSession = (session: string | undefined) => ({ authorization: undefined, session });

describe("how a workshop starts", () => {
  it("is open when only this computer can reach it", () => {
    for (const env of [{}, { BENCHLEDGER_HOST: "localhost" }, { BENCHLEDGER_HOST: "::1" }, { BENCHLEDGER_PUBLIC_BASE_URL: "http://localhost:8792" }] as Record<string, string>[]) {
      const access = open(env);
      expect(access.mode).toBe("open");
      expect(access.setupCode).toBeNull();
      expect(access.identify(asSession(undefined))).toEqual({ actor: { kind: "person", name: "You" }, scope: "write", via: "session", tokenId: null });
    }
  });

  it("asks to be set up when others can reach it, also through a proxy or tunnel", () => {
    for (const env of [LAN, INTERNET, { BENCHLEDGER_TRUST_PROXY: "1" }, { BENCHLEDGER_ALLOWED_HOSTS: "bench.lan" }, { BENCHLEDGER_PUBLIC_BASE_URL: "http://192.168.1.20:8792" }] as Record<string, string>[]) {
      const access = open(env);
      expect(access.mode, JSON.stringify(env)).toBe("setup");
      expect(access.setupCode).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/u);
      expect(access.status(null)).toEqual({ mode: "setup", signedIn: false, needsSetupCode: true });
      expect(access.identify(asSession(undefined))).toBeNull();
    }
  });

  it("asks again when a workshop that was only local is opened to the network", () => {
    expect(open().mode).toBe("open");
    expect(open(LAN).mode).toBe("setup");
  });

  it("asks as well when the password was removed while it was only local, because that was no choice for the network", async () => {
    const local = open();
    await local.change({ mode: "password", password: "three quiet spools" }, undefined, "a");
    await local.change({ mode: "open" }, "three quiet spools", "a");
    expect(open().mode).toBe("open");
    expect(open(LAN).mode).toBe("setup");
  });

  it("takes a password hash from the environment once", async () => {
    const env = { ...LAN, BENCHLEDGER_ADMIN_PASSWORD_HASH: await hashPassword("from the environment") };
    const access = open(env);
    expect(access.mode).toBe("password");
    const session = await access.signIn("from the environment", "a");
    await access.change({ mode: "password", password: "chosen in the app" }, "from the environment", "a");
    expect(access.identify(asSession(session))).toBeNull();
    await expect(open(env).signIn("from the environment", "b")).rejects.toThrow(/not right/u);
    await expect(open(env).signIn("chosen in the app", "b")).resolves.toBeTypeOf("string");
  });
});

describe("setting up", () => {
  it("needs the code, however it is typed", async () => {
    const access = open(LAN);
    const code = access.setupCode!;
    for (const wrong of [undefined, "", "AAAA-AAAA", code.slice(1), 12345678]) await expect(access.setUp(wrong, { mode: "open" }, `ip-${String(wrong)}`)).rejects.toThrow(/setup code/u);
    expect(await access.setUp(` ${code.toLowerCase().replace("-", " ")} `, { mode: "open" }, "a")).toBeNull();
    expect(access.mode).toBe("open");
    expect(access.setupCode).toBeNull();
    await expect(access.setUp(code, { mode: "open" }, "a")).rejects.toThrow(/already set up/u);
    expect(open(LAN).mode).toBe("open");
  });

  it("limits guesses", async () => {
    const access = open(LAN);
    for (let n = 0; n < 5; n += 1) await expect(access.setUp("AAAA-AAAA", { mode: "open" }, "a")).rejects.toThrow(/setup code/u);
    await expect(access.setUp(access.setupCode, { mode: "open" }, "a")).rejects.toThrow(/Too many tries/u);
  });

  it("insists on a password for an internet address, even if none was chosen before", async () => {
    const atHome = open(LAN);
    await atHome.setUp(atHome.setupCode, { mode: "open" }, "a");
    const access = open(INTERNET);
    expect(access.mode).toBe("setup");
    await expect(access.setUp(access.setupCode, { mode: "open" }, "a")).rejects.toThrow(/needs a password/u);
    const session = await access.setUp(access.setupCode, { mode: "password", password: "three quiet spools" }, "a");
    expect(access.identify(asSession(session!))).not.toBeNull();
    await expect(access.change({ mode: "open" }, "three quiet spools", "a")).rejects.toThrow(/needs a password/u);
  });
});

describe("several who choose at the same moment", () => {
  it("never both hear that theirs counts", async () => {
    const access = open();
    const both = await Promise.allSettled(["the first of them", "the second of them"].map((password) => access.change({ mode: "password", password }, undefined, "a")));
    expect(both.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(both.find((one) => one.status === "rejected")).toMatchObject({ reason: { code: "conflict", message: expect.stringMatching(/was not used/u) } });

    const setup = open(LAN);
    store.db.run("DELETE FROM settings");
    const code = setup.setupCode;
    const choices = await Promise.allSettled([setup.setUp(code, { mode: "password", password: "the first of them" }, "a"), setup.setUp(code, { mode: "password", password: "the second of them" }, "b")]);
    expect(choices.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("does not let an old password win over the one that was just chosen", async () => {
    const access = open();
    await access.change({ mode: "password", password: "three quiet spools" }, undefined, "a");
    const late = access.change({ mode: "password", password: "chosen with the old" }, "three quiet spools", "a");
    await resetPassword(store, "chosen at the server");
    await expect(late).rejects.toThrow(/was not used/u);
    await expect(access.signIn("chosen at the server", "b")).resolves.toBeTypeOf("string");
  });
});

describe("signing in", () => {
  async function withPassword(): Promise<{ access: Access; session: string }> {
    const access = open();
    return { access, session: (await access.change({ mode: "password", password: "three quiet spools" }, undefined, "a"))! };
  }

  it("lets the owner in and nobody else", async () => {
    const { access, session } = await withPassword();
    expect(access.status(access.identify(asSession(session)))).toEqual({ mode: "password", signedIn: true, needsSetupCode: false });
    await expect(access.signIn("three loud spools", "a")).rejects.toThrow("That password is not right. Try again.");
    await expect(access.signIn(undefined, "b")).rejects.toThrow(/not right/u);
    const second = await access.signIn("three quiet spools", "a");
    for (const forged of [undefined, "", "x", `${second}x`, second.split(".")[0]!, new Signer("another-secret", "session").sign(second.split(".")[0]!), new Signer(SECRET, "download").sign(second.split(".")[0]!)]) {
      expect(access.identify(asSession(forged))).toBeNull();
    }
    expect(open({}, "another-secret-altogether").identify(asSession(second))).toBeNull();
  });

  it("really ends a session on signing out", async () => {
    const { access, session } = await withPassword();
    const other = await access.signIn("three quiet spools", "a");
    access.signOut(session);
    expect(access.identify(asSession(session))).toBeNull();
    expect(access.identify(asSession(other))).not.toBeNull();
  });

  it("signs everyone else out when the password changes", async () => {
    const { access, session } = await withPassword();
    await expect(access.change({ mode: "password", password: "a brand new one" }, "wrong", "a")).rejects.toThrow(/current password/u);
    await expect(access.change({ mode: "open" }, undefined, "a")).rejects.toThrow(/current password/u);
    expect(access.identify(asSession(session))).not.toBeNull();
    const mine = await access.change({ mode: "password", password: "a brand new one" }, "three quiet spools", "a");
    expect(access.identify(asSession(session))).toBeNull();
    expect(access.identify(asSession(mine!))).not.toBeNull();
  });

  it("lasts thirty days from the last visit", async () => {
    const { access, session } = await withPassword();
    clock += 59 * 60_000;
    expect(access.renew(session)).toBe(false);
    clock += 20 * DAY;
    expect(access.renew(session)).toBe(true);
    clock += 29 * DAY;
    expect(access.identify(asSession(session))).not.toBeNull();
    clock += 2 * DAY;
    expect(access.identify(asSession(session))).toBeNull();
    expect(access.renew(session)).toBe(false);
  });

  it.each([
    ["Zo%C3%AB%20B%C3%BCchner", "Zoë Büchner"], ["%20Kim%0A%E2%80%AE%00%20", "Kim"], ["%F0%9F%94%A7".repeat(50), "🔧".repeat(40)],
    ["", "You"], ["%0D%0A", "You"], ["100%", "You"], [undefined, "You"]
  ])("signs a browser that calls itself %s as %s", (name, signed) => {
    expect(open().identify({ ...asSession(undefined), name })?.actor).toEqual({ kind: "person", name: signed });
  });

  it("takes a name for a name: it opens nothing, and an assistant keeps its own", async () => {
    const access = open(LAN);
    expect(access.identify({ ...asSession(undefined), name: "Kim" })).toBeNull();
    await access.setUp(access.setupCode, { mode: "password", password: "correct horse battery" }, "a");
    expect(access.identify({ ...asSession("made up"), name: "Kim" })).toBeNull();
    const { secret } = access.tokens.create({ name: "Codex", client: "codex", scope: "read" });
    expect(access.identify({ authorization: `Bearer ${secret}`, session: undefined, name: "Kim" })).toMatchObject({ actor: { kind: "agent", name: "Codex" }, scope: "read", via: "token" });
  });

  it("never lets a cookie stand in for a bad token", async () => {
    const { access, session } = await withPassword();
    expect(access.identify({ authorization: "Bearer nonsense", session })).toBeNull();
    expect(open().identify({ authorization: "", session: undefined })).toBeNull();
  });

  it("makes an old hash stronger the first time it is used", async () => {
    const { scryptSync } = await import("node:crypto");
    const old = `scrypt$16384$8$1$${"s".repeat(22)}$${scryptSync("an-old-password", "s".repeat(22), 32).toString("base64url")}`;
    const access = open({ BENCHLEDGER_ADMIN_PASSWORD_HASH: old });
    await access.signIn("an-old-password", "a");
    expect(store.getSetting<{ passwordHash: string }>("access")?.passwordHash).toMatch(/^scrypt\$65536\$/u);
    await expect(access.signIn("an-old-password", "a")).resolves.toBeTypeOf("string");
  });

  it("takes a password reset from the command line at once", async () => {
    const { access, session } = await withPassword();
    await expect(resetPassword(store, "short")).rejects.toThrow(/at least/u);
    await resetPassword(store, "chosen at the server");
    expect(access.identify(asSession(session))).toBeNull();
    await expect(access.signIn("chosen at the server", "a")).resolves.toBeTypeOf("string");
  });
});

describe("the secret", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "benchledger-secret-")); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("is made once and kept private", () => {
    const secret = loadSecret(dir, null);
    expect(secret.length).toBeGreaterThanOrEqual(64);
    expect(loadSecret(dir, null)).toBe(secret);
    expect(statSync(join(dir, "session.key")).mode & 0o777).toBe(0o600);
    expect(loadSecret(dir, "configured")).toBe("configured");
    expect(readFileSync(join(dir, "session.key"), "utf8").trim()).toBe(secret);
  });

  it("is not trusted when the file is damaged", () => {
    writeFileSync(join(dir, "session.key"), "");
    expect(() => loadSecret(dir, null)).toThrow(/damaged/u);
  });
});
