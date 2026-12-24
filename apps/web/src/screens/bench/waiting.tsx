/** One row of the queue. Nearly everything can be answered in place, with one hand, without opening anything. */
import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Camera, Check, MessageSquareText, Pencil, X } from "lucide-react";
import type { Order, Run, Task } from "@benchledger/core/contract";
import { readAmount } from "@benchledger/core/units";
import { choicesIn } from "@benchledger/core/words";
import { useAct } from "../../api/hooks.js";
import { endOf } from "../../api/queue.js";
import type { Decision, Waiting } from "../../api/queue.js";
import { upload } from "../../api/upload.js";
import { useFlow } from "../../flows/index.js";
import { Button, Cover, Mat, Menu, TextField, Who, cx, say, useToast } from "../../kit/index.js";
import { keepEnding, shownIn } from "../../viewer/names.js";
import { Decide } from "../project/decide.js";
import { useShown } from "../project/notes-menu.js";
import { VerdictButtons } from "../project/runs-verdict.js";
import { outstanding, stillToCome } from "../shopping/order-state.js";
import { Answers, orderMenu, useOrderAct } from "../shopping/orders.js";
import marks from "./marked.module.css";
import css from "./waiting.module.css";

/** `marked` is the one row the address names, for somebody who came from a link or a code. */
export function WaitingRow({ entry, now, marked = false }: { entry: Waiting; now: number; marked?: boolean }) {
  if (entry.kind === "question") return <Question task={entry.task} marked={marked} />;
  if (entry.kind === "decision") return <Undecided part={entry.part} />;
  if (entry.kind === "outcome") return <HowDidItGo run={entry.run} now={now} />;
  return <Delivery order={entry.order} />;
}

function Question({ task, marked }: { task: Task; marked: boolean }) {
  const row = useShown<HTMLLIElement>(marked);
  const [writing, setWriting] = useState(task.answerKind === "text");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const flow = useFlow();
  const [unclear, setUnclear] = useState(false);
  const number = task.answerKind === "number";
  const save = useAct("save_task", {
    said: ({ notes }, input) => {
      if (input.answerFile) return `Photo added to ${task.projectName ?? "your files"}`;
      if (!input.answer) return `${input.status === "dropped" ? "Not needed" : "Done"}: ${task.title}`;
      return [`Your answer is saved: ${number && task.unit ? say.amount(Number(input.answer), task.unit) : input.answer}.`, say.forPeople(notes)].join(" ").trim();
    },
    next: ({ check }, input) => {
      if (input.answerFile) return { label: "Show", href: `/go/${input.answerFile}` };
      return check?.result === "fail" ? { label: "Start next version", onSelect: () => flow.open("version", { projectId: check.projectId }) } : null;
    }
  });
  const answer = (value: string): void => save.mutate({ task: task.id, answer: value });
  const send = (): void => {
    const typed = text.trim();
    if (!typed || busy) return;
    if (!number || !task.unit) return answer(typed);
    // "12 mm", "12" and "1.2 cm" are the same answer to how many mm. Some units, such as °C, are only known by how they end.
    const amount = readAmount(typed, task.unit) ?? (typed.endsWith(task.unit) ? readAmount(typed.slice(0, -task.unit.length), task.unit) : null);
    if (amount === null) setUnclear(true);
    else answer(String(amount));
  };
  const busy = save.isPending || sending;

  const sendPhoto = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    setSending(true);
    try {
      // The request says what the photo shows. IMG_4022 does not.
      const saved = await upload(new File([file], keepEnding(shownIn(task.title).slice(0, 80), file.name) || file.name, { type: file.type }), { another: true, ...(task.projectId ? { project: task.projectId } : {}), ...(task.itemId ? { item: task.itemId } : {}), ...(task.runId ? { run: task.runId } : {}) });
      save.mutate({ task: task.id, answerFile: saved.id });
    } catch (error) {
      toast.show((error as Error).message, { tone: "bad" });
    } finally {
      setSending(false);
    }
  };

  // "Yes" and "No" fit beside the question. Real choices need the full width, and so does the question.
  const wide = !writing && task.answerKind === "choice" && task.options.join("").length > 16;
  return (
    <li ref={row} className={cx(css.row, marked && marks.marked)} aria-current={marked || undefined} data-wide={wide || undefined}>
      {task.fileId && <Mat scale={12} className={css.picture}><Cover id={task.fileId} name={task.title} /></Mat>}
      <div className={css.text}>
        <h3>{task.title}</h3>
        {task.detail && <Detail whole={task.answerKind === "confirm"}>{task.detail}</Detail>}
        <p className={css.from}><Who actor={task.askedBy} size="small" />{task.projectName && <Link href={`/go/${task.projectId}`}>{task.projectName}</Link>}</p>
      </div>
      <form
        className={css.answer}
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        {writing || number ? (
          <>
            <TextField
              label={task.title} hideLabel value={text} className={number ? css.number : css.words} problem={unclear ? "Not a number" : null}
              onChange={(event) => {
                setText(event.target.value);
                setUnclear(false);
              }}
              {...(number ? { inputMode: "decimal" as const, after: task.unit ?? undefined } : { placeholder: "Your answer" })} autoFocus={writing && task.answerKind !== "text"}
            />
            <Button type="submit" look={text.trim() ? "main" : "plain"} busy={busy} disabled={!text.trim()}>Save</Button>
          </>
        ) : task.answerKind === "confirm" ? (
          <>
            <Button busy={busy} icon={<Check />} onClick={() => answer("Yes")}>Yes</Button>
            <Button busy={busy} icon={<X />} onClick={() => answer("No")}>No</Button>
          </>
        ) : task.answerKind === "choice" ? (
          task.options.map((option) => <Button key={option} busy={busy} onClick={() => answer(option)}>{option}</Button>)
        ) : task.answerKind === "photo" ? (
          <>
            <Button busy={busy} icon={<Camera />} onClick={() => picker.current?.click()}>{sending ? "Sending" : "Add a photo"}</Button>
            <input ref={picker} type="file" accept="image/*" hidden onChange={(event) => void sendPhoto(event.target.files?.[0])} />
          </>
        ) : (
          <Button busy={busy} icon={<Check />} onClick={() => save.mutate({ task: task.id, status: "done" })}>Done</Button>
        )}
      </form>
      <Menu
        label={`More for ${task.title}`}
        items={[
          !writing && !number && { label: "Answer in words", icon: <MessageSquareText />, onSelect: () => setWriting(true) },
          { label: "Edit", icon: <Pencil />, onSelect: () => flow.open("task", { task }) },
          { label: "Not needed", icon: <X />, onSelect: () => save.mutate({ task: task.id, status: "dropped" }) }
        ]}
      />
    </li>
  );
}

/** On a phone three lines are enough to know what is asked, and the rest is one press away. `whole` is for a yes or no, where the last words often say which it is. */
function Detail({ children, whole }: { children: string; whole: boolean }) {
  const [open, setOpen] = useState(whole);
  const [cut, setCut] = useState(false);
  const text = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const measure = new ResizeObserver(([entry]) => setCut(entry!.target.scrollHeight > entry!.target.clientHeight + 1));
    measure.observe(text.current!);
    return () => measure.disconnect();
  }, []);
  return (
    <div className={css.detail}>
      <p ref={text} data-open={open || undefined}>{children}</p>
      {(cut || open) && !whole && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Less" : "More"}</button>}
    </div>
  );
}

/** Which part to take. Prices and links of the choices are at the part itself, which the name of the project leads to. */
function Undecided({ part }: { part: Decision }) {
  const save = useAct("save_project", { said: (_, input) => `Your answer is saved. ${part.name}: ${input.parts![0]!.decided}` });
  return (
    // Two answers in words need the full width.
    <li className={css.row} data-wide={choicesIn(part.undecided) !== null || undefined}>
      <div className={css.text}>
        <h3>{part.name}: {part.undecided}</h3>
        <p className={css.from}><Link href={`/go/${part.needId}`}>{part.projectName}</Link></p>
      </div>
      <Decide
        name={part.name} question={part.undecided} busy={save.isPending} looks={{ form: css.answer, buttons: css.answer, field: css.words }}
        onSave={(decided) => save.mutate({ project: part.projectId, parts: [{ id: part.needId, decided }] })}
      />
    </li>
  );
}

function HowDidItGo({ run, now }: { run: Run; now: number }) {
  const flow = useFlow();
  const end = endOf(run);
  const about = [run.machineName, run.projectName].filter(Boolean).join(", for ");
  const late = run.status === "running" && end ? `It should have finished ${say.roughly((now - end) / 60_000)} ago.` : "";
  return (
    <li className={css.row}>
      <Mat scale={12} className={css.picture}><Cover id={run.thumbId} name={run.title} /></Mat>
      <div className={css.text}>
        <h3>How did {run.title} come out?</h3>
        <p>{[about && `${about}.`, late].filter(Boolean).join(" ")}</p>
      </div>
      <div className={css.answer}><VerdictButtons run={run} /></div>
      <Menu label={`More for ${run.title}`} items={[{ label: "Add a photo and notes", icon: <Camera />, onSelect: () => flow.open("run", { run, finish: true }) }]} />
    </li>
  );
}

function Delivery({ order }: { order: Order }) {
  const { act, busy } = useOrderAct(order, true);
  const left = outstanding(order);
  const named = left.slice(0, 3).map((line) => `${say.amount(stillToCome(line), line.unit)} ${line.name}`).join(", ");
  return (
    <li className={css.row}>
      <div className={css.text}>
        <h3>Has the {order.supplier} order arrived?</h3>
        <p>{named ? `${named}${left.length > 3 ? ` and ${left.length - 3} more` : ""}` : "Nobody wrote down what is in it."}</p>
      </div>
      <div className={css.answer}><Answers order={order} act={act} busy={busy} /></div>
      <Menu label={`More for the ${order.supplier} order`} items={orderMenu(order, act)} />
    </li>
  );
}
