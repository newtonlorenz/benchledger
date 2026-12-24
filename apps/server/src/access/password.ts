/**
 * Password hashing with scrypt. A hash carries its own cost settings, so they
 * can be raised later without locking anyone out:
 *   scrypt$N$r$p$salt$key
 */
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { BenchError } from "@benchledger/core";

const COST = { N: 65_536, r: 8, p: 2 } as const;
const KEY_BYTES = 32;
/** Refuses hashes that would need more memory than a small home server can spare. */
const MAX_MEMORY = 512 * 1024 * 1024;

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 512;

interface ParsedHash {
  N: number;
  r: number;
  p: number;
  salt: string;
  key: Buffer;
}

function parse(encoded: string): ParsedHash | null {
  const match = /^scrypt\$(\d{1,8})\$(\d{1,2})\$(\d{1,2})\$([A-Za-z0-9_-]{16,128})\$([A-Za-z0-9_-]{43,172})$/u.exec(encoded);
  if (!match) return null;
  const [N, r, p] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const powerOfTwo = N >= 16_384 && Number.isInteger(Math.log2(N));
  if (!powerOfTwo || r < 1 || r > 32 || p < 1 || p > 8 || memoryFor(N, r, p) > MAX_MEMORY) return null;
  return { N, r, p, salt: match[4]!, key: Buffer.from(match[5]!, "base64url") };
}

function memoryFor(N: number, r: number, p: number): number {
  return 128 * r * (N + p + 2);
}

function derive(password: string, { N, r, p, salt }: Omit<ParsedHash, "key">, length: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // Node refuses anything over 32 MB unless told how much is expected.
    scrypt(password, salt, length, { N, r, p, maxmem: memoryFor(N, r, p) + 1024 * 1024 }, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

export function isPasswordHash(encoded: string): boolean {
  return parse(encoded) !== null;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("base64url");
  const key = await derive(password, { ...COST, salt }, KEY_BYTES);
  return ["scrypt", COST.N, COST.r, COST.p, salt, key.toString("base64url")].join("$");
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const expected = parse(encoded);
  if (!expected || password.length > MAX_PASSWORD_LENGTH) return false;
  const actual = await derive(password, expected, expected.key.length);
  return timingSafeEqual(actual, expected.key);
}

/** True when the hash was made with weaker settings than today's. */
export function needsRehash(encoded: string): boolean {
  const hash = parse(encoded);
  return hash !== null && (hash.N < COST.N || hash.r < COST.r);
}

export function checkNewPassword(password: unknown): string {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    throw new BenchError("invalid", `Choose a password of at least ${MIN_PASSWORD_LENGTH} characters. A few words in a row work well.`);
  }
  if (password.length > MAX_PASSWORD_LENGTH) throw new BenchError("invalid", `Choose a password shorter than ${MAX_PASSWORD_LENGTH} characters.`);
  return password;
}
