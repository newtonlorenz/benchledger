/** Everything a person can settle about a part with one press. One set of these serves the whole list. */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { ItemBrief, Need, OpInput, ProjectDetail } from "@benchledger/core/contract";
import { run } from "../../api/client.js";
import { useAct } from "../../api/hooks.js";
import { say, useToast } from "../../kit/index.js";
import { eachOf, haveEnough, itemFor, lowerFirst, newItem, stillOf } from "./parts-sense.js";

type Line = NonNullable<OpInput<"save_project">["parts"]>[number];
type StockLine = OpInput<"save_stock">["items"][number];

export interface PartHelp {
  /** The line being saved, so only its own buttons wait. */
  busy: string | null;
  /** "I have it": enough goes on record as an estimate. */
  have(need: Need): void;
  count(need: Need, count: number): void;
  /** Uses another stock item for this line. */
  use(need: Need, item: ItemBrief): void;
  answer(need: Need, words: string): void;
  /** The units differ, and somebody said how much one is. */
  each(need: Need, amount: number): void;
  /** "I make it myself", so nobody buys it. Or the other way round. */
  make(need: Need, on: boolean): void;
  /** Takes it out of the version before, for this one. */
  move(need: Need): void;
  hold(needs: readonly Need[], on: boolean): void;
  remove(need: Need): void;
}

/** `onPick` opens the search in stock for a line. */
export function usePartHelp(project: ProjectDetail, onPick: (need: Need) => void): PartHelp {
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  const client = useQueryClient();
  const nameOf = (id: string | undefined): string => project.needs.find((need) => need.id === id)?.name ?? "The part";
  const into = project.currentVersion?.label ?? "this version";
  const stock = useAct("save_stock", { said: ({ saved: [item] }) => `${item!.name}: ${lowerFirst(say.stock(item!))}` });
  const moved = useAct("save_stock", { said: ({ saved: [item] }) => `${item!.name} is moved to ${into}` });
  const plan = useAct("save_project", {
    said: ({ needs }, { parts = [] }) => {
      const [line] = parts;
      const name = parts.length > 1 ? say.plural(parts.length, "part") : nameOf(line?.id);
      if (line?.setAside !== undefined) return line.setAside ? `Reserved for ${project.name}: ${name}` : `${name}: no longer reserved`;
      if (line?.make !== undefined) return line.make ? `${name}: you make it yourself` : `${name}: back on the list to buy`;
      if (line?.quantity !== undefined) return `${name}: ${say.amount(line.quantity, line.unit!)}, ${say.NEED[needs[0]!.state].toLowerCase()}`;
      return line?.item ? `${name}: using ${needs[0]?.item?.name ?? "it"}` : `Decided: ${name}`;
    }
  });
  // It was there under another name, so what was just added goes again.
  const instead = useAct("undo");
  const gone = useAct("remove", { said: ({ summary }) => summary });

  const during = async (id: string, work: () => Promise<unknown>): Promise<void> => {
    setBusy(id);
    // What went wrong has already been said by useAct.
    await work().catch(() => undefined);
    setBusy((now) => (now === id ? null : now));
  };
  const save = (id: string, parts: Line[]): void => void during(id, () => plan.mutateAsync({ project: project.id, parts }));
  // A new item is tied to the line that asked for it, in the same change, so that Undo takes back both.
  const add = async (need: Need, item: StockLine): Promise<void> => {
    try {
      const { result: { saved: [added] }, activity } = await run("save_stock", { items: [{ ...item, need: need.id }] });
      const amount = added!.quantity === null ? "" : `${say.amount(added!.quantity, added!.unit)} `;
      toast.show(`Added to your stock: ${amount}${added!.name}`, activity ? { undo: activity, next: { label: "Pick from stock instead", onSelect: () => instead.mutate({ activity }, { onSuccess: () => onPick(need) }) } } : {});
    } catch (error) {
      toast.show((error as Error).message, { tone: "bad" });
    }
    await client.invalidateQueries();
  };
  const record = (need: Need, item: StockLine): void => void during(need.id, () => (itemFor(need) ? stock.mutateAsync({ items: [item] }) : add(need, item)));

  return {
    busy,
    have: (need) => record(need, haveEnough(need)),
    count: (need, count) => {
      const item = itemFor(need);
      record(need, { ...(item ? { item: item.id } : { ...newItem(need), unit: need.unit }), count });
    },
    use: (need, item) => save(need.id, [{
      id: need.id, item: item.id, alternatives: [need.item, ...need.alternatives].flatMap((other) => (other && other.id !== item.id ? [other.id] : [])),
      // Taking another one is a new decision. Finding the chosen one on the shelf is not.
      ...(need.undecided || (need.decided && item.id !== need.maybe?.id) ? { decided: item.name } : {})
    }]),
    answer: (need, words) => save(need.id, [{ id: need.id, decided: words }]),
    each: (need, amount) => save(need.id, [{ id: need.id, ...eachOf(need, itemFor(need)!).line(amount) }]),
    make: (need, on) => save(need.id, [{ id: need.id, make: on }]),
    move: (need) => void during(need.id, () => moved.mutateAsync({ items: [{ item: itemFor(need)!.id, add: need.short, unit: need.unit, reason: `Taken out of ${need.wentInto}`, project: project.id }] })),
    hold: (needs, on) => save(needs.length === 1 ? needs[0]!.id : "all", needs.map((need) => ({ id: need.id, setAside: on ? stillOf(need) : 0 }))),
    remove: (need) => void during(need.id, () => gone.mutateAsync({ id: need.id }))
  };
}
