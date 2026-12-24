/** Saving how something came out in a dialog, and what the message offers after that. */
import type { UseMutationResult } from "@tanstack/react-query";
import type { MachineView, OpInput, OpOutput, ProjectDetail, Run } from "@benchledger/core/contract";
import type { ApiError } from "../api/client.js";
import { useAct, useOp } from "../api/hooks.js";
import type { Next } from "../kit/toast.js";
import { nextLabel } from "../screens/project/next-step.js";
import { useFlow } from "./index.js";
import { saidAfter } from "./run-words.js";

/** The project it was made for, with its versions. */
export function useProjectOf(run: Run): ProjectDetail | undefined {
  const { data } = useOp("get_project", { project: run.projectId ?? "", include: ["versions", "runs"] }, { enabled: run.projectId !== null });
  return data?.id === run.projectId ? data : undefined;
}

export function useSaveRun(project: ProjectDetail | undefined, machine: MachineView | undefined, onDone: () => void): UseMutationResult<OpOutput<"save_run">, ApiError, OpInput<"save_run">> {
  const flow = useFlow();
  const broken = useBrokenTool(machine);
  return useAct("save_run", {
    said: saidAfter, onDone,
    next: ({ run }, { verdict }) => broken(run) ?? (verdict === "needs_work" && project ? { label: `Start ${nextLabel(project.allVersions)}`, onSelect: () => flow.open("version", { projectId: project.id }) } : null)
  });
}

const HARM = /\b(?:broken?|snapped|chipped)\b/iu;
const TOOL = /\b(bit|tool|cutter|(?:end ?)?mill|drill|nozzle|blade|tip)s?\b/iu;

/** A broken tool is one less in the drawer. The one in the machine is meant, so it can go with one press. */
function useBrokenTool(machine: MachineView | undefined): (run: Run) => Next | null {
  // Filament has a colour. What is left is the bit, and with several of them nobody can tell which one it was.
  const [slot, ...more] = machine?.machine.loaded.filter((one) => one.itemId && !one.color) ?? [];
  const id = more.length === 0 ? slot?.itemId : undefined;
  const { data } = useOp("get_item", { item: id ?? "" }, { enabled: Boolean(id) });
  const take = useAct("save_stock", { said: ({ saved: [item] }) => `${item!.name}: ${item!.quantity} left` });
  return (run) => {
    const tool = id && data?.item.id === id ? data.item : undefined;
    const said = [...run.problems, run.note].find((words) => words && HARM.test(words) && TOOL.test(words));
    if (run.outcome !== "failed" || !said || !tool?.quantity || tool.kind === "material" || run.materials.some((use) => use.itemId === id)) return null;
    // The message that follows says the whole name. Here it would be too long for a phone.
    return { label: `Take the ${TOOL.exec(said)![1]!.toLowerCase()} out of stock`, onSelect: () => take.mutate({ items: [{ item: tool.id, use: 1, unit: tool.unit, reason: `Broke during ${run.title}`, ...(run.projectId ? { project: run.projectId } : {}) }] }) };
  };
}
