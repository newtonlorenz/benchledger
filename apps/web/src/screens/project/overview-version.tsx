/** The spine of a project: every version in order, and what the chosen one changed, showed and taught. */
import { useState } from "react";
import { Link, useLocation } from "wouter";
import { CircleDashed, History, MessageSquareText, Pencil, Plus, Trash2 } from "lucide-react";
import type { BenchFile, ProjectDetail, Version } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { endOf } from "../../api/queue.js";
import { useFlow } from "../../flows/index.js";
import { PickButtons } from "../../flows/upload-pick.js";
import { sayProblem } from "../../flows/run-words.js";
import { Button, ButtonLink, Cover, Laps, Markdown, Mat, Menu, OutcomeMark, VerdictMark, When, say } from "../../kit/index.js";
import { titleOf } from "../../viewer/names.js";
import { Progress } from "../bench/aside.js";
import { Fold } from "./fold.js";
import { isBlank, nextLabel, nextStep, standing } from "./next-step.js";
import { HandOver, useAlone } from "./overview-handover.js";
import { latestRuns, pictureFrom, pictureOf, sizeOf } from "./overview-state.js";
import { JudgeForm } from "./overview-verdict.js";
import { EditVersion, NextVersion } from "./overview-version-form.js";
import css from "./overview-version.module.css";
import { usePhone } from "./tab.js";

export function Hero({ project, version, now, onEdit }: { project: ProjectDetail; version: Version; now: number; onEdit: () => void }) {
  return (
    <section className={css.hero} aria-label={isBlank(project) ? "Getting started" : `Version ${version.label}`}>
      <Picture project={project} version={version} file={pictureOf(project, version)} />
      <div className={css.panel}>
        {isBlank(project) ? <Beginning project={project} onEdit={onEdit} /> : (
          <>
            <Track project={project} shown={version} />
            <Story key={version.id} project={project} version={version} now={now} />
          </>
        )}
      </div>
    </section>
  );
}

function Picture({ project, version, file }: { project: ProjectDetail; version: Version; file: BenchFile | null }) {
  const flow = useFlow();
  if (!file) {
    return (
      <Mat scale={30} className={css.picture}>
        <Cover id={null} name={project.name} />
        {version.isCurrent && <div className={css.add}><PickButtons look="plain" onFiles={(files) => flow.open("upload", { projectId: project.id, versionId: version.id, files })} /></div>}
      </Mat>
    );
  }
  const from = pictureFrom(project, version, file);
  const about = from ? `from ${from}` : sizeOf(file);
  return (
    <Mat scale={30} className={css.picture}>
      <Cover id={file.id} name={project.name} />
      <Link href={`/projects/${project.slug}/files/${file.id}`} className={css.open} aria-label={`Open ${titleOf(file)}`}>
        <span>{titleOf(file)}{about && <small>{about}</small>}</span>
      </Link>
    </Mat>
  );
}

/** Nothing but a name. An assistant plans it the quickest, but only for somebody who has one. */
function Beginning({ project, onEdit }: { project: ProjectDetail; onEdit: () => void }) {
  const flow = useFlow();
  const alone = useAlone();
  const assistant = (
    <>
      <p>Copy a sentence for it and say what you want. The parts, steps and checks it works out show up here by themselves.</p>
      <div className={css.actions}><HandOver project={project} look={alone ? "plain" : "main"} /></div>
    </>
  );
  const hand = (
    <div className={css.actions}>
      {!project.goal && <Button look={alone ? "main" : "plain"} onClick={onEdit}>Write down the goal</Button>}
      <ButtonLink look={alone && project.goal ? "main" : "plain"} href={`/projects/${project.slug}/parts`}>List the parts</ButtonLink>
      <Button onClick={() => flow.open("note", { projectId: project.id })}>Write a note</Button>
    </div>
  );
  return (
    <div className={css.beginning}>
      {alone ? <><h2>Write down what you know</h2>{hand}<h3>Or plan it with an assistant</h3>{assistant}</> : <><h2>Plan it with an assistant</h2>{assistant}<h3>Or start by hand</h3>{hand}</>}
    </div>
  );
}

/** As many as fit in one or two lines. */
const SHOWN = 5;

function Track({ project, shown }: { project: ProjectDetail; shown: Version }) {
  const [all, setAll] = useState(false);
  const [, go] = useLocation();
  const { versions } = project;
  const first = all ? 0 : Math.max(0, Math.min(versions.length - SHOWN, versions.findIndex((version) => version.id === shown.id)));
  const base = `/projects/${project.slug}`;
  return (
    <div className={css.track}>
      {first > 0 && <Button look="quiet" size="small" onClick={() => setAll(true)}>{first} earlier</Button>}
      <Laps size="large" versions={versions.slice(first)} currentId={project.currentVersion?.id ?? null} shownId={shown.id} onPick={(id) => go(id === project.currentVersion?.id ? base : `${base}/versions/${id}`)} />
    </div>
  );
}

function Story({ project, version, now }: { project: ProjectDetail; version: Version; now: number }) {
  const [form, setForm] = useState<"edit" | "next" | "judge" | null>(null);
  const [, go] = useLocation();
  const base = `/projects/${project.slug}`;
  const current = project.currentVersion;
  const restore = useAct("save_version", { said: (output) => `${output.version.label} is the current version again`, onDone: () => go(base) });
  const remove = useAct("remove", { said: (output) => output.summary, onDone: () => go(base) });
  const running = project.runs.find((run) => run.status === "running" && run.versionId === version.id && (endOf(run) ?? Infinity) > now);
  const phone = usePhone();
  // Beside the page there is room for the latest three, with their notes. A phone shows what was said last.
  const last = phone && !running ? latestRuns(project.runs).find((run) => run.versionId === version.id && run.outcome) : undefined;
  // What the main button of the page asks is not offered here as well.
  const main = nextStep(project, now).action?.kind;
  const judged = version.verdict !== "untested";
  const stands = standing(project, version);
  const written = Boolean(version.changes || version.why || version.learned);
  // What can be said about it, as buttons beside the page and behind the dots on a phone.
  const asks = version.isCurrent && !project.archivedAt ? [
    !judged && main !== "judge" && { label: `Say how ${version.label} turned out`, icon: <MessageSquareText />, onSelect: () => setForm("judge") },
    judged && !version.learned && { label: "Add what you learned", icon: <MessageSquareText />, onSelect: () => setForm("judge") },
    main !== "version" && { label: `Start ${nextLabel(project.allVersions)}`, icon: <Plus />, onSelect: () => setForm("next") }
  ].filter((ask) => ask !== false) : [];
  const words = (
    <div className={css.words}>
      {version.changes && <Markdown className={css.changes!}>{version.changes}</Markdown>}
      {!written && version.number > 1 && <p>Nobody wrote down what changed.</p>}
      {version.why && <div className={css.said}><b>Why</b><Markdown>{version.why}</Markdown></div>}
      {version.learned && <div className={css.said}><b>Learned</b><Markdown>{version.learned}</Markdown></div>}
    </div>
  );
  return (
    <div className={css.story}>
      <header>
        {/* The track right above already shows the name, so only a screen reader needs it again. */}
        <h2 className="visually-hidden">{version.label}</h2>
        <div className={css.state}>
          {stands ? <span className={css.stands}><CircleDashed aria-hidden />{stands}</span> : <VerdictMark verdict={version.verdict} />}
          <small>{project.runs.some((run) => run.versionId === version.id && run.status !== "planned") || version.changes ? "Started" : "Added"} <When at={version.createdAt} /></small>
        </div>
        <Menu
          label={`More for ${version.label}`}
          items={[
            ...(phone ? asks : []),
            { label: `Edit ${version.label}`, icon: <Pencil />, onSelect: () => setForm("edit") },
            !version.isCurrent && { label: "Go back to this version", icon: <History />, onSelect: () => restore.mutate({ project: project.id, version: version.id, makeCurrent: true }) },
            project.versions.length > 1 && { label: "Remove", icon: <Trash2 />, danger: true, onSelect: () => remove.mutate({ id: version.id }) }
          ]}
        />
      </header>
      {running && <Progress run={{ ...running, projectName: null }} now={now} />}
      {last && <Link href={`${base}/runs/${last.id}`} className={css.last}><span aria-hidden><OutcomeMark outcome={last.outcome!} quiet /></span><span><b>{last.title}: {say.OUTCOME[last.outcome!].toLowerCase()}.</b> {last.note ?? last.problems.map(sayProblem).join(", ")}</span></Link>}
      {/* What is being tried now is the one thing to remember. Once it has its answer, a phone folds it away. */}
      {phone && version.isCurrent && judged ? written && <div className={css.fold}><Fold key={version.id} title={version.changes || version.why ? `What changed in ${version.label}` : `What ${version.label} taught you`}>{words}</Fold></div> : (written || !phone || !version.isCurrent) && words}
      {(!phone || !version.isCurrent) && (
        <div className={css.actions}>
          {!version.isCurrent && current && <ButtonLink size="small" href={base}>Back to {current.label}, the current one</ButtonLink>}
          {asks.map(({ label, onSelect }) => <Button key={label} size="small" onClick={onSelect}>{label}</Button>)}
        </div>
      )}
      {form === "edit" && <EditVersion project={project} version={version} onClose={() => setForm(null)} />}
      {form === "next" && <NextVersion project={project} onClose={() => setForm(null)} />}
      {form === "judge" && <JudgeForm project={project} version={version} onClose={() => setForm(null)} />}
    </div>
  );
}
