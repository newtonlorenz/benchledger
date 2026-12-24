/** The switch that lets other computers in. Security comes first here: every sentence of the promise has a test. */
import { Duplex } from "node:stream";
import { createServer as createNetServer } from "node:net";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { cookieFrom, openTestServer } from "../testing/server.js";
import type { TestServer } from "../testing/server.js";
import { resetPassword } from "../access/access.js";
import { lanUrls } from "./network.js";

const PASSWORD = "three quiet spools";
const PHONE = "192.168.1.50";
const open: { close(): Promise<void> }[] = [];
afterEach(async () => {
  for (const server of open.splice(0)) await server.close();
});

type NetServer = ReturnType<typeof createNetServer>;
const listenAt = (other: NetServer, host: string, port: number): Promise<boolean> => new Promise((resolve) => other.once("error", () => resolve(false)).listen({ host, port }, () => resolve(true)));
const shut = (other: NetServer): Promise<unknown> => new Promise((resolve) => other.close(resolve));

/** A port that is free on every address of this machine. A connection that a browser has open may use the same one on the network. */
async function freePort(): Promise<number> {
  for (;;) {
    const here = createNetServer();
    await listenAt(here, "127.0.0.1", 0);
    const { port } = here.address() as AddressInfo;
    const others = lanUrls({ host: "0.0.0.0", port }).map((url) => ({ probe: createNetServer(), host: new URL(url).hostname }));
    const isFree = (await Promise.all(others.map(({ probe, host }) => listenAt(probe, host, port)))).every(Boolean);
    await Promise.all([here, ...others.map(({ probe }) => probe)].map(shut));
    if (isFree) return port;
  }
}

/** Listening for real, as after a start with nothing said about an address. */
async function start(...args: Parameters<typeof openTestServer>): Promise<TestServer> {
  const server = await openTestServer(...args);
  open.push(server);
  server.config.port = await freePort();
  await server.app.listen({ host: server.config.host, port: server.config.port });
  return server;
}
const flip = (server: TestServer, on: boolean, how: Parameters<TestServer["send"]>[2] = {}) => server.send("POST", "/api/network", { ...how, body: { open: on, ...(how.body as object) } });
async function letIn(server: TestServer): Promise<string> {
  const response = await flip(server, true, { body: { password: PASSWORD } });
  expect(response.statusCode, response.body).toBe(200);
  return cookieFrom(response);
}
const signIn = async (server: TestServer, password: string): Promise<number> => (await server.send("POST", "/api/session", { ip: PHONE, headers: { host: `${PHONE}:8792` }, body: { password } })).statusCode;
const signInHere = async (server: TestServer, password: string): Promise<number> => (await server.send("POST", "/api/session", { body: { password } })).statusCode;
const listensOn = (server: TestServer): string => (server.app.server.address() as AddressInfo).address;
const network = async (server: TestServer, cookie?: string, ip?: string): Promise<unknown> => (await server.send("GET", "/api/status", { ...(cookie ? { cookie } : {}), ...(ip ? { ip, headers: { host: `${PHONE}:8792` } } : {}) })).json().network;
const isShut = async (server: TestServer): Promise<void> => {
  expect(listensOn(server)).toBe("127.0.0.1");
  expect((await server.send("GET", "/api/status", { headers: { host: `${PHONE}:8792` } })).statusCode).toBe(421);
};
/** The address of this machine at home, when it has one. */
const atHome = (server: TestServer): string | undefined => lanUrls({ host: "0.0.0.0", port: server.config.port })[0];

describe("letting other computers in", () => {
  it("asks for a password, opens without a restart, and shows the addresses", async () => {
    const server = await start();
    expect(await network(server)).toEqual({ open: false, here: true });
    await isShut(server);
    const response = await flip(server, true, { body: { password: PASSWORD } });
    expect(response.json().result).toMatchObject({ network: { open: true, here: true }, access: { mode: "password", signedIn: true }, passwordRequired: true, lanUrls: lanUrls({ host: "0.0.0.0", port: server.config.port }), openUp: null });
    expect(listensOn(server)).toBe("0.0.0.0");
    expect((await server.send("GET", "/api/status", { headers: { host: `${PHONE}:8792` }, ip: PHONE })).json().access).toEqual({ mode: "password", signedIn: false, needsSetupCode: false });
    // Whoever switched it on stays in.
    expect((await server.send("POST", "/api/ops/workshop_overview", { cookie: cookieFrom(response) })).statusCode).toBe(200);
    expect((await server.send("POST", "/api/ops/workshop_overview", { ip: PHONE })).statusCode).toBe(401);
  });

  it("does not ask again when there is a password", async () => {
    const server = await start();
    const cookie = cookieFrom(await server.send("POST", "/api/access", { body: { mode: "password", password: PASSWORD } }));
    expect((await flip(server, true, { cookie })).statusCode).toBe(200);
    expect(await network(server, cookie)).toEqual({ open: true, here: true });
  });

  it("answers at the address of this machine, from the first request on", async () => {
    const server = await start();
    const url = atHome(server);
    if (!url) return;
    await expect(fetch(`${url}/health`)).rejects.toThrow();
    const cookie = await letIn(server);
    expect((await fetch(`${url}/api/status`)).status).toBe(200);
    // Even from the same machine, that address counts as somebody else.
    expect((await fetch(`${url}/api/network`, { method: "POST", headers: { cookie, "x-benchledger": "1", "content-type": "application/json" }, body: `{"open":false}` })).status).toBe(403);
    await flip(server, false, { cookie });
    await expect(fetch(`${url}/health`)).rejects.toThrow();
  });

  it("also works without any network, and then has no address to show", async () => {
    const server = await start();
    await letIn(server);
    expect(lanUrls(server.config, {}, false)).toEqual([]);
  });
});

describe("who may switch it on", () => {
  it("is never an assistant, whatever its key may do", async () => {
    const server = await start();
    for (const headers of [server.token("write"), server.token("read"), { authorization: "Bearer bl_made-up" }]) {
      const response = await flip(server, true, { headers, body: { password: PASSWORD } });
      expect([401, 403]).toContain(response.statusCode);
    }
    await isShut(server);
    expect(server.access.mode).toBe("open");
    expect(await network(server)).toEqual({ open: false, here: true });
    expect((await server.send("GET", "/api/status", { headers: server.token("write") })).json()).not.toHaveProperty("network");
  });

  it("is only somebody signed in", async () => {
    const server = await start();
    await server.send("POST", "/api/access", { body: { mode: "password", password: PASSWORD } });
    expect((await flip(server, true)).statusCode).toBe(401);
    expect((await flip(server, true, { body: { password: "another long one" } })).statusCode).toBe(401);
    await isShut(server);
  });

  it.each<[string, { ip?: string; headers?: Record<string, string> }]>([
    ["a person on another device", { ip: PHONE, headers: { host: `${PHONE}:8792` } }],
    ["another device that says it is this one", { ip: PHONE, headers: { host: "localhost:8792", "x-forwarded-for": "127.0.0.1", "x-real-ip": "127.0.0.1", forwarded: "for=127.0.0.1" } }],
    ["a proxy on this computer", { headers: { "x-forwarded-for": "203.0.113.9" } }],
    ["a proxy that kept the name it was called by", { headers: { host: "bench.lan" } }],
    ["another website", { headers: { origin: "http://attacker.example" } }],
    ["another website, sent on by the browser", { headers: { "sec-fetch-site": "cross-site" } }]
  ])("is not %s", async (_who, how) => {
    const server = await start({ allowedHosts: ["bench.lan"] });
    const set = await server.send("POST", "/api/setup", { body: { code: server.access.setupCode, mode: "password", password: PASSWORD } });
    const cookie = cookieFrom(set);
    // The same person at the computer itself may.
    expect(await network(server, cookie)).toEqual({ open: false, here: true });
    const tried = await flip(server, true, { ...how, cookie });
    expect([403, 421]).toContain(tried.statusCode);
    expect(listensOn(server)).toBe("127.0.0.1");
    // And nobody else can take it away again.
    await flip(server, true, { cookie });
    expect([403, 421]).toContain((await flip(server, false, { ...how, cookie })).statusCode);
    expect(listensOn(server)).toBe("0.0.0.0");
  });

  it("is nobody when it was started with an address, a public one or a proxy, or in Docker, and then the steps are shown", async () => {
    const ways = [{ host: "127.0.0.1", hostGiven: true }, { host: "0.0.0.0", hostGiven: true }, { publicBaseUrl: "https://bench.example", publicIsOnInternet: true }, { trustProxy: 1 }] as const;
    for (const way of ways) {
      const server = await openTestServer(way);
      open.push(server);
      const cookie = cookieFrom(await server.send("POST", server.access.mode === "setup" ? "/api/setup" : "/api/access", { body: { code: server.access.setupCode ?? "", mode: "password", password: PASSWORD } }));
      expect(await network(server, cookie), JSON.stringify(way)).toBeNull();
      expect((await flip(server, true, { cookie })).statusCode).toBe(409);
      expect(server.config.host).toBe("host" in way ? way.host : "127.0.0.1");
    }
    const steps = await openTestServer({ hostGiven: true });
    open.push(steps);
    expect((await steps.send("GET", "/api/status")).json().openUp).toMatchObject({ docker: false, command: expect.stringMatching(/--host 0\.0\.0\.0$/u) });
  });
});

describe("a password", () => {
  it("comes first: nothing opens without a good one", async () => {
    const server = await start();
    for (const body of [{}, { password: "" }, { password: "short" }, { password: 5 }]) expect((await flip(server, true, { body })).statusCode, JSON.stringify(body)).toBe(400);
    await isShut(server);
    expect(server.access.mode).toBe("open");
  });

  it("cannot be removed while others can get in, and nothing opens again without one", async () => {
    const server = await start();
    let cookie = await letIn(server);
    const remove = () => server.send("POST", "/api/access", { cookie, body: { mode: "open", currentPassword: PASSWORD } });
    const refused = await remove();
    expect([refused.statusCode, refused.json().error.message]).toEqual([403, expect.stringMatching(/needs a password/u)]);
    expect((await server.send("POST", "/api/ops/workshop_overview", { ip: PHONE })).statusCode).toBe(401);

    cookie = cookieFrom(await flip(server, false, { cookie }));
    expect((await remove()).statusCode).toBe(200);
    await isShut(server);
    expect((await flip(server, true)).statusCode).toBe(400);
    await isShut(server);
  });

  it("never goes while the network opens, however the two are timed", async () => {
    for (let wait = 0; wait < 6; wait += 1) {
      const server = await openTestServer();
      await server.app.listen({ host: "127.0.0.1", port: 0 });
      server.config.port = (server.app.server.address() as AddressInfo).port;
      const cookie = cookieFrom(await server.send("POST", "/api/access", { body: { mode: "password", password: PASSWORD } }));
      const remove = server.send("POST", "/api/access", { cookie, body: { mode: "open", currentPassword: PASSWORD } });
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait * 40));
      const opening = flip(server, true, { cookie });
      await Promise.all([remove, opening]);
      const others = await server.send("POST", "/api/ops/workshop_overview", { ip: PHONE });
      if (listensOn(server) === "0.0.0.0") expect([server.access.mode, others.statusCode], `after ${wait}`).toEqual(["password", 401]);
      await server.close();
    }
  });

  it("is a must even when the record of it is lost: then the setup code from the window is needed", async () => {
    const server = await start();
    await letIn(server);
    server.bench.store.setSetting("access", { mode: "open", passwordHash: null });
    expect((await server.send("POST", "/api/ops/workshop_overview", { ip: PHONE })).statusCode).toBe(401);
    expect(server.access.setupCode).not.toBeNull();
  });

  it("can be guessed a few times from each device, also when that makes up addresses", async () => {
    const server = await start();
    const cookie = await letIn(server);
    const guess = (n: number, ip: string) => server.send("POST", "/api/session", { ip, headers: { host: `${PHONE}:8792`, "x-forwarded-for": `10.0.0.${n}` }, body: { password: `wrong guess ${n}` } });
    for (let n = 0; n < 5; n += 1) expect((await guess(n, PHONE)).statusCode).toBe(401);
    expect((await guess(9, PHONE)).statusCode).toBe(429);
    expect((await guess(9, "192.168.1.51")).statusCode).toBe(401);
    expect((await server.send("POST", "/api/ops/workshop_overview", { cookie })).statusCode).toBe(200);
  });
});

describe("the names it answers to", () => {
  it("follow the switch at once", async () => {
    const server = await start();
    const ask = async (host: string) => (await server.send("GET", "/api/status", { headers: { host } })).statusCode;
    const cookie = await letIn(server);
    expect([await ask(`${PHONE}:8792`), await ask("attacker.example"), await ask("203.0.113.9")]).toEqual([200, 421, 421]);
    await flip(server, false, { cookie });
    expect([await ask(`${PHONE}:8792`), await ask("localhost:8792")]).toEqual([421, 200]);
  });

  it("are for the home only: a stranger that a router lets through is not answered at all", async () => {
    const server = await start();
    const knock = (from: string) => {
      const socket = Object.assign(new Duplex({ read() {}, write: (_chunk, _encoding, done) => done() }), { remoteAddress: from });
      socket.on("error", () => {});
      server.app.server.emit("connection", socket);
      return socket.destroyed;
    };
    await letIn(server);
    expect([knock("203.0.113.9"), knock("8.8.8.8"), knock(PHONE), knock("10.0.0.4")]).toEqual([true, true, false, false]);
  });
});

describe("switching it off", () => {
  it("ends what came from outside, sessions too, and nothing on this computer", async () => {
    const server = await start();
    const url = atHome(server);
    if (!url) return;
    const local = `http://127.0.0.1:${server.config.port}`;
    let cookie = await letIn(server);
    const phone = await fetch(`${url}/api/session`, { method: "POST", headers: { "x-benchledger": "1", "content-type": "application/json" }, body: JSON.stringify({ password: PASSWORD }) });
    const theirs = phone.headers.getSetCookie()[0]!.split(";", 1)[0]!;
    const outside = await fetch(`${url}/api/events`, { headers: { cookie: theirs } });
    const inside = await fetch(`${local}/api/events`, { headers: server.token("read") });
    expect([outside.status, inside.status]).toEqual([200, 200]);

    cookie = cookieFrom(await flip(server, false, { cookie }));
    await expect(outside.text()).rejects.toThrow();
    await expect(fetch(`${url}/health`)).rejects.toThrow();
    // A page that was open here goes on as if nothing had happened.
    const lines = inside.body!.pipeThrough(new TextDecoderStream()).getReader();
    await server.send("POST", "/api/ops/save_project", { cookie, body: { name: "Lamp" } });
    let heard = "";
    while (!heard.includes("save_project")) heard += (await lines.read()).value;
    await lines.cancel();

    // What was a good session before is worthless now, also after it is opened again.
    const old = () => server.send("POST", "/api/ops/workshop_overview", { cookie: theirs });
    expect((await old()).statusCode).toBe(401);
    expect((await flip(server, true, { cookie })).statusCode).toBe(200);
    expect((await old()).statusCode).toBe(401);
  });

  it("keeps every request in order when it is pressed very often", async () => {
    const server = await start();
    const cookie = cookieFrom(await server.send("POST", "/api/access", { body: { mode: "password", password: PASSWORD } }));
    const answers = await Promise.all([true, false, true, true].map((on) => flip(server, on, { cookie })));
    expect(answers[0]!.statusCode).toBe(200);
    expect([listensOn(server), server.config.host].every((host) => host === listensOn(server))).toBe(true);
    expect((await fetch(`http://127.0.0.1:${server.config.port}/health`)).status).toBe(200);
  });
});

describe("when another program has the port", () => {
  it("goes back to this computer and takes the password back, so that the next one counts and not the one from before", async () => {
    const server = await start();
    const other = createNetServer();
    // Only some systems let it have the port of the whole network now. There the switch finds out last.
    if (!(await listenAt(other, "0.0.0.0", server.config.port))) return;
    try {
      const response = await flip(server, true, { body: { password: "first try words" } });
      expect(response.statusCode).toBe(409);
      await isShut(server);
      // As if nobody had tried: no password, and no sign-in for one that is gone.
      expect([server.access.mode, cookieFrom(response)]).toEqual(["open", ""]);
      expect(await network(server)).toEqual({ open: false, here: true });
      expect((await fetch(`http://127.0.0.1:${server.config.port}/health`)).status).toBe(200);
    } finally {
      await shut(other);
    }
    expect((await flip(server, true, { body: { password: "second try words" } })).statusCode).toBe(200);
    expect([await signIn(server, "first try words"), await signIn(server, "second try words")]).toEqual([401, 200]);
  });

  it("says so, changes nothing, and goes on answering this computer", async () => {
    const server = await start();
    const url = atHome(server);
    if (!url) return;
    const other = createNetServer();
    expect(await listenAt(other, new URL(url).hostname, server.config.port)).toBe(true);
    try {
      const response = await flip(server, true, { body: { password: PASSWORD } });
      expect([response.statusCode, response.json().error.message]).toEqual([409, expect.stringMatching(new RegExp(`port ${server.config.port}.+--port`, "u"))]);
      expect(server.access.mode).toBe("open");
      await isShut(server);
      expect((await fetch(`http://127.0.0.1:${server.config.port}/health`)).status).toBe(200);
    } finally {
      other.close();
    }
  });

  it("still keeps everybody else out when this computer's own port was taken, says why, and answers again as soon as it can", async () => {
    const server = await start();
    const { port } = server.config;
    const cookie = await letIn(server);
    const theirs = cookieFrom(await server.send("POST", "/api/session", { ip: PHONE, headers: { host: `${PHONE}:8792` }, body: { password: PASSWORD } }));
    const other = createNetServer();
    // Only some systems let two programs have the same port in this way.
    if (!(await listenAt(other, "127.0.0.1", port))) return;
    let mine = "";
    try {
      const response = await flip(server, false, { cookie });
      expect([response.statusCode, response.json().error.message]).toEqual([409, expect.stringMatching(new RegExp(`^Only this computer can open it now, but another program .+ port ${port}`, "u"))]);
      mine = cookieFrom(response);
      expect([server.config.host, server.app.server.listening]).toEqual(["127.0.0.1", false]);
      expect((await server.send("POST", "/api/ops/workshop_overview", { cookie: theirs })).statusCode).toBe(401);
      expect(server.bench.store.getSetting("network")).toEqual({ open: false });
    } finally {
      await shut(other);
    }
    await expect.poll(async () => (await fetch(`http://127.0.0.1:${port}/health`).catch(() => null))?.status, { timeout: 5000 }).toBe(200);
    await isShut(server);
    expect((await server.send("POST", "/api/ops/workshop_overview", { cookie: mine })).statusCode).toBe(200);
  });

  it("does not come back to life after it was stopped", async () => {
    const server = await start();
    const cookie = await letIn(server);
    const other = createNetServer();
    if (!(await listenAt(other, "127.0.0.1", server.config.port))) return;
    await flip(server, false, { cookie });
    open.splice(open.indexOf(server), 1);
    await server.close();
    await shut(other);
    await new Promise((resolve) => setTimeout(resolve, 1300));
    expect(server.app.server.listening).toBe(false);
  });
});

describe("a password that was typed", () => {
  it("counts for one person only when several choose at the same moment, and the others hear that theirs does not", async () => {
    const server = await start();
    const words = Array.from({ length: 6 }, (_, n) => `words number ${n}`);
    const answers = await Promise.all(words.map((password) => flip(server, true, { body: { password } })));
    expect(answers.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409, 409, 409, 409, 409]);
    const signedIn = [];
    for (const [n, password] of words.entries()) if ((await server.send("POST", "/api/session", { ip: `192.168.1.${n + 60}`, headers: { host: `${PHONE}:8792` }, body: { password } })).statusCode === 200) signedIn.push(n);
    expect(signedIn).toEqual([answers.findIndex(({ statusCode }) => statusCode === 200)]);
  });

  it("is never dropped without a word when there is one already", async () => {
    const server = await start();
    const cookie = cookieFrom(await server.send("POST", "/api/access", { body: { mode: "password", password: PASSWORD } }));
    const response = await flip(server, true, { cookie, body: { password: "another long one" } });
    expect([response.statusCode, response.json().error.message]).toEqual([409, expect.stringMatching(/has a password already/u)]);
    await isShut(server);
    expect(await signInHere(server, PASSWORD)).toBe(200);
  });

  it("is only ever taken back by the request that chose it, and only while nobody else can get in", async () => {
    const chosen = "chosen by somebody else";
    const failing = (between: (server: TestServer) => Promise<void> | void) => async (server: TestServer) => {
      const opening = server.access.choosePasswordFor("first try words", async () => {
        await between(server);
        throw new Error("It did not open");
      });
      await expect(opening).rejects.toThrow("It did not open");
    };
    const reset = await start();
    await failing(() => resetPassword(reset.bench.store, chosen))(reset);
    expect([await signInHere(reset, "first try words"), await signInHere(reset, chosen)]).toEqual([401, 200]);

    const opened = await start();
    await failing(() => void (opened.config.host = "0.0.0.0"))(opened);
    expect(opened.access.mode).toBe("password");
    expect(await signInHere(opened, "first try words")).toBe(200);

    const before = await start();
    await expect(before.access.choosePasswordFor("short", async () => {})).rejects.toThrow(/at least/u);
    await failing(() => {})(before);
    // Exactly what was there before: nobody has chosen anything, so a start for the whole network still asks for the setup code.
    expect(before.bench.store.getSetting("access")).toBeUndefined();
  });
});
