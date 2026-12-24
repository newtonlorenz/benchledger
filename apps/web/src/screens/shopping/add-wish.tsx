/** One line for whatever comes to mind: "20 M3 nuts". */
import { useId, useState } from "react";
import { Plus } from "lucide-react";
import type { Item, OpInput, Order } from "@benchledger/core/contract";
import { useAct, useOp } from "../../api/hooks.js";
import { inUnit, isMeasured, nameKey } from "../../flows/order-match.js";
import { linksIn, takeAmount, withoutLinks } from "../../flows/order-read.js";
import { usualBuy } from "../../flows/stock-units.js";
import { Button, TextField, say } from "../../kit/index.js";
import css from "./overview.module.css";
import { incomingFor, tidy } from "./purchases.js";

type Wish = OpInput<"save_stock">["items"][number];

/** What was typed, as something to save, or what is wrong with it. */
export function readWish(text: string, stock: readonly Pick<Item, "id" | "name" | "unit">[], open: readonly Order[] = []): Wish | string {
  const { name, quantity, unit } = takeAmount(withoutLinks(text), true);
  if (!name) return "Put a name in front of the link";
  const url = linksIn(text)[0];
  const known = stock.find((item) => nameKey(item.name) === nameKey(name));
  const link = url ? { url } : {};
  if (!known) return { name, want: quantity ?? usualBuy(unit ?? "pcs"), ...(unit ? { unit } : {}), ...link };
  // "2 PLA black" is two spools. Nobody buys two grams.
  const bare = quantity !== null && !unit && quantity < 20 && isMeasured(known.unit) ? quantity * usualBuy(known.unit) : quantity;
  // "Hardwax oil 375 ml" of something counted in cans says which can, not how many.
  const amount = quantity === null || (unit && isMeasured(unit) && !isMeasured(known.unit)) ? usualBuy(known.unit) : ((unit ? inUnit(quantity, unit, known.unit) : null) ?? bare!);
  // A wish counts what is on its way already, and this is meant on top of that.
  return { item: known.id, want: tidy(amount + incomingFor(known, open)), ...link };
}

export function AddWish({ open }: { open: readonly Order[] }) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [used, setUsed] = useState(false);
  const names = useId();
  // Only worth fetching for somebody who is about to type.
  const stock = useOp("find_stock", { limit: 5000 }, { enabled: used });
  const items = stock.data?.results[0]?.items ?? [];
  const save = useAct("save_stock", {
    said: ({ saved: [item] }) => `${item!.name}: ${say.amount(tidy(item!.want! - incomingFor(item!, open)), item!.unit)} to buy`,
    onDone: () => setText("")
  });
  return (
    <form
      className={css.add}
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim() || save.isPending) return;
        const wish = readWish(text, items, open);
        if (typeof wish === "string") setProblem(wish);
        else save.mutate({ items: [wish] });
      }}
    >
      <TextField
        label="Add something to buy" hideLabel placeholder="Add something, like 20 nuts" value={text} problem={problem} list={names} enterKeyHint="done" maxLength={400}
        onFocus={() => setUsed(true)}
        onChange={(event) => {
          setText(event.target.value);
          setProblem(null);
        }}
      />
      <Button type="submit" icon={<Plus />} busy={save.isPending}>Add</Button>
      <datalist id={names}>{items.filter((item) => item.kind !== "machine").map((item) => <option key={item.id} value={item.name} />)}</datalist>
    </form>
  );
}
