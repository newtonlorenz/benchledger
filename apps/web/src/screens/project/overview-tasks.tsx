/** What is left to do here, and by whom. Yours first, answered in place, then what waits for an assistant. */
import { useRef, useState } from "react";
import { Hand, Pencil, RotateCcw, Trash2, X } from "lucide-react";
import type { ProjectDetail, Task, TaskWho } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import type { Waiting } from "../../api/queue.js";
import { useFlow } from "../../flows/index.js";
import { Button, Choice, Cover, Mat, Menu, Panel, TextField, When, cx } from "../../kit/index.js";
import marks from "../bench/marked.module.css";
import { WaitingRow } from "../bench/waiting.js";
import { Fold } from "./fold.js";
import { useShown } from "./notes-menu.js";
import css from "./overview-tasks.module.css";

export function ToDo({ project, waiting, now, named, className }: { project: ProjectDetail; waiting: readonly Waiting[]; now: number; /** The one the address points at. */ named: string | null; className?: string | undefined }) {
  const theirs = project.tasks.filter((task) => task.status === "open" && task.who === "agent");
  const finished = project.tasks.filter((task) => task.status === "done").sort((a, b) => (b.answeredAt ?? b.updatedAt).localeCompare(a.answeredAt ?? a.updatedAt));
  const answers = finished.filter((task) => task.answer || task.answerFileId).length;
  const [all, setAll] = useState(() => waiting.slice(4).some((entry) => entry.id === named));
  // Only on arrival. A task that is answered here moves down without taking the page along.
  const [reopened] = useState(() => (finished.some((task) => task.id === named) ? named : null));
  const mine = all ? waiting : waiting.slice(0, 4);
  return (
    <Panel title="To do" count={waiting.length || undefined} {...(waiting.length ? { tone: "you" } : {})} flush className={className}>
      {mine.length > 0 && <ul>{mine.map((entry) => <WaitingRow key={`${entry.kind}-${entry.id}`} entry={entry} now={now} marked={entry.id === named} />)}</ul>}
      {waiting.length > mine.length && <div className={css.more}><Button look="quiet" onClick={() => setAll(true)}>Show {waiting.length - mine.length} more</Button></div>}
      <AddTask projectId={project.id} />
      {theirs.length > 0 && (
        <Fold title={`${theirs.length} for an assistant`} open={theirs.some((task) => task.id === named)}>
          <ul>{theirs.map((task) => <TheirTask key={task.id} task={task} marked={task.id === named} />)}</ul>
        </Fold>
      )}
      {finished.length > 0 && (
        <Fold title={[answers && `${answers} answered`, finished.length - answers && `${finished.length - answers} finished`].filter(Boolean).join(", ")} open={reopened !== null}>
          <Finished tasks={finished} named={reopened} />
        </Fold>
      )}
    </Panel>
  );
}

function TheirTask({ task, marked }: { task: Task; marked: boolean }) {
  const row = useShown<HTMLLIElement>(marked);
  const flow = useFlow();
  const save = useAct("save_task", { said: (output, input) => `"${output.task.title}" ${input.who ? "is yours now" : input.status === "dropped" ? "is not needed" : "is done"}` });
  return (
    <li ref={row} className={cx(css.task, marked && marks.marked)} aria-current={marked || undefined}>
      <p><b>{task.title}</b>{task.detail && <span>{task.detail}</span>}</p>
      <Button size="small" busy={save.isPending} aria-label={`Mark done: ${task.title}`} onClick={() => save.mutate({ task: task.id, status: "done" })}>Mark done</Button>
      <Menu
        label={`More for ${task.title}`}
        items={[
          { label: "I will do it", icon: <Hand />, onSelect: () => save.mutate({ task: task.id, who: "you" }) },
          { label: "Edit", icon: <Pencil />, onSelect: () => flow.open("task", { task }) },
          { label: "Not needed", icon: <X />, onSelect: () => save.mutate({ task: task.id, status: "dropped" }) }
        ]}
      />
    </li>
  );
}

/** One line, Enter, next. Who does it is asked only once there is something to do. */
function AddTask({ projectId }: { projectId: string }) {
  const [title, setTitle] = useState("");
  const [who, setWho] = useState<TaskWho>("you");
  const field = useRef<HTMLInputElement>(null);
  const save = useAct("save_task", {
    said: ({ task }) => `"${task.title}" is on ${task.who === "you" ? "your list" : "the list for an assistant"}`,
    onDone: () => {
      setTitle("");
      field.current?.focus();
    }
  });
  const typed = title.trim();
  return (
    <form
      className={css.add}
      onSubmit={(event) => {
        event.preventDefault();
        if (typed && !save.isPending) save.mutate({ project: projectId, title: typed, who });
      }}
    >
      <TextField ref={field} label="Add something to do" hideLabel placeholder="Add something to do" value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} className={css.title} />
      {typed && (
        <>
          <Choice label="Who does it?" hideLabel value={who} onChange={setWho} options={[{ value: "you", label: "Me" }, { value: "agent", label: "An assistant" }]} />
          <Button type="submit" busy={save.isPending}>Add</Button>
        </>
      )}
    </form>
  );
}

/** What was asked and answered. */
function Finished({ tasks, named }: { tasks: readonly Task[]; named: string | null }) {
  const row = useShown<HTMLLIElement>(named !== null);
  const save = useAct("save_task", { said: ({ task }) => `"${task.title}" is open again` });
  const remove = useAct("remove", { said: (output) => output.summary });
  return (
    <ul className={css.finished}>
      {tasks.map((task) => (
        <li key={task.id} {...(task.id === named ? { ref: row, className: cx(css.task, marks.marked), "aria-current": true } : { className: css.task })}>
          {task.answerFileId && <Mat scale={9} className={css.photo}><Cover id={task.answerFileId} name={task.title} /></Mat>}
          <p><span>{task.title}</span>{task.answer && <b>{task.answer}{task.unit && !task.answer.endsWith(task.unit) ? ` ${task.unit}` : ""}</b>}</p>
          <small>{task.answer && task.answeredBy?.kind === "agent" && `Passed on by ${task.answeredBy.name}, `}<When at={task.answeredAt ?? task.updatedAt} /></small>
          <Menu
            label={`More for ${task.title}`}
            items={[
              { label: "Open it again", icon: <RotateCcw />, onSelect: () => save.mutate({ task: task.id, status: "open" }) },
              { label: "Remove", icon: <Trash2 />, danger: true, onSelect: () => remove.mutate({ id: task.id }) }
            ]}
          />
        </li>
      ))}
    </ul>
  );
}
