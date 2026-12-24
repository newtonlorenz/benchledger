/** Changing how many there are, in place: what was counted, what was used, what came in. */
import { useLayoutEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import type { Item, Level, OpInput } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { convert, readAmount, stepOf, tidy } from "../../flows/stock-units.js";
import { Button, Choice, IconButton, TextField, cx, say } from "../../kit/index.js";
import { isNotHereYet } from "./find.js";
import { asksIfLow, stillLow } from "./round.js";
import { told } from "./use-stock.js";
import css from "./amount.module.css";

type StockLine = OpInput<"save_stock">["items"][number];
export type AmountMode = "count" | "estimate" | "use" | "add";

const MODES: readonly { value: AmountMode; label: string }[] = [{ value: "count", label: "Counted" }, { value: "estimate", label: "Roughly" }, { value: "use", label: "Used" }, { value: "add", label: "Got more" }];
const SAID: Record<AmountMode, string> = { count: "Counted", estimate: "Roughly", use: "Used", add: "Added" };
const LEVELS: readonly Level[] = ["plenty", "low", "out"];

/** What saving will mean, before it is saved. */
export function consequence(item: Pick<Item, "quantity" | "unit">, mode: AmountMode, amount: number | null): string {
  const { quantity, unit } = item;
  if (amount === null) return quantity === null ? "" : `${say.amount(quantity, unit)} now`;
  if (mode === "count" || mode === "estimate") {
    if (amount === quantity) return `Still ${say.amount(quantity, unit)}`;
    const next = say.amount(amount, unit);
    const sets = `Sets it to ${mode === "estimate" ? "about " : ""}${next}.`;
    if (quantity === null) return sets;
    // The unit is said once: "Sets it to 4 pcs. It was 84."
    const [was, of] = say.amount(quantity, unit).split("\u00a0");
    return `${sets} It was ${was}${next.endsWith(`\u00a0${of}`) ? "" : `\u00a0${of}`}.`;
  }
  if (mode === "add") return `Makes ${say.amount(tidy((quantity ?? 0) + amount), unit)}`;
  if (quantity === null) return "Nobody has counted these, so it will still say so.";
  return amount > quantity ? `More than the ${say.amount(quantity, unit)} on record. It will show none left and ask for a count.` : `Leaves ${say.amount(tidy(quantity - amount), unit)}`;
}

/** "4" at a drawer of 84 is more often what was taken than what is left. */
export const mayBeUsed = (item: Pick<Item, "quantity">, mode: AmountMode, amount: number | null): boolean =>
  (mode === "count" || mode === "estimate") && Boolean(amount && item.quantity && amount < item.quantity / 4);

interface AmountEditorProps {
  item: Item;
  mode: AmountMode;
  onClose: () => void;
  /** On the item's own page there is room to say why. */
  why?: boolean;
}

export function AmountEditor({ item, mode: first, onClose, why }: AmountEditorProps) {
  const [mode, setMode] = useState(first);
  const [text, setText] = useState(startOf(item, first));
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const warn = useAct("save_stock", { said: ({ saved }) => `${item.name}: still low, with ${say.stock(saved[0]!)}` });
  const save = useAct("save_stock", {
    said: ({ saved: [saved], notes }, { items: [sent] }) => told(`${item.name}: ${say.stock(saved!).toLowerCase()}${saved!.level === null && saved!.status === "low" ? ", which is low" : ""}`, asks(sent!) ? [...notes, "Still low?"] : notes),
    next: (_, { items: [sent] }) => (asks(sent!) ? { label: "Yes, still low", onSelect: () => warn.mutate({ items: [{ item: item.id, lowAt: stillLow((sent!.count ?? sent!.estimate)!, item.unit) }] }) } : null),
    onDone: onClose
  });
  const amount = readAmount(text, item.unit);
  const changing = mode === "use" || mode === "add";
  const asks = (sent: StockLine): boolean => asksIfLow(item) && Boolean(sent.count ?? sent.estimate);
  const send = (line: Omit<StockLine, "item">): void => save.mutate({ items: [{ item: item.id, ...line, ...(changing && reason.trim() ? { reason: reason.trim() } : {}) }] });
  const step = (by: number): void => {
    const next = tidy(Math.max(0, (amount ?? 0) + by * stepOf(item.unit)));
    setText(changing && next === 0 ? "" : String(next));
  };
  const neverCounted = item.quantity === null && item.kind !== "tool";

  useLayoutEffect(() => {
    // Whoever steps through the choices with the arrow keys stays there; typing then goes to the field.
    if (document.activeElement?.matches("input[type=radio]:focus-visible")) return;
    field.current!.focus();
    field.current!.select();
  }, [mode]);

  return (
    <form
      className={cx(css.editor, why && css.roomy)}
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (amount !== null && !(changing && amount === 0)) send({ [mode]: amount });
      }}
      onKeyDown={(event) => {
        if (/^[\d.,]$/u.test(event.key) && (event.target as HTMLInputElement).type === "radio") field.current!.focus();
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onClose();
      }}
    >
      <Choice
        label={`What happened to ${item.name}?`} hideLabel className={css.modes!} value={mode} options={MODES}
        onChange={(next) => {
          // A number already typed is kept; one that was only filled in is not.
          if (text === startOf(item, mode)) setText(startOf(item, next));
          setMode(next);
        }}
      />
      <div className={css.entry}>
        <IconButton look="plain" label={`${stepOf(item.unit)} less`} onClick={() => step(-1)} disabled={!amount}><Minus /></IconButton>
        <TextField
          label={`${SAID[mode]}, in ${item.unit}`} hideLabel after={item.unit} inputMode="decimal" enterKeyHint="done" className={css.number} ref={field} placeholder="How many?"
          value={text} onChange={(event) => setText(event.target.value)} onFocus={(event) => event.target.select()} aria-invalid={tried && amount === null ? true : undefined}
        />
        <IconButton look="plain" label={`${stepOf(item.unit)} more`} onClick={() => step(1)}><Plus /></IconButton>
      </div>
      <div className={css.save}>
        <Button type="submit" look="main" busy={save.isPending}>Save</Button>
        <Button look="quiet" onClick={onClose}>Cancel</Button>
      </div>
      {why && changing && <TextField label="Why, or what for" hideLabel placeholder="Why, or what for (optional)" className={css.reason} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} />}
      <div className={css.says}>
        <p aria-live="polite">{tried && amount === null ? `Type a number of ${item.unit}, such as ${convert(1, item.unit, "g") ? "250" : "12"}.` : consequence(item, mode, amount)}</p>
        {mayBeUsed(item, mode, amount) && <p>Did you use {text.trim()}? <Button size="small" onClick={() => setMode("use")}>Yes, used {text.trim()}</Button></p>}
      </div>
      {neverCounted && !changing && (
        <div className={css.levels}>
          <span>Not worth counting?</span>
          {LEVELS.map((level) => <Button key={level} size="small" busy={save.isPending} onClick={() => send({ level })} aria-pressed={item.level === level && !isNotHereYet(item)}>{say.LEVEL[level]}</Button>)}
        </div>
      )}
    </form>
  );
}

/** What is there, to be corrected. A nought is never filled in: it is easily saved by accident. */
const startOf = (item: Item, mode: AmountMode): string => ((mode === "count" || mode === "estimate") && item.quantity ? String(item.quantity) : "");
