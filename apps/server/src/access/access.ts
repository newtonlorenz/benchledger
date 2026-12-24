/**
 * Who may use this workshop.
 *
 * - open: anyone who can reach the server. This is how it starts when it only
 *   listens on this computer, or when the owner chose "no password on my network".
 * - password: the owner signs in. A must when the address is on the internet, and
 *   when other computers were let in with the switch in the app.
 * - setup: reachable by others, but nobody has chosen yet. The owner proves it is
 *   their server with a code from its log, then chooses.
 */
import { randomInt, timingSafeEqual } from "node:crypto";
import { BenchError } from "@benchledger/core";
import type { Store } from "@benchledger/core";
import type { ServerConfig } from "../config.js";
import { NETWORK_SETTING, isLoopbackHost, openedInApp } from "../http/network.js";
import { GuessGuard } from "./guard.js";
import { checkNewPassword, hashPassword, needsRehash, verifyPassword } from "./password.js";
import { endAllSessions, Sessions } from "./sessions.js";
import { createTokenService } from "./tokens.js";
import type { AccessStatus, Principal, TokenService } from "./types.js";

const SETTING = "access";
/** No 0, O, 1, I or L, so a code read off a screen is typed right the first time. */
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const NAME_LENGTH = 40;

interface Choice {
  mode: "open" | "password";
  passwordHash: string | null;
  /** "No password" was chosen while nobody else could reach it. That says nothing about a whole network. */
  onlyHere?: boolean;
}
const sameChoice = (one: Choice | undefined, other: Choice | undefined): boolean => one?.mode === other?.mode && one?.passwordHash === other?.passwordHash;

export type AccessChoice = { mode: "open" } | { mode: "password"; password: string };

/** Something only a signed-in person may do, or a wrong password. Sent as 401. */
export class SignInNeeded extends BenchError {
  constructor(message: string) {
    super("forbidden", message);
  }
}

export interface AccessOptions {
  store: Store;
  config: ServerConfig;
  secret: string;
  guard?: GuessGuard;
}

export class Access {
  readonly tokens: TokenService;
  readonly #store: Store;
  readonly #config: ServerConfig;
  readonly #sessions: Sessions;
  readonly #guard: GuessGuard;
  readonly #code = newSetupCode();

  constructor({ store, config, secret, guard = new GuessGuard() }: AccessOptions) {
    this.#store = store;
    this.#config = config;
    this.#guard = guard;
    this.#sessions = new Sessions(store, secret);
    this.tokens = createTokenService(store, { publicBaseUrl: config.publicBaseUrl });
    if (config.adminPasswordHash !== null && this.#choice() === undefined) this.#save({ mode: "password", passwordHash: config.adminPasswordHash });
  }

  get mode(): AccessStatus["mode"] {
    const chosen = this.#choice();
    if (chosen?.mode === "password") return "password";
    if (this.passwordRequired) return "setup";
    return onlyThisComputer(this.#config) || (chosen && !chosen.onlyHere) ? "open" : "setup";
  }

  /** "No password" is not on offer. */
  get passwordRequired(): boolean {
    return this.#config.publicIsOnInternet || openedInApp(this.#config);
  }

  /** No password, because only this computer should be able to reach it. A proxy would break that. */
  get openOnlyHere(): boolean {
    return this.mode === "open" && onlyThisComputer(this.#config);
  }

  /** The code to type during setup. Null when setup is done. */
  get setupCode(): string | null {
    return this.mode === "setup" ? this.#code : null;
  }

  status(principal: Principal | null): AccessStatus {
    const mode = this.mode;
    return { mode, signedIn: principal?.via === "session", needsSetupCode: mode === "setup" };
  }

  /**
   * Finds out who is calling. A request that presents a token is judged by that
   * token alone, never by a cookie that happened to come with it.
   */
  identify(caller: { authorization: string | undefined; session: string | undefined; name?: string | undefined }): Principal | null {
    if (caller.authorization !== undefined) return this.tokens.verifyBearer(caller.authorization);
    const mode = this.mode;
    if (mode === "setup") return null;
    if (mode === "password" && (caller.session === undefined || !this.#sessions.isValid(caller.session))) return null;
    return { actor: { kind: "person", name: calledName(caller.name) }, scope: "write", via: "session", tokenId: null };
  }

  /** True when the browser should be given its session cookie again, with a later expiry. */
  renew(session: string): boolean {
    return this.mode === "password" && this.#sessions.renew(session);
  }

  /** Returns a session for the cookie. */
  async signIn(password: unknown, address: string): Promise<string> {
    const mode = this.mode;
    if (mode === "setup") throw new BenchError("conflict", "Nobody has set up this workshop yet. Choose how to protect it first.");
    if (mode === "open") throw new BenchError("conflict", "This workshop has no password. Open it directly.");
    await this.#checkPassword(password, address, "That password is not right. Try again.");
    return this.#sessions.start();
  }

  signOut(session: string): void {
    this.#sessions.end(session);
  }

  /** Ends every sign-in there is. Returns a new one for whoever asked, when there is a password. */
  signOutEverybody(): string | null {
    endAllSessions(this.#store);
    return this.mode === "password" ? this.#sessions.start() : null;
  }

  /** The first choice of how to protect the workshop. Returns a session when a password was chosen. */
  async setUp(code: unknown, choice: AccessChoice, address: string): Promise<string | null> {
    if (this.mode !== "setup") throw new BenchError("conflict", "This workshop is already set up. Reload the page.");
    this.#mustBeAllowed(choice);
    const from = this.#choice();
    const right = await this.#guard.attempt(address, () => sameCode(code, this.#code));
    if (!right) throw new SignInNeeded("That setup code is not right. It is printed where BenchLedger was started, or in its log.");
    await this.#apply(choice, from);
    return this.signOutEverybody();
  }

  /** Changes the mode or password later. Everyone else is signed out. */
  async change(choice: AccessChoice, currentPassword: unknown, address: string): Promise<string | null> {
    this.#mustBeAllowed(choice);
    const from = this.mode === "password" ? await this.#checkPassword(currentPassword, address, "Your current password is not right. Try again.") : this.#choice();
    await this.#apply(choice, from);
    return this.signOutEverybody();
  }

  /**
   * Chooses the first password for something that needs one, such as letting other computers in.
   * When that does not work, the password goes again, so that nobody has one they were never told about.
   */
  async choosePasswordFor(password: string, work: () => Promise<void>): Promise<string | null> {
    const choice: AccessChoice = { mode: "password", password };
    this.#mustBeAllowed(choice);
    if (this.mode === "password") throw new BenchError("conflict", "This workshop has a password already, so the one you typed was not used. Reload the page.");
    const from = this.#choice();
    const mine = await this.#apply(choice, from);
    try {
      await work();
    } catch (error) {
      // Not when somebody has chosen another one since, or when others can get in after all.
      if (sameChoice(this.#choice(), mine) && !this.passwordRequired) this.#save(from);
      throw error;
    }
    return this.signOutEverybody();
  }

  /** Two may choose at the same moment, and working out a password takes a while. Only the first counts, and the other one hears it. */
  async #apply(choice: AccessChoice, from: Choice | undefined): Promise<Choice> {
    const next: Choice = { mode: choice.mode, passwordHash: choice.mode === "password" ? await hashPassword(choice.password) : null };
    if (!sameChoice(this.#choice(), from)) throw new BenchError("conflict", "Somebody else changed how this workshop is protected at the same moment, so your choice was not used. Reload the page.");
    // Once more, because other computers may have been let in while the password was checked.
    this.#mustBeAllowed(choice);
    // The password that comes after this one must not let other computers in by itself.
    if (choice.mode === "open") this.#store.setSetting(NETWORK_SETTING, { open: false });
    this.#save(choice.mode === "open" && onlyThisComputer(this.#config) ? { ...next, onlyHere: true } : next);
    return next;
  }

  #mustBeAllowed(choice: AccessChoice): void {
    if (choice.mode === "password") checkNewPassword(choice.password);
    else if (this.#config.publicIsOnInternet) throw new BenchError("forbidden", "This workshop has a public address, so it needs a password. Choose one.");
    else if (this.passwordRequired) throw new BenchError("forbidden", "Other computers can open this workshop, so it needs a password. Switch that off first.");
  }

  /** Returns the choice that the password was checked against. */
  async #checkPassword(password: unknown, address: string, message: string): Promise<Choice | undefined> {
    const checked = this.#choice();
    const hash = checked?.passwordHash;
    const right = await this.#guard.attempt(address, () => typeof password === "string" && typeof hash === "string" && verifyPassword(password, hash));
    if (!right) throw new SignInNeeded(message);
    if (!needsRehash(hash!)) return checked;
    const stronger: Choice = { mode: "password", passwordHash: await hashPassword(password as string) };
    // Somebody may have chosen a new password while this was being worked out.
    if (!sameChoice(this.#choice(), checked)) return checked;
    this.#save(stronger);
    return stronger;
  }

  // Read every time, so a password reset from the command line takes effect at once.
  #choice(): Choice | undefined {
    return this.#store.getSetting<Choice>(SETTING);
  }

  #save(choice: Choice | undefined): void {
    this.#store.setSetting(SETTING, choice);
  }
}

/** Sets a new password without the old one, for the person at the server. Signs everyone out. */
export async function resetPassword(store: Store, password: string): Promise<void> {
  const passwordHash = await hashPassword(checkNewPassword(password));
  store.setSetting(SETTING, { mode: "password", passwordHash } satisfies Choice);
  endAllSessions(store);
}

/** Reachable only from the computer it runs on: nothing listens beyond it and no proxy or tunnel is set up. */
function onlyThisComputer(config: ServerConfig): boolean {
  const names = [config.host, ...config.allowedHosts, ...(config.publicBaseUrl === null ? [] : [new URL(config.publicBaseUrl).hostname])];
  return config.trustProxy === false && names.every(isLoopbackHost);
}

/**
 * What somebody calls themselves in their browser, percent-encoded. It signs the
 * history and is no proof of who they are, so nothing may ever depend on it.
 */
function calledName(header: string | undefined): string {
  try {
    const name = decodeURIComponent(header ?? "").replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();
    return [...name].slice(0, NAME_LENGTH).join("").trimEnd() || "You";
  } catch {
    return "You";
  }
}

function newSetupCode(): string {
  const letters = Array.from({ length: 8 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");
  return `${letters.slice(0, 4)}-${letters.slice(4)}`;
}

function sameCode(given: unknown, code: string): boolean {
  if (typeof given !== "string") return false;
  const tidy = (text: string): Buffer => Buffer.from(text.toUpperCase().replace(/[^A-Z0-9]/gu, ""));
  const [a, b] = [tidy(given), tidy(code)];
  return a.length === b.length && timingSafeEqual(a, b);
}
