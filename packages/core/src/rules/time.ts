/** How long work took. */
import type { Run } from "../contract/entities.js";

/**
 * What somebody said comes first, then the clock, then the estimate. A plain day is no clock time.
 * A print that came out well cannot have taken a fraction of its estimate: it was written down late.
 */
export function minutesOf(run: Pick<Run, "minutes" | "startedAt" | "endedAt" | "estimateMinutes" | "outcome">): number | null {
  if (run.minutes !== null) return run.minutes;
  const { estimateMinutes } = run;
  const clock = isMoment(run.startedAt) && isMoment(run.endedAt) ? (Date.parse(run.endedAt) - Date.parse(run.startedAt)) / 60_000 : 0;
  const believable = clock > 0 && (run.outcome === "failed" || estimateMinutes === null || clock > estimateMinutes / 10);
  return believable ? clock : estimateMinutes;
}

const isMoment = (at: string | null): at is string => at !== null && at.includes("T");
