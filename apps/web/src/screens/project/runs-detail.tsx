/** One print or job, opened: how it came out, what it was, and what to do with that. Used by projects and by machines. */
import { useState } from "react";
import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { BookmarkX, Check, GraduationCap, Pencil, Play, RotateCcw, Stamp, Trash2 } from "lucide-react";
import type { BenchFile, Run } from "@benchledger/core/contract";
import { minutesOf } from "@benchledger/core/time";
import { useAct, useOp } from "../../api/hooks.js";
import { endOf, useNow } from "../../api/queue.js";
import { useFlow } from "../../flows/index.js";
import { sayFile } from "../../flows/run-file.js";
import { settingsOf } from "../../flows/run-settings.js";
import { askHow } from "../../flows/run-outcome.js";
import { WORK, doneAround, saidAfter, sayProblem } from "../../flows/run-words.js";
import { Button, Code, Markdown, Menu, Panel, Problem, Waiting, When, cx, say } from "../../kit/index.js";
import { CompareRuns } from "./runs-compare.js";
import css from "./runs-detail.module.css";
import { AddPhotos, RunPictures, picturesOf } from "./runs-pictures.js";
import { NameRecipe } from "./runs-recipe.js";
import { RunMark } from "./runs-row.js";
import { VerdictButtons } from "./runs-verdict.js";

interface Place {
  /** The others around it, to compare with. */
  runs: readonly Run[];
  /** Where to go when it is removed. */
  back: string;
  hrefOf: (id: string) => string;
}

export function OpenRun({ id, runs, back, hrefOf, frame }: Place & { id: string; /** The page around it, once its title is known. */ frame: (title: string, children: ReactNode) => ReactNode }) {
  const known = runs.find((run) => run.id.toLowerCase() === id.toLowerCase());
  // A list may stop before an old one does.
  const { data, error } = useOp("fetch", { id }, { enabled: !known });
  const run = known ?? (data?.type === "run" ? (data.data as Run) : undefined);
  return frame(run?.title ?? "Print or job", run ? <Opened key={run.id} run={run} runs={runs} back={back} hrefOf={hrefOf} /> : <Panel>{error || data ? <Problem error={error} /> : <Waiting />}</Panel>);
}

function Opened({ run, runs, back }: Place & { run: Run }) {
  const [naming, setNaming] = useState(false);
  const [, go] = useLocation();
  const flow = useFlow();
  const save = useAct("save_run", { said: saidAfter });
  const forget = useAct("save_run", { said: `${run.recipe} is no longer a recipe` });
  const remove = useAct("remove", { said: (output) => output.summary, onDone: () => go(back) });
  // Nobody knows how it came out while it is still at it. It may have failed halfway, so there is a button for that.
  const now = useNow();
  const early = run.status === "running" && (endOf(run) ?? 0) > now;
  const waiting = !early && (run.status === "running" || (run.status === "done" && !run.outcome));
  return (
    <div className={css.open}>
      <Panel flush className={cx(css.card, picturesOf(run).length > 0 && css.withPicture)}>
        <RunPictures run={run} />
        <div className={css.text}>
          {waiting ? <div className={css.asking}><h2>{askHow(run.process)}</h2><VerdictButtons run={run} /></div> : <RunMark run={run} />}
          {run.problems.length > 0 && <ul className={css.problems} aria-label="What went wrong">{run.problems.map((problem) => <li key={problem}>{sayProblem(problem)}</li>)}</ul>}
          {run.note && <Markdown>{run.note}</Markdown>}
          {run.recipe && <p className={css.recipe}><Stamp aria-hidden /><span>In Recipes: <Link href={`/machines/what-worked?run=${run.id}`}>{run.recipe}</Link></span></p>}
          <div className={css.actions}>
            {run.status === "planned" && <Button look="main" icon={<Play />} busy={save.isPending} onClick={() => save.mutate({ run: run.id, status: "running" })}>{WORK[run.process].now}</Button>}
            {early && <Button icon={<Check />} aria-label={`Done or failed: ${run.title}`} onClick={() => flow.open("run", { run, finish: true })}>Done or failed</Button>}
            {run.outcome === "good" && !run.recipe && <Button icon={<Stamp />} onClick={() => setNaming(true)}>Keep as a recipe</Button>}
            {run.status !== "planned" && run.status !== "running" && <Button icon={<RotateCcw />} onClick={() => flow.open("run", { like: run })}>{WORK[run.process].make} again</Button>}
            {run.status !== "planned" && <AddPhotos run={run} />}
            <Button icon={<Pencil />} onClick={() => flow.open("run", { run, finish: false })}>Edit</Button>
            <Menu
              label={`More for ${run.title}`} look="plain"
              items={[
                run.recipe !== null && { label: "Stop keeping it as a recipe", icon: <BookmarkX />, onSelect: () => forget.mutate({ run: run.id, recipe: null }) },
                { label: "Write down a lesson", icon: <GraduationCap />, onSelect: () => flow.open("note", { type: "lesson", runId: run.id, ...(run.projectId ? { projectId: run.projectId } : {}), ...(run.machineId ? { itemId: run.machineId } : {}) }) },
                { label: "Remove", icon: <Trash2 />, danger: true, onSelect: () => remove.mutate({ id: run.id }) }
              ]}
            />
          </div>
          <Story run={run} />
        </div>
      </Panel>
      <CompareRuns run={run} runs={runs} />
      {naming && <NameRecipe run={run} onClose={() => setNaming(false)} />}
    </div>
  );
}

/** Where, when, how long and with what. Only what somebody wrote down. */
function Story({ run }: { run: Run }) {
  const now = useNow();
  const minutes = minutesOf(run);
  const end = run.status === "running" ? endOf(run) : null;
  const rows: [string, ReactNode][] = [
    ["Made on", run.machineId ? <Link href={`/machines/${run.machineId}`}>{run.machineName}</Link> : null],
    ["For", run.projectId ? <><Link href={`/go/${run.versionId ?? run.projectId}`}>{run.projectName}</Link>{run.versionLabel && ` ${run.versionLabel}`}</> : null],
    ["Copies", run.copies > 1 ? run.copies : null],
    ["Material", run.materials.length ? <Materials run={run} /> : null],
    [run.endedAt ? "Took" : "Should take", minutes ? say.duration(minutes) : null],
    [run.endedAt ? "Finished" : "Started", run.endedAt ?? run.startedAt ? <When at={run.endedAt ?? run.startedAt!} /> : null],
    ["Done", end ? (end > now ? `around ${doneAround(end, now)}` : `should have been ${say.ago(new Date(end).toISOString(), new Date(now))}`) : null],
    ["File", run.fileId ? <FromFile id={run.fileId} run={run} /> : null],
    ["Code", <Code key="code">{run.id}</Code>]
  ];
  return <dl className={css.story}>{rows.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

function FromFile({ id, run }: { id: string; run: Run }) {
  const { data } = useOp("fetch", { id });
  const file = data?.type === "file" ? (data.data as BenchFile) : undefined;
  const reads = Boolean(file?.meta.slice) || file?.analysis === "pending";
  // What the file does not know may be written down by now.
  const missing = !minutesOf(run) || settingsOf(run.settings).length === 0;
  const knows = file && (reads || missing) ? sayFile(file, run.process) : null;
  const said = knows && !reads ? `${knows} Add them with Edit.` : knows;
  return <><Link href={`/go/${id}`}>{file?.name ?? "Open the file"}</Link>{said && <small>{said}</small>}</>;
}

function Materials({ run }: { run: Run }) {
  return (
    <>
      {run.materials.map((use, index) => (
        <span key={`${use.itemId}-${index}`} className={css.material}>
          {use.amount ? `${say.amount(use.amount, use.unit)} ` : ""}{use.itemId ? <Link href={`/stock/${use.itemId}`}>{use.name}</Link> : use.name}
        </span>
      ))}
      {run.status === "done" && run.materials.some((use) => use.itemId && use.amount) && <small>{run.stockTaken ? "Taken from stock" : "Not taken from stock"}</small>}
    </>
  );
}
