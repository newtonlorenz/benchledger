/** Orders under way, and what came lately. */
import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { Ban, PackageCheck, PackageOpen, PackageX, Truck } from "lucide-react";
import type { Order } from "@benchledger/core/contract";
import { useAct, useOp } from "../../api/hooks.js";
import { Button, Menu, Panel, say } from "../../kit/index.js";
import type { MenuItem } from "../../kit/index.js";
import { cameInPart, homelessIn, inStock, isDue, notCounted, outstanding, sayWhen, stillToCome } from "./order-state.js";
import { askWhere } from "../stock/use-stock.js";
import css from "./orders.module.css";
import { list } from "./purchases.js";

export function OnItsWay({ orders, now }: { orders: readonly Order[]; now: number }) {
  if (orders.length === 0) return null;
  return (
    <Panel title="On its way" count={orders.length} flush id="on-its-way" className={css.way}>
      <ul>{orders.map((order) => <Coming key={order.id} order={order} now={now} />)}</ul>
    </Panel>
  );
}

const SHOWN = 4;

function Coming({ order, now }: { order: Order; now: number }) {
  const { act, busy } = useOrderAct(order, true);
  const left = outstanding(order);
  return (
    <li className={css.order}>
      <header>
        <h3><Link href={`/shopping/${order.id}`}>{order.supplier}</Link></h3>
        <span data-due={isDue(order, now) || undefined}>{sayWhen(order, now)}</span>
      </header>
      {left.length > 0 && (
        <ul>
          {left.slice(0, SHOWN).map((line) => <li key={line.id}><b>{say.amount(stillToCome(line), line.unit)}</b> {line.name}</li>)}
          {left.length > SHOWN && <li><Link href={`/shopping/${order.id}`}>and {left.length - SHOWN} more</Link></li>}
        </ul>
      )}
      <div className={css.actions}>
        <Answers order={order} act={act} busy={busy} />
        <Menu label={`More for the ${order.supplier} order`} items={orderMenu(order, act)} />
      </div>
    </li>
  );
}

/** What became of the parcel, in one press. Both answers are as likely, so neither is the main one. */
export function Answers({ order, act, busy, large }: { order: Order; act: OrderActs; busy: boolean; large?: boolean }) {
  const size = large ? "large" : "normal";
  if (order.lines.length === 0) return <Button size={size} icon={<PackageCheck />} busy={busy} onClick={act.arrived}>It is here</Button>;
  if (cameInPart(order)) return <><Button size={size} busy={busy} onClick={act.arrived}>The rest came</Button><Button size={size} busy={busy} onClick={act.thatWasAll}>It is not coming</Button></>;
  return <><Button size={size} busy={busy} onClick={act.arrived}>It all came</Button><Button size={size} onClick={act.receive}>Not all of it</Button></>;
}

export function Recent({ orders }: { orders: readonly Order[] }) {
  const [all, setAll] = useState(false);
  const stock = useOp("find_stock", { limit: 5000 }, { enabled: orders.length > 0 });
  const homeless = useMemo(() => new Set((stock.data?.results[0]?.items ?? []).flatMap((item) => (item.location === null ? [item.id] : []))), [stock.data]);
  if (orders.length === 0) return null;
  return (
    <Panel title="Came lately">
      <ul className={css.recent}>
        {(all ? orders : orders.slice(0, 4)).map((order) => (
          <li key={order.id}>
            <Link href={`/shopping/${order.id}`}>{order.supplier}<small>{summary(order)}</small></Link>
            {/* Counting is up to whoever has the time, so it is said and never asked. The order itself is where it is done. */}
            <span>{order.status === "cancelled" ? "cancelled" : say.ago(order.arrivedAt ?? order.updatedAt)}{notCounted(order).length > 0 && ", not counted"}</span>
            <NoPlace order={order} homeless={homeless} />
          </li>
        ))}
      </ul>
      {orders.length > 4 && !all && <Button look="quiet" size="small" onClick={() => setAll(true)}>Show {orders.length - 4} more</Button>}
    </Panel>
  );
}

/** What came is only half the job. This leads to where the rest of it is done. */
function NoPlace({ order, homeless }: { order: Order; homeless: ReadonlySet<string> }) {
  const away = homelessIn(order, homeless).length;
  return away > 0 && <p><Link href={`/shopping/${order.id}?away`}>{away} {away === 1 ? "has" : "have"} no place yet</Link></p>;
}

function summary(order: Order): string {
  const names = order.lines.map((line) => line.name);
  return names.length > 2 ? `${names[0]} and ${names.length - 1} more` : list(names);
}

export interface OrderActs {
  arrived: () => void;
  shipped: () => void;
  notShipped: () => void;
  cancelled: () => void;
  /** The shop will not send what is missing. The order ends with what came. */
  thatWasAll: () => void;
  /** Goes to where the amounts can be given one by one. */
  receive: () => void;
}

/** What can happen to an order, for the list and for the order itself. Each can be taken back. `fromList` leads on to the order, where things are put away. */
export function useOrderAct(order: Order, fromList = false): { act: OrderActs; busy: boolean } {
  const [, go] = useLocation();
  const { supplier } = order;
  const stock = useOp("find_stock", { limit: 5000 }, { enabled: fromList });
  const placed = new Set((stock.data?.results[0]?.items ?? []).flatMap((item) => (item.location === null ? [] : [item.id])));
  const homeless = ({ lines }: Order): number => new Set(lines.flatMap(({ itemId }) => (itemId && placed.has(itemId) ? [] : [itemId]))).size;
  const save = useAct("save_order", {
    said: ({ order: saved, notes }, { received }) => (received ? `The ${supplier} order is closed. ${list(outstanding(order).map((line) => line.name))} did not come`
      : { arrived: inStock(notes) ?? `The ${supplier} order is here`, shipped: `${supplier} has sent it`, ordered: `${supplier} has not sent it yet`, cancelled: `The ${supplier} order is cancelled` }[saved.status]),
    next: ({ order: saved }, { received }) => (fromList && saved.status === "arrived" && !received && homeless(saved) > 0 ? { label: askWhere(homeless(saved)), href: `/shopping/${saved.id}?away` } : null)
  });
  const set = (status: Order["status"]) => () => save.mutate({ order: order.id, status });
  return {
    busy: save.isPending,
    act: {
      // Nobody opened the bags, so nothing is counted yet.
      arrived: () => save.mutate({ order: order.id, status: "arrived", checked: false }),
      shipped: set("shipped"), notShipped: set("ordered"), cancelled: set("cancelled"),
      thatWasAll: () => save.mutate({ order: order.id, status: "arrived", checked: false, received: order.lines.filter((line) => line.received > 0).map((line) => ({ line: line.id, quantity: line.received })) }),
      receive: () => go(`/shopping/${order.id}?receive`)
    }
  };
}

/** What else may have happened to an order that is under way. */
export function orderMenu(order: Order, act: OrderActs): (MenuItem | false)[] {
  const some = cameInPart(order);
  return [
    some && { label: "Only some of it came", icon: <PackageOpen />, onSelect: act.receive },
    !some && order.status === "ordered" && { label: "It has shipped", icon: <Truck />, onSelect: act.shipped },
    !some && order.status === "shipped" && { label: "It has not shipped yet", icon: <PackageX />, onSelect: act.notShipped },
    !some && { label: "It was cancelled", icon: <Ban />, onSelect: act.cancelled }
  ];
}
