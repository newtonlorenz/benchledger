/** What a machine is doing, what is waiting for a result and what comes next. */
import { Link } from "wouter";
import { Check, Play } from "lucide-react";
import type { MachineView, Run } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { endOf } from "../../api/queue.js";
import { useFlow } from "../../flows/index.js";
import { WORK, doneAround, saidAfter } from "../../flows/run-words.js";
import { Button, Cover, Mat, cx, say } from "../../kit/index.js";
import { VerdictButtons } from "../project/runs-verdict.js";
import css from "./now.module.css";
import { workOf } from "./state.js";

/** It opens in its project, else at its machine. One made by hand for no project still needs a place. */
export const hrefOf = (run: Run): string => (run.projectId ? `/go/${run.id}` : run.machineId ? `/machines/${run.machineId}?run=${run.id}` : `/machines/what-worked?open=${run.id}`);

export function Now({ view, now }: { view: MachineView; now: number }) {
  const { running, waiting, planned } = workOf(view, now);
  const start = useAct("save_run", { said: saidAfter });
  if (running.length + waiting.length + planned.length === 0) return null;
  return (
    <ul className={css.now}>
      {running.map((run) => <Going key={run.id} run={run} now={now} />)}
      {waiting.map((run) => (
        <li key={run.id} className={cx(css.job, css.asking)}>
          <Picture run={run} />
          <p className={css.title}>How did <Link href={hrefOf(run)}>{run.title}</Link> come out?</p>
          <VerdictButtons run={run} />
        </li>
      ))}
      {planned.slice(0, 2).map((run, index) => (
        <li key={run.id} className={css.next}>
          <p><span>{index === 0 ? "Next" : "Then"}</span> <Link href={hrefOf(run)}>{run.title}</Link>{run.estimateMinutes ? <small>, {say.duration(run.estimateMinutes)}</small> : null}</p>
          {index === 0 && running.length === 0 && <Button size="small" icon={<Play />} busy={start.isPending} onClick={() => start.mutate({ run: run.id, status: "running" })}>{WORK[run.process].now}</Button>}
        </li>
      ))}
      {planned.length > 2 && <li className={css.more}>and {planned.length - 2} more for later</li>}
    </ul>
  );
}

const Picture = ({ run }: { run: Run }) => <Mat scale={12} className={css.picture}><Cover id={run.thumbId} name={run.title} /></Mat>;

function Going({ run, now }: { run: Run; now: number }) {
  const end = endOf(run);
  const flow = useFlow();
  const start = run.startedAt ? Date.parse(run.startedAt) : now;
  return (
    <li className={css.job}>
      <Picture run={run} />
      <div className={css.progress}>
        <p className={css.title}><Link href={hrefOf(run)}>{run.title}</Link>{run.projectName && <span> for {run.projectName}</span>}</p>
        {end !== null && <progress value={Math.min(1, Math.max(0.02, (now - start) / (end - start)))} max={1} aria-label={`${run.title} progress`} />}
        <small>{end === null ? `Started ${say.ago(run.startedAt ?? run.createdAt, new Date(now))}. Nobody said how long it takes.` : `About ${say.duration((end - now) / 60_000)} left, done around ${doneAround(end, now)}`}</small>
      </div>
      {/* Prints fail halfway, so the button is there early. It is the main one only when nobody knows how long it takes. */}
      <Button look={end === null ? "main" : "plain"} icon={<Check />} className={css.finish} onClick={() => flow.open("run", { run, finish: true })} aria-label={`Done or failed: ${run.title}`}>Done or failed</Button>
    </li>
  );
}
