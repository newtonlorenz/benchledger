/** What is worth knowing next time: decisions and why, measurements, problems, lessons, and the rest. */
import { useLocation, useSearchParams } from "wouter";
import { NotebookPen, Plus } from "lucide-react";
import { NOTE_TYPES } from "@benchledger/core/contract/entities";
import type { NoteType } from "@benchledger/core/contract";
import { useFlow } from "../../flows/index.js";
import { Button, Choice, Empty, IconButton, Panel, TextField, cx } from "../../kit/index.js";
import { NoteRow } from "./notes-row.js";
import { GROUPS, TITLE, filterNotes, withHistory } from "./notes-state.js";
import { Measurements } from "./notes-table.js";
import css from "./notes.module.css";
import { TabPage } from "./tab.js";
import type { ProjectTab } from "./tab.js";

/** Fewer notes than this are quicker to read than to search. */
const SEARCH_FROM = 5;
const KINDS_FROM = 9;

const NotesTab: ProjectTab = ({ project, open }) => {
  const flow = useFlow();
  const [address, setAddress] = useSearchParams();
  const [, go] = useLocation();
  const { notes } = project;
  const add = (type?: NoteType): void => flow.open("note", { projectId: project.id, ...(type ? { type } : {}) });
  if (notes.length === 0) {
    return (
      <TabPage project={project} title="Notes">
        <Panel><Empty icon={<NotebookPen aria-hidden />} title="Nothing written down yet" action={<Button onClick={() => add()}>Write the first note</Button>}>
          A decision and its reason, a measurement, what you learned: whatever you want to know next time.
        </Empty></Panel>
      </TabPage>
    );
  }

  const asked = address.get("type") as NoteType | null;
  const type = asked && NOTE_TYPES.includes(asked) ? asked : null;
  const query = address.get("q") ?? "";
  // A link to a replaced note has to show it.
  const openIsOld = notes.some((note) => note.id === open && note.supersededBy);
  const replaced = openIsOld || address.get("replaced") === "1";
  const old = notes.filter((note) => note.supersededBy).length;
  const current = notes.length - old;
  const set = (key: string, value: string | null): void =>
    setAddress((last) => {
      const next = new URLSearchParams(last);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace: true });

  const shown = withHistory(filterNotes(notes, { type, query, replaced }));
  const facts = shown.filter((note) => note.type === "fact");
  const words = shown.length - facts.length;
  const kinds = NOTE_TYPES.filter((kind) => notes.some((note) => note.type === kind && (replaced || !note.supersededBy)));

  return (
    <TabPage project={project} title="Notes">
      <div className={css.tools}>
        {(current >= SEARCH_FROM || type || query) && (
          <search>
            {(current >= KINDS_FROM || type) && kinds.length > 1 && (
              <Choice
                label="Which notes" hideLabel value={type ?? "all"} onChange={(value) => set("type", value === "all" ? null : value)} className={css.kinds!}
                options={[{ value: "all", label: "All" }, ...[...GROUPS.map((group) => group.type), "fact" as const].filter((kind) => kinds.includes(kind)).map((kind) => ({ value: kind, label: TITLE[kind] }))]}
              />
            )}
            <TextField label="Search these notes" hideLabel type="search" placeholder="Search these notes" value={query} onChange={(event) => set("q", event.target.value)} className={css.search} />
          </search>
        )}
        <Button icon={<Plus aria-hidden />} onClick={() => add(type ?? undefined)}>Add a note</Button>
      </div>
      {shown.length === 0 && <Panel><Empty title="No note matches" action={<Button onClick={() => setAddress({}, { replace: true })}>Show all notes</Button>} /></Panel>}
      <div className={cx(css.columns, facts.length > 0 && words > 0 && css.two)}>
        {facts.length > 0 && <Measurements facts={facts} open={open} onAdd={() => add("fact")} />}
        {words > 0 && (
          <div className={css.words}>
            {GROUPS.map((group) => {
              const mine = shown.filter((note) => note.type === group.type);
              return mine.length > 0 && (
                <Panel key={group.type} title={group.title} count={mine.length > 2 ? mine.length : undefined} flush action={<IconButton label={group.add} onClick={() => add(group.type)}><Plus /></IconButton>}>
                  <ul>{mine.map((note) => <NoteRow key={note.id} note={note} project={project} open={note.id === open} />)}</ul>
                </Panel>
              );
            })}
          </div>
        )}
      </div>
      {old > 0 && <div className={css.quiet}><Button look="quiet" aria-expanded={replaced} onClick={() => (openIsOld ? go(`/projects/${project.slug}/notes`) : set("replaced", replaced ? null : "1"))}>{replaced ? "Hide replaced notes" : `Show ${old} replaced`}</Button></div>}
    </TabPage>
  );
};
export default NotesTab;
