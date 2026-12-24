import { useState } from "react";
import { Link } from "wouter";
import type { Note, ProjectDetail } from "@benchledger/core/contract";
import { Button, Markdown, When, Who } from "../../kit/index.js";
import { NoteMenu, useShown } from "./notes-menu.js";
import css from "./notes.module.css";
import { fold } from "./overview-state.js";

export function NoteRow({ note, project, open }: { note: Note; project: ProjectDetail; open: boolean }) {
  const [all, setAll] = useState(open);
  const place = useShown<HTMLLIElement>(open);
  const start = note.body && !all ? fold(note.body, 700) : null;
  const successor = note.supersededBy ? project.notes.find((other) => other.id === note.supersededBy) : undefined;
  return (
    <li ref={place} className={css.note} data-open={open || undefined} data-old={note.supersededBy ? true : undefined}>
      <div className={css.text}>
        <h3>{note.title}</h3>
        {note.body && <Markdown>{start ?? note.body}</Markdown>}
        {start && <Button look="quiet" size="small" className={css.unfold!} onClick={() => setAll(true)}>Show all of it</Button>}
        <p className={css.foot}>
          <Who actor={note.author} size="small" />
          <When at={note.createdAt} />
          <About note={note} project={project} />
          {note.tags.map((tag) => <span key={tag}>#{tag}</span>)}
          {note.supersededBy && <span>Replaced{successor ? ` by "${successor.title}"` : ""}</span>}
        </p>
      </div>
      <NoteMenu note={note} />
    </li>
  );
}

/** The version, the print or the stock item a note is about, by name. */
function About({ note, project }: { note: Note; project: ProjectDetail }) {
  const base = `/projects/${project.slug}`;
  const version = project.versions.find((row) => row.id === note.versionId);
  const run = project.runs.find((row) => row.id === note.runId);
  const item = project.needs.find((need) => need.itemId === note.itemId)?.name ?? note.itemId;
  return (
    <>
      {version && <Link href={`${base}/versions/${version.id}`}>{version.label}</Link>}
      {run && <Link href={`${base}/runs/${run.id}`}>{run.title}</Link>}
      {note.itemId && <Link href={`/go/${note.itemId}`}>{item}</Link>}
    </>
  );
}
