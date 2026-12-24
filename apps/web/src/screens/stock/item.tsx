/** One item: how many, where, and how sure we are. Beside the list on a desk, a page of its own on a phone. */
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Link, Redirect, useLocation, useSearch } from "wouter";
import type { ItemDetail } from "@benchledger/core/contract";
import type { ApiError } from "../../api/client.js";
import { useOp } from "../../api/hooks.js";
import { ButtonLink, Empty, Page, Panel, Problem, Waiting, say } from "../../kit/index.js";
import { AmountHistory } from "./history.js";
import { ItemAmount } from "./item-amount.js";
import type { Open } from "./item-amount.js";
import { ItemMenu } from "./item-menu.js";
import { ItemPhotos } from "./item-photos.js";
import { ItemMore } from "./item-more.js";
import { useStock } from "./use-stock.js";
import css from "./item.module.css";

/** The item that was asked for, never the one shown before it while the new one loads. */
function useItem(code: string) {
  const query = useOp("get_item", { item: code });
  const known = useStock().items.find((item) => item.id === code.toUpperCase());
  const detail = query.isPlaceholderData ? undefined : query.data;
  return { detail, item: detail?.item ?? known, error: query.isPlaceholderData ? null : query.error, retry: () => void query.refetch() };
}

function Missing({ code, error, retry }: { code: string; error: ApiError; retry: () => void }) {
  if (error.code !== "not_found") return <Problem error={error} onRetry={retry} />;
  return <Empty title={`${code} is not in stock any more`} action={<ButtonLink href="/stock">All stock</ButtonLink>}>It was removed, or its label belongs to another workshop.</Empty>;
}

/** "Fastener part by Brand, model 91290A115" */
function kindLine(item: ItemDetail["item"]): string {
  const made = [item.brand, item.model].filter(Boolean).join(" ");
  return [item.category ?? say.KINDS[item.kind], made].filter(Boolean).join(", ");
}

interface ItemBodyProps {
  detail: ItemDetail | undefined;
  item: ItemDetail["item"];
  named: boolean;
  open: Open | null;
  onOpen: (open: Open | null) => void;
  listHref: string;
}

function ItemBody({ detail, item, named, open, onOpen, listHref }: ItemBodyProps) {
  const [, go] = useLocation();
  return (
    <div className={css.body}>
      <Panel className={css.hero}>
        {/* Whoever comes from the search lands here, with Count as the first stop. */}
        <div className={css.main} role="group" aria-label={[item.name, say.stock(item), item.location].filter(Boolean).join(", ")} data-opened>
          {named && <h2>{item.name}</h2>}
          <p className={css.kind}>{kindLine(item)}</p>
          <ItemAmount item={item} detail={detail} open={open} onOpen={onOpen} onGone={() => go(listHref)} />
        </div>
        <ItemPhotos item={item} />
      </Panel>
      {detail ? (
        <>
          <ItemMore detail={detail} />
          <AmountHistory detail={detail} />
        </>
      ) : <Waiting rows={3} height="6rem" />}
    </div>
  );
}

export function ItemPane({ code, closeHref }: { code: string; closeHref: string }) {
  const { detail, item, error, retry } = useItem(code);
  const [open, setOpen] = useState<Open | null>(null);
  useEffect(() => {
    if (item) document.title = `${item.name} | BenchLedger`;
    return () => {
      document.title = "Stock | BenchLedger";
    };
  }, [item]);
  if (item?.kind === "machine") return <Redirect to={`/machines/${item.id}`} replace />;
  return (
    <section aria-label={item?.name ?? "Item"} className={css.pane}>
      <div className={css.tools}>
        {item && <ItemMenu item={item} closeHref={closeHref} onOpen={setOpen} />}
        <Link href={closeHref} className={css.close} aria-label="Close"><X aria-hidden /></Link>
      </div>
      {error && !detail ? <Panel><Missing code={code} error={error} retry={retry} /></Panel> : item ? <ItemBody item={item} detail={detail} named open={open} onOpen={setOpen} listHref={closeHref} /> : <Waiting rows={3} height="9rem" />}
    </section>
  );
}

export function ItemPage({ code }: { code: string }) {
  const { detail, item, error, retry } = useItem(code);
  const [open, setOpen] = useState<Open | null>(null);
  const address = useSearch();
  const list = `/stock${address ? `?${address}` : ""}`;
  const back = { href: list, label: "Stock" };
  if (error && !detail) return <Page title="Stock" back={back}><Missing code={code} error={error} retry={retry} /></Page>;
  if (!item) return <Page title="" back={back}><Waiting rows={3} height="9rem" /></Page>;
  if (item.kind === "machine") return <Redirect to={`/machines/${item.id}`} replace />;
  return (
    <Page title={item.name} back={back} actions={<ItemMenu item={item} closeHref={list} onOpen={setOpen} />}>
      <ItemBody item={item} detail={detail} named={false} open={open} onOpen={setOpen} listHref={list} />
    </Page>
  );
}
