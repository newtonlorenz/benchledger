/** Something is wrong with a machine: say it, see it, clear it. */
import { useState } from "react";
import { Check, TriangleAlert } from "lucide-react";
import type { MachineView } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { Button, Dialog, TextArea } from "../../kit/index.js";
import css from "./trouble.module.css";

export function ReportProblem({ view, onClose }: { view: MachineView; onClose: () => void }) {
  const [problem, setProblem] = useState(view.machine.problem ?? "");
  const save = useAct("save_stock", { said: `Noted. ${view.item.name} now shows as needing repair.`, onDone: onClose });
  return (
    <Dialog
      open onClose={onClose} title={`What is wrong with ${view.item.name}?`} keepOpen={problem !== (view.machine.problem ?? "")}
      onSubmit={() => problem.trim() && !save.isPending && save.mutate({ items: [{ item: view.item.id, machine: { problem } }] })}
      actions={<><Button onClick={onClose}>Cancel</Button><Button type="submit" look="main" busy={save.isPending} disabled={!problem.trim()}>Save</Button></>}
    >
      <TextArea label="In a sentence" placeholder="Nozzle is clogged, a new one is ordered" value={problem} onChange={(event) => setProblem(event.target.value)} autoFocus rows={2} />
    </Dialog>
  );
}

export function Trouble({ view }: { view: MachineView }) {
  const [editing, setEditing] = useState(false);
  const save = useAct("save_stock", { said: `${view.item.name} is fixed` });
  if (!view.machine.problem) return null;
  return (
    <div className={css.trouble}>
      <TriangleAlert aria-hidden />
      <p>{view.machine.problem}</p>
      <div>
        <Button size="small" icon={<Check />} busy={save.isPending} onClick={() => save.mutate({ items: [{ item: view.item.id, machine: { problem: null } }] })}>It is fixed</Button>
        <Button size="small" look="quiet" onClick={() => setEditing(true)}>Edit</Button>
      </div>
      {editing && <ReportProblem view={view} onClose={() => setEditing(false)} />}
    </div>
  );
}
