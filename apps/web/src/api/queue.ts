/** Everything that is waiting for the person, whatever kind of thing it is. */
import { useEffect, useState } from "react";
import type { Order, Run, Task, WorkshopOverview } from "@benchledger/core/contract";
import { daysAway } from "../kit/words.js";

export type Decision = WorkshopOverview["toDecide"][number];
export type Waiting =
  | { kind: "question"; id: string; task: Task }
  | { kind: "decision"; id: string; part: Decision }
  | { kind: "outcome"; id: string; run: Run }
  | { kind: "delivery"; id: string; order: Order };

/** When a running job should be finished, or null when nobody said. A day without a time is no start to count from. */
export function endOf(run: Pick<Run, "startedAt" | "estimateMinutes">): number | null {
  return run.startedAt?.includes("T") && run.estimateMinutes ? Date.parse(run.startedAt) + run.estimateMinutes * 60_000 : null;
}

const FORTNIGHT = 14 * 86_400_000;

export function waitingFor(overview: Pick<WorkshopOverview, "forYou" | "runs" | "arriving"> & Partial<Pick<WorkshopOverview, "toDecide">>, now: number): Waiting[] {
  const finished = overview.runs.filter((run) => {
    if (run.outcome) return false;
    if (run.status === "running") return (endOf(run) ?? Infinity) <= now;
    return run.status === "done" && run.endedAt !== null && now - Date.parse(run.endedAt) < FORTNIGHT;
  });
  const due = overview.arriving.filter((order) => order.expectedAt !== null && daysAway(order.expectedAt, new Date(now)) <= 0);
  return [
    ...finished.map((run): Waiting => ({ kind: "outcome", id: run.id, run })),
    ...overview.forYou.map((task): Waiting => ({ kind: "question", id: task.id, task })),
    ...due.map((order): Waiting => ({ kind: "delivery", id: order.id, order })),
    ...(overview.toDecide ?? []).map((part): Waiting => ({ kind: "decision", id: part.needId, part }))
  ];
}

/** The time, refreshed often enough for "about 12 min left" to stay true. */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(timer);
  }, [everyMs]);
  return now;
}
