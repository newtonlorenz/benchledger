/** Reading and changing what is loaded. */
import type { Item, LoadedSlot, MachineView } from "@benchledger/core/contract";
import { useAct, useOp } from "../../api/hooks.js";

/** The stock behind every loaded slot, by code, so a spool can say how much is left. One question holds sixty codes. */
export function useLoadedStock(views: readonly MachineView[]): ReadonlyMap<string, Item> {
  const ids = [...new Set(views.flatMap((view) => view.machine.loaded.flatMap((slot) => slot.itemId ?? [])))].sort().slice(0, 60);
  const { data } = useOp("find_stock", { queries: ids, limit: 1 }, { enabled: ids.length > 0 });
  return new Map((data?.results ?? []).flatMap(({ items }) => items.map((item) => [item.id, item])));
}

export const isEmpty = (slot: LoadedSlot): boolean => !slot.itemId && (slot.label === "" || slot.label === "Empty");
export const EMPTY = { itemId: null, label: "Empty", color: null } as const;
export const slotsInput = (loaded: readonly LoadedSlot[]) => loaded.map(({ slot, itemId, label, color }) => ({ slot, item: itemId, label, color }));

/** Slots are saved together, so a change starts from what is there now, and is refused when someone was quicker. */
export function useSlots(view: MachineView, onDone: () => void): { busy: boolean; save: (loaded: LoadedSlot[]) => void } {
  const save = useAct("save_stock", {
    onDone,
    said: ({ saved }) => {
      const before = new Set(view.machine.loaded.map((slot) => JSON.stringify(slot)));
      const changed = saved[0]!.machine!.loaded.find((slot) => !before.has(JSON.stringify(slot)));
      if (!changed) return `${view.item.name} saved`;
      return isEmpty(changed) ? `${changed.slot} is empty` : `${changed.label} is in ${changed.slot}`;
    }
  });
  return { busy: save.isPending, save: (loaded) => save.mutate({ items: [{ item: view.item.id, ifRev: view.item.rev, machine: { loaded: slotsInput(loaded) } }] }) };
}
