import { randomBytes, scryptSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkNewPassword, hashPassword, isPasswordHash, needsRehash, verifyPassword } from "./password.js";

/** What earlier releases produced. */
function oldHash(password: string, N = 16_384): string {
  const salt = randomBytes(16).toString("base64url");
  return `scrypt$${N}$8$1$${salt}$${scryptSync(password, salt, 32, { N, r: 8, p: 1, maxmem: 512 * 1024 * 1024 }).toString("base64url")}`;
}

describe("passwords", () => {
  it("accepts the right password only", async () => {
    const hash = await hashPassword("three quiet spools");
    expect(hash).not.toContain("quiet");
    expect(await verifyPassword("three quiet spools", hash)).toBe(true);
    expect(await verifyPassword("three quiet spool", hash)).toBe(false);
    expect(await verifyPassword("", hash)).toBe(false);
    expect(await hashPassword("three quiet spools")).not.toBe(hash);
    expect(needsRehash(hash)).toBe(false);
  });

  it("still checks hashes from earlier releases, including costly ones", async () => {
    const [light, heavy] = [oldHash("an-old-password"), oldHash("an-old-password", 131_072)];
    expect(await verifyPassword("an-old-password", light)).toBe(true);
    expect(needsRehash(light)).toBe(true);
    expect(await verifyPassword("an-old-password", heavy)).toBe(true);
    expect(needsRehash(heavy)).toBe(false);
  });

  it("refuses hashes that are weak, absurd or of another kind", async () => {
    const [, , , , salt, key] = oldHash("x").split("$");
    const variants = ["scrypt$1024$8$1", "scrypt$16385$8$1", "scrypt$1048576$32$1", "scrypt$16384$0$1", "scrypt$16384$8$9", "bcrypt$16384$8$1"].map((start) => `${start}$${salt}$${key}`);
    for (const encoded of [...variants, "", "plain text", `scrypt$16384$8$1$${salt}$`]) {
      expect(isPasswordHash(encoded), encoded).toBe(false);
      expect(await verifyPassword("x", encoded)).toBe(false);
    }
  });

  it("asks for a password of a sensible length", () => {
    expect(checkNewPassword("ten chars!")).toBe("ten chars!");
    for (const wrong of ["too short", "", "x".repeat(513), undefined, 1234567890]) expect(() => checkNewPassword(wrong)).toThrow(/Choose a password/u);
  });
});
