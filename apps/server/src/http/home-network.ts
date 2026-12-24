/**
 * The switch that lets the owner's phone and other computers in while the server runs.
 *
 * `config.host` is the one answer to "who can reach this?". The names that are answered to, whether a
 * password is a must and the addresses that are shown all read it at every request, so everything follows
 * the switch at the same moment, exactly as if the server had been started that way.
 */
import type { Server } from "node:http";
import { createServer } from "node:net";
import type { Socket } from "node:net";
import type { FastifyRequest } from "fastify";
import { BenchError } from "@benchledger/core";
import type { Store } from "@benchledger/core";
import type { Access } from "../access/access.js";
import type { ServerConfig } from "../config.js";
import { NETWORK_SETTING, appMaySwitch, isLoopbackHost, isPrivateAddress, lanUrls, openedInApp } from "./network.js";
import { isAtThisComputer } from "./protect.js";

const ONLY_HERE = "127.0.0.1";
/** IPv4 only. A router keeps those apart from the internet, but often not an IPv6 address. */
const EVERYWHERE = "0.0.0.0";
const TRY_AGAIN_MS = 1000;

export interface NetworkStatus {
  /** Others can open the workshop. */
  open: boolean;
  /** Asked from the computer it runs on, the only place where this can be changed. */
  here: boolean;
}

export interface HomeNetworkOptions {
  server: Server;
  config: ServerConfig;
  access: Access;
  store: Store;
}

export class HomeNetwork {
  readonly #server: Server;
  readonly #config: ServerConfig;
  readonly #access: Access;
  readonly #store: Store;
  readonly #maySwitch: boolean;
  /** Connections from anywhere but this computer. */
  readonly #outside = new Set<Socket>();
  #last: Promise<unknown> = Promise.resolve();
  #again: NodeJS.Timeout | undefined;
  #stopped = false;

  /** Takes up the choice from last time, so it has to be made before the server starts to listen. */
  constructor({ server, config, access, store }: HomeNetworkOptions) {
    this.#server = server;
    this.#config = config;
    this.#access = access;
    this.#store = store;
    this.#maySwitch = appMaySwitch(config);
    if (this.#maySwitch && store.getSetting<{ open: boolean }>(NETWORK_SETTING)?.open) {
      if (access.mode === "password") config.host = EVERYWHERE;
      // The password is gone, so the choice goes too. A new password must not open anything by itself.
      else store.setSetting(NETWORK_SETTING, { open: false });
    }
    server.on("connection", (socket) => this.#meet(socket));
  }

  /** Null when the server was started in a way that the app cannot change. */
  statusFor(request: FastifyRequest): NetworkStatus | null {
    return this.#maySwitch ? { open: openedInApp(this.#config), here: isAtThisComputer(request) } : null;
  }

  /** Refuses everybody but a person at the computer itself. */
  checkMayChange(request: FastifyRequest): void {
    if (!this.#maySwitch) throw new BenchError("conflict", "BenchLedger was started with an address of its own, so this cannot be changed in the app. Start it again with another --host instead.");
    if (!isAtThisComputer(request)) throw new BenchError("forbidden", `Do this on the computer BenchLedger runs on. Open http://localhost:${this.#config.port} there.`);
  }

  /** Asked before a password is chosen, so that nothing has changed yet when it cannot work. */
  async checkPortIsFree(): Promise<void> {
    if (openedInApp(this.#config)) return;
    const { port } = this.#config;
    for (const address of lanUrls({ host: EVERYWHERE, port })) {
      const probe = createServer();
      try {
        await listen(probe, new URL(address).hostname, port);
      } catch (error) {
        throw portTaken(error, port);
      } finally {
        probe.close();
      }
    }
  }

  /** One change at a time, in the order they were asked for. */
  change(open: boolean): Promise<void> {
    const turn = this.#last.then(() => (open ? this.#open() : this.#close()));
    this.#last = turn.catch(() => undefined);
    return turn;
  }

  async #open(): Promise<void> {
    if (openedInApp(this.#config)) return;
    if (this.#access.mode !== "password") throw new BenchError("conflict", "Choose a password first. Without one, anybody in your network could open this workshop.");
    // From this moment a password is a must, so it cannot be removed while the door opens.
    this.#config.host = EVERYWHERE;
    try {
      await this.#listenAgain();
    } catch (error) {
      this.#config.host = ONLY_HERE;
      await this.#listenAgain().catch(() => this.#keepTrying());
      throw portTaken(error, this.#config.port);
    }
    this.#store.setSetting(NETWORK_SETTING, { open: true });
  }

  async #close(): Promise<void> {
    if (!openedInApp(this.#config)) return;
    // Kept first: whatever happens next, it does not open again by itself.
    this.#store.setSetting(NETWORK_SETTING, { open: false });
    this.#config.host = ONLY_HERE;
    const listening = this.#listenAgain();
    for (const socket of this.#outside) socket.destroy();
    try {
      await listening;
    } catch (error) {
      this.#keepTrying();
      throw portTaken(error, this.#config.port, "Only this computer can open it now, but another program answers it");
    }
  }

  /** Another program sits on this computer's own port. BenchLedger answers again as soon as that one is gone. */
  #keepTrying(): void {
    if (this.#stopped) return;
    clearTimeout(this.#again);
    this.#again = setTimeout(() => {
      // In the same queue as the switch, which may have been pressed again since.
      this.#last = this.#last.then(async () => {
        if (this.#stopped || this.#server.listening) return;
        await this.#listenAgain().catch(() => this.#keepTrying());
      });
    }, TRY_AGAIN_MS);
  }

  /** The server is going down, so nothing here may bring it back. */
  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#again);
  }

  /** Moves the one listening socket to the new address. Connections that are open stay as they are. */
  async #listenAgain(): Promise<void> {
    this.#server.close();
    await listen(this.#server, this.#config.host, this.#config.port);
  }

  #meet(socket: Socket): void {
    const from = socket.remoteAddress ?? "";
    if (isLoopbackHost(from)) return;
    // The switch is for the home. Strangers that a router lets through are for a public address with https.
    if (openedInApp(this.#config) && !isPrivateAddress(from)) return void socket.destroy();
    this.#outside.add(socket);
    socket.once("close", () => this.#outside.delete(socket));
  }
}

function listen(server: Server | ReturnType<typeof createServer>, host: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const settle = (done: () => void) => (): void => {
      server.off("listening", onListening).off("error", onError);
      done();
    };
    const onListening = settle(resolve);
    const onError = (error: Error): void => settle(() => reject(error))();
    server.once("listening", onListening).once("error", onError).listen({ host, port });
  });
}

function portTaken(error: unknown, port: number, what = "Another program on this computer answers your network"): unknown {
  if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") return error;
  return new BenchError("conflict", `${what} at port ${port}. Stop that program, or start BenchLedger with another port, such as --port ${port + 1}.`);
}
