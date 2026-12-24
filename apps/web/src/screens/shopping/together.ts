/** What is one thing to a person and several changes to the workshop: one message, and one Undo for all of it. */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { OpInput, OpName, OpOutput } from "@benchledger/core/contract";
import { run, surely } from "../../api/client.js";
import { useToast } from "../../kit/index.js";

type Change = <N extends OpName>(op: N, input: OpInput<N>) => Promise<OpOutput<N>>;
export interface Together {
  busy: boolean;
  /** Makes the changes one after the other. What `work` gives back is said when all of them are made. True when they are. */
  together: (work: (change: Change) => Promise<string | null>) => Promise<boolean>;
}

/** Newest first, because each change stands on the ones before it. Gives back what undoes the undoing. */
async function undoAll(changes: readonly string[]): Promise<string[]> {
  const undone: string[] = [];
  for (const id of changes.toReversed()) undone.push((await run("undo", { activity: id })).activity ?? "");
  return undone.filter(Boolean);
}

export function useTogether(): Together {
  const client = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [save] = useState(surely);

  const takeBack = async (changes: readonly string[], said: string, undone: boolean): Promise<void> => {
    try {
      const back = await undoAll(changes);
      toast.show(`${undone ? "Undone" : "Done again"}: ${said}`, { undone, undo: () => void takeBack(back, said, !undone) });
    } catch (error) {
      toast.show((error as Error).message, { tone: "bad" });
    }
    void client.invalidateQueries();
  };

  const together: Together["together"] = async (work) => {
    const made: string[] = [];
    setBusy(true);
    let fine = true;
    try {
      const said = await work(async (op, input) => {
        const { result, activity } = await save.run(op, input);
        if (activity) made.push(activity);
        return result;
      });
      save.settled();
      if (said) toast.show(said, made.length ? { undo: () => void takeBack(made, said, true) } : {});
    } catch (error) {
      fine = false;
      // Half of it would be hard to make sense of.
      await undoAll(made).catch(() => undefined);
      toast.show((error as Error).message, { tone: "bad" });
    }
    setBusy(false);
    void client.invalidateQueries();
    return fine;
  };
  return { busy, together };
}
