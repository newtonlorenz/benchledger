/** What was ordered, what each thing is for and where it lives. */
import { Link } from "wouter";
import type { Item, Order } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { Button, ButtonLink, Empty, Panel, Tape, say } from "../../kit/index.js";
import { askWhere } from "../stock/use-stock.js";
import css from "./order-page.module.css";
import { isOpen, notCounted, sayCounted, stillToCome } from "./order-state.js";
import { list } from "./purchases.js";

export function OrderLines({ order, items, homeless, onEdit }: { order: Order; items: ReadonlyMap<string, Item>; /** How many of the things that came have no place. */ homeless: number; onEdit: () => void }) {
  const counted = useAct("save_order", { said: sayCounted(order) });
  if (order.lines.length === 0) {
    const open = isOpen(order);
    return (
      <Panel title="What is in it">
        <Empty title="Nobody wrote down what is in it" action={open && <Button onClick={onEdit}>Write it down</Button>}>{open && "Do that before it comes and it all goes into stock by itself."}</Empty>
      </Panel>
    );
  }
  const unseen = notCounted(order);
  // Only when others were counted does it matter which ones are left.
  const which = [...new Set(unseen.map((line) => line.name))];
  const someCounted = order.lines.some((line) => line.counted);
  return (
    <Panel title="What is in it" count={order.lines.length} flush>
      {unseen.length > 0 && (
        <div className={css.todo}>
          <p>{someCounted ? `Not counted yet: ${which.length > 3 ? say.plural(which.length, "thing") : list(which)}.` : "Not counted yet."}</p>
          <div>
            <Button size="small" busy={counted.isPending} onClick={() => counted.mutate({ order: order.id, checked: true })}>I counted, it is right</Button>
            <ButtonLink size="small" href={`/shopping/${order.id}?receive`}>Something is different</ButtonLink>
          </div>
        </div>
      )}
      {homeless > 0 && (
        <div className={css.todo}>
          <p>{say.plural(homeless, "thing has", "things have")} no place yet.</p>
          <ButtonLink size="small" look="main" href={`/shopping/${order.id}?away`}>{askWhere(homeless)}</ButtonLink>
        </div>
      )}
      <ul>{order.lines.map((line) => <Line key={line.id} line={line} order={order} item={line.itemId ? items.get(line.itemId) : undefined} />)}</ul>
      {(order.shipping !== null || order.total !== null) && (
        <dl className={css.sums}>
          {order.shipping !== null && <div><dt>Shipping</dt><dd>{order.shipping === 0 ? "Free" : say.money(order.shipping, order.currency)}</dd></div>}
          {order.total !== null && <div><dt>Total</dt><dd><b>{say.money(order.total, order.currency)}</b></dd></div>}
        </dl>
      )}
    </Panel>
  );
}

function Line({ line, order, item }: { line: Order["lines"][number]; order: Order; item: Item | undefined }) {
  const missing = stillToCome(line);
  const some = say.amount(line.received, line.unit);
  const came = missing <= 0 ? isOpen(order) && "Came" : line.received > 0 ? (isOpen(order) ? `${some} came, ${say.amount(missing, line.unit)} missing` : `Only ${some} came`) : order.status === "arrived" && "Did not come";
  return (
    <li className={css.line}>
      <div className={css.what}>
        <h3>{item ? <Link href={`/stock/${item.id}`}>{line.name}</Link> : line.name}</h3>
        <p>
          {line.projectName && <span>For <Link href={`/go/${line.needId}`}>{line.projectName}</Link></span>}
          {came && <span>{came}</span>}
          {item?.location && <Tape size="small">{item.location}</Tape>}
        </p>
      </div>
      <b className={css.count}>{say.amount(line.quantity, line.unit)}</b>
      <span className={css.paid}>{line.price !== null && say.money(line.price, order.currency)}</span>
    </li>
  );
}
