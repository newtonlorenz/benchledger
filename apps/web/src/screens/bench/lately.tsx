/** Who did what. Every line can be taken back, which is why nothing here asks "are you sure?". */
import { Link } from "wouter";
import { ChevronDown } from "lucide-react";
import type { Activity, ActivityDetail } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { Button, Empty, Panel, When, Who, cx, say } from "../../kit/index.js";
import { useShown } from "../project/notes-menu.js";
import css from "./lately.module.css";
import marks from "./marked.module.css";

type Entry = Activity & Partial<Pick<ActivityDetail, "changes">>;

/** Where a line leads: the thing it is about, while it still exists. */
function placeOf(entry: Entry): string | null {
  if (entry.undoneAt || entry.op === "remove" || entry.changes?.[0]?.startsWith("Removed ")) return null;
  const id = entry.refs[0] ?? entry.projectId;
  return id ? `/go/${id}` : null;
}

/** "Added clamp.stl" with only "New file: clamp.stl" under it would be the same thing twice. */
const tellsMore = (changes: readonly string[]): boolean => changes.length > 1 || (changes.length === 1 && !/^(New|Removed) /u.test(changes[0]!));

/** A line that knows what was changed unfolds it. The others lead to the thing itself. `named` is the one an address points at. */
export function ActivityRows({ activity, named = null }: { activity: readonly Entry[]; named?: string | null }) {
  return <ul className={css.rows}>{activity.map((entry) => <Row key={entry.id} entry={entry} marked={entry.id === named} />)}</ul>;
}

function Row({ entry, marked }: { entry: Entry; marked: boolean }) {
  const row = useShown<HTMLLIElement>(marked);
  // An undo is not undoable itself, but what it undid can be done again.
  const undid = entry.op === "undo" && !entry.undoable && !entry.undoneAt;
  const undo = useAct("undo", { said: (output) => say.takenBack(output.summary), undone: !undid });
  const place = placeOf(entry);
  const summary = say.takenBack(entry.summary);
  const back = undid ? "Redo" : "Undo";
  return (
    <li ref={row} className={cx(marked && marks.marked)} aria-current={marked || undefined} data-undone={entry.undoneAt ? true : undefined}>
      <span className={css.who}><Who actor={entry.actor} size="small" /></span>
      {entry.changes && tellsMore(entry.changes) ? (
        <details className={css.said} open={marked}>
          <summary><span>{summary}</span><ChevronDown aria-hidden /></summary>
          <ul>{entry.changes.map((change, at) => <li key={at}>{change}</li>)}</ul>
          {place && <Link href={place}>Open it</Link>}
        </details>
      ) : <p className={css.said}>{place ? <Link href={place}>{summary}</Link> : summary}</p>}
      <span className={css.when}>{!entry.undoneAt ? <When at={entry.at} /> : "Undone"}</span>
      {(entry.undoable || undid) && <Button look="quiet" size="small" busy={undo.isPending} onClick={() => undo.mutate({ activity: entry.id })} aria-label={`${back}: ${summary.replace(/^Undone: /u, "")}`}>{back}</Button>}
    </li>
  );
}

export function Lately({ activity }: { activity: readonly Activity[] }) {
  if (activity.length === 0) return null;
  return <Panel title="Lately" action={<Link href="/activity" className={css.all}>All changes</Link>}><ActivityRows activity={activity.filter((entry) => !entry.undoneAt).slice(0, 3)} /></Panel>;
}
