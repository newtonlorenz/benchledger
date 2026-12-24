/** Everything about one part. The first four fields are what most people come for; the rest folds away until it has something in it. */
import { useState } from "react";
import type { ReactNode } from "react";
import { ChevronRight, Trash2 } from "lucide-react";
import type { ItemBrief, Need, OpInput, ProjectDetail } from "@benchledger/core/contract";
import { useAct, useOp } from "../../api/hooks.js";
import { Button, Dialog, TextArea, TextField, Toggle, say } from "../../kit/index.js";
import { Offers, draftOf, offersAreFine, offersFrom, packsIn } from "./parts-offers.js";
import { Alternatives, StockPicker } from "./parts-picker.js";
import { convert, normalUnit, readAmount } from "../../flows/stock-units.js";
import css from "./parts-edit.module.css";

type Line = NonNullable<OpInput<"save_project">["parts"]>[number];
const UNITS = ["pcs", "g", "m", "mm", "ml", "sheet", "roll", "set", "pack"];

export function EditPart({ project, need, onClose }: { project: ProjectDetail; need: Need; onClose: () => void }) {
  // Kept as it was when the dialog opened: only what the person changes is sent, so an assistant's edit meanwhile survives.
  const [before] = useState(need);
  const [name, setName] = useState(need.name);
  const [quantity, setQuantity] = useState(String(need.quantity));
  const [unit, setUnit] = useState(need.unit);
  const [spec, setSpec] = useState(need.spec ?? "");
  const [item, setItem] = useState<ItemBrief | null>(need.item);
  const [alternatives, setAlternatives] = useState<ItemBrief[]>(need.alternatives);
  const [optional, setOptional] = useState(need.optional);
  const [reusable, setReusable] = useState(need.reusable);
  const [undecided, setUndecided] = useState(need.undecided ?? "");
  const [decided, setDecided] = useState(need.decided ?? "");
  const [note, setNote] = useState(need.note ?? "");
  const [offers, setOffers] = useState(() => need.offers.map(draftOf));
  const [packUnit, setPackUnit] = useState(need.unit);
  const settings = useOp("get_settings", {});
  const save = useAct("save_project", { said: ({ needs, notes }) => `Saved ${needs[0]?.name ?? name}${notes.length ? `. ${notes.join(" ")}` : ""}`, onDone: onClose });
  const remove = useAct("remove", { said: ({ summary }) => summary, onDone: onClose });

  const amount = readAmount(quantity, unit);
  const fine = name.trim() !== "" && amount !== null && offersAreFine(offers, packUnit);
  /** What a pack holds is the same in any unit. On the way from "g" to "kg" the field may say anything. */
  const typeUnit = (text: string): void => {
    setUnit(text);
    const next = normalUnit(text);
    if (next === packUnit || convert(1, packUnit, next) === null) return;
    setOffers(packsIn(offers, packUnit, next));
    setPackUnit(next);
  };
  const submit = (): void => {
    if (!fine) return;
    const words = (text: string): string | null => text.trim() || null;
    const now = { name: name.trim(), quantity: amount, unit: normalUnit(unit), spec: words(spec), item: item?.id ?? null, alternatives: alternatives.map((one) => one.id), optional, reusable, undecided: words(undecided), decided: words(decided), note: words(note), offers: offersFrom(offers, packUnit) };
    const was: typeof now = { name: before.name, quantity: before.quantity, unit: before.unit, spec: before.spec, item: before.item?.id ?? null, alternatives: before.alternatives.map((one) => one.id), optional: before.optional, reusable: before.reusable, undecided: before.undecided, decided: before.decided, note: before.note, offers: offersFrom(before.offers.map(draftOf), before.unit) };
    const changed = Object.fromEntries(Object.entries(now).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(was[key as keyof typeof was]))) as Partial<Line>;
    if (Object.keys(changed).length === 0) onClose();
    else save.mutate({ project: project.id, parts: [{ id: need.id, ...changed }] });
  };

  return (
    <Dialog
      open onClose={onClose} keepOpen title={before.name} onSubmit={submit}
      actions={
        <>
          <Button look="quiet" icon={<Trash2 />} busy={remove.isPending} className={css.remove} onClick={() => remove.mutate({ id: need.id })}>Remove</Button>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="main" busy={save.isPending} disabled={!fine}>Save</Button>
        </>
      }
    >
      <TextField label="Name" value={name} maxLength={200} problem={name.trim() ? null : "Give it a name"} onChange={(event) => setName(event.target.value)} />
      <div className={css.pair}>
        <TextField label="How many" inputMode="decimal" value={quantity} problem={amount === null ? "Not a number" : null} onChange={(event) => setQuantity(event.target.value)} />
        <TextField label="Unit" value={unit} maxLength={24} list="part-units" onChange={(event) => typeUnit(event.target.value)} />
        <datalist id="part-units">{UNITS.map((one) => <option key={one} value={one} />)}</datalist>
      </div>
      {(before.undecided || before.decided) && <TextArea label={before.undecided ?? "Decided"} placeholder="Your answer" value={decided} rows={1} onChange={(event) => setDecided(event.target.value)} />}
      <TextArea label="Size or type" placeholder="M3x8 button head, 5 V 3 A, 0.4 mm" value={spec} rows={1} onChange={(event) => setSpec(event.target.value)} />
      <StockPicker item={item} maybe={item?.id === before.item?.id ? need.maybe : null} suggest={name} onPick={setItem} />
      <Toggle label="A tool, not used up" checked={reusable} onChange={setReusable} />
      <Toggle label="Optional" hint="The build does not wait for it." checked={optional} onChange={setOptional} />
      <div>
        <More title="Open question" about={null}>
          <TextArea label="What has to be decided first?" value={undecided} rows={2} onChange={(event) => setUndecided(event.target.value)} />
        </More>
        <More title="Could be used instead" about={alternatives.length ? say.plural(alternatives.length, "item") : null}>
          <Alternatives items={alternatives} without={item?.id} suggest={name} onChange={setAlternatives} />
        </More>
        <More title="Where to buy it" about={offers.length ? say.plural(offers.length, "shop") : null}>
          <Offers offers={offers} unit={packUnit} currency={settings.data?.currency ?? ""} onChange={setOffers} />
        </More>
        <More title="Note" about={before.note ? "1 note" : null}>
          <TextArea label="Note" hideLabel value={note} rows={2} onChange={(event) => setNote(event.target.value)} />
        </More>
      </div>
      <p className={css.code}>Code {need.id}, to name it to an assistant</p>
    </Dialog>
  );
}

/** Folded away until it is wanted. Starts open when there is something in it. */
function More({ title, about, children }: { title: string; about: string | null; children: ReactNode }) {
  const [start] = useState(about !== null);
  return (
    <details className={css.more} open={start}>
      <summary><ChevronRight aria-hidden />{title}{about && <small>{about}</small>}</summary>
      <div>{children}</div>
    </details>
  );
}
