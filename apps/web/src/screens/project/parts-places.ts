/** Parts by where they are kept, and which of them have been picked up. */
import { useState } from "react";
import type { Need, ProjectDetail } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { isSetAside, itemFor, stillOf } from "./parts-sense.js";

export interface Place {
  key: string;
  /** Null when nobody wrote down where these are. */
  name: string | null;
  /** False for what is not in the workshop yet. */
  here: boolean;
  needs: Need[];
}

const order = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Drawer 2 comes before Drawer 10. What has no place, and what is still missing, come last. */
export function byPlace(needs: readonly Need[]): Place[] {
  const places = new Map<string, Place>();
  for (const need of needs) {
    const here = need.state === "have" || need.state === "check";
    const name = here ? (itemFor(need)?.location ?? null) : null;
    const key = here ? `at ${name ?? ""}` : "missing";
    if (!places.has(key)) places.set(key, { key, name, here, needs: [] });
    places.get(key)!.needs.push(need);
  }
  const rank = (place: Place): number => (place.here ? (place.name === null ? 1 : 0) : 2);
  return [...places.values()].sort((a, b) => rank(a) - rank(b) || order.compare(a.name ?? "", b.name ?? ""));
}

/**
 * Picking a part up sets it aside for the project. So the tick shows on every
 * device, and no other project is promised what is already on this bench.
 */
export function usePicking(project: ProjectDetail): { picked: (need: Need) => boolean; pick: (need: Need, on: boolean) => void } {
  const save = useAct("save_project");
  // What was just pressed, until the workshop agrees.
  const [pressed, setPressed] = useState<ReadonlyMap<string, boolean>>(new Map());
  const change = (id: string, on: boolean | null): void =>
    setPressed((now) => {
      const next = new Map(now);
      if (on === null) next.delete(id);
      else next.set(id, on);
      return next;
    });
  return {
    picked: (need) => pressed.get(need.id) ?? isSetAside(need),
    pick: (need, on) => {
      change(need.id, on);
      void save.mutateAsync({ project: project.id, parts: [{ id: need.id, setAside: on ? stillOf(need) || 1 : 0 }] }).catch(() => undefined).then(() => change(need.id, null));
    }
  };
}
