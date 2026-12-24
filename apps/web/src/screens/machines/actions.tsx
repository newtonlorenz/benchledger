/** What can be done with a machine, the same in the list and on its own page. */
import { useState } from "react";
import { Archive, Hammer, Pencil, Trash2, TriangleAlert } from "lucide-react";
import type { MachineView } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { useFlow } from "../../flows/index.js";
import { WORK_OF, writeDown } from "../../flows/run-words.js";
import { Button, Menu } from "../../kit/index.js";
import { EditMachine } from "./edit-machine.js";
import { isIdle } from "./state.js";
import { ReportProblem } from "./trouble.js";

export function MachineMenu({ view, onGone, small }: { view: MachineView; onGone?: () => void; small?: boolean }) {
  const [open, setOpen] = useState<"edit" | "problem" | null>(null);
  const flow = useFlow();
  const retire = useAct("save_stock", { said: `${view.item.name} is put away. What it made and its recipes stay.`, ...(onGone ? { onDone: onGone } : {}) });
  const remove = useAct("remove", { said: `${view.item.name} removed`, ...(onGone ? { onDone: onGone } : {}) });
  return (
    <>
      <Menu
        label={`More for ${view.item.name}`} {...(small ? {} : { look: "plain" as const })}
        items={[
          // Otherwise it has a button of its own.
          !isIdle(view) && { label: writeDown(WORK_OF[view.machine.type]), icon: <Hammer />, onSelect: () => flow.open("run", { machineId: view.item.id }) },
          { label: "Edit", icon: <Pencil />, onSelect: () => setOpen("edit") },
          !view.machine.problem && { label: "Something is wrong with it", icon: <TriangleAlert />, onSelect: () => setOpen("problem") },
          // A machine with a history is worth keeping on record, even when it is sold.
          view.runs.length > 0
            ? { label: "I no longer have it", icon: <Archive />, onSelect: () => retire.mutate({ items: [{ item: view.item.id, archived: true }] }) }
            : { label: "Remove", icon: <Trash2 />, danger: true, onSelect: () => remove.mutate({ id: view.item.id }) }
        ]}
      />
      {open === "edit" && <EditMachine view={view} onClose={() => setOpen(null)} />}
      {open === "problem" && <ReportProblem view={view} onClose={() => setOpen(null)} />}
    </>
  );
}

/** The one thing to do with a machine that has nothing to do. */
export function StartOn({ view, main }: { view: MachineView; main?: boolean }) {
  const flow = useFlow();
  return isIdle(view) && <Button {...(main ? { look: "main" as const } : { size: "small" as const })} icon={<Hammer />} onClick={() => flow.open("run", { machineId: view.item.id })}>{writeDown(WORK_OF[view.machine.type])}</Button>;
}
