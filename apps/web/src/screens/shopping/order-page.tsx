/** One order: when it comes, what is in it, and putting it away when it does. */
import { useMemo, useState } from "react";
import { Link, Redirect, useLocation, useSearch } from "wouter";
import { ExternalLink, MapPinned, Pencil, Trash2 } from "lucide-react";
import type { Item, Order } from "@benchledger/core/contract";
import { useAct, useOp } from "../../api/hooks.js";
import { useNow } from "../../api/queue.js";
import { OrderForm } from "../../flows/order-form.js";
import { ButtonLink, Code, Facts, Menu, Page, Panel, Problem, Waiting, say } from "../../kit/index.js";
import { ActivityRows } from "../bench/lately.js";
import { PutAway } from "../stock/put-away.js";
import { OrderLines } from "./order-lines.js";
import css from "./order-page.module.css";
import { cameInPart, homelessIn, isDue, isFromAShop, isOpen, outstanding, standing } from "./order-state.js";
import { Answers, orderMenu, useOrderAct } from "./orders.js";
import { Receive } from "./receive.js";

const BACK = { href: "/shopping", label: "Shopping" };

export function OrderPage({ id }: { id: string }) {
  const { data, error, refetch } = useOp("fetch", { id });
  if (error && !data) return <Page title={`Order ${id}`} back={BACK}><Problem error={error} onRetry={() => void refetch()} /></Page>;
  // It was here until somebody took it back.
  if (error?.status === 404) return <Redirect to="/shopping" replace />;
  if (!data) return <Page title="" back={BACK}><Waiting rows={2} height="9rem" /></Page>;
  if (data.type !== "order") return <Page title={`Order ${id}`} back={BACK}><p>There is something else under this code. <Link href={`/go/${id}`}>Open it</Link></p></Page>;
  return <Shown order={data.data as Order} />;
}

function Shown({ order }: { order: Order }) {
  const now = useNow(60_000);
  const [, go] = useLocation();
  // Both steps are in the address, so a message or the Bench can lead straight to them.
  const step = new URLSearchParams(useSearch());
  const receiving = step.has("receive") && (isOpen(order) ? outstanding(order).length > 0 : order.status === "arrived");
  const stay = (): void => go(`/shopping/${order.id}`, { replace: true });
  const [editing, setEditing] = useState(false);
  const { act, busy } = useOrderAct(order);
  const remove = useAct("remove", { said: (output) => output.summary, onDone: () => go("/shopping", { replace: true }) });
  const stock = useOp("find_stock", { limit: 5000 });
  const items = useMemo(() => new Map((stock.data?.results[0]?.items ?? []).map((item): [string, Item] => [item.id, item])), [stock.data]);
  const homeless = homelessIn(order, new Set([...items.values()].flatMap((item) => (item.location === null ? [item.id] : []))));
  return (
    <Page
      title={order.supplier} back={BACK} line={standing(order, now)}
      actions={
        <Menu
          label={`More for ${order.supplier}`} look="plain"
          items={[
            { label: "Edit", icon: <Pencil />, onSelect: () => setEditing(true) },
            ...(isOpen(order) ? orderMenu(order, act) : []),
            { label: isFromAShop(order) ? "Remove this" : "Remove this order", icon: <Trash2 />, danger: true, onSelect: () => remove.mutate({ id: order.id }) }
          ]}
        />
      }
    >
      <div className={css.columns}>
        <div className={css.main}>
          {receiving ? <Receive order={order} onDone={stay} />
            : isOpen(order) && <Panel title={cameInPart(order) ? "Did the rest come?" : isDue(order, now) ? "What came?" : "Is it here already?"}><div className={css.answers}><Answers order={order} act={act} busy={busy} large /></div></Panel>}
          {!receiving && <OrderLines order={order} items={items} homeless={homeless.length} onEdit={() => setEditing(true)} />}
        </div>
        <Details order={order} />
        <History id={order.id} />
      </div>
      {step.has("away") && <PutAway ids={homeless} onClose={stay} />}
      {editing && <OrderForm order={order} onClose={() => setEditing(false)} />}
    </Page>
  );
}

function Details({ order }: { order: Order }) {
  const shop = isFromAShop(order);
  return (
    <Panel title="Details" className={css.side}>
      <div className={css.details}>
        <Facts
          rows={[
            !shop && ["Status", say.ORDER[order.status]], ["Order number", order.number], [shop ? "Bought" : "Ordered", order.orderedAt && say.day(order.orderedAt)],
            isOpen(order) && ["Expected", order.expectedAt && say.day(order.expectedAt)], !shop && ["Came", order.arrivedAt && say.day(order.arrivedAt)],
            order.lines.length === 0 && order.total !== null && ["Total", say.money(order.total, order.currency)], ["Code", <Code key="code">{order.id}</Code>]
          ]}
        />
        {order.note && <p className={css.note}>{order.note}</p>}
        {(order.trackingUrl || order.url) && (
          <div className={css.links}>
            {order.trackingUrl && <ButtonLink href={order.trackingUrl} target="_blank" rel="noreferrer" icon={<MapPinned aria-hidden />}>Track the parcel</ButtonLink>}
            {order.url && <ButtonLink href={order.url} target="_blank" rel="noreferrer" icon={<ExternalLink aria-hidden />}>Open at the shop</ButtonLink>}
          </div>
        )}
      </div>
    </Panel>
  );
}

/** Who changed what, so a wrong delivery can still be taken back tomorrow. */
function History({ id }: { id: string }) {
  const { data } = useOp("list_activity", { limit: 200 });
  const mine = data?.activity.filter((entry) => entry.refs.includes(id)) ?? [];
  if (mine.length === 0) return null;
  return <Panel title="What happened"><ActivityRows activity={mine} /></Panel>;
}
