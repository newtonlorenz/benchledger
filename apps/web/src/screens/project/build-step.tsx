/** One step, large: what to do, what it takes, how long. */
import { useState } from "react";
import { Check, ChevronRight, FileText, Timer } from "lucide-react";
import type { Need, ProjectDetail, Step } from "@benchledger/core/contract";
import { fileUrl } from "../../api/client.js";
import { Button, ButtonLink, Cover, Markdown, Mat, NeedMark, Tape, say } from "../../kit/index.js";
import { titleOf } from "../../viewer/names.js";
import { decisionOf, itemFor, namesOf, reasonOf } from "./parts-sense.js";
import { isShared, missingSaid, paperOf } from "./steps-sense.js";
import css from "./build.module.css";

/** The photo is laid on the mat whole: what is at its edge may be what matters. */
export function StepPhoto({ step, way }: { step: Step; way: "forward" | "back" }) {
  const [small, setSmall] = useState(false);
  return (
    <Mat scale={28} className={css.mat}>
      <div className={css.photo} data-way={way}>
        {small ? <Cover id={step.fileId} name={step.title} /> : <img src={fileUrl(step.fileId!, "view")} alt={`Picture for: ${step.title}`} onError={() => setSmall(true)} />}
      </div>
    </Mat>
  );
}

interface StepWordsProps {
  step: Step;
  project: ProjectDetail;
  /** What this step takes that is not here yet. */
  missing: readonly Need[];
  /** A step before this one that is not done. */
  behind: { step: Step; said: string } | null;
  onGo: (id: string) => void;
  onReopen: () => void;
}

export function StepWords({ step, project, missing, behind, onGo, onReopen }: StepWordsProps) {
  const paper = paperOf(step.fileId, project.files);
  const parts = step.needIds.flatMap((id) => project.needs.filter((need) => need.id === id));
  return (
    <>
      {behind && <button type="button" className={css.behind} onClick={() => onGo(behind.step.id)}>{behind.said}<ChevronRight aria-hidden /></button>}
      <h1 data-takes-focus>{step.title}</h1>
      {(step.minutes !== null || step.done) && (
        <p className={css.facts}>
          {step.minutes !== null && <span><Timer aria-hidden />{say.duration(step.minutes)}</span>}
          {step.done && <span className={css.done}><Check aria-hidden />Done</span>}
          {step.done && <Button look="quiet" onClick={onReopen}>Not done after all</Button>}
        </p>
      )}
      {missing.length > 0 && <p className={css.missing}>{missingSaid(missing)}</p>}
      {step.body && <Markdown className={css.body!}>{step.body}</Markdown>}
      {paper && <p className={css.paper}><ButtonLink size="large" href={`/projects/${project.slug}/files/${paper.id}`} icon={<FileText aria-hidden />}>{titleOf(paper)}</ButtonLink></p>}
      {step.fileWarning && <p className={css.hint}>{paper ? titleOf(paper) : "The picture"} is {step.fileWarning}.</p>}
      {parts.length > 0 && <ul className={css.takes} aria-label="Parts and tools for this step">{parts.map((need) => <Takes key={need.id} need={need} shared={isShared(need, project.steps)} said={missing.length === 1 && missing.includes(need)} />)}</ul>}
    </>
  );
}

/** These say no more than the mark beside the part. */
const PLAIN = new Set(["Not in stock", "None left", "Used up", "On its way"]);

/** `said`: the sentence above says already why it is missing. */
function Takes({ need, shared, said }: { need: Need; shared: boolean; said: boolean }) {
  const item = itemFor(need);
  const { name, listed } = namesOf(need);
  const decided = decisionOf(need, name);
  const here = need.state === "have" || need.state === "check";
  // One of two came. It is in a drawer all the same, and somebody wants to reach for it.
  const some = !here && item !== null && (item.quantity ?? 0) > 0 && ((item.available ?? 0) > 0 || need.setAside > 0);
  return (
    <li>
      <span>
        {!need.reusable && !shared && <b>{say.amount(need.quantity, need.unit)}</b>} {name}
        {listed && <small>for {listed}</small>}
        {decided && <small>Decided: {decided}</small>}
        {!need.reusable && shared && <small>{say.amount(need.quantity, need.unit)} for the whole build</small>}
        {!here && (some || !said) && !PLAIN.has(reasonOf(need)) && <small>{reasonOf(need)}</small>}
      </span>
      {here || (some && item.location) ? item?.location && <Tape size="large">{item.location}</Tape> : <NeedMark state={need.state} />}
    </li>
  );
}
