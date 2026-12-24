/** Typing or pasting many things, one per line. */
import { useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { TriangleAlert } from "lucide-react";
import type { Item } from "@benchledger/core/contract";
import { useAct } from "../api/hooks.js";
import { placesOf } from "../screens/stock/find.js";
import { askWhere, putAwayHref, told, useShowAdded, useStock } from "../screens/stock/use-stock.js";
import { Button, TextArea, say } from "../kit/index.js";
import type { Next } from "../kit/index.js";
import { PlaceField } from "./stock-fields.js";
import { PlannedLine } from "./stock-line.js";
import { nameKey } from "./stock-names.js";
import { parseLines } from "./stock-parse.js";
import type { Line } from "./stock-parse.js";
import { plan, sayAdded } from "./stock-plan.js";
import type { Fix } from "./stock-plan.js";
import { LAST_PLACE, remember, unfinished } from "./stock-remember.js";
import css from "./stock-lines.module.css";

/** One way to fill the dialog. */
export interface Way {
  content: ReactNode;
  actions: ReactNode;
  onSubmit: () => void;
  /** Something was typed that a stray click must not throw away. */
  keepOpen: boolean;
}

interface Typed {
  text: string;
  place: string;
  /** Corrections, by the key of their line. */
  fixes: Record<string, Fix>;
}
const NOTHING: Typed = { text: "", place: "", fixes: {} };
const KEPT = "list";

/** Twenty lines typed on a phone survive a reload and a dialog closed by accident. */
function readKept(): Typed {
  try {
    return { ...NOTHING, ...(JSON.parse(unfinished.read(KEPT) ?? "{}") as Partial<Typed>) };
  } catch {
    return NOTHING;
  }
}

/** What to do next with what was just saved. */
function nextFor(saved: readonly Item[]): Next | null {
  const homeless = saved.filter((item) => !item.location && item.kind !== "machine");
  if (saved.length > 1 && homeless.length > 0) return { label: askWhere(homeless.length), href: putAwayHref(homeless) };
  return saved.length === 1 ? { label: "Show", href: `/stock/${saved[0]!.id}` } : null;
}

export function useStockList({ name, onClose }: { name: string | undefined; onClose: () => void }): Way & { first: Line | undefined; drop: (line: Line) => void } {
  // One thing looked up elsewhere is not part of the list that was being typed.
  const own = name === undefined;
  const [typed, setTyped] = useState<Typed>(() => (own ? readKept() : { ...NOTHING, text: name }));
  const [editing, setEditing] = useState<string | null>(null);
  const showAdded = useShowAdded();
  const { items } = useStock();
  const known = useMemo(() => ({ places: placesOf(items).map((one) => one.name), names: new Set(items.map((item) => nameKey(item.name))) }), [items]);
  const { text, fixes } = typed;
  const place = typed.place.trim();
  const rows = useMemo(() => plan(parseLines(text, known), new Map(Object.entries(fixes)), items, place || null), [text, known, fixes, items, place]);
  const inputs = rows.flatMap((row) => row.input ?? []);
  const unclear = rows.findIndex((row) => row.problem);
  const look = rows.filter((row) => row.problem || row.asks).length;
  /** What the button saves, once the lines with a problem are put right. */
  const due = rows.filter((row) => row.input || row.problem).length;
  const list = useRef<HTMLUListElement>(null);
  /** To where one line is put right: its question, or the field that is wrong. */
  const lead = (at: number): void => {
    const { line: { key }, problem } = rows[at]!;
    // Drawn at once, so that there is something to lead to.
    flushSync(() => setEditing(problem ? key : null));
    const line = list.current?.children[at];
    line?.querySelector<HTMLElement>("[data-answer]")?.focus();
    line?.scrollIntoView({ block: "nearest" });
  };

  const change = (part: Partial<Typed>): void => {
    const next = { ...typed, ...part };
    setTyped(next);
    if (own) unfinished.keep(KEPT, JSON.stringify(next));
  };
  const save = useAct("save_stock", {
    said: ({ saved, notes }, { items: sent }) => told(saved.length === 1 ? sayAdded(saved[0]!, sent[0]!) : `${say.plural(saved.length, "thing")} saved`, notes),
    next: ({ saved }) => nextFor(saved),
    onDone: ({ saved }) => {
      showAdded(saved);
      if (own) unfinished.keep(KEPT, "");
      if (place && rows.some((row) => row.input?.location === place)) remember(LAST_PLACE, place);
      onClose();
    }
  });

  const content = (
    <div className={css.list}>
      <div className={css.typing}>
        <TextArea
          label="What do you have? One thing per line"
          value={text}
          onChange={(event) => change({ text: event.target.value })}
          placeholder={"50 M3x12 screws, drawer 4\nhalf a spool PETG black\nsoldering iron"}
          rows={5}
          autoFocus
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) event.currentTarget.form?.requestSubmit();
          }}
        />
        <PlaceField label="Where do they go?" options={known.places} value={typed.place} onPlace={(next) => change({ place: next })} hint="Used for every line that names no place." />
      </div>
      <section aria-labelledby="stock-read">
        <header>
          <h2 id="stock-read">{rows.length ? `Understood as ${say.plural(rows.length, "thing")}` : "How it is understood"}</h2>
          {look > 0 && <Button size="small" icon={<TriangleAlert />} onClick={() => lead(rows.findIndex((row) => row.problem || row.asks))}>{look} to look at</Button>}
        </header>
        {rows.length === 0 ? (
          <p className={css.nothing}>Every line shows up here as you type, and you can correct it before it is saved. A line such as <b>Drawer 4:</b> puts everything below it there.</p>
        ) : (
          <ul ref={list}>
            {rows.map((row) => (
              <PlannedLine
                key={row.line.key}
                planned={row}
                places={known.places}
                editing={editing === row.line.key}
                onEdit={() => setEditing(row.line.key)}
                onDone={() => setEditing(null)}
                onFix={(fix) => change({ fixes: { ...fixes, [row.line.key]: { ...fixes[row.line.key], ...fix } } })}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
  return {
    content,
    actions: <Button type="submit" look="main" busy={save.isPending} disabled={due === 0}>{due > 1 ? `Save ${due} things` : "Save"}</Button>,
    onSubmit: () => {
      if (unclear >= 0) lead(unclear);
      else if (inputs.length && !save.isPending) save.mutate({ items: inputs });
    },
    keepOpen: text.trim() !== "",
    first: rows[0]?.line,
    // Saved with its details, so it must not be offered again.
    drop: ({ key }) => {
      const lines = text.split("\n");
      const at = lines.indexOf(key.slice(0, key.lastIndexOf("#")));
      change({ text: lines.toSpliced(at, at < 0 ? 0 : 1).join("\n") });
    }
  };
}
