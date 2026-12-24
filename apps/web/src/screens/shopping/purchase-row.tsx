/** One thing to buy. Tapping its name ticks it, which is what a thumb wants in a shop. The amount and the price can be typed right here. */
import { memo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { Archive, Boxes, Check, ExternalLink, FolderKanban, ListX, Plus, Truck } from "lucide-react";
import type { ItemBrief } from "@benchledger/core/contract";
import { isMeasured, unitWord } from "@benchledger/core/units";
import { useAct } from "../../api/hooks.js";
import { Button, Menu, StockMark, TextField, cx, say } from "../../kit/index.js";
import type { MenuItem } from "../../kit/index.js";
import marks from "../bench/marked.module.css";
import { useShown } from "../project/notes-menu.js";
import { Maybe } from "../project/parts-maybe.js";
import { AddPrice } from "./add-price.js";
import { useKeepAmount } from "./keep-amount.js";
import { howMany, list, priceOf, sayEach, sayFor, sayLeft } from "./purchases.js";
import type { Group, ProjectReason, Purchase } from "./purchases.js";
import css from "./purchase-row.module.css";
import { amountIn, without } from "./ticked.js";
import type { ChangeTicked } from "./ticked.js";
import { useTogether } from "./together.js";

interface RowProps {
  purchase: Purchase;
  /** What the group around it already says is not said again. */
  within: Group["kind"];
  /** The amount being bought, once ticked. */
  ticked: string | undefined;
  /** Somebody wanted to go on with what is ticked, so an amount that is missing is asked for. */
  asked: boolean;
  /** It was put on the list a moment ago, and "Show" led here. */
  marked: boolean;
  change: ChangeTicked;
}

/** Remembered, so that ticking one of hundreds does not draw all the others again. */
export const PurchaseRow = memo(function PurchaseRow({ purchase, within, ticked, asked, marked, change }: RowProps) {
  const { key, name, unit, quantity, coming } = purchase;
  const on = ticked !== undefined;
  // What is being typed only counts while the list still says what it said when the typing began.
  const [typed, setTyped] = useState<{ text: string; over: number | null } | null>(null);
  if (typed && typed.over !== quantity) setTyped(null);
  const [pricing, setPricing] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const row = useShown<HTMLLIElement>(marked);
  const own = typed?.over === quantity ? typed.text : null;
  const text = ticked ?? own ?? textOf(quantity);
  const why = [...purchase.specs, ...purchase.decided.map((words) => `Decided: ${words}`), sayFor(purchase, within)].filter(Boolean);
  const left = sayLeft(purchase.item);
  const setTicked = (amount: string): void => change((now) => ({ ...now, [key]: amount }));
  /** The amount goes along as it stands in the field. Where there is none, that is the next thing to type. */
  const tick = (ticks: boolean): void => {
    if (!ticks) return change((now) => without(now, [key]));
    if (amountIn(text, unit) !== null) return setTicked(text);
    // One piece is a fair guess that can be seen and changed. One gram is not.
    if (!isMeasured(unit)) return setTicked("1");
    setTicked(text);
    field.current?.focus();
  };
  return (
    <li ref={row} className={cx(css.row, marked && marks.marked)} data-ticked={on || undefined} data-key={key}>
      <label className={css.name}>
        <input type="checkbox" checked={on} onChange={(event) => tick(event.target.checked)} />
        <span>{name}</span>
      </label>
      <Amount purchase={purchase} field={field} text={text} own={on ? null : own} asked={on && asked} onType={(next) => (on ? setTicked(next) : setTyped({ text: next, over: quantity }))} onForget={() => setTyped(null)} />
      {(why.length > 0 || left) && (
        <div className={css.why}>
          {why.map((line) => <p key={line}>{line}</p>)}
          {left && <p className={css.left} data-out={purchase.item!.status === "out" || undefined}>{purchase.low && <StockMark status={purchase.item!.status} quiet />}{left}</p>}
        </div>
      )}
      {!pricing && <Price purchase={purchase} within={within} onAdd={() => setPricing(true)} />}
      <More purchase={purchase} />
      {pricing && <AddPrice purchase={purchase} onClose={() => setPricing(false)} />}
      {coming ? <Same purchase={purchase} coming={coming} /> : purchase.maybe && <Here purchase={purchase} item={purchase.maybe} />}
    </li>
  );
});

/** Nobody knows how many is an empty field, never a number that was made up. */
export const textOf = (quantity: number | null): string => (quantity === null ? "" : String(quantity));

interface AmountProps {
  purchase: Purchase;
  field: React.RefObject<HTMLInputElement | null>;
  text: string;
  /** Typed here and not kept yet. On a ticked line it is what somebody holds in their hand, and goes along with the tick. */
  own: string | null;
  asked: boolean;
  onType: (text: string) => void;
  onForget: () => void;
}

/** Kept as soon as the field is left. */
function Amount({ purchase, field, text, own, asked, onType, onForget }: AmountProps) {
  const { name, unit, quantity } = purchase;
  const keep = useKeepAmount(purchase);
  const amount = amountIn(text, unit);
  const leave = (): void => {
    if (own === null) return;
    if (!own.trim() || amount === quantity) onForget();
    else if (amount !== null) keep(amount);
  };
  const problem = amount !== null ? null : asked ? "Type an amount" : own?.trim() ? "Use a number" : null;
  return (
    <TextField
      ref={field} label={`How many of ${name}`} hideLabel className={css.amount} inputMode="decimal" enterKeyHint="done" placeholder={howMany(unit)} after={<>{text && unitWord(amount ?? 0, unit)}</>} value={text} problem={problem}
      onChange={(event) => onType(event.target.value)} onFocus={(event) => event.target.select()} onBlur={leave}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") onForget();
      }}
    />
  );
}

const OLD = 90;

function Price({ purchase, within, onAdd }: { purchase: Purchase; within: Group["kind"]; onAdd: () => void }) {
  const { offer, supplier, url, name } = purchase;
  const shop = within === "shop" ? "Open the shop" : (supplier ?? "Open the shop");
  const price = priceOf(purchase);
  const cost = price ? say.money(price.value, price.currency) : sayEach(purchase);
  const seen = offer !== null && offer.price !== null ? offer.offer : null;
  const old = seen !== null && -say.daysAway(seen.seenAt) > OLD;
  return (
    <div className={css.price}>
      {cost ? <b>{cost}</b> : <Button look="quiet" size="small" icon={<Plus />} aria-label={`Add a price for ${name}`} onClick={onAdd}>Add a price</Button>}
      {url
        ? <a href={url} target="_blank" rel="noreferrer">{shop}<ExternalLink aria-hidden /><span className="visually-hidden"> for {name}, in a new tab</span></a>
        : within !== "shop" && supplier && <span>{supplier}</span>}
      {seen && <small data-old={old || undefined}>{seen.packSize > 1 ? `${say.plural(offer!.packs, "pack")} of ${seen.packSize}, ` : ""}{old ? "old price, " : ""}price checked {say.ago(seen.seenAt)}</small>}
    </div>
  );
}

const onePerProject = (projects: readonly ProjectReason[]): ProjectReason[] => projects.filter((reason, at) => projects.findIndex((other) => other.projectId === reason.projectId) === at);

/** Each line comes from somewhere, so each has its own way off the list. */
function More({ purchase }: { purchase: Purchase }) {
  const [, go] = useLocation();
  const { name, item, projects, wanted, low } = purchase;
  const stock = useAct("save_stock", {
    said: (_, { items: [sent] }) => (sent!.archived ? `${name} is archived` : low ? `No longer warning about ${name}` : `${name} is off your list${projects[0] ? `. ${projects[0].projectName} still needs it` : ""}`)
  });
  const project = useAct("save_project", { said: (output) => `${name} is optional in ${output.project.name} now` });
  const once = onePerProject(projects);
  // What has run out cannot be called enough. It can only be something nobody buys again.
  const gone = item?.quantity === 0;
  const items: (MenuItem | false | null)[] = [
    ...once.map((reason) => ({ label: once.length > 1 ? `Parts of ${reason.projectName}` : "Show in the parts list", icon: <FolderKanban />, onSelect: () => go(`/go/${reason.needId}`) })),
    item && { label: "Show in stock", icon: <Boxes />, onSelect: () => go(`/stock/${item.id}`) },
    ...once.map((reason) => ({
      label: once.length > 1 ? `Not needed for ${reason.projectName}` : "Not needed", icon: <ListX />,
      onSelect: () => project.mutate({ project: reason.projectId, parts: projects.filter((other) => other.projectId === reason.projectId).map((other) => ({ id: other.needId, optional: true })) })
    })),
    wanted && !low && item && { label: "Take off my list", icon: <ListX />, onSelect: () => stock.mutate({ items: [{ item: item.id, want: null }] }) },
    low && item && !gone && { label: "There is enough", icon: <Check />, onSelect: () => stock.mutate({ items: [{ item: item.id, want: null, ...(item.quantity === null ? { level: "plenty" as const } : { lowAt: null }) }] }) },
    low && item && gone && projects.length === 0 && { label: "Not buying it again", icon: <Archive />, onSelect: () => stock.mutate({ items: [{ item: item.id, want: null, archived: true }] }) }
  ];
  return <div className={css.more}><Menu label={`More for ${name}`} items={items} /></div>;
}

/** On the shelf already, by the look of it. */
function Here({ purchase: { name, projects }, item }: { purchase: Purchase; item: ItemBrief }) {
  const { busy, together } = useTogether();
  const use = (): void => void together(async (change) => {
    const names = onePerProject(projects);
    for (const { projectId } of names) await change("save_project", { project: projectId, parts: projects.filter((reason) => reason.projectId === projectId).map(({ needId }) => ({ id: needId, item: item.id })) });
    return `${list(names.map((reason) => reason.projectName))} ${names.length > 1 ? "use" : "uses"} ${item.name}`;
  });
  return (
    <div className={css.here}>
      <Maybe item={item}>
        <Button size="small" icon={<Check />} busy={busy} aria-label={`Yes, use ${item.name} for ${name}`} onClick={use}>Yes, use it</Button>
      </Maybe>
    </div>
  );
}

/** Ordered already, by the look of it. Saying so takes it off the list before it is bought twice. */
function Same({ purchase, coming: { order, line } }: { purchase: Purchase; coming: NonNullable<Purchase["coming"]> }) {
  const save = useAct("save_order", { said: `${purchase.name} is on its way from ${order.supplier}` });
  const [reason] = purchase.projects;
  const left = say.amount(line.quantity - line.received, line.unit);
  return (
    <div className={css.same}>
      <Truck aria-hidden />
      <p>{order.supplier} is bringing {left}{order.expectedAt && say.daysAway(order.expectedAt) >= 0 ? ` ${say.due(order.expectedAt)}` : ""}. Is that this?</p>
      <Button size="small" icon={<Check />} busy={save.isPending} aria-label={`Yes, ${purchase.name} is on its way from ${order.supplier}`} onClick={() => save.mutate({ order: order.id, lines: [{ id: line.id, ...(reason ? { need: reason.needId } : { item: purchase.item!.id }) }] })}>Yes</Button>
    </div>
  );
}
