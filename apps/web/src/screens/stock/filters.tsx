/** The question at the top of the list: search words, and the few filters that matter. */
import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { useSearchParams } from "wouter";
import type { Item, ItemKind } from "@benchledger/core/contract";
import { Button, IconButton, Select, cx, say } from "../../kit/index.js";
import { KINDS, categoriesOf, readFilters, writeFilters } from "./find.js";
import type { Filters, Place, State } from "./find.js";
import css from "./filters.module.css";

/** Filters live in the address, so a list can be shared, bookmarked and returned to. */
export function useFilters(): [Filters, (change: Partial<Filters>) => void] {
  const [params, setParams] = useSearchParams();
  const saved = useMemo(() => readFilters(params), [params]);
  // Typing answers at once; the address follows when the typing pauses, because browsers limit how often it may change.
  const [text, setText] = useState(saved.text);
  const written = useRef(saved.text);
  useEffect(() => {
    if (saved.text === written.current) return;
    written.current = saved.text;
    setText(saved.text);
  }, [saved.text]);
  useEffect(() => {
    if (text === written.current) return;
    const timer = window.setTimeout(() => {
      written.current = text;
      setParams((now) => writeFilters(now, { text }), { replace: true });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [text, setParams]);

  const change = ({ text: typed, ...rest }: Partial<Filters>): void => {
    if (typed !== undefined) setText(typed);
    if (Object.keys(rest).length === 0) return;
    written.current = typed ?? text;
    setParams((now) => writeFilters(now, { ...rest, text: typed ?? text }), { replace: true });
  };
  return [useMemo(() => ({ ...saved, text }), [saved, text]), change];
}

export function SearchField({ value, onChange, onEnter, onDown, autoFocus, focused }: { value: string; onChange: (text: string) => void; onEnter: () => void; onDown: () => void; autoFocus: boolean; /** Somebody was sent here to look for something. */ focused: boolean }) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focused) field.current!.focus();
  }, [focused]);
  return (
    <div className={css.search}>
      <Search aria-hidden />
      <input
        ref={field} type="search" aria-label="Search stock" placeholder="What are you looking for?" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search" autoFocus={autoFocus}
        value={value} onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            onDown();
          }
          if (event.key === "Enter") onEnter();
          if (event.key === "Escape" && value) {
            event.preventDefault();
            onChange("");
          }
        }}
      />
      {value && <IconButton label="Clear search" onClick={() => { onChange(""); field.current?.focus(); }}><X /></IconButton>}
    </div>
  );
}

const STATE: Record<State, string> = { low: "Low or out", on_order: "On its way" };

interface FilterBarProps {
  filters: Filters;
  onChange: (change: Partial<Filters>) => void;
  /** Everything, for the choices. */
  items: readonly Item[];
  places: readonly Place[];
  /** How many there are of each, for the numbers on the buttons. */
  counts: Record<State, number>;
}

export function FilterBar({ filters, onChange, items, places, counts }: FilterBarProps) {
  return (
    <div className={css.bar} role="group" aria-label="Show only">
      {(Object.keys(STATE) as State[]).map((state) => {
        const on = filters.state === state;
        if (counts[state] === 0 && !on) return null;
        return <Button key={state} aria-pressed={on} className={css.state!} onClick={() => onChange({ state: on ? null : state })}>{STATE[state]} <b>{counts[state]}</b></Button>;
      })}
      {(places.length > 0 || filters.place !== null) && (
        <PlacePick value={filters.place} onChange={(place) => onChange({ place })} options={places} extra={items.some((item) => !item.location)} />
      )}
      <WhatPick filters={filters} onChange={onChange} items={items} />
    </div>
  );
}

const ANY = "\u0000any";

/** What sort of thing: a kind, or a category somebody made up. */
function WhatPick({ filters: { kind, category }, onChange, items }: Pick<FilterBarProps, "filters" | "onChange" | "items">) {
  const categories = useMemo(() => categoriesOf(items), [items]);
  const kinds = useMemo(() => KINDS.filter((one) => items.some((item) => item.kind === one)), [items]);
  const known = category === null || category === "" || categories.some((one) => one.name === category);
  const chosen = kind ?? (category === null ? ANY : `=${category}`);
  if (kinds.length < 2 && categories.length === 0 && chosen === ANY) return null;
  return (
    <Select
      label="What" hideLabel className={cx(css.pick, chosen !== ANY && css.picked)} value={chosen}
      onChange={({ target: { value } }) => onChange(value.startsWith("=") ? { kind: null, category: value.slice(1) } : { kind: value === ANY ? null : (value as ItemKind), category: null })}
    >
      <option value={ANY}>Everything</option>
      <optgroup label="Kinds">{kinds.map((one) => <option key={one} value={one}>{say.KINDS[one]}</option>)}</optgroup>
      {(categories.length > 0 || !known) && (
        <optgroup label="Categories">
          {!known && <option value={`=${category}`}>{category}</option>}
          {categories.map((one) => <option key={one.name} value={`=${one.name}`}>{one.name} ({one.count})</option>)}
        </optgroup>
      )}
      {category === "" && <option value="=">No category yet</option>}
    </Select>
  );
}

function PlacePick({ value, onChange, options, extra }: { value: string | null; onChange: (value: string | null) => void; options: readonly Place[]; extra: boolean }) {
  // An address may name a place in other words than the list does; it still has to show as chosen.
  const known = value === null || value === "" || options.some((option) => option.name === value);
  return (
    <Select label="Place" hideLabel className={cx(css.pick, value !== null && css.picked)} value={value ?? ANY} onChange={(event) => onChange(event.target.value === ANY ? null : event.target.value)}>
      <option value={ANY}>Any place</option>
      {!known && <option value={value!}>{value}</option>}
      {options.map((option) => <option key={option.name} value={option.name}>{option.name} ({option.count})</option>)}
      {(extra || value === "") && <option value="">No place yet</option>}
    </Select>
  );
}
