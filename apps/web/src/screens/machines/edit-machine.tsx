/** Adding a machine, or correcting one. Only its name matters; the rest makes answers better. */
import { useState } from "react";
import { Plus, X } from "lucide-react";
import type { LoadedSlot, MachineType, MachineView } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { Fold } from "../../flows/run-fold.js";
import { readAmount } from "../../flows/stock-units.js";
import { Button, Dialog, IconButton, Select, TextArea, TextField, say } from "../../kit/index.js";
import css from "./edit-machine.module.css";
import { EMPTY, slotsInput } from "./slots.js";
import { nextSlot } from "./state.js";

const SIZES = ["x", "y", "z"] as const;
const SIDE = { x: "Width", y: "Depth", z: "Height" };
const number = (text: string): number => readAmount(text, "mm") ?? 0;

export function EditMachine({ view, onClose, onAdded }: { view?: MachineView; onClose: () => void; onAdded?: (id: string) => void }) {
  const [name, setName] = useState(view?.item.name ?? "");
  const [type, setType] = useState<MachineType>(view?.machine.type ?? "3d_printer");
  const [size, setSize] = useState(() => Object.fromEntries(SIZES.map((side) => [side, String(view?.machine.volume?.[side] ?? "")])) as Record<(typeof SIZES)[number], string>);
  const [place, setPlace] = useState(view?.item.location ?? "");
  const [notes, setNotes] = useState(view?.item.notes ?? "");
  const [slots, setSlots] = useState<LoadedSlot[] | null>(null);
  const shown = slots ?? view?.machine.loaded ?? [];
  const save = useAct("save_stock", {
    said: ({ saved }) => `${saved[0]!.name} ${view ? "saved" : "added"}`,
    onDone: ({ saved }) => {
      onClose();
      if (!view) onAdded?.(saved[0]!.id);
    }
  });

  const typed = SIZES.filter((side) => size[side].trim());
  const badSize = typed.length > 0 && (typed.length < 3 || SIZES.some((side) => !(number(size[side]) > 0)));
  const names = shown.map((slot) => slot.slot.trim());
  const badSlots = names.some((slot, at) => !slot || names.indexOf(slot) !== at);
  const submit = (): void => {
    if (!name.trim() || badSize || badSlots || save.isPending) return;
    save.mutate({
      items: [{
        ...(view ? { item: view.item.id } : { separate: true as const }), name, kind: "machine", location: place.trim() || null, notes: notes.trim() || null,
        machine: { type, volume: typed.length ? { x: number(size.x), y: number(size.y), z: number(size.z) } : null, ...(slots ? { loaded: slotsInput(slots.map((slot) => ({ ...slot, slot: slot.slot.trim() }))) } : {}) }
      }]
    });
  };
  return (
    <Dialog
      open keepOpen onClose={onClose} title={view ? `Edit ${view.item.name}` : "Add a machine"} onSubmit={submit}
      {...(view ? {} : { intro: "A printer, a mill, a laser, a soldering station." })}
      actions={<><Button onClick={onClose}>Cancel</Button><Button type="submit" look="main" busy={save.isPending} disabled={!name.trim()}>{view ? "Save" : "Add machine"}</Button></>}
    >
      <TextField label="What do you call it?" value={name} onChange={(event) => setName(event.target.value)} autoFocus={!view} maxLength={200} />
      <Select label="Type" value={type} onChange={(event) => setType(event.target.value as MachineType)}>
        {(Object.keys(say.MACHINE) as MachineType[]).map((key) => <option key={key} value={key}>{say.MACHINE[key]}</option>)}
      </Select>
      <Fold title="Size, place and what it holds" open={view !== undefined}>
        <TextField label="Where is it?" placeholder="Main bench" value={place} onChange={(event) => setPlace(event.target.value)} maxLength={200} />
        <fieldset className={css.size}>
          <legend>How big can things be?</legend>
          <div>{SIZES.map((side) => <TextField key={side} label={SIDE[side]} inputMode="decimal" after="mm" value={size[side]} onChange={(event) => setSize({ ...size, [side]: event.target.value })} />)}</div>
          {badSize && <p role="alert">Give all three sizes in millimetres, or none.</p>}
        </fieldset>
        <fieldset className={css.slots}>
          <legend>{type === "3d_printer" ? "Spool holders, such as an AMS" : "Where bits, sheets or tools go"}</legend>
          {shown.map((slot, at) => (
            <div key={at}>
              <TextField label={`Name ${at + 1}`} hideLabel value={slot.slot} onChange={(event) => setSlots(shown.map((row, index) => (index === at ? { ...row, slot: event.target.value } : row)))} maxLength={60} problem={names.indexOf(slot.slot.trim()) !== at && slot.slot.trim() ? "There is already one with this name" : null} />
              <IconButton label={`Remove ${slot.slot || `number ${at + 1}`}`} onClick={() => setSlots(shown.filter((_, index) => index !== at))}><X /></IconButton>
            </div>
          ))}
          <Button look="quiet" size="small" icon={<Plus />} onClick={() => setSlots([...shown, { slot: nextSlot(names, type), ...EMPTY }])}>{type === "3d_printer" && !shown.length ? "Add a spool holder" : `Add ${nextSlot(names, type)}`}</Button>
        </fieldset>
        <TextArea label="Anything to remember about it" placeholder="0.4 mm nozzle, textured plate" value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} />
      </Fold>
    </Dialog>
  );
}
