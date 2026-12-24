/** What was learned, wherever it helps: under Recipes and lessons, at the machine and with the material. */
import type { ReactNode } from "react";
import { Link } from "wouter";
import type { Item, Learned, Note } from "@benchledger/core/contract";
import { useOp } from "../../api/hooks.js";
import { kindOf } from "../../flows/run-remembered.js";
import { Markdown, Panel, When, Who, say } from "../../kit/index.js";
import { NoteMenu, useShown } from "../project/notes-menu.js";
import css from "./lessons.module.css";

export function LessonRow({ note, marked = false }: { note: Note; /** The one the address asks for. */ marked?: boolean }) {
  const place = useShown<HTMLLIElement>(marked);
  return (
    <li ref={place} data-open={marked || undefined}>
      <div className={css.text}>
        <h3>{note.title}</h3>
        {note.body && <Markdown>{note.body}</Markdown>}
        <p className={css.foot}>
          {note.type !== "lesson" && <span>{say.NOTE[note.type]}</span>}
          <Who actor={note.author} size="small" />
          <When at={note.createdAt} />
          {note.projectId && <Link href={`/go/${note.id}`}>{note.projectName}</Link>}
        </p>
      </div>
      <NoteMenu note={note} />
    </li>
  );
}

/** What somebody learned from a whole version of a project. */
export const LearnedRow = ({ version }: { version: Learned }) => (
  <li>
    <div className={css.text}>
      <h3><Link href={`/go/${version.id}`}>{version.projectName} {version.label}</Link></h3>
      <p>{version.learned}</p>
    </div>
  </li>
);

export const LessonList = ({ children }: { children: ReactNode }) => <ul className={css.lessons}>{children}</ul>;

/** Lessons and problems about a machine, or about the kind of material an item is made of. */
export function useLessons(item: Item): readonly Note[] {
  const material = item.kind === "machine" ? null : kindOf([item.name, item.specs.material].join(" "));
  const { data } = useOp("recall", { ...(material ? { material } : { machine: item.id }), limit: 20 }, { enabled: item.kind === "machine" || material !== null });
  return data?.lessons ?? [];
}

/** For the page of a stock item: what is known about "PETG", whichever spool it was written down for. Nothing when nobody learned anything yet. */
export function LessonsAbout({ item }: { item: Item }) {
  // What was written down for this very item is among its own notes already.
  const lessons = useLessons(item).filter((note) => note.itemId !== item.id);
  if (lessons.length === 0) return null;
  return <Panel title="Lessons"><LessonList>{lessons.slice(0, 5).map((note) => <LessonRow key={note.id} note={note} />)}</LessonList></Panel>;
}
