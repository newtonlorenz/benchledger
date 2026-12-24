/** Choosing where something lives: the labels already in the shop, or a new one. */
import { useMemo, useState } from "react";
import type { Item } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { nameKey } from "../../flows/stock-names.js";
import { LAST_PLACE, remember } from "../../flows/stock-remember.js";
import { Button, Dialog, Tape, TextField, say } from "../../kit/index.js";
import type { Place } from "./find.js";
import { useMedia } from "./use-stock.js";
import css from "./places.module.css";

interface PlacePickerProps {
  /** In the order they are offered, which is by name everywhere. */
  places: readonly Place[];
  current: string | null;
  busy: boolean;
  /** Ready to type at once. Left out in a dialog, a phone shows the places instead of its keyboard. */
  typing?: boolean;
  /** Null clears the place. */
  onPick: (place: string | null) => void;
}

export function PlacePicker({ places, current, busy, typing, onPick }: PlacePickerProps) {
  const [text, setText] = useState("");
  const keyboard = useMedia("(pointer: fine)");
  const typed = text.trim();
  const offered = useMemo(() => places.filter((place) => place.name !== current && (!typed || ` ${nameKey(place.name)}`.includes(` ${nameKey(typed)}`))), [places, current, typed]);
  const pick = (place: string | null): void => {
    if (place) remember(LAST_PLACE, place);
    onPick(place);
  };
  return (
    <form
      className={css.picker}
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (typed) pick(places.find((place) => nameKey(place.name) === nameKey(typed))?.name ?? typed);
      }}
    >
      <div className={css.field}>
        <TextField label="Where does it go?" value={text} onChange={(event) => setText(event.target.value)} placeholder={places.length ? "Tap one below, or type" : "A drawer, a box, a shelf"} maxLength={200} autoCapitalize="sentences" autoFocus={typing || keyboard} />
        <Button type="submit" look="main" busy={busy} disabled={!typed}>Put it there</Button>
      </div>
      {offered.length > 0 && (
        <ul className={css.offered} aria-label="Places in use">
          {offered.map((place) => <li key={place.name}><button type="button" onClick={() => pick(place.name)} disabled={busy}><Tape>{place.name}</Tape></button></li>)}
        </ul>
      )}
      {current && !typed && <Button look="quiet" size="small" busy={busy} onClick={() => pick(null)}>It has no place any more</Button>}
    </form>
  );
}

/** Moving several things at once, or one from its row. */
export function MoveDialog({ items, places, onClose, onDone }: { items: readonly Item[]; places: readonly Place[]; onClose: () => void; onDone: () => void }) {
  const what = items.length === 1 ? items[0]!.name : say.plural(items.length, "thing");
  const save = useAct("save_stock", {
    said: (output) => movedTo(what, output.saved[0]?.location),
    onDone: () => {
      onDone();
      onClose();
    }
  });
  return (
    <Dialog open onClose={onClose} title={`Move ${what}`}>
      <PlacePicker places={places} current={items.length === 1 ? items[0]!.location : null} busy={save.isPending} onPick={(location) => save.mutate({ items: items.map((item) => ({ item: item.id, location })) })} />
    </Dialog>
  );
}

export const movedTo = (what: string, place: string | null | undefined): string => (place ? `${what} moved to ${place}` : `${what} has no place now`);
