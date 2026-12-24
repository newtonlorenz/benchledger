/** The latest goes at making it, and who changed what in this project. */
import { useState } from "react";
import { Link } from "wouter";
import type { ProjectDetail, Run } from "@benchledger/core/contract";
import { useOp } from "../../api/hooks.js";
import { endOf } from "../../api/queue.js";
import { Button, Cover, Mat, OutcomeMark, Panel, Waiting, When, say } from "../../kit/index.js";
import { ActivityRows } from "../bench/lately.js";
import { Fold } from "./fold.js";
import css from "./overview-runs.module.css";
import { lastMoment, latestRuns, withoutName } from "./overview-state.js";

export function LatestRuns({ runs, href, now, title, className }: { runs: readonly Run[]; href: string; now: number; title: string; className?: string | undefined }) {
  const latest = latestRuns(runs);
  if (latest.length === 0) return null;
  return (
    <Panel title={title} flush className={className} action={runs.length > 3 && <Link href={href} className={css.all}>All {runs.length}</Link>}>
      <ul>
        {latest.slice(0, 3).map((run) => (
          <li key={run.id} className={css.run}>
            <Mat scale={12} className={css.picture}><Cover id={run.thumbId} name={run.title} /></Mat>
            <div>
              <h3><Link href={`${href}/${run.id}`}>{run.title}</Link></h3>
              <p>{[run.machineName ?? say.PROCESS[run.process], run.versionLabel].filter(Boolean).join(", ")}{run.note && <span>{run.note}</span>}</p>
            </div>
            <p className={css.end}>
              {run.outcome ? <OutcomeMark outcome={run.outcome} /> : <b>{say.RUN_STATUS[run.status]}</b>}
              {run.status === "done" ? <small><When at={lastMoment(run)} /></small> : run.status === "running" && (endOf(run) ?? 0) > now ? <small>{say.duration((endOf(run)! - now) / 60_000)} left</small> : null}
            </p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** Folded: it is there for looking something up, or taking something back. */
export function Recent({ project, className }: { project: Pick<ProjectDetail, "id" | "name">; className?: string | undefined }) {
  return <Panel flush className={className}><Fold title="Lately">{() => <Changes project={project} />}</Fold></Panel>;
}

function Changes({ project }: { project: Pick<ProjectDetail, "id" | "name"> }) {
  const [limit, setLimit] = useState(12);
  const { data } = useOp("list_activity", { project: project.id, limit });
  if (!data) return <div className={css.changes}><Waiting rows={3} /></div>;
  return (
    <div className={css.changes}>
      {/* What was undone is as if it never was. All changes still has it. */}
      <ActivityRows activity={data.activity.filter((entry) => !entry.undoneAt).map((entry) => ({ ...entry, summary: withoutName(entry.summary, project.name) }))} />
      {data.more && limit < 200 && <div className={css.more}><Button look="quiet" onClick={() => setLimit(Math.min(200, limit * 4))}>Show older</Button></div>}
    </div>
  );
}
