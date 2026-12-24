/** Which materials, and how much of each. What is loaded in the machine comes first. */
import { Plus, X } from "lucide-react";
import type { Item, MachineView } from "@benchledger/core/contract";
import { useOp } from "../api/hooks.js";
import { Button, IconButton, Select, TextField, say } from "../kit/index.js";
import { amountOf, isBadAmount, isNameless } from "./run-file.js";
import type { MaterialLine } from "./run-file.js";
import { convert } from "./stock-units.js";
import css from "./run.module.css";

/** Everything a job could use up. */
export function useMaterials(): Item[] {
  const materials = useOp("find_stock", { kind: "material", limit: 1000 });
  const consumables = useOp("find_stock", { kind: "consumable", limit: 1000 });
  return [...(materials.data?.results[0]?.items ?? []), ...(consumables.data?.results[0]?.items ?? [])];
}

const OTHER = "other";
export const EMPTY_LINE: MaterialLine = { itemId: null, name: "", amount: "", unit: "g" };

export function MaterialLines({ lines, onChange, items, machine, used }: { lines: readonly MaterialLine[]; onChange: (lines: MaterialLine[]) => void; items: readonly Item[]; machine: MachineView | undefined; /** Afterwards the question is how much it really took. */ used?: boolean }) {
  const loaded = items.filter((item) => machine?.machine.loaded.some((slot) => slot.itemId === item.id));
  const rest = items.filter((item) => !loaded.includes(item));
  const put = (at: number, change: Partial<MaterialLine>): void => onChange(lines.map((line, index) => (index === at ? { ...line, ...change } : line)));
  const pick = (at: number, id: string): void => {
    const item = items.find((row) => row.id === id);
    const unit = item?.unit ?? "g";
    // What was typed stays as much as it was: 30 g of a spool that is kept in kg is 0.03, and 30 g again of something else.
    const typed = amountOf(lines[at]!);
    const same = typed === null ? null : convert(typed, lines[at]!.unit, unit);
    put(at, { itemId: item?.id ?? null, name: item?.name ?? "", unit, other: id === OTHER, ...(same === null ? {} : { amount: String(same) }) });
  };
  const options = (rows: readonly Item[]) => rows.map((item) => <option key={item.id} value={item.id}>{item.name}</option>);
  return (
    <div className={css.materials}>
      {lines.map((line, at) => {
        const item = items.find((row) => row.id === line.itemId);
        const short = !used && item && item.quantity !== null && item.unit === line.unit && (amountOf(line) ?? 0) > item.quantity;
        return (
          // Lines have no identity of their own until they are saved.
          <div key={at} className={css.material} role="group" aria-label={`Material ${at + 1}`}>
            <Select label="Material" hideLabel={at > 0} value={line.itemId ?? (line.other ? OTHER : "")} problem={isNameless(line) && !line.other ? "Which material?" : null} onChange={(event) => pick(at, event.target.value)}>
              <option value="">Choose a material</option>
              {line.itemId && !item && <option value={line.itemId}>{line.name}</option>}
              {loaded.length > 0 && <optgroup label={`Loaded in ${machine!.item.name}`}>{options(loaded)}</optgroup>}
              {rest.length > 0 && <optgroup label="In stock">{options(rest)}</optgroup>}
              <option value={OTHER}>Something else</option>
            </Select>
            <TextField
              label={used ? "Used" : "How much?"} hideLabel={at > 0} inputMode="decimal" value={line.amount} after={line.unit} onChange={(event) => put(at, { amount: event.target.value })}
              problem={isBadAmount(line) ? "Use a number" : null}
            />
            <IconButton label={`Remove ${line.name || "this material"}`} onClick={() => onChange(lines.filter((_, index) => index !== at))}><X /></IconButton>
            {line.other && <TextField label="What is it?" className={css.whole} value={line.name} problem={isNameless(line) ? "Give it a name" : null} placeholder="Generic white PLA" onChange={(event) => put(at, { name: event.target.value })} />}
            {item && !used && <p className={css.left} data-short={short || undefined}>{leftOf(item, short === true)}</p>}
          </div>
        );
      })}
      <Button look="quiet" size="small" icon={<Plus />} className={css.add} onClick={() => onChange([...lines, EMPTY_LINE])}>{lines.length ? "Another material" : "Add a material"}</Button>
    </div>
  );
}

function leftOf(item: Item, short: boolean): string {
  const place = item.location ? `, in ${item.location}` : "";
  if (item.quantity === null || item.quantity === 0) return `${say.stock(item)}${place}.`;
  return short ? `Only ${say.amount(item.quantity, item.unit)} left${place}. That is not enough.` : `${say.stock(item)} left${place}.`;
}
