/** What is in the machine. Press a slot to change it. */
import { useState } from "react";
import { Plus } from "lucide-react";
import type { Item, MachineView } from "@benchledger/core/contract";
import { Button, say } from "../../kit/index.js";
import { Inside } from "./inside.js";
import css from "./loaded.module.css";
import { SlotDialog } from "./slot-dialog.js";
import { isEmpty } from "./slots.js";
import { addSlot, nextSlot } from "./state.js";

export function Loaded({ view, stock, canAdd }: { view: MachineView; stock: ReadonlyMap<string, Item>; canAdd?: boolean }) {
  const [open, setOpen] = useState<{ slot: string; isNew: boolean } | null>(null);
  const slots = view.machine.loaded;
  return (
    <>
      {slots.length > 0 && <ul className={css.slots}>
        {slots.map((slot) => {
          const item = slot.itemId ? stock.get(slot.itemId) : undefined;
          const empty = isEmpty(slot);
          return (
            <li key={slot.slot}>
              <button type="button" onClick={() => setOpen({ slot: slot.slot, isNew: false })} aria-label={`${slot.slot}: ${empty ? "empty" : (item?.name ?? slot.label)}${item ? `, ${leftIn(item)}` : ""}. Change it`}>
                <Inside item={item} color={slot.color} empty={empty} spool={view.machine.type === "3d_printer"} />
                <span className={css.what}>
                  <b data-empty={empty || undefined}>{empty ? "Empty" : (item?.name ?? slot.label)}</b>
                  <small>{slot.slot}</small>
                </span>
                {item && <span className={css.left} data-state={item.status === "low" || item.status === "out" ? item.status : undefined}>{leftIn(item)}</span>}
              </button>
            </li>
          );
        })}
      </ul>}
      {canAdd && <Button look="quiet" size="small" icon={<Plus />} className={css.add} onClick={() => setOpen({ slot: nextSlot(slots.map((slot) => slot.slot), view.machine.type), isNew: true })}>{slots.length ? addSlot(view.machine.type) : "Say what is loaded"}</Button>}
      {open && <SlotDialog key={open.slot} view={view} slot={open.slot} isNew={open.isNew} onClose={() => setOpen(null)} />}
    </>
  );
}

function leftIn(item: Item): string {
  if (item.quantity === null) return say.stock(item);
  const said = `${item.confidence === "estimated" ? "about " : ""}${say.amount(item.quantity, item.unit)}`;
  return item.status === "low" ? `${said}, low` : item.quantity === 0 ? "None left" : said;
}
