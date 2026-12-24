/** Fields shared by the ways to add stock. */
import { useId } from "react";
import type { ComponentProps } from "react";
import { Select, Tape, TextField } from "../kit/index.js";
import { LAST_PLACE, recall } from "./stock-remember.js";
import { COMMON_UNITS } from "./stock-units.js";
import css from "./stock.module.css";

/** Free text that offers what is in use already, so the same drawer keeps one name. */
export function SuggestField({ options, ...rest }: { options: readonly string[] } & ComponentProps<typeof TextField>) {
  const id = useId();
  return (
    <>
      <TextField maxLength={200} autoCapitalize="sentences" {...rest} list={id} />
      <datalist id={id}>{options.map((option) => <option key={option} value={option} />)}</datalist>
    </>
  );
}

/** Where things go. The last place is a tag to tap: filled in, it would send things to a drawer nobody meant. */
export function PlaceField({ value, onPlace, ...rest }: { value: string; onPlace: (place: string) => void } & Omit<ComponentProps<typeof SuggestField>, "onChange">) {
  const last = recall(LAST_PLACE);
  return (
    <div className={css.place}>
      <SuggestField {...rest} value={value} onChange={(event) => onPlace(event.target.value)} />
      {last && !value && <p>Last time: <button type="button" onClick={() => onPlace(last)}><Tape size="small">{last}</Tape></button></p>}
    </div>
  );
}

export function UnitField({ value, label = "Unit", onChange }: { value: string; label?: string; onChange: (unit: string) => void }) {
  const units: readonly string[] = (COMMON_UNITS as readonly string[]).includes(value) ? COMMON_UNITS : [value, ...COMMON_UNITS];
  return (
    <Select label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      {units.map((unit) => <option key={unit}>{unit}</option>)}
    </Select>
  );
}
