/** When not everything came, or something else than was written down: how many of each. Whoever types these has looked, so they count as counted. */
import { useRef, useState } from "react";
import type { Order } from "@benchledger/core/contract";
import { unitWord } from "@benchledger/core/units";
import { useAct } from "../../api/hooks.js";
import { readAmount } from "../../flows/stock-units.js";
import { Button, Panel, TextField, say } from "../../kit/index.js";
import { inStock, isOpen, outstanding, sayCounted } from "./order-state.js";
import { howMany, tidy } from "./purchases.js";
import css from "./receive.module.css";

export function Receive({ order, onDone }: { order: Order; onDone: () => void }) {
  // While it is under way this asks for what came just now. After that it puts right what was written down.
  const [open] = useState(() => isOpen(order));
  const [lines] = useState(() => (open ? outstanding(order) : order.lines).map((line) => ({ ...line, had: open ? line.received : 0, due: open ? tidy(line.quantity - line.received) : line.quantity })));
  const [came, setCame] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((line) => [line.id, String(open ? line.due : line.received)])));
  const [asked, setAsked] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const save = useAct("save_order", { said: ({ notes }) => inStock(notes) ?? sayCounted(order), onDone });
  const counts = lines.map((line) => ({ line, count: readAmount(came[line.id]!, line.unit) }));
  const missing = counts.some(({ line, count }) => count !== null && count < line.due);
  const boxes = (): HTMLInputElement[] => [...(list.current?.querySelectorAll("input") ?? [])];
  const submit = (): void => {
    const unclear = counts.findIndex(({ count }) => count === null);
    setAsked(unclear >= 0);
    if (unclear >= 0) return boxes()[unclear]?.focus();
    if (open && counts.every(({ count }) => count === 0)) return onDone();
    // The day it should have come has gone by. Nobody knows when the rest arrives.
    return save.mutate({ order: order.id, checked: true, received: counts.map(({ line, count }) => ({ line: line.id, quantity: tidy(line.had + count!) })), ...(open && missing ? { expectedAt: null } : {}) });
  };
  return (
    <Panel title={open ? "How many came?" : "How many are there really?"} flush>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <ul className={css.lines} ref={list}>
          {counts.map(({ line, count }, at) => {
            const short = count === null ? 0 : tidy(line.due - count);
            return (
              <li key={line.id}>
                <p><b>{line.name}</b><span>{short > 0 ? `${say.amount(short, line.unit)} missing` : `${say.amount(line.due, line.unit)} ${line.had > 0 ? "still to come" : "ordered"}`}</span></p>
                <TextField
                  label={`How many of ${line.name} came`} hideLabel inputMode="decimal" after={unitWord(count ?? 0, line.unit)} value={came[line.id]!} autoFocus={at === 0} enterKeyHint={at < lines.length - 1 ? "next" : "done"}
                  problem={asked && count === null ? howMany(line.unit) : null} onFocus={(event) => event.target.select()} onChange={(event) => setCame((now) => ({ ...now, [line.id]: event.target.value }))}
                  onKeyDown={(event) => {
                    const next = boxes()[at + 1];
                    if (event.key === "Escape") onDone();
                    if (event.key !== "Enter" || !next) return;
                    event.preventDefault();
                    next.focus();
                  }}
                />
              </li>
            );
          })}
        </ul>
        <footer className={css.actions}>
          <Button onClick={onDone}>Cancel</Button>
          <Button type="submit" look="main" busy={save.isPending}>{open ? "Save what came" : "Save"}</Button>
        </footer>
      </form>
    </Panel>
  );
}
