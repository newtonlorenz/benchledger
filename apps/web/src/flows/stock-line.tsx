/** One line of the list as it was understood, and the fields to put it right. */
import { useEffect, useRef, useState } from "react";
import { Pencil, TriangleAlert } from "lucide-react";
import type { ItemKind } from "@benchledger/core/contract";
import { Button, Choice, Select, Tape, TextField, say } from "../kit/index.js";
import { readRough, roughText } from "./stock-draft.js";
import { SuggestField, UnitField } from "./stock-fields.js";
import { amountOf } from "./stock-plan.js";
import type { Fix, Planned, Way } from "./stock-plan.js";
import css from "./stock-lines.module.css";

const WAYS: { value: Way; label: string }[] = [{ value: "add", label: "Add to it" }, { value: "count", label: "That is all there is" }, { value: "separate", label: "Keep it apart" }];

interface LineProps {
  planned: Planned;
  places: readonly string[];
  editing: boolean;
  onEdit: () => void;
  onFix: (fix: Fix) => void;
  onDone: () => void;
}

export function PlannedLine({ planned, places, editing, onEdit, onFix, onDone }: LineProps) {
  const { line, target, way, says, asks, problem } = planned;
  const button = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    // Back to where the finger or the keyboard was.
    if (wasEditing.current && !editing) button.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  /** The question goes away with its answer, so the keyboard moves to the line itself. */
  const answer = (fix: Fix): void => {
    onFix(fix);
    button.current?.focus();
  };
  // The column is narrow on a phone, so "0.5 bottles" may take two lines.
  const amount = amountOf(line)?.replaceAll("\u00a0", " ");
  const look = problem ?? asks;
  return (
    <li className={css.line} data-look={look ? true : undefined}>
      {editing ? <FixLine planned={planned} places={places} onFix={onFix} onDone={onDone} /> : (
        <button ref={button} type="button" onClick={onEdit}>
          {amount ? <b>{target && way === "add" && !line.level ? `+ ${amount}` : amount}</b> : <i>{!target && line.kind !== "tool" && line.kind !== "machine" && "Not counted"}</i>}
          <span>
            <span className={css.name}>{line.name || "No name"}</span>
            <small>{look ? <><TriangleAlert aria-hidden /> {look}</> : says}</small>
          </span>
          {(line.place || target?.location) && <Tape size="small">{line.place || target?.location}</Tape>}
          <Pencil aria-hidden />
          <span className="visually-hidden">Change</span>
        </button>
      )}
      {asks && !editing && (
        <div className={css.answers}>
          <Button size="small" data-answer onClick={() => answer({ name: line.name.replace(/\s+\d+$/u, ""), amount: line.maybe })}>Yes, {say.amount(line.maybe!, "pcs")}</Button>
          <Button size="small" onClick={() => answer({ maybe: null })}>No, just the name</Button>
        </div>
      )}
    </li>
  );
}

function FixLine({ planned: { line, matches, target, way, unread, problem }, places, onFix, onDone }: Omit<LineProps, "editing" | "onEdit">) {
  // "3 rolls" of something kept in pieces: ask for pieces, and start empty because 3 is not the answer.
  const [clash] = useState(problem !== null && target !== null && !unread);
  const [amount, setAmount] = useState(unread ?? (line.amount === null || clash ? "" : roughText(line.amount, line.about)));
  const [unit, setUnit] = useState(clash ? target!.unit : line.unit);
  const group = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // In braces, because browsers now answer with a promise and React would take that for a clean-up.
    group.current?.scrollIntoView({ block: "nearest" });
  }, []);
  const change = (text: string, next: string): void => {
    setAmount(text);
    setUnit(next);
    const read = readRough(text, next);
    onFix({ amount: read?.value ?? null, about: read?.about ?? false, unit: next, unread: read ? null : text.trim() || null });
  };
  const unsure = matches.length > 1 && !target;
  return (
    <div
      ref={group}
      className={css.fix}
      role="group"
      aria-label={`Change ${line.name}`}
      onKeyDown={(event) => {
        // While composing, Enter and Escape are about the word.
        if (event.nativeEvent.isComposing || (event.key !== "Escape" && !(event.key === "Enter" && event.target instanceof HTMLInputElement))) return;
        // Otherwise they would save the whole list, or close it.
        event.preventDefault();
        if (event.key === "Escape" || !unread) onDone();
      }}
    >
      {problem && !unread && <p><TriangleAlert aria-hidden /> {problem}</p>}
      <TextField label="Name" className={css.whole} value={line.name} onChange={(event) => onFix({ name: event.target.value })} maxLength={200} autoFocus={!line.name} data-answer={line.name ? undefined : true} />
      <TextField
        label="How many"
        inputMode="decimal"
        value={amount}
        placeholder={target ? "" : "Not counted"}
        problem={unread ? "Type a number, or “about 200”." : null}
        autoFocus={Boolean(line.name) && !unsure}
        data-answer={line.name && !unsure ? true : undefined}
        onFocus={(event) => event.target.select()}
        onChange={(event) => change(event.target.value, unit)}
      />
      <UnitField value={unit} onChange={(next) => change(amount, next)} />
      <SuggestField label="Place" className={target ? css.whole : undefined} options={places} value={line.place ?? ""} hint={target?.location && !line.place ? `Stays in ${target.location}.` : null} onChange={(event) => onFix({ place: event.target.value.trimStart() })} />
      {!target && <Select label="Kind" value={line.kind} onChange={(event) => onFix({ kind: event.target.value as ItemKind })}>{Object.entries(say.KIND).map(([kind, said]) => <option key={kind} value={kind}>{said}</option>)}</Select>}
      {matches.length > 1 && way !== "separate" && (
        <Select label="Which one" className={css.whole} autoFocus={unsure} data-answer={unsure || undefined} value={target?.id ?? ""} onChange={(event) => onFix({ use: event.target.value })}>
          {!target && <option value="">Choose</option>}
          {matches.map((item) => <option key={item.id} value={item.id}>{[item.name, item.location ?? "no place", say.stock(item)].join(", ")}</option>)}
        </Select>
      )}
      {matches.length > 0 && <Choice label="It is in stock already" className={css.whole} value={way} options={WAYS} onChange={(next) => onFix({ way: next })} />}
      <Button size="small" onClick={onDone} disabled={unread !== null}>Done</Button>
    </div>
  );
}
