/** From how many on something is running low. */
import { useState } from "react";
import { X } from "lucide-react";
import type { Item } from "@benchledger/core/contract";
import { isMeasured } from "@benchledger/core/units";
import { useAct } from "../../api/hooks.js";
import { readAmount } from "../../flows/stock-units.js";
import { Button, TextField, say } from "../../kit/index.js";
import css from "./item.module.css";

/** A hammer is there or it is not. */
export const canWarn = (item: Item): boolean => item.kind !== "machine" && (item.kind !== "tool" || item.quantity !== null);

const sayWarning = ({ name, unit }: Item, lowAt: number): string => `You will be warned when ${isMeasured(unit) ? `less than ${say.amount(lowAt, unit)} of ${name} is left` : `fewer than ${say.amount(lowAt, unit)} of ${name} are left`}`;

export function Warn({ item, onClose }: { item: Item; onClose: () => void }) {
  const [text, setText] = useState(item.lowAt === null ? "" : String(item.lowAt));
  const save = useAct("save_stock", {
    said: ({ saved: [saved] }) => (saved!.lowAt === null ? `No longer warning about ${item.name}` : sayWarning(item, saved!.lowAt)),
    onDone: onClose
  });
  const amount = readAmount(text, item.unit);
  const send = (lowAt: number | null): void => save.mutate({ items: [{ item: item.id, lowAt }] });
  return (
    <form
      className={css.want}
      onSubmit={(event) => {
        event.preventDefault();
        if (amount) send(amount);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onClose();
      }}
    >
      <TextField label="Warn me when fewer than" after={item.unit} inputMode="decimal" enterKeyHint="done" autoFocus placeholder="How many?" value={text} onChange={(event) => setText(event.target.value)} onFocus={(event) => event.target.select()} problem={amount === null && text.trim() ? "Use a number" : null} />
      <Button type="submit" look="main" busy={save.isPending} disabled={!amount}>Save</Button>
      <Button look="quiet" onClick={onClose}>Cancel</Button>
      {item.lowAt !== null && <Button look="quiet" icon={<X aria-hidden />} busy={save.isPending} onClick={() => send(null)}>Do not warn me</Button>}
    </form>
  );
}
