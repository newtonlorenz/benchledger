/** Correcting what was written down about a print or job. */
import type { Run } from "@benchledger/core/contract";
import { useAct } from "../api/hooks.js";
import { Button, Dialog } from "../kit/index.js";
import { showUnread, useRunDraft } from "./run-draft.js";
import { RunFields } from "./run-fields.js";
import css from "./run.module.css";

export function EditRun({ run, onClose, onFinish }: { run: Run; onClose: () => void; /** Asks how it came out. */ onFinish: () => void }) {
  const draft = useRunDraft({ run });
  const save = useAct("save_run", { said: (output) => `${output.run.title} saved`, onDone: onClose });
  return (
    <Dialog
      open keepOpen={draft.touched} onClose={onClose} title={`Edit ${run.title}`}
      onSubmit={() => (draft.unread ? showUnread() : !save.isPending && save.mutate(draft.toSave()))}
      actions={<><Button onClick={onClose}>Cancel</Button><Button type="submit" look="main" busy={save.isPending}>Save</Button></>}
    >
      <RunFields draft={draft} run={run} over={run.status === "done"} />
      {/* The other form would open without what was changed in this one. */}
      {run.status === "done" && !draft.touched && <Button className={css.add} onClick={onFinish}>Change how it came out, photos or notes</Button>}
    </Dialog>
  );
}
