/** The edge of the mat: where you are, how much is left, and the way out. */
import { useState } from "react";
import { useLocation } from "wouter";
import { Check, ChevronDown, X } from "lucide-react";
import type { ProjectDetail, Step } from "@benchledger/core/contract";
import { Dialog, IconButton, say } from "../../kit/index.js";
import { GATHER } from "./build-plan.js";
import type { Stage } from "./build-plan.js";
import { timeFor } from "./steps-sense.js";
import css from "./build-top.module.css";

interface TopProps {
  project: ProjectDetail;
  steps: readonly Step[];
  stage: Stage;
  said: string;
  unsaved: boolean;
  /** There is something to gather, so the list offers to go back to it. */
  gather: boolean;
  onGo: (stage: Stage) => void;
}

/** In a long guide the list opens where you are. It has no size until the dialog is on show, one frame later. */
const showHere = (row: HTMLLIElement | null): void => {
  if (row) requestAnimationFrame(() => row.scrollIntoView({ block: "center" }));
};

export function Top({ project, steps, stage, said, unsaved, gather, onGo }: TopProps) {
  const [listing, setListing] = useState(false);
  const [, leave] = useLocation();
  const left = steps.filter((step) => !step.done);
  const time = timeFor(left);
  const pick = (next: Stage): void => {
    setListing(false);
    onGo(next);
  };
  return (
    <header className={css.top}>
      <div className={css.line}>
        <IconButton label="Leave the build" className={css.leave} onClick={() => leave(`/projects/${project.slug}`, { replace: true })}><X /></IconButton>
        <button type="button" className={css.where} aria-haspopup="dialog" onClick={() => setListing(true)}>{said}<ChevronDown aria-hidden /></button>
        <span className={css.left}>{unsaved ? "Not saved yet" : time && `${time} left`}</span>
      </div>
      <div className={css.track} role="img" aria-label={`${steps.length - left.length} of ${steps.length} steps done`}>
        {steps.map((step) => <i key={step.id} data-done={step.done || undefined} data-here={step.id === stage || undefined} />)}
      </div>
      <Dialog open={listing} onClose={() => setListing(false)} title={project.name} intro="Going to a step does not mark it as done.">
        <ol className={css.list}>
          {gather && <li><button type="button" aria-current={stage === GATHER ? "step" : undefined} onClick={() => pick(GATHER)}><i /><b>Gather the parts</b></button></li>}
          {steps.map((step, at) => (
            <li key={step.id} ref={step.id === stage ? showHere : null}>
              <button type="button" aria-current={step.id === stage ? "step" : undefined} onClick={() => pick(step.id)}>
                <i data-done={step.done || undefined}>{step.done ? <Check role="img" aria-label="Done" /> : at + 1}</i>
                <b>{step.title}</b>
                {step.minutes !== null && <small>{say.duration(step.minutes)}</small>}
              </button>
            </li>
          ))}
        </ol>
      </Dialog>
    </header>
  );
}
