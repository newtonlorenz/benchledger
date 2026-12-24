/** What gets a label: places are tapped on and off, things are found by name. */
import { useMemo, useState } from "react";
import { Check, Plus, X } from "lucide-react";
import type { Item } from "@benchledger/core/contract";
import { byName, nameKey } from "../../flows/stock-names.js";
import { Button, Tape, TextField } from "../../kit/index.js";
import { search } from "./find.js";
import type { Place } from "./find.js";
import type { Labelled } from "./label-address.js";
import css from "./labels.module.css";

type Thing = Extract<Labelled, { kind: "item" }>;

interface PickerProps {
  chosen: readonly Labelled[];
  items: readonly Item[];
  places: readonly Place[];
  onChange: (chosen: Labelled[]) => void;
}

export function LabelPicker({ chosen, items, places, onChange }: PickerProps) {
  const [text, setText] = useState("");
  const things = chosen.filter((one): one is Thing => one.kind === "item");
  const on = new Set(chosen.flatMap((one) => (one.kind === "place" ? one.name : [])));
  // A place that has just been emptied can still be on its way to a label.
  const tapes = [...new Set([...places.map((place) => place.name), ...on])].sort(byName);
  const found = useMemo(() => (text.trim() ? search(items, text).slice(0, 6) : []), [items, text]);
  const offers = found.filter((item) => !things.some((one) => one.id === item.id));

  const choosePlaces = (names: readonly string[]): void => onChange([...names.map((name) => ({ kind: "place", name }) as const), ...things]);
  /** A box that is still empty is nowhere in stock, and it needs its label first. */
  const typed = text.trim();
  const named = tapes.find((name) => nameKey(name) === nameKey(typed)) ?? typed;
  const canMake = typed.length > 1 && !on.has(named) && !items.some((item) => nameKey(item.name) === nameKey(typed));
  const make = (): void => {
    choosePlaces([...on, named]);
    setText("");
  };
  const flip = (name: string): void => choosePlaces(on.has(name) ? [...on].filter((one) => one !== name) : [...on, name]);
  const add = (item: Item): void => {
    onChange([...chosen, { kind: "item", id: item.id, name: item.name, place: item.location }]);
    setText("");
  };
  return (
    <>
      {tapes.length > 0 && (
        <section className={css.picker} aria-labelledby="labels-places">
          <header>
            <h2 id="labels-places">Places</h2>
            {tapes.length > 1 && <Button size="small" look="quiet" onClick={() => choosePlaces(on.size === tapes.length ? [] : tapes)}>{on.size === tapes.length ? "None" : `All ${tapes.length}`}</Button>}
          </header>
          <ul className={css.tapes}>
            {tapes.map((name) => <li key={name}><button type="button" aria-pressed={on.has(name)} onClick={() => flip(name)}><Tape>{name}</Tape>{on.has(name) && <Check aria-hidden />}</button></li>)}
          </ul>
        </section>
      )}
      <section className={css.picker} aria-label="Things">
        <TextField
          label={tapes.length ? "Or type a name" : "What is the label for?"} autoCorrect="off" spellCheck={false} placeholder="M3 nut" value={text} onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (offers[0]) add(offers[0]);
            else if (canMake) make();
          }}
        />
        {(offers.length > 0 || canMake) && (
          <ul className={css.offers}>
            {offers.map((item) => <li key={item.id}><button type="button" onClick={() => add(item)}><Plus aria-hidden /><span>{item.name}</span><small>{item.location ?? "No place yet"}</small></button></li>)}
            {canMake && <li><button type="button" onClick={make}><Plus aria-hidden /><span>Make a label for {named}</span></button></li>}
          </ul>
        )}
        {typed.length > 1 && offers.length === 0 && !canMake && <p className={css.quiet}>That one has its label already.</p>}
        {things.length > 0 && (
          <ul className={css.chosen} aria-label="Things that get a label">
            {things.map((one) => <li key={one.id}><span>{one.name}</span><button type="button" aria-label={`No label for ${one.name}`} onClick={() => onChange(chosen.filter((other) => other !== one))}><X aria-hidden /></button></li>)}
          </ul>
        )}
      </section>
    </>
  );
}
