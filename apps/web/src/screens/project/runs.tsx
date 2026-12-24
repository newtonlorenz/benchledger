/** Everything made for this project, version by version, with what was different each time. */
import { useState } from "react";
import { Plus } from "lucide-react";
import type { ProjectDetail, Run, Version } from "@benchledger/core/contract";
import { useFlow } from "../../flows/index.js";
import { newestFirst } from "../../flows/run-settings.js";
import { writeDown } from "../../flows/run-words.js";
import { Button, Empty, Panel, VerdictMark, say } from "../../kit/index.js";
import { OpenRun } from "./runs-detail.js";
import { RunRow } from "./runs-row.js";
import css from "./runs.module.css";
import { TabPage, runsTitle } from "./tab.js";
import type { ProjectTab } from "./tab.js";

const PAGE = 40;

const RunsTab: ProjectTab = ({ project, open }) => {
  const flow = useFlow();
  const [shown, setShown] = useState(PAGE);
  const base = `/projects/${project.slug}/runs`;
  const title = runsTitle(project.runs);
  if (open) {
    const back = { href: base, label: title };
    return <OpenRun id={open} runs={project.runs} back={base} hrefOf={(id) => `${base}/${id}`} frame={(name, children) => <TabPage project={project} title={name} back={back}>{children}</TabPage>} />;
  }

  const start = <Button icon={<Plus />} onClick={() => flow.open("run", { projectId: project.id })}>{title === "Prints" ? writeDown("print") : "Print or job"}</Button>;
  if (project.runs.length === 0) {
    return (
      <TabPage project={project} title={title}>
        <Panel><Empty title="Nothing has been made yet" action={start}>Every print, milling job, soldering job or assembly goes here, with its settings and how it came out.</Empty></Panel>
      </TabPage>
    );
  }
  const runs = [...project.runs].sort(newestFirst);
  const groups = byVersion(runs.slice(0, shown), project);
  return (
    <TabPage project={project} title={title} line={tally(project.runs)} actions={start}>
      {groups.map(({ version, runs: tries }) => (
        <Panel key={version?.id ?? "none"} flush title={version ? <>{version.label}{version.verdict !== "untested" && <> <VerdictMark verdict={version.verdict} /></>}</> : "No version"}>
          {version?.changes && <p className={css.changes}>{version.changes}</p>}
          <ul>{tries.map((run) => <RunRow key={run.id} run={run} runs={project.runs} href={`${base}/${run.id}`} about="project" />)}</ul>
        </Panel>
      ))}
      {runs.length > shown && <Button className={css.older} onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, runs.length - shown)} older</Button>}
    </TabPage>
  );
};
export default RunsTab;

/** The newest version first, and inside it the newest try first. */
function byVersion(runs: readonly Run[], project: ProjectDetail): { version: Version | null; runs: Run[] }[] {
  const groups = new Map<string | null, Run[]>();
  for (const run of runs) groups.set(run.versionId, [...(groups.get(run.versionId) ?? []), run]);
  const versions = [...project.allVersions].sort((a, b) => b.number - a.number);
  return [...versions, null].flatMap((version) => {
    const own = groups.get(version?.id ?? null);
    return own ? [{ version, runs: own }] : [];
  });
}

/** "6 finished: 2 good, 1 usable, 3 failed. 1 going on now." Only what there is. */
function tally(runs: readonly Run[]): string {
  const done = runs.filter((run) => run.status === "done");
  const results = (["good", "usable", "failed"] as const).map((outcome) => [done.filter((run) => run.outcome === outcome).length, say.OUTCOME[outcome].toLowerCase()] as const);
  const open = done.length - results.reduce((sum, [count]) => sum + count, 0);
  const said = [...results, [open, "without a result"] as const].filter(([count]) => count > 0).map(([count, word]) => `${count} ${word}`);
  const count = (status: Run["status"]): number => runs.filter((run) => run.status === status).length;
  return [
    done.length ? `${done.length} finished: ${said.join(", ")}.` : "None finished yet.",
    count("running") ? `${count("running")} going on now.` : "",
    count("planned") ? `${count("planned")} for later.` : ""
  ].filter(Boolean).join(" ");
}
