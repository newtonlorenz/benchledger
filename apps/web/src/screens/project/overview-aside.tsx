/** Beside the work: what somebody wrote about it, which parts hold it up, what it is for, and what nobody has written down yet. */
import { useState } from "react";
import { Link } from "wouter";
import { ChevronRight, Pencil, Plus } from "lucide-react";
import type { BenchFile, ProjectDetail, Version } from "@benchledger/core/contract";
import { Button, IconButton, Markdown, Mat, NeedMark, Panel, PartsBar, Thumb, When, Who, say } from "../../kit/index.js";
import { titleOf } from "../../viewer/names.js";
import css from "./overview-aside.module.css";
import { blocking, fold, placesOf } from "./overview-state.js";
import { runsTitle } from "./tab.js";

export function Missing({ project, className }: { project: ProjectDetail; className?: string | undefined }) {
  if (project.parts.total === 0 || project.stage === "done") return null;
  const href = `/projects/${project.slug}/parts`;
  const missing = blocking(project.needs);
  return (
    <Panel title="Parts" className={className} action={<Link href={href} className={css.all}>All parts</Link>}>
      <PartsBar parts={project.parts} />
      {missing.length > 0 && (
        <ul className={css.parts}>
          {missing.slice(0, 4).map((need) => (
            <li key={need.id}>
              <NeedMark state={need.state} quiet />
              <Link href={`${href}/${need.id}`}>{need.name}<small>{need.undecided ?? need.because}</small></Link>
            </li>
          ))}
        </ul>
      )}
      {missing.length > 4 && <Link href={href} className={css.all}>{missing.length - 4} more to sort out</Link>}
    </Panel>
  );
}

/** What somebody wrote about where things stand, signed. What comes next is worked out by the app, at the top of the page. */
export function SignedNote({ project, onEdit, className }: { project: ProjectDetail; onEdit: () => void; className?: string | undefined }) {
  const [all, setAll] = useState(false);
  const { where, whereAt, whereBy, whereStale } = project;
  if (!where) return null;
  // Assistants sometimes write a page here.
  const start = fold(where, 320);
  return (
    <Panel title="Where it stands" className={className} action={<IconButton size="small" label="Edit where it stands" onClick={onEdit}><Pencil /></IconButton>}>
      <p className={css.goal}>{start && !all ? start : where}</p>
      {start && <Button look="quiet" size="small" className={css.whole} onClick={() => setAll(!all)}>{all ? "Show less" : "Show all"}</Button>}
      {(whereBy || whereStale) && (
        <p className={css.signed}>
          {whereBy && <><Who actor={whereBy} size="small" />{whereAt && <When at={whereAt} />}</>}
          {whereStale && <span>Older than the latest changes</span>}
        </p>
      )}
    </Panel>
  );
}

export function Goal({ goal, onEdit, className }: { goal: string; onEdit: () => void; className?: string | undefined }) {
  return (
    <Panel title="Goal" className={className} action={<IconButton size="small" label="Edit the goal" onClick={onEdit}><Pencil /></IconButton>}>
      <Markdown className={css.goal!}>{goal}</Markdown>
    </Panel>
  );
}

/** One quiet list instead of an empty panel for each thing that is missing. A phone lists the parts and the steps on this page anyway. */
export function WorthAdding({ project, phone, onEdit, onCheck }: { project: ProjectDetail; phone: boolean; onEdit: () => void; onCheck: () => void }) {
  const base = `/projects/${project.slug}`;
  const open = [
    !project.goal && { label: "What a good result looks like", act: onEdit },
    project.checks.length === 0 && { label: "What to test, for example: holds the headphones for a day", act: onCheck },
    !phone && project.needs.length === 0 && { label: "The parts it needs", href: `${base}/parts` },
    !phone && project.steps.length === 0 && { label: "How to build it, step by step", href: `${base}/steps` }
  ].filter((entry) => entry !== false);
  if (open.length === 0) return null;
  return (
    <Panel title="Worth adding">
      <ul className={css.worth}>
        {open.map((entry) => <li key={entry.label}>{"href" in entry ? <Link href={entry.href!}><Plus aria-hidden />{entry.label}</Link> : <button type="button" onClick={entry.act}><Plus aria-hidden />{entry.label}</button>}</li>)}
      </ul>
    </Panel>
  );
}

/** The other pages of the project, each with its state. This is what a phone has in place of tabs. */
export function Places({ project }: { project: ProjectDetail }) {
  const name: Record<string, string> = { parts: project.stage === "done" ? "Parts in it" : "Parts", steps: "Build steps", runs: runsTitle(project.runs), files: "Files", notes: "Notes" };
  return (
    <nav aria-label={project.name} className={css.places}>
      <ul>{placesOf(project).map(({ tab, state }) => <li key={tab}><Link href={`/projects/${project.slug}/${tab}`}><b>{name[tab]}</b><span>{state}</span><ChevronRight aria-hidden /></Link></li>)}</ul>
    </nav>
  );
}

/** Only for an old version whose list was different from today's. */
export function PartsThen({ parts, label }: { parts: NonNullable<Version["partsSnapshot"]>; label: string }) {
  if (parts.length === 0) return null;
  return (
    <Panel title={`Parts in ${label}`}>
      <ul className={css.then}>{parts.map((part, at) => <li key={at}>{part.name}<b>{say.amount(part.quantity, part.unit)}</b></li>)}</ul>
    </Panel>
  );
}

export function FilesOf({ files, label, slug }: { files: readonly BenchFile[]; label: string; slug: string }) {
  if (files.length === 0) return null;
  return (
    <Panel title={`Files of ${label}`}>
      <ul className={css.files}>
        {files.slice(0, 8).map((file) => <li key={file.id}><Mat scale={8}><Thumb file={file} /></Mat><Link href={`/projects/${slug}/files/${file.id}`}>{titleOf(file)}</Link></li>)}
      </ul>
    </Panel>
  );
}
