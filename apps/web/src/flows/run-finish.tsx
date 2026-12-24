/** It is done. Everything about the result is asked in one place, and one Save keeps it. */
import { useState } from "react";
import type { Outcome, Run } from "@benchledger/core/contract";
import { useOp } from "../api/hooks.js";
import { Button, Dialog } from "../kit/index.js";
import { showUnread } from "./run-draft.js";
import { isUnread, linesOf, toMaterials } from "./run-file.js";
import type { MaterialLine } from "./run-file.js";
import { EMPTY_LINE, MaterialLines, useMaterials } from "./run-materials.js";
import { AskResult, answerOf, askHow, saysMore, toldOf, untried } from "./run-outcome.js";
import type { Told } from "./run-outcome.js";
import { RunPhotos } from "./run-photos.js";
import { useProjectOf, useSaveRun } from "./run-said.js";
import css from "./run.module.css";

export function FinishRun({ run, outcome = run.outcome, onClose }: { run: Run; /** Pressed already, before the dialog opened. */ outcome?: Outcome | null; onClose: () => void }) {
  const [before] = useState(() => toldOf(run, outcome));
  const [told, setTold] = useState<Told>(before);
  const [typed, setLines] = useState<MaterialLine[]>();
  const items = useMaterials();
  const machine = useOp("list_machines", {}).data?.machines.find((row) => row.item.id === run.machineId);
  const project = useProjectOf(run);
  const version = untried(project, run.versionId);
  const save = useSaveRun(project, machine, onClose);
  const lines = typed ?? (run.materials.length ? linesOf(run.materials) : run.process === "print" ? [EMPTY_LINE] : []);

  const finish = (): void => {
    if (save.isPending) return;
    if (lines.some(isUnread)) return showUnread();
    save.mutate({ run: run.id, ...(told.outcome ? {} : { status: "done" as const }), ...answerOf(told, version), ...(typed ? { materials: toMaterials(typed) } : {}) });
  };
  return (
    <Dialog
      open keepOpen={saysMore(told, before) || typed !== undefined} onClose={onClose} title={askHow(run.process)} intro={[run.title, run.machineName].filter(Boolean).join(", on ")} onSubmit={() => told.outcome && finish()}
      actions={(
        <>
          {run.status === "running" && !told.outcome ? <Button busy={save.isPending} onClick={finish}>Not sure yet, ask me later</Button> : <Button onClick={onClose}>Cancel</Button>}
          <Button type="submit" look="main" busy={save.isPending} disabled={!told.outcome}>Save</Button>
        </>
      )}
    >
      <AskResult process={run.process} version={version} told={told} onTell={setTold} />
      {lines.length > 0 && (
        <fieldset className={css.used}>
          <legend>What did it use?</legend>
          {told.outcome === "failed" && run.outcome === null && !typed && run.materials.length > 0 && <p>This is what all of it takes. Change it if this one stopped early.</p>}
          <MaterialLines lines={lines} onChange={setLines} items={items} machine={machine} used />
        </fieldset>
      )}
      <RunPhotos run={run} />
    </Dialog>
  );
}
