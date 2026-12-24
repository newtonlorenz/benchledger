import { afterEach, describe, expect, it, vi } from "vitest";
import * as say from "./words.js";

/** A no-break space, which keeps a number and its unit on one line. */
const spaced = (text: string): string => text.replace(/(\d) /gu, "$1\u00a0");

describe("amounts", () => {
  it("counts things the way a maker says them", () => {
    const said = ([[1, "pcs"], [3, "pcs"], [1, "roll"], [2, "roll"], [89, "sheet"], [0, "sheet"], [1.5, "bottle"], [2, "ampoule"]] as const).map(([value, unit]) => say.amount(value, unit));
    expect(said).toEqual(["1 pc", "3 pcs", "1 roll", "2 rolls", "89 sheets", "0 sheets", "1.5 bottles", "2 ampoule"].map(spaced));
  });

  it("uses the bigger unit from a thousand on", () => {
    expect([[999, "g"], [1200, "g"], [2500, "mm"], [1000, "ml"], [1500, "pcs"]].map(([value, unit]) => say.amount(value as number, unit as string))).toEqual(["999 g", "1.2 kg", "2.5 m", "1 l", "1,500 pcs"].map(spaced));
  });

  it("says less than a kilogram or a litre in the small unit, and never calls a little nothing", () => {
    expect([[0.03, "kg"], [0.97, "kg"], [0.002, "kg"], [0.5, "l"], [1.25, "kg"], [0.002, "m"], [0, "kg"]].map(([value, unit]) => say.amount(value as number, unit as string))).toEqual(["30 g", "970 g", "2 g", "500 ml", "1.25 kg", "0.002 m", "0 kg"].map(spaced));
    expect(say.stock({ quantity: 0.97, unit: "kg", level: null, confidence: "estimated" })).toBe(spaced("About 970 g"));
  });

  it("says how sure we are", () => {
    const roll = { quantity: 2, unit: "roll", level: null };
    expect(say.stock({ ...roll, confidence: "counted" })).toBe(spaced("2 rolls"));
    expect(say.stock({ ...roll, confidence: "estimated" })).toBe(spaced("About 2 rolls"));
    expect(say.stock({ ...roll, confidence: "unverified" })).toBe(spaced("2 rolls, not counted"));
    expect(say.stock({ ...roll, quantity: null, confidence: "unverified" })).toBe("Not counted");
    expect(say.stock({ ...roll, quantity: null, level: "low", confidence: "estimated" })).toBe("Running low");
    expect(say.stock({ ...roll, quantity: null, confidence: "unverified", kind: "tool" })).toBe("Have it");
    expect(say.stock({ ...roll, quantity: null, confidence: "unverified", kind: "tool", status: "wanted" })).toBe("To buy");
  });

  it("gives files a size to compare with", () => {
    expect([say.fileSize(12), say.fileSize(14_600), say.fileSize(2_340_000)]).toEqual(["12 B", "15 kB", "2.3 MB"].map(spaced));
  });

  it("shows money in its own currency, and copes with one nobody knows", () => {
    expect([say.money(4.5, "EUR"), say.money(120, "GBP"), say.money(3, "??")]).toEqual(["€4.50", "£120", "3 ??"]);
  });
});

describe("settings", () => {
  it("turns names and numbers into what a person would say", () => {
    expect(say.setting("nozzle", 0.4)).toEqual(["Nozzle size", "0.4 mm"]);
    expect(say.setting("nozzle_c", 215)).toEqual(["Nozzle", "215 °C"]);
    expect(say.setting("max_flow_mm3_s", 12)).toEqual(["Max flow", "12 mm³/s"]);
    expect(say.setting("feed_in_min", 30)).toEqual(["Feed", "30 in/min"]);
    expect(say.setting("outer_wall_mm_s", 90)).toEqual(["Outer wall", "90 mm/s"]);
    expect(say.setting("wall_loops", 3)).toEqual(["Wall loops", "3"]);
  });

  it("adds a unit only where one is missing, and rounds nothing away", () => {
    expect(say.setting("nozzle_c", "215-220")[1]).toBe("215-220 °C");
    expect(say.setting("nozzle", "0.4 mm hardened")[1]).toBe("0.4 mm hardened");
    expect(say.setting("fan_percent", "40 %")[1]).toBe("40 %");
    expect(say.setting("bed_c", "off")[1]).toBe("off");
    expect(say.setting("layer_height_mm", 0.125)[1]).toBe("0.125 mm");
  });
});

describe("times", () => {
  afterEach(() => void vi.unstubAllEnvs());
  const now = new Date(2026, 11, 23, 15, 0);
  const before = (minutes: number): string => new Date(now.getTime() - minutes * 60_000).toISOString();

  it("says how long ago something was", () => {
    expect([1, 12, 200, 24 * 60, 3 * 24 * 60, 20 * 24 * 60, 400 * 24 * 60].map((minutes) => say.ago(before(minutes), now))).toEqual(["just now", "12 min ago", "today 11:40", "yesterday", "Sunday", "3 Dec", "18 Nov 2025"]);
  });

  it("says when something is due", () => {
    expect(["2026-12-23", "2026-12-24", "2026-12-27", "2027-01-03", "2026-12-22", "2026-12-20"].map((day) => say.due(day, now))).toEqual(["today", "tomorrow", "Sunday", "3 Jan", "1 day late", "3 days late"]);
    expect([say.dueWords("2026-12-24", now), say.dueWords("2026-12-20", now, "expected")]).toEqual(["due tomorrow", "3 days late"]);
    expect(say.ago(before(-24 * 60), now)).toBe("tomorrow");
  });

  it.each(["America/Los_Angeles", "Pacific/Auckland"])("reads a bare date as that day in %s", async (zone) => {
    vi.stubEnv("TZ", zone);
    vi.resetModules();
    const there = await import("./words.js");
    const evening = new Date(2026, 11, 23, 21, 0);
    expect(there.day("2026-12-24")).toBe("24 Dec 2026");
    expect(there.fullDate("2026-12-24")).toBe("24 Dec 2026");
    expect(there.daysAway("2026-12-24", evening)).toBe(1);
    expect(there.due("2026-12-24", evening)).toBe("tomorrow");
    expect([there.ago("2026-12-23", evening), there.ago("2026-12-22", evening)]).toEqual(["today", "yesterday"]);
  });

  it("says how long something takes", () => {
    expect([0, 84, 120, 1500].map(say.duration)).toEqual(["1 min", "1 h 24 min", "2 h", "1 d 1 h"]);
    expect([3, 62, 480, 4000].map(say.roughly)).toEqual(["about 5 min", "about 60 min", "about 8 hours", "about 3 days"]);
  });
});
