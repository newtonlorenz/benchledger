/** The shopping list with the orders beside it. */
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "wouter";
import { Copy, ReceiptText, Share2, Truck } from "lucide-react";
import type { Shopping } from "@benchledger/core/contract";
import { useOp } from "../../api/hooks.js";
import { useNow } from "../../api/queue.js";
import { OrderForm } from "../../flows/order-form.js";
import { useRemembered } from "../../flows/stock-remember.js";
import { Button, Menu, Page, Problem, Waiting, copyText, useToast } from "../../kit/index.js";
import { comingLine } from "./order-state.js";
import { OnItsWay, Recent } from "./orders.js";
import css from "./overview.module.css";
import { asText, byProject, byShop, headline, inAmount, purchasesOf } from "./purchases.js";
import type { Group } from "./purchases.js";
import { canShare, shareText } from "./share.js";
import { amountIn, useTicked } from "./ticked.js";
import { GROUPINGS, ToBuy } from "./to-buy.js";

export function Overview() {
  const { data, error, refetch } = useOp("get_shopping", {});
  if (!data) return <Page title="Shopping">{error ? <Problem error={error} onRetry={() => void refetch()} /> : <Waiting rows={3} height="9rem" />}</Page>;
  return <Lists data={data} />;
}

function Lists({ data }: { data: Shopping }) {
  const now = useNow(60_000);
  const [writing, setWriting] = useState(false);
  const [by, setBy] = useRemembered("shopping", GROUPINGS, "project");
  const [ticked, change] = useTicked();
  const [params] = useSearchParams();
  const added = useMemo(() => new Set(params.get("new")?.split(",")), [params]);
  const listed = useMemo(() => purchasesOf(data), [data]);
  // What somebody ticked counts with the amount they gave it, in the sums and in what is sent.
  const purchases = useMemo(() => listed.map((purchase) => (purchase.key in ticked ? inAmount(purchase, amountIn(ticked[purchase.key]!, purchase.unit)) : purchase)), [listed, ticked]);
  const groups = useMemo(() => (by === "shop" ? byShop(purchases) : byProject(purchases)), [purchases, by]);
  const coming = comingLine(data.open, now);
  return (
    <Page
      title="Shopping"
      line={<>{coming && <Coming {...coming} />}{purchases.length ? headline(purchases) : "Nothing is missing right now."}</>}
      actions={<Actions groups={groups} onOrder={() => setWriting(true)} />}
    >
      <div className={css.columns}>
        <ToBuy groups={groups} by={by} onBy={setBy} purchases={purchases} ticked={ticked} change={change} open={data.open} added={added} />
        {(data.open.length > 0 || data.recent.length > 0) && (
          <div className={css.orders}>
            <OnItsWay orders={data.open} now={now} />
            <Recent orders={data.recent} />
          </div>
        )}
      </div>
      {writing && <OrderForm onClose={() => setWriting(false)} />}
    </Page>
  );
}

/** For whoever is at the door with a parcel: to that order, or down the page when there are more. */
function Coming({ said, href }: { said: string; href: string }) {
  const inside = <><Truck aria-hidden /><span>{said}</span></>;
  return href.startsWith("#") ? <a href={href} className={css.coming}>{inside}</a> : <Link href={href} className={css.coming}>{inside}</Link>;
}

/** The list can be taken along, just as it stands on the page. On a phone both are behind the three dots beside the title, so that the list starts on the first screen. */
function Actions({ groups, onOrder }: { groups: readonly Group[]; onOrder: () => void }) {
  const toast = useToast();
  const order = { label: "Add an order", icon: <ReceiptText />, onSelect: onOrder };
  if (groups.length === 0) return <Button icon={order.icon} onClick={onOrder}>{order.label}</Button>;
  const text = asText(groups);
  const copy = async (): Promise<void> => {
    const copied = await copyText(text);
    toast.show(copied ? "The list is copied" : "This browser did not allow copying", copied ? {} : { tone: "bad" });
  };
  const send = canShare() ? { label: "Send list", icon: <Share2 />, onSelect: () => void shareText("Shopping list", text).catch(copy) } : { label: "Copy list", icon: <Copy />, onSelect: () => void copy() };
  return (
    <>
      <Menu label="More for the list" look="plain" items={[send, order]} />
      <div className={css.spelled}>{[send, order].map(({ label, icon, onSelect }) => <Button key={label} icon={icon} onClick={onSelect}>{label}</Button>)}</div>
    </>
  );
}
