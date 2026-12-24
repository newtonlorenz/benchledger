/** Where somebody stopped building, kept on this device: the phone at the bench is the one they come back to. */
import type { ProjectDetail } from "@benchledger/core/contract";
import type { Kept } from "./build-plan.js";

const keyOf = (project: ProjectDetail): string => `benchledger-build ${project.id}`;

const versionOf = (project: ProjectDetail): string | null => project.currentVersion?.id ?? null;

/** Nothing, when it was about another version. */
export function readKept(project: ProjectDetail): Kept {
  try {
    const kept = JSON.parse(localStorage.getItem(keyOf(project)) ?? "null") as (Kept & { version: string | null }) | null;
    if (kept && kept.version === versionOf(project)) return { stage: kept.stage, since: kept.since };
  } catch {
    // Private windows may refuse. The first open step is a good guess.
  }
  return { stage: null, since: "" };
}

/** Null once the build is written down. */
export function keep(project: ProjectDetail, kept: Kept | null): void {
  try {
    if (kept) localStorage.setItem(keyOf(project), JSON.stringify({ ...kept, version: versionOf(project) }));
    else localStorage.removeItem(keyOf(project));
  } catch {
    /* Same as above. */
  }
}
