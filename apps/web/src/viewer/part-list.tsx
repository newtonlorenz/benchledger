/** Every part by name: find one, light it up, hide it, or look at it alone. */
import { useDeferredValue, useEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Button, IconButton, TextField, Toggle, cx, say } from "../kit/index.js";
import css from "./part-list.module.css";
import { findEntries } from "./entries.js";
import type { Entry } from "./entries.js";
import { isFitted, sizeWords } from "./facts.js";
import type { Move, ShapeState } from "./shape-state.js";
import { sizeOf } from "./views.js";

/** Fewer than this can be read faster than searched. */
const MANY = 8;

export function PartList({ entries, state, move, board, onOnly, onAll }: { entries: readonly Entry[]; state: ShapeState; move: (move: Move) => void; board: boolean; onOnly: (id: string) => void; onAll: () => void }) {
  const [query, setQuery] = useState("");
  const found = findEntries(entries, useDeferredValue(query));
  const components = entries.filter((entry) => entry.id.startsWith("component-") && isFitted(entry.name)).length;
  return (
    <aside className={css.list} aria-label={board ? "Components" : "Parts"}>
      <header>
        <h3>{board ? say.plural(components, "component") : say.plural(entries.length, "part")}</h3>
        {state.hidden.size > 0 && <Button look="quiet" size="small" onClick={onAll}>Show all</Button>}
      </header>
      {entries.length > MANY && <TextField label="Find" hideLabel type="search" placeholder={board ? "R12 or 10k" : "Find a part"} value={query} onChange={(event) => setQuery(event.target.value)} />}
      {board && <div className={css.copper}><Toggle label="Show copper" checked={state.copper} onChange={() => move({ do: "copper" })} /></div>}
      {found.length === 0 ? <p className={css.none}>Nothing here is called that.</p> : <ul>{found.map((entry) => <Row key={entry.id} entry={entry} state={state} move={move} onOnly={onOnly} />)}</ul>}
    </aside>
  );
}

function Row({ entry, state, move, onOnly }: { entry: Entry; state: ShapeState; move: (move: Move) => void; onOnly: (id: string) => void }) {
  const row = useRef<HTMLLIElement>(null);
  const [chosen, hidden] = [state.chosen === entry.id, state.hidden.has(entry.id)];
  // Tapping the object finds its row. A row that was tapped is already in view, so nothing jumps.
  useEffect(() => {
    if (chosen) row.current?.scrollIntoView({ block: "nearest" });
  }, [chosen]);
  // Components are drawn as outlines in one colour, so a swatch would say nothing.
  const outline = entry.id.startsWith("component-");
  const detail = outline ? [entry.detail, entry.side === "bottom" ? "back" : null].filter(Boolean).join(", ") : sizeWords(sizeOf(entry.box));
  return (
    <li ref={row} className={cx(chosen && css.chosen, state.pointed === entry.id && css.pointed, hidden && css.hidden)} onPointerEnter={() => move({ do: "point", id: entry.id })} onPointerLeave={() => move({ do: "point", id: null })}>
      <button type="button" className={css.name} aria-pressed={chosen} onClick={() => move({ do: "choose", entry })} onFocus={() => move({ do: "point", id: entry.id })} onBlur={() => move({ do: "point", id: null })}>
        {!outline && <i style={{ "--part": entry.color } as React.CSSProperties} aria-hidden />}
        <span>{entry.name}<small>{detail}</small></span>
      </button>
      {chosen && !outline && <Button look="quiet" size="small" onClick={() => onOnly(entry.id)}>Only this</Button>}
      <IconButton size="small" label={`${hidden ? "Show" : "Hide"} ${entry.name}`} onClick={() => move({ do: "toggle", id: entry.id })}>{hidden ? <EyeOff /> : <Eye />}</IconButton>
    </li>
  );
}
