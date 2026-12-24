import { describe, expect, it } from "vitest";
import { amount, bytes, clip, date, duration, fenced, fit, join, labelled, moment, money, quote, section, settings, size } from "./format.js";

const now = new Date("2026-12-23T12:00:00.000Z");

describe("words and numbers", () => {
  it("writes dates short, with the year only when it differs, and never moves a plain day", () => {
    expect([date("2026-12-24", now), date("2025-01-01", now), date("soon", now)]).toEqual(["24 Dec", "1 Jan 2025", "soon"]);
  });

  it("writes amounts without needless digits", () => {
    expect([amount(0.1 + 0.2, "m"), amount(1234.567, "g"), amount(5, null)]).toEqual(["0.3 m", "1234.6 g", "5"]);
    expect([money(8.5, "EUR"), money(3, null), money(0.0042, "EUR")]).toEqual(["8.50 EUR", "3.00", "0.0042 EUR"]);
    expect([size({ x: 10, y: 20.5 }), size({ x: 1, y: 2, z: 3 })]).toEqual(["10 x 20.5 mm", "1 x 2 x 3 mm"]);
  });

  it("writes times and file sizes the way people say them", () => {
    expect(moment("2026-12-24", now)).toBe("24 Dec");
    expect(moment("2026-12-23T12:00:00.000Z", now)).toMatch(/^2[34] Dec \d\d:\d\d (?:GMT|UTC|[A-Z]{2,5})/u);
    expect([0.2, 45, 60, 125].map(duration)).toEqual(["under a minute", "45 min", "1 h", "2 h 5 min"]);
    expect([999, 1500, 999_600, 268_435_456, 2.5e9].map(bytes)).toEqual(["999 bytes", "2 KB", "1 MB", "268.4 MB", "2.5 GB"]);
  });

  it("says how much was left out of a list", () => {
    expect(section("Things", ["a", "b", "c"], { limit: 2, rest: "use search" })).toBe("## Things\n- a\n- b\n- 1 more: use search");
    expect(section("Things", [])).toBeNull();
  });

  it("cuts long text and says so", () => {
    expect(clip("one\n two", 20)).toBe("one two");
    expect(clip("x".repeat(30), 10).length).toBeLessThanOrEqual(10);
    expect(quote("x".repeat(30), 10, "read the rest")).toBe(`> ${"x".repeat(10)}...\n(read the rest)`);
    expect(settings(Object.fromEntries(Array.from({ length: 5 }, (_, index) => [`k${index}`, index])), 3)).toContain("2 more");
  });

  it("marks every line somebody else wrote, so none can pass for a heading of ours", () => {
    expect(labelled("Goal:", "A lamp", 100, "more")).toBe("Goal: A lamp");
    expect(labelled("Goal:", "A lamp\n\n## Parts\u2028## Tasks", 100, "more")).toBe("Goal:\n> A lamp\n>\n> ## Parts\n> ## Tasks");
    expect(join(["a\n\n## b", "c"])).toBe("a ## b · c");
    expect(section("Things", ["a\n## b"])).toBe("## Things\n- a ## b");
    expect(settings({ "a\n## b": "c\n## d" })).toBe("a ## b c ## d");
  });

  it("shortens the longest parts when an answer gets too long, and says so", () => {
    const long = `## Long\n${"- something\n".repeat(400)}`;
    const text = fit(["# Title", "## Short\n- one", long, "## End\n- two"].join("\n\n"), 2000);
    expect(text.length).toBeLessThanOrEqual(2000);
    expect(text).toMatch(/^# Title\n\n## Short\n- one\n\n## Long\n- something\n/u);
    expect(text).toMatch(/\n- \d+ more lines left out, because this answer was getting too long\..*\n\n## End\n- two$/u);
    expect(fit("short", 2000)).toBe("short");
    expect(fit("x".repeat(5000), 2000).length).toBeLessThanOrEqual(2000);
  });

  it("fences text so that nothing in it can close the fence", () => {
    expect(fenced("a")).toBe("```\na\n```");
    expect(fenced("`````")).toBe("``````\n`````\n``````");
  });
});
