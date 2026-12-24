/** Everything about one step. */
import { useState } from "react";
import { Trash2 } from "lucide-react";
import type { ProjectDetail, Step } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { Button, Dialog, TextArea, TextField, say } from "../../kit/index.js";
import { readMinutes } from "../../flows/run-words.js";
import { StepPicture } from "./steps-picture.js";
import css from "./steps-edit.module.css";

const MANY = 10;

export function EditStep({ project, step, onClose }: { project: ProjectDetail; step: Step; onClose: () => void }) {
  // What it was when it opened. Only what the person changes is sent.
  const [before] = useState(step);
  const [title, setTitle] = useState(step.title);
  const [body, setBody] = useState(step.body ?? "");
  const [minutes, setMinutes] = useState(step.minutes === null ? "" : String(step.minutes));
  const [fileId, setFileId] = useState(step.fileId);
  const [needIds, setNeedIds] = useState<readonly string[]>(step.needIds);
  const [sending, setSending] = useState(false);
  const save = useAct("save_project", { said: ({ steps }) => `Saved "${steps[0]?.title ?? title}"`, onDone: onClose });
  const remove = useAct("remove", { said: ({ summary }) => summary, onDone: onClose });

  const time = minutes.trim() ? readMinutes(minutes) : null;
  const wrongTime = minutes.trim() !== "" && time === null;
  const submit = (): void => {
    if (!title.trim() || wrongTime || sending) return;
    const changed = {
      ...(title.trim() === before.title ? {} : { title: title.trim() }), ...(body.trim() === (before.body ?? "") ? {} : { body: body.trim() || null }),
      ...(time === before.minutes ? {} : { minutes: time }), ...(fileId === before.fileId ? {} : { file: fileId }), ...(needIds.join() === before.needIds.join() ? {} : { needs: [...needIds] })
    };
    if (Object.keys(changed).length === 0) onClose();
    else save.mutate({ project: project.id, steps: [{ id: step.id, ...changed }] });
  };

  return (
    <Dialog
      open onClose={onClose} keepOpen title={`Step ${project.steps.findIndex((one) => one.id === step.id) + 1}`} onSubmit={submit}
      actions={
        <>
          <Button look="quiet" icon={<Trash2 />} busy={remove.isPending} className={css.remove} onClick={() => remove.mutate({ id: step.id })}>Remove</Button>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="main" busy={save.isPending} disabled={!title.trim() || wrongTime || sending}>Save</Button>
        </>
      }
    >
      <TextField label="What to do" value={title} maxLength={200} problem={title.trim() ? null : "Say in a few words what happens in this step"} onChange={(event) => setTitle(event.target.value)} />
      <TextArea label="How" hint="Temperatures, which way round, what to watch out for. **Bold** and lists with dashes work." value={body} rows={3} onChange={(event) => setBody(event.target.value)} />
      <StepPicture project={project} value={fileId} title={title} onChange={setFileId} onSending={setSending} />
      <TextField label="How long it takes" inputMode="decimal" after="min" className={css.minutes} value={minutes} problem={wrongTime ? "Not a number" : null} onChange={(event) => setMinutes(event.target.value)} />
      {project.needs.length > 0 && <PartsUsed project={project} value={needIds} onChange={setNeedIds} />}
      <p className={css.code}>Code {step.id}, to name it to an assistant</p>
    </Dialog>
  );
}

function PartsUsed({ project, value, onChange }: { project: ProjectDetail; value: readonly string[]; onChange: (ids: string[]) => void }) {
  const [query, setQuery] = useState("");
  // The ones in use stay on top as they were when this opened, so nothing jumps while ticking.
  const [first] = useState(value);
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
  const sorted = [...project.needs].sort((a, b) => Number(first.includes(b.id)) - Number(first.includes(a.id)));
  const shown = sorted.filter((need) => words.every((word) => need.name.toLowerCase().includes(word)));
  return (
    <fieldset className={css.parts}>
      <legend>Parts and tools for this step</legend>
      {project.needs.length > MANY && <TextField label="Find a part" hideLabel placeholder="Find a part" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => event.key === "Enter" && event.preventDefault()} />}
      <ul>
        {shown.map((need) => (
          <li key={need.id}>
            <label>
              <input type="checkbox" checked={value.includes(need.id)} onChange={(event) => onChange(event.target.checked ? [...value, need.id] : value.filter((id) => id !== need.id))} />
              <span>{need.name}</span>
              {!need.reusable && <small>{say.amount(need.quantity, need.unit)}</small>}
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
