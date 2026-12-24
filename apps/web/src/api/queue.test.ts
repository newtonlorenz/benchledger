import { expect, it } from "vitest";
import type { Run } from "@benchledger/core/contract";
import { endOf, waitingFor } from "./queue.js";

it("does not make up an end for a job when only the day it began is known", () => {
  const run = { id: "R-1", status: "running", startedAt: "2026-12-23", estimateMinutes: 60, outcome: null } as Run;
  expect(endOf(run)).toBeNull();
  expect(endOf({ ...run, startedAt: "2026-12-23T10:00:00.000Z" })).toBe(Date.parse("2026-12-23T11:00:00.000Z"));
  expect(waitingFor({ forYou: [], arriving: [], runs: [run] }, Date.parse("2026-12-23T22:00:00.000Z"))).toEqual([]);
});
