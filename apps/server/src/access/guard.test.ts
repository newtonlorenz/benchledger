import { afterEach, describe, expect, it, vi } from "vitest";
import { GuessGuard, TooManyTries } from "./guard.js";

afterEach(() => vi.useRealTimers());

const wrong = (): boolean => false;
const right = (): boolean => true;

describe("GuessGuard", () => {
  it("gives one address five tries, then makes it wait", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const guard = new GuessGuard({ slowMs: 0 });
    for (let n = 0; n < 5; n += 1) expect(await guard.attempt("10.0.0.1", wrong)).toBe(false);
    await expect(guard.attempt("10.0.0.1", right)).rejects.toMatchObject({ code: "busy", retryAfterSeconds: 900, message: "Too many tries. Wait 15 minutes, then try again." });
    expect(await guard.attempt("10.0.0.2", right)).toBe(true);
    vi.setSystemTime(Date.now() + 15 * 60_000 + 1);
    expect(await guard.attempt("10.0.0.1", right)).toBe(true);
  });

  it("forgets earlier mistakes after a success", async () => {
    const guard = new GuessGuard({ slowMs: 0 });
    for (let round = 0; round < 3; round += 1) {
      for (let n = 0; n < 4; n += 1) await guard.attempt("a", wrong);
      expect(await guard.attempt("a", right)).toBe(true);
    }
  });

  it("counts one person's IPv6 network as one address, and the network around it as well", async () => {
    const guard = new GuessGuard({ slowMs: 0 });
    for (let n = 0; n < 5; n += 1) expect(await guard.attempt(`2001:db8:1:1::${n}`, wrong)).toBe(false);
    await expect(guard.attempt("2001:db8:1:1:ffff::9", right)).rejects.toBeInstanceOf(TooManyTries);
    for (let n = 0; n < 15; n += 1) expect(await guard.attempt(`2001:db8:1:${100 + n}::1`, wrong)).toBe(false);
    await expect(guard.attempt("2001:db8:1:999::1", right)).rejects.toBeInstanceOf(TooManyTries);
    expect(await guard.attempt("2001:db8:2:1::1", right)).toBe(true);
  });

  it("forgets only a visitor's own mistakes in the network around it", async () => {
    const guard = new GuessGuard({ slowMs: 0 });
    for (let round = 0; round < 6; round += 1) {
      for (let n = 0; n < 4; n += 1) await guard.attempt("2001:db8:1:1::1", wrong);
      expect(await guard.attempt("2001:db8:1:1::1", right)).toBe(true);
    }
    for (let n = 0; n < 20; n += 1) await guard.attempt(`2001:db8:1:${100 + n}::1`, wrong);
    await expect(guard.attempt("2001:db8:1:1::1", right)).rejects.toBeInstanceOf(TooManyTries);
  });

  it("checks slower past a ceiling of failures, but never locks out", async () => {
    const guard = new GuessGuard({ slowMs: 40 });
    for (let n = 0; n < 50; n += 1) await guard.attempt(`10.1.0.${n}`, wrong);
    const started = performance.now();
    for (let n = 0; n < 4; n += 1) await guard.attempt(`10.2.0.${n}`, wrong);
    expect(await guard.attempt("10.3.0.1", right)).toBe(true);
    expect(performance.now() - started).toBeGreaterThanOrEqual(75);
  });

  it("checks two at once and lets others wait their turn, those without mistakes first", async () => {
    const guard = new GuessGuard({ slowMs: 0 });
    await guard.attempt("stranger", wrong);
    const order: string[] = [];
    const release: (() => void)[] = [];
    const attempt = (address: string) => guard.attempt(address, () => {
      order.push(address);
      return new Promise<boolean>((resolve) => release.push(() => resolve(true)));
    });
    const all = [attempt("a"), attempt("b"), attempt("stranger"), attempt("owner")];
    expect(order).toEqual(["a", "b"]);
    release[0]!();
    await expect.poll(() => order).toEqual(["a", "b", "owner"]);
    release[1]!();
    await expect.poll(() => order).toEqual(["a", "b", "owner", "stranger"]);
    release[2]!();
    release[3]!();
    expect(await Promise.all(all)).toEqual([true, true, true, true]);
  });

  it("does not keep anyone waiting for long, or hold the wait against them", async () => {
    vi.useFakeTimers();
    const guard = new GuessGuard({ slowMs: 0 });
    const release: (() => void)[] = [];
    const busy = ["a", "b"].map((address) => guard.attempt(address, () => new Promise<boolean>((resolve) => release.push(() => resolve(false)))));
    for (let n = 0; n < 6; n += 1) {
      const refused = expect(guard.attempt("owner", right)).rejects.toMatchObject({ retryAfterSeconds: 1, message: "Too many tries. Wait a moment, then try again." });
      await vi.advanceTimersByTimeAsync(5000);
      await refused;
    }
    for (const go of release) go();
    await Promise.all(busy);
    expect(await guard.attempt("owner", right)).toBe(true);
  });

  it("counts tries sent together", async () => {
    const guard = new GuessGuard({ slowMs: 0 });
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => guard.attempt("a", wrong)));
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(5);
  });

  it("frees its slot when a check fails outright", async () => {
    const guard = new GuessGuard({ slowMs: 0 });
    for (let n = 0; n < 4; n += 1) await expect(guard.attempt(`x${n}`, () => { throw new Error("broken"); })).rejects.toThrow("broken");
    expect(await guard.attempt("y", right)).toBe(true);
  });
});
