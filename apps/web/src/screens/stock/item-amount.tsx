/** The answer: how many, how sure we are and since when, what is spoken for, and where it lives. */
import { useRef, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, ClipboardCheck, ListX, MapPin, PackageCheck, ShoppingCart, X } from "lucide-react";
import { Link } from "wouter";
import type { Actor, Item, ItemDetail } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { SOME_SHOP } from "@benchledger/core/words";
import { convert, readAmount } from "../../flows/stock-units.js";
import { isMe, useMe } from "../../api/me.js";
import { Button, Tape, TextField, say } from "../../kit/index.js";
import { AmountEditor } from "./amount.js";
import type { AmountMode } from "./amount.js";
import { amountOf, isNotHereYet, isOneTool } from "./find.js";
import { LowMark, lowness } from "./low-mark.js";
import { PlacePicker, movedTo } from "./places.js";
import { useStock } from "./use-stock.js";
import { Warn } from "./warn.js";
import css from "./item.module.css";

/** How much the number above can be trusted, in one sentence. `me` is the name given in this browser. */
export function trust(item: Item, events: ItemDetail["events"], me = ""): string {
  // "You" is what somebody is called who gave no name. That says nothing about who it was.
  const by = ({ actor }: { actor: Actor }, before = ""): string => (actor.name === "You" ? "" : `${before} by ${isMe(actor, me) ? "you" : actor.name}`);
  const [last] = events;
  if (item.quantity === null) {
    if (isNotHereYet(item)) return item.want ? `${say.amount(item.want, item.unit)} on the shopping list.` : "";
    if (item.level) return "Nobody counts these. It is only a rough idea.";
    return "";
  }
  if (item.confidence === "counted" && item.countedAt) {
    const count = events.find((event) => event.kind === "count" && event.at === item.countedAt);
    const since = item.sinceCount ? ` ${say.amount(Math.abs(item.sinceCount), item.unit)} ${item.sinceCount > 0 ? "came" : "used"} since.` : "";
    return `Counted ${say.ago(item.countedAt)}${count ? by(count) : ""}.${since}`;
  }
  if (item.confidence === "estimated") return `A guess${last ? ` from ${say.ago(last.at)}${by(last, ",")}` : ""}. Nobody has counted it.`;
  return "Nobody has checked this number. Count it when you are next to it.";
}

const names = (projects: readonly string[]): string => (projects.length > 2 ? `${projects.length} projects` : projects.join(" and "));

/** What it is there for: "1 pc reserved for Pleated lamp, so 3 pcs free.", "Built into Plant waterer." */
export function purpose(item: Item, usedIn: ItemDetail["usedIn"]): string[] {
  const own = usedIn.filter(({ need }) => need.itemId === item.id && !need.reusable);
  const those = (fits: (use: (typeof own)[number]) => boolean): string[] => [...new Set(own.filter(fits).map((use) => use.projectName))];
  const holding = those(({ need }) => need.setAside > 0);
  // Nothing is left, and still the project has what it needs.
  const built = item.quantity === 0 ? [...new Set([...(item.builtInto ? [item.builtInto] : []), ...those(({ need }) => need.state === "have")])] : [];
  return [
    item.setAside > 0 && `${say.amount(item.setAside, item.unit)} reserved${holding.length ? ` for ${names(holding)}` : ""}${item.available === null ? "" : `, so ${say.amount(item.available, item.unit)} free`}.`,
    built.length > 0 && `Built into ${names(built)}.`,
    ...own.flatMap(({ projectName, need }) => (need.wentInto ? [`The last ones went into ${need.wentInto} of ${projectName}.`] : []))
  ].filter((line) => line !== false);
}

/** What can be open on the page of an item, one at a time. */
export type Open = AmountMode | "move" | "want" | "warn";

interface ItemAmountProps {
  item: Item;
  detail: ItemDetail | undefined;
  open: Open | null;
  onOpen: (open: Open | null) => void;
  /** Where to go when it is no longer one of the things here. */
  onGone: () => void;
}

export function ItemAmount({ item, detail, open, onOpen, onGone }: ItemAmountProps) {
  const { places } = useStock();
  const me = useMe();
  // What is open takes the place of the buttons. After that the keyboard goes back to the one that opened it.
  const last = useRef<Open | null>(null);
  const close = (): void => {
    last.current = open;
    onOpen(null);
  };
  const move = useAct("save_stock", { said: (output) => movedTo(item.name, output.saved[0]!.location), onDone: close });
  const opens = (what: Open): { ref: (button: HTMLButtonElement | null) => void; onClick: () => void } => ({
    ref: (button) => {
      if (!button || last.current !== what) return;
      last.current = null;
      button.focus();
    },
    onClick: () => onOpen(what)
  });
  const coming = detail?.orders.find((order) => (order.status === "ordered" || order.status === "shipped") && order.lines.some((line) => line.itemId === item.id));
  const sure = trust(item, detail?.events ?? [], me);
  const low = lowness(item);
  // The place is what most people come for, so where there is none that is the one thing to say.
  const place = <Button key="move" wide={!item.location} look={item.location ? "plain" : "main"} icon={<MapPin aria-hidden />} {...opens("move")}>{item.location ? "Move" : "Give it a place"}</Button>;
  return (
    <>
      <p className={css.amount} data-low={low ?? undefined}>
        <strong>
          {/* The words stand beside it, so it is not read out twice. */}
          {low && <span aria-hidden><LowMark item={item} /></span>}
          {amountOf(item)}
        </strong>
        {low === "low" && item.quantity !== null && <b>Low</b>}
        {item.location ? <Tape size="large">{item.location}</Tape> : !isNotHereYet(item) && <span>No place yet</span>}
      </p>
      <div className={css.says}>
        {item.archivedAt && <p>Archived, so the stock list leaves it out.</p>}
        {purpose(item, detail?.usedIn ?? []).map((line) => <p key={line}>{line}</p>)}
        {item.onOrder > 0 && <p>{say.amount(item.onOrder, item.unit)} on the way{coming && <> from <Link href={`/shopping/${coming.id}`}>{coming.supplier}</Link>{coming.expectedAt && `, ${say.dueWords(coming.expectedAt)}`}</>}.</p>}
        {detail && sure && <p>{sure}</p>}
      </div>
      {open ? (
        <div key={open} ref={intoView} className={css.change} onKeyDown={(event) => event.key === "Escape" && close()}>
          {open === "move" ? (
            <>
              <PlacePicker places={places} current={item.location} busy={move.isPending} typing onPick={(location) => move.mutate({ items: [{ item: item.id, location }] })} />
              <Button look="quiet" onClick={close}>Cancel</Button>
            </>
          ) : open === "want" ? <Want item={item} suggested={detail?.suggested ?? null} onClose={close} />
            : open === "warn" ? <Warn item={item} onClose={close} />
              : <AmountEditor item={item} mode={open} why onClose={close} />}
        </div>
      ) : isNotHereYet(item) ? item.want !== null && item.onOrder <= 0 && <Wanted item={item} want={item.want} onGone={onGone} /> : (
        <div className={css.actions}>
          {!item.location && place}
          {/* For a single tool these are in the menu. */}
          {!isOneTool(item) && (
            <>
              <Button icon={<ClipboardCheck aria-hidden />} {...opens("count")}>Count</Button>
              <Button icon={<ArrowUpFromLine aria-hidden />} {...opens("use")}>Used some</Button>
              <Button icon={<ArrowDownToLine aria-hidden />} {...opens("add")}>Got more</Button>
            </>
          )}
          {item.location && place}
          <Button icon={<ShoppingCart aria-hidden />} {...opens("want")}>{item.want ? `Buying ${say.amount(item.want, item.unit)}` : "Buy more"}</Button>
        </div>
      )}
    </>
  );
}

const intoView = (box: HTMLDivElement | null): void => {
  box?.scrollIntoView({ block: "nearest" });
};

/** Only ever on the shopping list. It can come, or be forgotten. Nobody can have used some of it. */
function Wanted({ item, want, onGone }: { item: Item; want: number; onGone: () => void }) {
  const got = useAct("save_order", { said: `${item.name}: ${say.amount(want, item.unit)} in stock` });
  const forget = useAct("save_stock", { said: `${item.name} is off your list`, onDone: onGone });
  return (
    <div className={css.actions}>
      <Button look="main" icon={<PackageCheck aria-hidden />} busy={got.isPending} onClick={() => got.mutate({ supplier: item.supplier ?? SOME_SHOP, status: "arrived", checked: true, lines: [{ item: item.id, name: item.name, quantity: want, unit: item.unit }] })}>I got it</Button>
      <Button icon={<ListX aria-hidden />} busy={forget.isPending} onClick={() => forget.mutate({ items: [{ item: item.id, want: null }] })}>Take off my list</Button>
    </div>
  );
}

/** Puts some on the shopping list. Nothing is ordered. */
function Want({ item, suggested, onClose }: { item: Item; suggested: number | null; onClose: () => void }) {
  const [text, setText] = useState(String(item.want ?? suggested ?? ""));
  const save = useAct("save_stock", { said: (output) => (output.saved[0]!.want ? `${say.amount(output.saved[0]!.want, item.unit)} of ${item.name} on the shopping list` : `${item.name} is off the shopping list`), onDone: onClose });
  const amount = readAmount(text, item.unit);
  const send = (want: number | null): void => save.mutate({ items: [{ item: item.id, want }] });
  return (
    <form
      className={css.want}
      onSubmit={(event) => {
        event.preventDefault();
        if (amount) send(amount);
      }}
    >
      <TextField label="How many do you want to buy?" after={item.unit} inputMode="decimal" enterKeyHint="done" autoFocus placeholder="How many?" value={text} onChange={(event) => setText(event.target.value)} onFocus={(event) => event.target.select()} problem={amount === null && text.trim() ? `Type a number, such as ${convert(1, item.unit, "g") ? "500" : "10"}.` : null} />
      <Button type="submit" look="main" busy={save.isPending} disabled={!amount}>{item.want ? "Save" : "Put on the list"}</Button>
      <Button look="quiet" onClick={onClose}>Cancel</Button>
      {item.want !== null && <Button look="quiet" icon={<X aria-hidden />} busy={save.isPending} onClick={() => send(null)}>Take off the list</Button>}
    </form>
  );
}
