/** "What is in AMS 2?": pick it from stock, and that is all. The name of the place is changed further down. */
import { useDeferredValue, useState } from "react";
import { PackagePlus, Search } from "lucide-react";
import type { Item, ItemKind, LoadedSlot, MachineType, MachineView } from "@benchledger/core/contract";
import { useOp } from "../../api/hooks.js";
import { useFlow } from "../../flows/index.js";
import { Button, Dialog, Problem, Tape, TextField, Waiting, say } from "../../kit/index.js";
import { Inside } from "./inside.js";
import css from "./slot-dialog.module.css";
import { EMPTY, isEmpty, useSlots } from "./slots.js";
import { colourOf, onSpool } from "./state.js";

/** What usually goes into each kind of machine, shown before anything is typed. */
const HOLDS: Record<MachineType, ItemKind> = { "3d_printer": "material", cnc: "tool", laser: "material", electronics: "consumable", sewing: "material", other: "material" };

export function SlotDialog({ view, slot, isNew, onClose }: { view: MachineView; slot: string; isNew: boolean; onClose: () => void }) {
  const [words, setWords] = useState("");
  const [name, setName] = useState(slot);
  const flow = useFlow();
  const { save, busy } = useSlots(view, onClose);
  const slots = view.machine.loaded;
  const current = slots.find((row) => row.slot === slot);
  const wanted = useDeferredValue(words.trim());
  const query = useOp("find_stock", wanted ? { queries: [wanted], limit: 30 } : { kind: HOLDS[view.machine.type], limit: 200 });
  const listed = (query.data?.results[0]?.items ?? []).filter((item) => item.kind !== "machine");
  // A printer takes spools. Sheets and boards are materials too, but come after.
  const found = view.machine.type === "3d_printer" && !wanted ? [...listed.filter(onSpool), ...listed.filter((item) => !onSpool(item))] : listed;

  const taken = name.trim() !== slot && slots.some((row) => row.slot === name.trim());
  const put = (inside: Omit<LoadedSlot, "slot">): void => {
    const next = { ...inside, slot: name.trim() || slot };
    if (!taken) save(current ? slots.map((row) => (row === current ? next : row)) : [...slots, next]);
  };
  const where = (item: Item): string | undefined => slots.find((row) => row.itemId === item.id && row.slot !== slot)?.slot;
  return (
    <Dialog open onClose={onClose} title={isNew ? "What is loaded?" : `What is in ${slot}?`} intro={current && !isEmpty(current) ? `Now ${current.label}.` : undefined}>
      {isNew && <TextField label="What do you call this place?" value={name} onChange={(event) => setName(event.target.value)} problem={taken ? "There is already one with this name" : null} maxLength={60} />}
      <TextField label="Search your stock" hideLabel={!isNew} type="search" placeholder="Search your stock" value={words} onChange={(event) => setWords(event.target.value)} after={<Search aria-hidden className={css.icon} />} />
      <ul className={css.choices} aria-label="Stock" aria-busy={busy || query.isFetching}>
        {current && !isEmpty(current) && !wanted && <li><button type="button" disabled={busy} onClick={() => put(EMPTY)}><Inside empty /><span><b>Nothing, it is empty</b></span></button></li>}
        {found.map((item) => (
          <li key={item.id}>
            <button type="button" disabled={busy} aria-current={item.id === current?.itemId || undefined} onClick={() => put({ itemId: item.id, label: item.name, color: colourOf(item) })}>
              <Inside item={item} />
              <span><b>{item.name}</b><small>{item.id === current?.itemId ? "In here now" : where(item) ? `Also in ${where(item)}` : say.stock(item)}</small></span>
              {item.location && <Tape size="small">{item.location}</Tape>}
            </button>
          </li>
        ))}
        {wanted && <li><button type="button" disabled={busy} onClick={() => put({ itemId: null, label: wanted, color: colourOf({ name: wanted, specs: {} }) })}><Inside color={colourOf({ name: wanted, specs: {} })} /><span><b>{wanted}</b><small>Not from stock, so nobody keeps count</small></span></button></li>}
      </ul>
      {query.error ? <Problem error={query.error} onRetry={() => void query.refetch()} /> : query.isPending && <Waiting rows={4} />}
      {query.data && found.length === 0 && (
        <p className={css.nothing}>
          {wanted ? `Nothing in stock matches "${wanted}".` : "There is nothing in stock to load yet."}
          <Button size="small" icon={<PackagePlus />} onClick={() => { onClose(); flow.open("stock", wanted ? { name: wanted } : {}); }}>Add it to stock</Button>
        </p>
      )}
      {!isNew && current && (
        <details className={css.rename}>
          <summary>Rename or remove {slot}</summary>
          <div>
            <TextField label="What do you call this place?" value={name} onChange={(event) => setName(event.target.value)} problem={taken ? "There is already one with this name" : null} maxLength={60} />
            <Button disabled={!name.trim() || name.trim() === slot || taken} busy={busy} onClick={() => put(current)}>Rename</Button>
            <Button look="danger" busy={busy} onClick={() => save(slots.filter((row) => row !== current))}>Remove</Button>
          </div>
        </details>
      )}
    </Dialog>
  );
}
