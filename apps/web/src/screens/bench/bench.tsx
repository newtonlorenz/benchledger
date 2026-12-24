/** Home. Answers one question: what should I do next? */
import { useState } from "react";
import type { ReactNode } from "react";
import { Link, useSearch } from "wouter";
import { Settings } from "lucide-react";
import type { Activity, ProjectSummary, Run, WorkshopOverview } from "@benchledger/core/contract";
import { useOp } from "../../api/hooks.js";
import { endOf, useNow, waitingFor } from "../../api/queue.js";
import { useFlow } from "../../flows/index.js";
import { Button, ButtonLink, Cover, Empty, Laps, Mat, Page, Panel, PartsBar, Problem, Waiting, When, Who, cx, say } from "../../kit/index.js";
import { nextLine } from "../project/next-step.js";
import css from "./bench.module.css";
import { Arriving, Low, MachineCards, Uncounted } from "./aside.js";
import { FirstSteps, StepsLeft } from "./first-steps.js";
import { Lately } from "./lately.js";
import { WaitingRow } from "./waiting.js";

export function Bench() {
  const { data, error, refetch } = useOp("workshop_overview", {});
  const theirs = useOp("list_activity", { by: "assistants", limit: MANY });
  const now = useNow();
  const named = new URLSearchParams(useSearch()).get("task");
  // Both at once, so that nothing moves down once somebody has begun to read.
  if (!data || theirs.isPending) return <Page title="Bench">{error ? <Problem error={error} onRetry={() => void refetch()} /> : <Waiting rows={3} height="9rem" />}</Page>;
  // An order or a question can come before the first project.
  if (data.workshop.empty && data.arriving.length + data.forYou.length === 0) {
    return (
      <Page title="Your workshop is empty" line="BenchLedger remembers what you own, what you are making and what worked.">
        <FirstSteps />
        <ButtonLink look="quiet" href="/settings" icon={<Settings aria-hidden />} className={css.settle!}>Name your workshop</ButtonLink>
      </Page>
    );
  }
  const waiting = waitingFor(data, now);
  const active = data.projects.filter((project) => project.stage !== "done");
  const running = data.runs.filter((run) => run.status === "running");
  const byAssistants = theirs.data?.activity ?? [];
  return (
    <Page title="Bench" line={<>{headline(data, running, waiting.length, now)}{today(byAssistants, now)}</>}>
      <div className={css.columns}>
        <div className={css.work}>
          {waiting.length > 0 && <NeedsYou key={named} waiting={waiting} now={now} named={named} />}
          <StepsLeft overview={data} alone={byAssistants.length === 0} />
          <Projects projects={active.length ? active : data.projects.slice(0, 3)} runs={data.runs} now={now} />
          <div className={css.history}><Lately activity={data.recent} /></div>
        </div>
        <div className={css.aside}>
          <MachineCards machines={data.machines} running={running} now={now} className={running.length ? css.busy : undefined} />
          <Arriving orders={data.arriving} now={now} />
          <Uncounted orders={data.uncounted} now={now} />
          <Low items={data.low} />
        </div>
      </div>
    </Page>
  );
}

/** The state of the workshop in up to three sentences. Whatever they speak of is one press away. */
function headline(data: WorkshopOverview, running: readonly Run[], waiting: number, now: number): ReactNode {
  const next = running.filter((run) => (endOf(run) ?? 0) > now).sort((a, b) => endOf(a)! - endOf(b)!)[0];
  // What is due today already waits for an answer below.
  const tomorrow = data.arriving.filter((order) => order.expectedAt && say.daysAway(order.expectedAt, new Date(now)) === 1);
  const short = waiting === 0 ? data.projects.filter((project) => project.stage !== "idea" && project.stage !== "done" && project.parts.buy > 0) : [];
  const toBuy = short.reduce((sum, project) => sum + project.parts.buy, 0);
  return (
    <>
      {waiting > 1 ? `${waiting} things need you.` : waiting === 1 ? "One thing needs you." : toBuy || tomorrow.length ? "Nothing to answer." : "Nothing is waiting for you."}
      {toBuy > 0 && <> <Link href="/shopping">{say.plural(toBuy, "part")} to buy</Link> for {short.length === 1 ? short[0]!.name : `${short.length} projects`}.</>}
      {next && <> <Link href={next.machineId ? `/machines/${next.machineId}` : `/go/${next.id}`}>{next.machineName ?? next.title}</Link> has about {say.duration((endOf(next)! - now) / 60_000)} left.</>}
      {tomorrow.length > 0 && <> <Link href={tomorrow.length === 1 ? `/shopping/${tomorrow[0]!.id}` : "/shopping"}>{tomorrow.length === 1 ? "An order" : `${tomorrow.length} orders`}</Link> should come tomorrow.</>}
    </>
  );
}

/** More than this is a lot, and nobody needs the exact number. */
const MANY = 50;

/** What assistants did here today, by the clock of whoever reads it. What was undone since is as if it never was. */
function today(theirs: readonly Activity[], now: number): ReactNode {
  const lately = theirs.filter((entry) => say.daysAway(entry.at, new Date(now)) === 0);
  const count = lately.filter((entry) => entry.op !== "undo" && !entry.undoneAt).length;
  if (count === 0) return null;
  return <> Your assistants <Link href="/activity?who=agents">changed {lately.length === MANY ? `${count} or more things` : say.plural(count, "thing")}</Link> today.</>;
}

function NeedsYou({ waiting, now, named }: { waiting: ReturnType<typeof waitingFor>; now: number; named: string | null }) {
  const [all, setAll] = useState(() => waiting.slice(4).some((entry) => entry.id === named));
  // "Show 1 more" would take as much room as the one it hides.
  const shown = all || waiting.length === 5 ? waiting : waiting.slice(0, 4);
  return (
    <Panel title="Needs you" count={waiting.length} tone="you" flush className={css.queue}>
      <ul className={css.waiting}>{shown.map((entry) => <WaitingRow key={`${entry.kind}-${entry.id}`} entry={entry} now={now} marked={entry.id === named} />)}</ul>
      {waiting.length > shown.length && <div className={css.moreRow}><Button look="quiet" onClick={() => setAll(true)}>Show {waiting.length - shown.length} more</Button></div>}
    </Panel>
  );
}

function Projects({ projects, runs, now }: { projects: readonly ProjectSummary[]; runs: readonly Run[]; now: number }) {
  const flow = useFlow();
  const [first, ...rest] = projects;
  if (!first) return <Panel title="Projects"><Empty title="No projects yet" action={<Button look="main" onClick={() => flow.open("project")}>Start a project</Button>}>Anything you want to make. A name is enough to begin.</Empty></Panel>;
  return (
    <section aria-label="Working on" className={css.projects}>
      {/* What was touched last is big enough to pick up where you left off. */}
      <ProjectCard project={first} runs={runs} now={now} big />
      {rest.length > 0 && <div className={css.cards}>{rest.slice(0, 6).map((project) => <ProjectCard key={project.id} project={project} runs={runs} now={now} />)}</div>}
      {rest.length > 6 && <Link href="/projects" className={css.all}>All projects</Link>}
    </section>
  );
}

/** On a phone only its picture, its name and what comes next. The rest is on its own page. */
export function ProjectCard({ project, runs, now, big = false }: { project: ProjectSummary; runs?: readonly Run[]; now?: number; big?: boolean }) {
  const Name = big ? "h2" : "h3";
  // Words from before the latest changes would send somebody the wrong way.
  const summary = project.whereStale ? null : project.where;
  return (
    <article className={cx(css.card, big && css.big)}>
      <Mat scale={big ? 24 : 17} className={css.mat}><Cover id={project.coverId} name={project.name} /></Mat>
      <div className={css.text}>
        <header>
          <Name><Link href={`/projects/${project.slug}`} className={css.cardLink}>{project.name}</Link></Name>
          <span className={css.stage}>{say.STAGE[project.stage]}</span>
        </header>
        <p className={css.next}>{nextLine(project, runs, now)}</p>
        <div className={css.more}>
          {(big || project.versions.length > 1) && <Laps versions={project.versions} currentId={project.currentVersion?.id ?? null} />}
          {(summary ?? project.goal) && <p className={css.where}>{summary ?? project.goal}</p>}
          {big && summary && project.whereBy && <p className={css.by}><Who actor={project.whereBy} size="small" /><When at={project.whereAt!} /></p>}
          {/* Nobody shops for something that is finished. */}
          {project.stage !== "done" && <PartsBar parts={project.parts} />}
        </div>
      </div>
    </article>
  );
}
