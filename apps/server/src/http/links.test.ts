import { describe, expect, it } from "vitest";
import { SignedLinks } from "./links.js";

describe("download links", () => {
  it("expire, and only open with the secret that made them", () => {
    let now = 1_000_000;
    const links = new SignedLinks("a secret", () => now);
    const signed = links.for("http://bench").download("F-12").split("/d/")[1]!;
    expect(links.fileOf(signed)).toBe("F-12");
    expect(new SignedLinks("another", () => now).fileOf(signed)).toBeNull();
    now += 15 * 60_000 - 1;
    expect(links.fileOf(signed)).toBe("F-12");
    now += 1;
    expect(links.fileOf(signed)).toBeNull();
  });

  it("point at the address the caller used", () => {
    const links = new SignedLinks("a secret").for("https://bench.example");
    expect(links.page("I-12")).toBe("https://bench.example/go/I-12");
    expect(links.upload("abc_-1")).toBe("https://bench.example/u/abc_-1");
  });
});
