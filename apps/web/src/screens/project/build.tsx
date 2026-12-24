/** Build mode: one thing at a time, large enough to read from an arm's length away. */
import { useEffect, useRef, useState } from "react";
import { useLocation, useParams } from "wouter";
import type { ProjectDetail, Step } from "@benchledger/core/contract";
import { fileUrl } from "../../api/client.js";
import { useAct, useOp } from "../../api/hooks.js";
import { Button, ButtonLink, Empty, Page, Panel, Problem, Waiting, cx, useTurned } from "../../kit/index.js";
import { useAwake } from "./build-awake.js";
import { FINISH_FORM, Finish } from "./build-finish.js";
import { Gather } from "./build-gather.js";
import { keep, readKept } from "./build-kept.js";
import { useMoves } from "./build-moves.js";
import { FINISH, GATHER, lastFinished, materialsFor, startAt, startedOver, stepAfter, stepToSkipTo, toGather, toldBuild } from "./build-plan.js";
import type { Stage } from "./build-plan.js";
import { useProgress } from "./build-progress.js";
import { StepPhoto, StepWords } from "./build-step.js";
import { Top } from "./build-top.js";
import { isSetAside } from "./parts-sense.js";
import { leftBehind, missingFor, paperOf } from "./steps-sense.js";
import css from "./build.module.css";

const BOUNCE = 300;

export default function Build() {
  const { project: asked } = useParams<{ project: string }>();
  const { data: project, error, refetch } = useOp("get_project", { project: asked });
  const back = { href: `/projects/${project?.slug ?? asked}`, label: project?.name ?? "Back to the project" };
  if (project?.steps.length) return <Building key={project.id} project={project} />;
  return (
    <main id="main">
      <Page title="Build it" back={back}>
        {error && !project ? <Problem error={error} onRetry={() => void refetch()} /> : !project ? <Waiting rows={3} height="5rem" /> : (
          <Panel>
            <Empty title="No build steps yet" action={<ButtonLink look="main" href={`${back.href}/steps`}>Write the steps</ButtonLink>}>
              Write down how {project.name} goes together, or let your assistant do it. Here you then see one step at a time.
            </Empty>
          </Panel>
        )}
      </Page>
    </main>
  );
}

function Building({ project }: { project: ProjectDetail }) {
  const { steps, mark, unsaved } = useProgress(project);
  const [kept] = useState(() => readKept(project));
  // When the last one was finished, for whoever is making another.
  const [since, setSince] = useState(() => kept.since || startedOver(project));
  const [first] = useState<Stage>(() => startAt(project, { ...kept, since }));
  const [place, setPlace] = useState<{ stage: Stage; way: "forward" | "back" }>({ stage: first, way: "forward" });
  // The one written down for this build. Somebody who left before the answer is asked again.
  const [runId, setRunId] = useState(() => (kept.stage === FINISH ? undefined : toldBuild(project, since)?.id));
  const run = project.runs.find((one) => one.id === runId);
  const [ready, setReady] = useState(false);
  const [, leave] = useLocation();
  const frame = useRef<HTMLDivElement>(null);
  const awake = useAwake();
  const again = useAct("save_project");

  const things = toGather(project, since);
  // A step can disappear while it is on screen: an assistant may be rewriting the guide.
  const stands = place.stage === GATHER || place.stage === FINISH || steps.some((one) => one.id === place.stage);
  const stage = stands ? place.stage : (steps.find((one) => !one.done)?.id ?? FINISH);
  const number = steps.findIndex((one) => one.id === stage) + 1;
  const step = steps[number - 1];
  const pictured = step?.fileId && !paperOf(step.fileId, project.files);

  const missing = step && !step.done ? missingFor(step, project.needs) : [];
  // The step that was just marked, so that a press too many can be taken back.
  const [marked, setMarked] = useState<Step | null>(null);

  const answered = run !== undefined;
  useEffect(() => {
    keep(project, stage === FINISH && answered ? null : { stage, since });
  }, [project, stage, answered, since]);

  const go = (next: Stage, way: "forward" | "back" = "forward"): void => {
    setMarked(null);
    setPlace({ stage: next, way });
    window.scrollTo(0, 0);
  };
  const after = step ? stepAfter(steps, step.id) : (steps.find((one) => !one.done) ?? steps[0]!);
  const turned = useRef(0);
  // A finger that bounces must not skip a step nobody has read.
  const once = (turn: () => void) => (): void => {
    if (performance.now() - turned.current < BOUNCE) return;
    turned.current = performance.now();
    turn();
  };
  const finish = once(() => {
    if (step && !step.done) {
      mark(step.id, true);
      // More was built since that was written down, so the question comes again. A step that nobody knew of then changes nothing.
      if (run && step.createdAt <= run.createdAt) setRunId(undefined);
    }
    go(after?.id ?? FINISH);
    if (step && !step.done) setMarked(step);
  });
  const skipTo = step ? stepToSkipTo(steps, step.id) : null;
  const skip = once(() => (skipTo ? go(skipTo.id) : leave(`/projects/${project.slug}`, { replace: true })));
  const forward = missing.length ? skip : finish;
  const unmark = (): void => {
    mark(marked!.id, false);
    go(marked!.id, "back");
  };
  const before = stage === FINISH ? steps.at(-1)!.id : number > 1 ? steps[number - 2]!.id : step && things.length > 0 ? GATHER : null;
  const back = before === null ? null : () => go(before, "back");
  useMoves(frame, { forward: stage === FINISH ? null : forward, back });

  // What was said on the page before this one, such as an answer that was saved, belongs there.
  useTurned(stage);

  const said = step ? `Step ${number} of ${steps.length}` : stage === GATHER ? "Gather" : "Finished";
  useEffect(() => {
    document.title = `${said} | ${project.name}`;
  }, [said, project.name]);

  // Fetched at the start, so the next picture is there at once, and still there when the wifi is not.
  const pictures = steps.flatMap((one) => (one.fileId && !paperOf(one.fileId, project.files) ? one.fileId : [])).join(" ");
  useEffect(() => {
    for (const id of pictures.split(" ").filter(Boolean)) new Image().src = fileUrl(id, "view");
  }, [pictures]);

  const startOver = async (): Promise<void> => {
    await again.mutateAsync({ project: project.id, steps: steps.map(({ id }) => ({ id, done: false })), parts: project.needs.filter((need) => need.setAside > 0).map(({ id }) => ({ id, setAside: 0 })) });
    const before = lastFinished(project);
    setSince(before);
    setRunId(undefined);
    go(toGather(project, before).length ? GATHER : steps[0]!.id);
  };
  return (
    <div ref={frame} className={cx(css.frame, pictured && css.pictured)}>
      <Top project={project} steps={steps} stage={stage} said={said} unsaved={unsaved} gather={things.length > 0} onGo={go} />
      {pictured && <StepPhoto key={`photo ${step.id}`} step={step} way={place.way} />}
      <main key={stage} id="main" className={css.words} data-way={place.way}>
        {step ? <StepWords step={step} project={project} missing={missing} behind={leftBehind(steps, step, project.needs)} onGo={(id) => go(id, "back")} onReopen={() => mark(step.id, false)} /> : stage === GATHER ? <Gather project={project} things={things} /> : <Finish project={project} steps={steps} materials={materialsFor(things)} run={run} onReady={setReady} onSaved={(id) => { turned.current = performance.now(); setRunId(id); setMarked(null); }} onAgain={() => void startOver().catch(() => undefined)} />}
        {!awake && stage === first && stage !== FINISH && <p className={css.hint}>This browser lets the screen go dark by itself. Set a longer screen timeout while you build.</p>}
      </main>
      <p role="status" className="visually-hidden">{step ? `${said}. ${step.title}` : said}</p>
      <footer className={css.bar} data-keep-clear>
        {marked && (
          <p className={css.marked}>
            <span>Step {steps.findIndex((one) => one.id === marked.id) + 1} is done.{usesUp(marked, project) && !steps.some((one) => one.done && one.id !== marked.id && usesUp(one, project)) && <small>Parts come off your stock when the build is finished.</small>}</span>
            <Button look="quiet" onClick={unmark}>Undo</Button>
          </p>
        )}
        {back && <Button size="large" className={css.back!} onClick={back}>Back</Button>}
        {missing.length > 0 ? (
          <>
            <Button size="large" className={css.back!} onClick={finish}>Done</Button>
            <Button size="large" look="main" className={css.next!} onClick={skip}>{skipTo ? "Skip for now" : "Stop here for now"}</Button>
          </>
        ) : stage !== FINISH ? <Button size="large" look="main" className={css.next!} onClick={finish}>{step ? wordsFor(step, after, steps) : things.every(isSetAside) ? "All here, start building" : "Start building"}</Button>
          : run ? <Button size="large" look="main" className={css.next!} onClick={once(() => leave(`/projects/${project.slug}`, { replace: true }))}>Back to the project</Button>
          : <Button size="large" look="main" className={css.next!} type="submit" form={FINISH_FORM} disabled={!ready}>Save</Button>}
      </footer>
    </div>
  );
}

/** Something of it goes into the thing for good. */
const usesUp = (step: Step, project: ProjectDetail): boolean => project.needs.some((need) => !need.reusable && step.needIds.includes(need.id));

/** What the big button says. It says where it leads when that is not just the next page. */
function wordsFor(step: Step, after: Step | null, steps: readonly Step[]): string {
  if (!after) return step.done ? "Finish" : "Done, that was all";
  const [at, to] = [steps.indexOf(step), steps.indexOf(after)];
  if (to === at + 1) return step.done ? "Next" : "Done, next";
  return `Done, ${to > at ? "on" : "back"} to step ${to + 1}`;
}
