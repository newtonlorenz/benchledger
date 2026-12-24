/** The page a project lives on: the object and its versions, then what is left to do. On a phone it also leads to the other pages. */
import { useState } from "react";
import type { ProjectDetail, Version } from "@benchledger/core/contract";
import { useNow } from "../../api/queue.js";
import { checksOf, isBlank } from "./next-step.js";
import { FilesOf, Goal, Missing, PartsThen, Places, SignedNote, WorthAdding } from "./overview-aside.js";
import { CheckForm, Checks } from "./overview-checks.js";
import { EditProject } from "./overview-details.js";
import { LatestRuns, Recent } from "./overview-runs.js";
import { versionFor, waitingHere } from "./overview-state.js";
import { ToDo } from "./overview-tasks.js";
import { Hero } from "./overview-version.js";
import css from "./overview.module.css";
import { runsTitle, usePhone } from "./tab.js";
import type { ProjectTab } from "./tab.js";

const Overview: ProjectTab = ({ project, open }) => {
  const now = useNow();
  const phone = usePhone();
  const [form, setForm] = useState<"where" | "goal" | "check" | null>(null);
  // The address may name a version, or a task or check of the page itself.
  const named = open?.toUpperCase() ?? null;
  const version = versionFor(project, project.checks.find((check) => check.id === named)?.versionId ?? open);
  if (!version) return null;
  // One frame around both, so the button that was pressed stays where it is, and the keyboard with it.
  return (
    <div className={css.page}>
      <Hero project={project} version={version} now={now} onEdit={() => setForm("goal")} />
      {version.isCurrent ? <Current project={project} version={version} named={named} now={now} phone={phone} onForm={setForm} /> : <OldVersion project={project} version={version} named={named} now={now} />}
      {(form === "where" || form === "goal") && <EditProject project={project} start={form} onClose={() => setForm(null)} />}
      {form === "check" && <CheckForm projectId={project.id} versionId={version.id} onClose={() => setForm(null)} />}
    </div>
  );
};
export default Overview;

interface Shown {
  project: ProjectDetail;
  version: Version;
  /** The one thing the address points at. */
  named: string | null;
  now: number;
}

function Current({ project, version, named, now, phone, onForm }: Shown & { phone: boolean; onForm: (form: "where" | "goal" | "check") => void }) {
  const checks = checksOf(project, version);
  const waiting = waitingHere(project, now);
  const asked = waiting.flatMap((entry) => (entry.kind === "question" && entry.task.checkId ? [entry.task.checkId] : []));
  const done = project.stage === "done";
  const toDo = !(done && project.tasks.length === 0 && waiting.length === 0) && <ToDo key={named} project={project} waiting={waiting} now={now} named={named} />;
  const checking = checks.length > 0 && <Checks checks={checks} version={version} named={named} asked={asked} />;
  const note = <SignedNote project={project} onEdit={() => onForm("where")} />;
  const goal = project.goal && <Goal goal={project.goal} onEdit={() => onForm("goal")} />;
  const worth = !done && !isBlank(project) && <WorthAdding project={project} phone={phone} onEdit={() => onForm("goal")} onCheck={() => onForm("check")} />;
  if (phone) return <>{waiting.length > 0 && toDo}<Places project={project} />{waiting.length === 0 && toDo}{checking}{note}{goal}{worth}<Recent project={project} /></>;
  return (
    <div className={css.columns}>
      <div className={css.work}>
        {toDo}{checking}
        <LatestRuns runs={project.runs} href={`/projects/${project.slug}/runs`} now={now} title={`Latest ${runsTitle(project.runs).toLowerCase()}`} />
        <Recent project={project} />
      </div>
      <div className={css.aside}>{note}<Missing project={project} />{goal}{worth}</div>
    </div>
  );
}

/** What was tried then, and what came of it. */
function OldVersion({ project, version, named, now }: Shown) {
  const checks = checksOf(project, version).filter((check) => check.result !== "pending" || check.id === named);
  const runs = project.runs.filter((run) => run.versionId === version.id);
  return (
    <div className={css.columns}>
      <div className={css.work}>
        {checks.length > 0 && <Checks checks={checks} version={version} named={named} />}
        <LatestRuns key={version.id} runs={runs} href={`/projects/${project.slug}/runs`} now={now} title={`${runsTitle(runs)} of ${version.label}`} />
      </div>
      <div className={css.aside}>
        <PartsThen parts={version.partsSnapshot ?? []} label={version.label} />
        <FilesOf files={project.files.filter((file) => file.versionId === version.id && !file.replacedBy)} label={version.label} slug={project.slug} />
      </div>
    </div>
  );
}
