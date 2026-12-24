import { expect, it } from "vitest";
import { minutesOf } from "./time.js";

const run = (values: Partial<Parameters<typeof minutesOf>[0]>) => ({ minutes: null, startedAt: null, endedAt: null, estimateMinutes: null, outcome: "good" as const, ...values });
const from = "2026-05-01T08:00:00.000Z";

it("believes what somebody said, then the clock, then the estimate", () => {
  expect(minutesOf(run({ minutes: 220, startedAt: from, endedAt: "2026-05-01T09:00:00.000Z", estimateMinutes: 90 }))).toBe(220);
  expect(minutesOf(run({ startedAt: from, endedAt: "2026-05-01T09:00:00.000Z", estimateMinutes: 90 }))).toBe(60);
  expect(minutesOf(run({ startedAt: from, estimateMinutes: 90 }))).toBe(90);
  expect(minutesOf(run({}))).toBeNull();
});

it("does not take plain days for clock times", () => {
  expect(minutesOf(run({ startedAt: "2026-05-01", endedAt: "2026-05-02" }))).toBeNull();
  expect(minutesOf(run({ startedAt: "2026-05-01", endedAt: "2026-05-01T20:00:00.000Z", estimateMinutes: 90 }))).toBe(90);
});

it("keeps the estimate when a good print was only written down at the end", () => {
  const late = { startedAt: from, endedAt: "2026-05-01T08:00:20.000Z", estimateMinutes: 90 };
  expect(minutesOf(run(late))).toBe(90);
  expect(minutesOf(run({ ...late, outcome: "failed", endedAt: "2026-05-01T08:05:00.000Z" }))).toBe(5);
});
