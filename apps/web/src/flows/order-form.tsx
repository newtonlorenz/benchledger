/** Writing down an order, or changing one. Used from the Add menu, the shopping list and the order itself. */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ClipboardPaste, Plus } from "lucide-react";
import type { Order } from "@benchledger/core/contract";
import { useAct, useOp } from "../api/hooks.js";
import { Button, Dialog, Select, TextArea, TextField, say, useToast } from "../kit/index.js";
import { Arrives } from "./order-arrives.js";
import { blankLine, draftOf, isBlank, mergeParsed, orderPayload, paid, readLine, sumOf, totalOf } from "./order-draft.js";
import type { Draft, DraftField, DraftLine, GivenLine } from "./order-draft.js";
import { LineFields } from "./order-line.js";
import type { LineProblems } from "./order-line.js";
import { SOME_SHOP, purposeKey, purposes } from "./order-match.js";
import type { Purpose } from "./order-match.js";
import { parseOrder } from "./order-parse.js";
import type { ParsedOrder } from "./order-parse.js";
import { CURRENCIES, toLink } from "./order-read.js";
import css from "./order.module.css";

export interface OrderFormProps {
  /** Left out, it is a new one. */
  order?: Order | undefined;
  lines?: readonly GivenLine[] | undefined;
  supplier?: string | undefined;
  onClose: () => void;
  onSaved?: (order: Order) => void;
}
type Problems = Partial<Record<DraftField, string>> & { lines?: Record<number, LineProblems> };

const DETAILS = ["number", "orderedAt", "url", "trackingUrl", "note"] as const;

export function OrderForm({ order, lines, supplier, onClose, onSaved }: OrderFormProps) {
  const [start] = useState(() => draftOf(order, { supplier, lines }));
  const [draft, setDraft] = useState(start);
  const [problems, setProblems] = useState<Problems>({});
  const [more, setMore] = useState(() => DETAILS.some((field) => start[field] !== ""));
  const form = useRef<HTMLDivElement>(null);
  const shops = useId();
  const { all, currency, suppliers } = useWorkshop(order);
  const save = useAct("save_order", {
    said: ({ order: saved, notes }) => (order ? "Order saved." : saySaved(saved, notes)),
    next: ({ order: saved }) => (order ? null : { label: "Show", href: `/shopping/${saved.id}` }),
    onDone: (output) => {
      onSaved?.(output.order);
      onClose();
    }
  });
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  // What is in stock cannot be changed from here once it has been put away.
  const arrived = order?.status === "arrived";
  const symbol = say.money(0, draft.currency || currency).replace(/[\d.,\s]/gu, "");
  const field = (name: DraftField) => ({
    value: draft[name], problem: problems[name],
    onChange: (event: { target: { value: string } }) => {
      setDraft((now) => ({ ...now, [name]: event.target.value }));
      setProblems(({ [name]: _solved, ...rest }) => rest);
    }
  });
  const setLines = (change: (lines: DraftLine[]) => DraftLine[]): void => setDraft((now) => ({ ...now, lines: change(now.lines) }));
  const focusLine = (key: number): void => form.current?.querySelector<HTMLInputElement>(`[data-line="${key}"]`)?.focus();
  const [focus, setFocus] = useState<number | null>(null);
  useEffect(() => {
    if (focus !== null) focusLine(focus);
  }, [focus]);
  const addLine = (): void => {
    const line = blankLine();
    setLines((now) => [...now, line]);
    setFocus(line.key);
  };
  const next = (at: number): void => {
    const after = draft.lines[at + 1];
    if (after) focusLine(after.key);
    else if (!isBlank(draft.lines[at]!)) addLine();
  };

  const [found, setFound] = useState<ParsedOrder | null>(null);
  const read = (text: string): boolean => {
    const parsed = parseOrder(text, { suppliers });
    if (parsed.lines.length === 0 && parsed.total === null && !parsed.number) return false;
    const merged = mergeParsed(draft, parsed, all);
    setDraft(merged);
    setProblems({});
    if (DETAILS.some((name) => merged[name])) setMore(true);
    setFound(parsed.lines.length ? parsed : null);
    return parsed.lines.length > 0;
  };

  const submit = (): void => {
    const found = check(draft, all);
    // Drawn at once, so that the first field with a problem can be found and focused.
    flushSync(() => {
      setProblems(found);
      if (found.url || found.trackingUrl) setMore(true);
    });
    if (Object.keys(found).length) {
      // The pasted text is a text area, and never what stops an order.
      form.current?.querySelector<HTMLElement>("input[aria-invalid]")?.focus();
      return;
    }
    void send();
  };
  const send = async (): Promise<void> => {
    setSaving(true);
    try {
      await save.mutateAsync(orderPayload(draft, start, all, order));
    } catch (error) {
      toast.show((error as Error).message, { tone: "bad" });
    }
    setSaving(false);
  };
  const sum = sumOf(draft);
  const total = paid(draft.total);

  return (
    <Dialog
      open onClose={onClose} keepOpen size="wide" title={order ? "Edit order" : "Add an order"} onSubmit={submit}
      intro={arrived ? "It has arrived, so what came is changed in stock." : undefined}
      actions={<><Button onClick={onClose}>Cancel</Button><Button type="submit" look="main" busy={saving}>Save order</Button></>}
    >
      <div ref={form} className={css.form}>
        {!order && <Paste open={!lines?.length} found={found} onText={read} />}
        <div className={css.pair}>
          <TextField label="Shop" {...field("supplier")} list={shops} maxLength={200} autoFocus={Boolean(lines?.length)} enterKeyHint="next" />
          <Arrives {...field("expectedAt")} />
          <datalist id={shops}>{suppliers.map((name) => <option key={name} value={name} />)}</datalist>
        </div>

        {!arrived && (
          <section className={css.things} aria-label="Things in this order">
            <div className={css.heads} aria-hidden><span>Thing</span><span>Amount</span><span>Unit</span><span>Price for this line</span></div>
            <ul>
              {draft.lines.map((line, at) => (
                <LineFields
                  key={line.key} line={line} place={at + 1} all={all} taken={takenBy(draft.lines, line, all)} symbol={symbol} problem={problems.lines?.[line.key]}
                  onChange={(changed) => {
                    setLines((now) => now.map((other) => (other.key === line.key ? changed : other)));
                    setProblems(({ lines: { [line.key]: _solved, ...others } = {}, ...rest }) => ({ ...rest, ...(Object.keys(others).length ? { lines: others } : {}) }));
                  }}
                  onRemove={() => setLines((now) => now.filter((other) => other.key !== line.key))}
                  onNext={() => next(at)} onPasteText={read}
                />
              ))}
            </ul>
            <Button look="quiet" icon={<Plus />} onClick={addLine}>Add a thing</Button>
          </section>
        )}

        <div className={css.sums}>
          <TextField label="Shipping" inputMode="decimal" after={symbol} {...field("shipping")} />
          <TextField label="Total" inputMode="decimal" after={symbol} placeholder={totalOf({ ...draft, total: "" }, start, order)?.toFixed(2)} hint={sum !== null && total !== null && total !== sum ? `The prices add up to ${say.money(sum, draft.currency || currency)}` : undefined} {...field("total")} />
          <Select label="Currency" value={draft.currency || currency} onChange={(event) => setDraft((now) => ({ ...now, currency: event.target.value }))}>
            {[...new Set([currency, draft.currency || currency, ...CURRENCIES])].map((code) => <option key={code}>{code}</option>)}
          </Select>
        </div>

        <details className={css.more} open={more} onToggle={(event) => setMore(event.currentTarget.open)}>
          <summary>Order number, links and a note</summary>
          <div className={css.pair}>
            <TextField label="Order number" {...field("number")} maxLength={120} autoCapitalize="none" spellCheck={false} />
            <TextField label="Ordered on" type="date" {...field("orderedAt")} hint={order ? undefined : "Today, if you leave it empty."} />
            <TextField label="Link to the order" type="url" inputMode="url" {...field("url")} />
            <TextField label="Link to track the parcel" type="url" inputMode="url" {...field("trackingUrl")} />
          </div>
          <TextArea label="Note" rows={2} {...field("note")} />
        </details>
      </div>
    </Dialog>
  );
}

/** Two lines are never asked about the same part. */
const takenBy = (lines: readonly DraftLine[], mine: DraftLine, all: Parameters<typeof readLine>[1]): Set<string> => new Set(lines.filter((line) => line.key !== mine.key && !isBlank(line)).flatMap((line) => {
  const { purpose } = readLine(line, all);
  return purpose ? [purposeKey(purpose)] : [];
}));

function check(draft: Draft, all: Parameters<typeof readLine>[1]): Problems {
  const wrong = (value: string): boolean => value.trim() !== "" && paid(value) === null;
  const lines = Object.fromEntries(draft.lines.filter((line) => !isBlank(line)).flatMap((line) => {
    const { quantity, unit } = readLine(line, all);
    const found: LineProblems = { ...(line.name.trim() ? {} : { name: "What is it?" }), ...(quantity === null ? { quantity: line.quantity.trim() ? "Use a number" : `How many ${unit}?` } : {}), ...(wrong(line.price) ? { price: "Use a number" } : {}) };
    return Object.keys(found).length ? [[line.key, found]] : [];
  }));
  return {
    ...(draft.supplier.trim() ? {} : { supplier: "Which shop is it from?" }),
    ...(wrong(draft.shipping) ? { shipping: "Use a number" } : {}), ...(wrong(draft.total) ? { total: "Use a number" } : {}),
    ...(draft.url.trim() && !toLink(draft.url) ? { url: "This is not a link" } : {}), ...(draft.trackingUrl.trim() && !toLink(draft.trackingUrl) ? { trackingUrl: "This is not a link" } : {}),
    ...(Object.keys(lines).length ? { lines } : {})
  };
}

/** What the things are for is worked out from their names, so this is where a wrong guess shows. */
function saySaved({ lines }: Order, notes: readonly string[]): string {
  const forProjects = lines.filter((line) => line.projectName);
  const [first, ...others] = new Set(forProjects.map((line) => line.projectName));
  return [
    // Its number was on another order already, and that one was changed.
    notes.some((note) => note.startsWith("Updated ")) ? "This order was here already. It is updated." : "Order saved.",
    first ? `${say.plural(forProjects.length, "thing is", "things are")} for ${others.length ? "your projects" : first}.` : ""
  ].join(" ").trim();
}

/** What the lines can be matched to, and the shops used before. */
function useWorkshop(order: Order | undefined): { all: Purpose[]; currency: string; suppliers: string[] } {
  const shopping = useOp("get_shopping", {});
  const stock = useOp("find_stock", { limit: 5000 });
  const overview = useOp("workshop_overview", {});
  return useMemo(() => {
    const items = stock.data?.results[0]?.items ?? [];
    const orders = [...(shopping.data?.open ?? []), ...(shopping.data?.recent ?? [])];
    return {
      all: purposes({ toBuy: shopping.data?.toBuy ?? [], stock: items, projects: (overview.data?.projects ?? []).filter((project) => project.stage !== "done"), lines: order?.lines ?? [] }), currency: overview.data?.workshop.currency ?? "EUR",
      suppliers: [...new Set([...orders.map((other) => other.supplier), ...items.flatMap((item) => item.supplier ?? [])])].filter((name) => name !== SOME_SHOP).sort((a, b) => a.localeCompare(b))
    };
  }, [shopping.data, stock.data, overview.data, order]);
}

/** Says whether the result can be trusted: what was found, whether it adds up, and what is missing. */
function sayFound({ lines, addsUp }: ParsedOrder): string {
  const found = `Found ${say.plural(lines.length, "thing")}`;
  if (addsUp === null) return `${found}. Change anything that is not right.`;
  return addsUp ? `${found}, and the prices add up.` : `${found}, but the prices do not add up to the total. Look them over.`;
}

/** Text from an email or a cart, understood as soon as it lands. */
function Paste({ open, found, onText }: { open: boolean; found: ParsedOrder | null; onText: (text: string) => boolean }) {
  const [shown, setShown] = useState(open);
  const [text, setText] = useState("");
  const [nothing, setNothing] = useState(false);
  const read = (whole: string): void => {
    const some = onText(whole);
    setNothing(!some);
    if (some) {
      setShown(false);
      setText("");
    }
  };
  const unread = found?.unread.slice(0, 3) ?? [];
  return (
    <>
      {(!shown || found) && (
        <div className={css.pasted}>
          <div role="status">
            {found && <p>{sayFound(found)}</p>}
            {unread.length > 0 && <p>Not understood: {unread.map((row) => `"${row.length > 60 ? `${row.slice(0, 57).replace(/\s+\S*$/u, "")}...` : row}"`).join(", ")}. Add it below if it belongs to the order.</p>}
          </div>
          {!shown && <Button size="small" icon={<ClipboardPaste />} onClick={() => setShown(true)}>{found ? "Paste more" : "Paste the confirmation"}</Button>}
        </div>
      )}
      {shown && (
        <div className={css.paste}>
          <TextArea
            label="Paste the confirmation email or your cart" rows={2} value={text} autoFocus
            hint="Or show the email or a screenshot to your assistant. It can write the order down for you."
            problem={nothing ? "No things were found in this. Write them below." : undefined}
            onChange={(event) => {
              setText(event.target.value);
              setNothing(false);
            }}
            onPaste={(event) => {
              const pasted = event.clipboardData.getData("text/plain");
              if (!pasted.trim()) return;
              event.preventDefault();
              setText(`${text}${pasted}`);
              read(`${text}${pasted}`);
            }}
          />
          {text.trim() && <Button size="small" onClick={() => read(text)}>Fill in the order</Button>}
        </div>
      )}
    </>
  );
}
