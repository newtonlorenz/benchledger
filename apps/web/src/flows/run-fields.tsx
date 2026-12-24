/** Every field of a print or job, in the order they matter: the file, the machine, the material, the time. */
import type { Run, RunProcess } from "@benchledger/core/contract";
import { Select, TextField, say } from "../kit/index.js";
import { sayKnobs } from "./run-draft.js";
import type { RunDraft } from "./run-draft.js";
import { FilePick } from "./run-file-pick.js";
import { Fold } from "./run-fold.js";
import { Knobs } from "./run-knobs.js";
import { MaterialLines } from "./run-materials.js";
import { SameAs } from "./run-remembered.js";
import { WORK_OF } from "./run-words.js";
import css from "./run.module.css";

export function RunFields({ draft, run, over }: { draft: RunDraft; run?: Run; over: boolean }) {
  const { project, machine, process } = draft;
  // A printer prints. Only work by hand, or something unusual, has to say what it is.
  const askWork = !machine || process !== WORK_OF[machine.machine.type];
  return (
    <>
      <FilePick process={process} files={project?.files ?? []} versions={project?.allVersions ?? []} file={draft.file} fileId={draft.fileId} projectId={draft.projectId} onPick={(fileId) => draft.pick({ fileId })} />
      <div className={css.pair}>
        <Select label="Machine" value={draft.machineId} onChange={(event) => draft.setMachine(event.target.value)}>
          <option value="">None, by hand</option>
          {draft.machineId && !machine && <option value={draft.machineId}>{run?.machineName ?? "This machine"}</option>}
          {draft.machines.map(({ item, current }) => <option key={item.id} value={item.id}>{item.name}{!over && current && current.id !== run?.id ? " (busy)" : ""}</option>)}
        </Select>
        {askWork && (
          <Select label="Kind of work" value={process} onChange={(event) => draft.pick({ process: event.target.value as RunProcess })}>
            {(Object.keys(say.PROCESS) as RunProcess[]).map((key) => <option key={key} value={key}>{say.PROCESS[key]}</option>)}
          </Select>
        )}
      </div>
      <MaterialLines lines={draft.lines} onChange={(lines) => draft.pick({ lines })} items={draft.items} machine={machine} used={over} />
      <TimeField draft={draft} over={over} />
      <div>
        <Fold title="Name and project" said={[draft.title || draft.suggested, project?.name].filter(Boolean).join(", ")}>
          <TextField label="What is it called?" value={draft.title} placeholder={draft.suggested} onChange={(event) => draft.pick({ title: event.target.value })} maxLength={200} />
          <div className={css.pair}>
            <Select label="Project" value={draft.projectId} onChange={(event) => draft.setProject(event.target.value)}>
              <option value="">None</option>
              {draft.projectId && !draft.projects.some((row) => row.id === draft.projectId) && <option value={draft.projectId}>{project?.name ?? run?.projectName ?? "This project"}</option>}
              {draft.projects.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </Select>
            {project && project.allVersions.length > 1 && (
              <Select label="Version" value={draft.versionId} onChange={(event) => draft.pick({ versionId: event.target.value })}>
                {[...project.allVersions].reverse().map((version) => <option key={version.id} value={version.id}>{version.label}{version.isCurrent ? " (current)" : ""}</option>)}
              </Select>
            )}
            <TextField label="How many copies?" inputMode="numeric" value={draft.copies} problem={draft.badCopies ? "Use a whole number" : null} onChange={(event) => draft.pick({ copies: event.target.value })} />
          </div>
        </Fold>
        <Fold title="Settings" said={sayKnobs(draft.settings, draft.typedKnobs)}>
          <SameAs machineId={draft.machineId} process={process} run={run} onPick={draft.startFrom} />
          <Knobs process={process} given={draft.settings} typed={draft.typedKnobs} onChange={draft.setKnobs} />
        </Fold>
      </div>
    </>
  );
}

export function TimeField({ draft, over }: { draft: RunDraft; over: boolean }) {
  return <TextField label={over ? "How long did it take?" : "How long will it take?"} placeholder="1 h 30 min" value={draft.time} onChange={(event) => draft.pick({ time: event.target.value })} problem={draft.badTime ? "Write it like 1 h 30 or 45 min" : null} />;
}
