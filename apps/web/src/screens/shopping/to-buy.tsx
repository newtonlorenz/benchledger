/** Everything to buy, once each, with what is ticked ready to be put in stock or written down as ordered. */
import { useEffect, useRef, useState } from "react";
import { PackageCheck, ReceiptText, X } from "lucide-react";
import { Link } from "wouter";
import type { Order } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { OrderForm } from "../../flows/order-form.js";
import { SOME_SHOP } from "../../flows/order-match.js";
import { Button, Choice, Empty, IconButton, Panel, say } from "../../kit/index.js";
import { askWhere } from "../stock/use-stock.js";
import { AddWish } from "./add-wish.js";
import { inStock } from "./order-state.js";
import css from "./overview.module.css";
import { PurchaseRow, textOf } from "./purchase-row.js";
import { boughtIn, commonShop, linesFor, sayGroupCost } from "./purchases.js";
import type { Group, Purchase } from "./purchases.js";
import { without } from "./ticked.js";
import type { ChangeTicked, Ticked } from "./ticked.js";

export const GROUPINGS = ["project", "shop"] as const;
export type Grouping = (typeof GROUPINGS)[number];

interface ToBuyProps {
  groups: readonly Group[];
  by: Grouping;
  onBy: (by: Grouping) => void;
  /** With the amounts of what is ticked. */
  purchases: readonly Purchase[];
  ticked: Ticked;
  change: ChangeTicked;
  /** Orders under way. */
  open: readonly Order[];
  /** What was put on the list a moment ago, somewhere else. */
  added: ReadonlySet<string>;
}

export function ToBuy({ groups, by, onBy, purchases, ticked, change, open, added }: ToBuyProps) {
  const list = useRef<HTMLDivElement>(null);
  const [asked, setAsked] = useState(false);
  const [ordering, setOrdering] = useState(false);
  // Something ticked can leave the list by itself when an assistant orders it. It should not come back ticked next month.
  useEffect(() => {
    const here = new Set(purchases.map((purchase) => purchase.key));
    change((now) => without(now, Object.keys(now).filter((key) => !here.has(key))));
  }, [purchases, change]);
  const chosen = purchases.filter((purchase) => purchase.key in ticked);
  const clear = (): void => change((now) => without(now, chosen.map((purchase) => purchase.key)));
  /** Nothing goes into stock or into an order without an amount. */
  const whenSaid = (then: () => void) => (): void => {
    const missing = chosen.find((purchase) => purchase.quantity === null);
    setAsked(missing !== undefined);
    if (missing) list.current?.querySelector<HTMLInputElement>(`[data-key="${CSS.escape(missing.key)}"] input[type=text]`)?.focus();
    else then();
  };
  return (
    <div className={css.buy} ref={list}>
      <Panel title="To buy" count={purchases.length} flush action={purchases.length > 1 && <Choice label="Group by" hideLabel value={by} onChange={onBy} className={css.by!} options={[{ value: "project", label: "By project" }, { value: "shop", label: "By shop" }]} />}>
        <AddWish open={open} />
        {groups.map((group) => <GroupRows key={group.key} group={group} ticked={ticked} asked={asked} added={added} change={change} />)}
        {purchases.length === 0 && <div className={css.empty}><Empty title="Nothing to buy">What your projects are short of and what runs low shows up here by itself. Anything else you can add above, or tell your assistant.</Empty></div>}
      </Panel>
      {chosen.length > 0 && <Chosen chosen={chosen} whenSaid={whenSaid} onOrder={() => setOrdering(true)} onClear={clear} />}
      {ordering && <OrderForm lines={chosen.flatMap(linesFor)} supplier={commonShop(chosen)} onClose={() => setOrdering(false)} onSaved={clear} />}
    </div>
  );
}

function GroupRows({ group, ticked, asked, added, change }: { group: Group; ticked: Ticked; asked: boolean; added: ReadonlySet<string>; change: ChangeTicked }) {
  const { purchases } = group;
  const keys = purchases.map((purchase) => purchase.key);
  const on = keys.filter((key) => key in ticked).length;
  const cost = sayGroupCost(purchases);
  return (
    <section aria-label={group.title} className={css.rows}>
      <header className={css.group}>
        {/* One cart is one order, so everything from a shop can be ticked at once. */}
        {group.kind === "shop" && group.key !== "none" && purchases.length > 1 && (
          <label>
            <input
              type="checkbox" checked={on === keys.length} aria-label={`Everything from ${group.title}`}
              ref={(box) => void (box && (box.indeterminate = on > 0 && on < keys.length))}
              onChange={(event) => {
                const all = event.target.checked;
                change((now) => (all ? { ...Object.fromEntries(purchases.map((purchase) => [purchase.key, textOf(purchase.quantity)])), ...now } : without(now, keys)));
              }}
            />
          </label>
        )}
        <h3>{group.href ? <Link href={group.href}>{group.title}</Link> : group.title}</h3>
        {cost && purchases.length > 1 && <span>{cost}</span>}
      </header>
      <ul>
        {purchases.map((purchase) => <PurchaseRow key={purchase.key} purchase={purchase} within={group.kind} ticked={ticked[purchase.key]} asked={asked} marked={purchase.item !== null && added.has(purchase.item.id)} change={change} />)}
      </ul>
    </section>
  );
}

/** As it goes into the order or onto the shelf, so in whole packs. */
function nameAndAmount(purchase: Purchase): string {
  const amount = boughtIn(purchase);
  return amount ? `${purchase.name} (${say.amount(amount, purchase.unit)})` : purchase.name;
}

/** Stays in reach of the thumb while the list scrolls, and says what the ticks are for. */
function Chosen({ chosen, whenSaid, onOrder, onClear }: { chosen: readonly Purchase[]; whenSaid: (then: () => void) => () => void; onOrder: () => void; onClear: () => void }) {
  const homeless = chosen.filter((purchase) => !purchase.item?.location).length;
  const save = useAct("save_order", {
    said: ({ notes }) => inStock(notes),
    next: ({ order }) => (homeless > 0 ? { label: askWhere(homeless), href: `/shopping/${order.id}?away` } : null),
    onDone: onClear
  });
  // Bought and brought home in one go. It can also be undone in one go. What it really cost, only the receipt knows.
  const got = (): void => save.mutate({ supplier: commonShop(chosen) ?? SOME_SHOP, status: "arrived", checked: true, lines: chosen.flatMap(linesFor).map(({ needId, itemId, name, quantity, unit }) => ({ name, quantity, unit, ...(needId ? { need: needId } : {}), ...(itemId ? { item: itemId } : {}) })) });
  return (
    <div className={css.chosen} data-keep-clear role="region" aria-label="Ticked things">
      <p><b>{say.plural(chosen.length, "thing")}:</b> {chosen.map(nameAndAmount).join(", ")}</p>
      <IconButton label="Untick everything" onClick={onClear}><X /></IconButton>
      <div>
        <Button look="main" icon={<PackageCheck />} busy={save.isPending} onClick={whenSaid(got)}>I got these</Button>
        <Button icon={<ReceiptText />} onClick={whenSaid(onOrder)}>I ordered these</Button>
      </div>
    </div>
  );
}
