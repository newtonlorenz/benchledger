/** The one secret behind signed cookies and signed links. */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const FILE_NAME = "session.key";

/** Uses the configured secret, or makes one the first time and keeps it where only the owner can read it. */
export function loadSecret(dataDir: string, configured: string | null): string {
  if (configured !== null) return configured;
  const path = join(dataDir, FILE_NAME);
  try {
    writeFileSync(path, `${randomBytes(48).toString("base64url")}\n`, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const secret = readFileSync(path, "utf8").trim();
  if (secret.length < 32) throw new Error(`The file ${path} is damaged. Delete it and start again. Everyone will have to sign in once more.`);
  chmodSync(path, 0o600);
  return secret;
}

/** Signs short texts for one purpose, so a signature for one thing is never valid for another. */
export class Signer {
  readonly #key: Buffer;

  constructor(secret: string, purpose: string) {
    this.#key = createHmac("sha256", secret).update(`benchledger ${purpose}`).digest();
  }

  sign(text: string): string {
    return `${text}.${this.#mac(text).toString("base64url")}`;
  }

  /** The signed text, or null when it was altered or signed by someone else. */
  open(signed: string): string | null {
    const dot = signed.lastIndexOf(".");
    if (dot < 1) return null;
    const text = signed.slice(0, dot);
    const given = Buffer.from(signed.slice(dot + 1), "base64url");
    const expected = this.#mac(text);
    return given.length === expected.length && timingSafeEqual(given, expected) ? text : null;
  }

  #mac(text: string): Buffer {
    return createHmac("sha256", this.#key).update(text).digest();
  }
}
