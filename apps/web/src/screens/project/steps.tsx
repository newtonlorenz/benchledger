/** The build guide: how to put it together, one thing at a time. */
import { useRef, useState } from "react";
import { ArrowUpDown, Check, Hammer, Plus, RotateCcw } from "lucide-react";
import type { ProjectDetail } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { Button, ButtonLink, Empty, Panel, TextField, say } from "../../kit/index.js";
import { nextStep } from "./next-step.js";
import { useOpenInAddress } from "./parts-address.js";
import { EditStep } from "./steps-edit.js";
import { StepOrder } from "./steps-order.js";
import { StepRow } from "./steps-row.js";
import { progressOf, readSteps } from "./steps-sense.js";
import { TabPage, usePhone } from "./tab.js";
import type { ProjectTab } from "./tab.js";
import css from "./steps.module.css";

const StepsTab: ProjectTab = ({ project, open }) => {
  const [ordering, setOrdering] = useState(false);
  const base = `/projects/${project.slug}/steps`;
  const build = `/projects/${project.slug}/build`;
  const address = useOpenInAddress(base);
  const phone = usePhone();
  const { steps } = project;
  const again = useAct("save_project", { said: "Every step is open again" });
  const named = steps.find((step) => step.id === open?.toUpperCase());
  const done = steps.filter((step) => step.done);
  const { action, also } = nextStep(project, Date.now());
  // On a desk the top of the page may offer it already.
  const allDone = done.length === steps.length;
  // At the bench it is about what is left. A thumb should not have to pass everything that is finished.
  const [past, setPast] = useState(false);
  const folded = phone && !past && !allDone && done.length > 2 && !named?.done;
  const canBuild = !allDone && (phone || ![action, also].some((one) => one?.kind === "go" && one.href === build));
  return (
    <TabPage
      project={project} title="Build steps" line={steps.length > 0 && progressOf(steps)}
      actions={steps.length > 0 && !ordering && (
        <>
          {canBuild && <ButtonLink look={phone ? "main" : "plain"} href={build} icon={<Hammer aria-hidden />}>{done.length ? "Carry on building" : "Build it"}</ButtonLink>}
          {allDone && <Button look="quiet" icon={<RotateCcw />} busy={again.isPending} onClick={() => again.mutate({ project: project.id, steps: done.map((step) => ({ id: step.id, done: false })) })}>Start over</Button>}
          {steps.length > 1 && <Button look="quiet" icon={<ArrowUpDown />} onClick={() => setOrdering(true)}>Change the order</Button>}
        </>
      )}
    >
      <Panel flush className={css.list}>
        {ordering ? <StepOrder project={project} onDone={() => setOrdering(false)} /> : (
          <>
            {steps.length === 0 && <Empty title="No build steps yet">Write down how it goes together, one thing per line. At the bench you then see one step at a time, in big letters. Your assistant can write the first draft.</Empty>}
            {folded && <Button look="quiet" icon={<Check />} onClick={() => setPast(true)}>Show the {done.length} finished steps</Button>}
            <ol>{steps.map((step, at) => !(folded && step.done) && <StepRow key={step.id} step={step} number={at + 1} project={project} href={`${base}/${step.id}`} marked={step === named && !address.openedHere} onEdit={() => address.open(step.id)} />)}</ol>
            <AddStep project={project} />
          </>
        )}
      </Panel>
      {named && address.openedHere && <EditStep key={named.id} project={project} step={named} onClose={address.close} />}
    </TabPage>
  );
};
export default StepsTab;

/** Type, Enter, type the next. A pasted list becomes one step per line. */
function AddStep({ project }: { project: ProjectDetail }) {
  const [title, setTitle] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const first = project.steps.length === 0;
  const save = useAct("save_project", {
    said: ({ project: saved, steps }) => {
      const added = steps.length > 1 ? `Added ${say.plural(steps.length, "step")}` : null;
      // An idea that has a step is one no longer, and what it needs is on the list from now on.
      if (project.stage !== "idea" || saved.stage === "idea") return added;
      const { buy } = saved.parts;
      return [added && `${added}.`, `Now in ${say.STAGE[saved.stage]}.`, buy > 0 && `${say.plural(buy, "part")} ${buy === 1 ? "is" : "are"} on the shopping list.`].filter(Boolean).join(" ");
    },
    onDone: () => {
      setTitle("");
      field.current?.focus();
    }
  });
  const add = (titles: string[]): void => {
    // "Let it dry" can come twice, and is a step of its own each time.
    if (titles.length && !save.isPending) save.mutate({ project: project.id, steps: titles.map((one) => ({ title: one, separate: true })) });
  };
  return (
    <form
      className={css.add}
      onSubmit={(event) => {
        event.preventDefault();
        add(readSteps(title));
      }}
    >
      <TextField
        ref={field} label={first ? "First step" : "Next step"} hideLabel placeholder={first ? "What do you do first?" : "What comes next?"} value={title} maxLength={200} enterKeyHint="next" autoFocus={first}
        onChange={(event) => setTitle(event.target.value)}
        onPaste={(event) => {
          const titles = readSteps(event.clipboardData.getData("text/plain"));
          if (titles.length < 2) return;
          event.preventDefault();
          add(titles);
        }}
      />
      {/* A press on it leaves the cursor, and the keyboard of a phone, where they are. */}
      <Button type="submit" icon={<Plus />} busy={save.isPending} disabled={!title.trim()} onMouseDown={(event) => event.preventDefault()}>Add step</Button>
    </form>
  );
}
