/** One step of the guide, with its number to press when it is done. */
import { Link } from "wouter";
import { Check, FileText, Pencil, Trash2 } from "lucide-react";
import type { ProjectDetail, Step } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { Cover, Markdown, Mat, Menu, NeedMark, cx, say } from "../../kit/index.js";
import { titleOf } from "../../viewer/names.js";
import marks from "../bench/marked.module.css";
import { useShown } from "./notes-menu.js";
import { namesOf } from "./parts-sense.js";
import { isShared, missingFor, paperOf, partSaid } from "./steps-sense.js";
import css from "./steps-row.module.css";

export function StepRow({ step, number, project, href, marked, onEdit }: { step: Step; number: number; project: ProjectDetail; href: string; /** The one an address names, for somebody who came from a link. */ marked: boolean; onEdit: () => void }) {
  const row = useShown<HTMLLIElement>(marked);
  const save = useAct("save_project");
  const remove = useAct("remove", { said: ({ summary }) => summary });
  const done = save.isPending ? !step.done : step.done;
  const mark = (): void => save.mutate({ project: project.id, steps: [{ id: step.id, done: !step.done }] });
  const paper = paperOf(step.fileId, project.files);
  const missing = done ? [] : missingFor(step, project.needs);
  const parts = step.needIds.flatMap((id) => project.needs.filter((need) => need.id === id && !missing.includes(need)));
  return (
    <li ref={row} className={cx(css.row, marked && marks.marked)} aria-current={marked || undefined} data-done={done || undefined}>
      <button type="button" className={css.number} aria-pressed={done} aria-label={`Step ${number} is done`} title={done ? "Done" : "Mark as done"} onClick={mark}>{done ? <Check aria-hidden /> : number}</button>
      {step.fileId && !paper && <Mat scale={14} className={css.picture}><Cover id={step.fileId} name={step.title} /></Mat>}
      <div className={css.text}>
        <h2>
          <Link href={href} className={css.name} onClick={(event) => { event.preventDefault(); onEdit(); }}>{step.title}</Link>
          {step.minutes !== null && <small>{say.duration(step.minutes)}</small>}
        </h2>
        {step.body && <Markdown className={css.body!}>{step.body}</Markdown>}
        {paper && <p className={css.paper}><Link href={`/projects/${project.slug}/files/${paper.id}`}><FileText aria-hidden />{titleOf(paper)}</Link></p>}
        {parts.length > 0 && <p className={css.parts}>{parts.map((need) => partSaid(need, isShared(need, project.steps))).join(", ")}</p>}
        {missing.map((need) => <p key={need.id} className={css.missing}><NeedMark state={need.state} />{namesOf(need).name}</p>)}
        {step.fileWarning && <p className={css.parts}>{paper ? titleOf(paper) : "The picture"} is {step.fileWarning}.</p>}
      </div>
      <Menu
        label={`More for step ${number}`}
        items={[
          { label: "Edit", icon: <Pencil />, onSelect: onEdit },
          { label: step.done ? "Not done yet" : "Mark as done", icon: <Check />, onSelect: mark },
          { label: "Remove", icon: <Trash2 />, onSelect: () => remove.mutate({ id: step.id }) }
        ]}
      />
    </li>
  );
}
