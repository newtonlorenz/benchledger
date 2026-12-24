/** The list, with the search field that is ready to type in and, on a wide screen, one item beside it. */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Boxes, ClipboardCheck, History, ListChecks, Plus, Tag } from "lucide-react";
import { Link, useLocation, useSearch, useSearchParams } from "wouter";
import type { Item } from "@benchledger/core/contract";
import { useAct, useOp } from "../../api/hooks.js";
import { useFlow } from "../../flows/index.js";
import { words } from "../../flows/stock-names.js";
import { useRemembered } from "../../flows/stock-remember.js";
import { usualBuy } from "../../flows/stock-units.js";
import { Button, ButtonLink, Empty, Menu, Page, Panel, Problem, Waiting, cx, say } from "../../kit/index.js";
import { BulkBar, labelsFor } from "./bulk.js";
import { Coming, sayComing } from "./coming.js";
import { FilterBar, SearchField, useFilters } from "./filters.js";
import { group, groupFound, headline, inState, isFiltered, narrow, ofState } from "./find.js";
import type { Filters, Grouping } from "./find.js";
import { ItemPane } from "./item.js";
import { StockList } from "./list.js";
import { MoveDialog } from "./places.js";
import { PutAway } from "./put-away.js";
import type { RowActions, RowEditing } from "./row.js";
import { putAwayHref, useStock } from "./use-stock.js";
import css from "./screen.module.css";

const GROUPINGS: readonly Grouping[] = ["place", "category", "none"];
const ARRANGED: Record<Grouping, string> = { place: "By place", category: "By category", none: "A to Z" };

export function StockScreen({ code, wide }: { code: string | null; wide: boolean }) {
  const flow = useFlow();
  const [, go] = useLocation();
  const address = useSearch();
  const { items, places, arriving, loaded, error, retry } = useStock();
  const [filters, setFilters] = useFilters();
  const [grouping, setGrouping] = useRemembered("grouping", GROUPINGS, "place");
  const [editing, setEditing] = useState<{ id: string; what: RowEditing } | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  const [moving, setMoving] = useState<Item | null>(null);
  const [params, setParams] = useSearchParams();
  const screen = useRef<HTMLDivElement>(null);
  const openId = code?.toUpperCase() ?? null;

  const text = useDeferredValue(filters.text);
  const matching = useMemo(() => narrow(items, { ...filters, text }), [items, filters, text]);
  const { these, forNow } = useMemo(() => (filters.state ? ofState(matching, filters.state) : { these: matching, forNow: [] }), [matching, filters.state]);
  const shown = useMemo(() => [...these, ...forNow], [these, forNow]);
  const ranked = text.trim() !== "";
  const found = useMemo(() => {
    const groups = ranked ? groupFound(these, text) : group(these, grouping);
    return forNow.length ? [...groups, { key: "for-now", title: "Low, but more is on its way", place: null, items: forNow }] : groups;
  }, [these, forNow, ranked, text, grouping]);
  const first = found[0]?.items[0];

  const coming = useMemo(() => new Map(items.filter((item) => item.onOrder > 0).map((item) => [item.id, sayComing(item, arriving)])), [items, arriving]);
  // What was never in stock has no place and no kind, so only words can find it.
  const strange = useMemo(() => {
    const said = words(text);
    return arriving.filter((line) => line.itemId === null && said.every((word) => words(line.name).some((part) => part.includes(word))));
  }, [arriving, text]);
  const fresh = filters.state === "low" || isFiltered({ ...filters, text: "", state: null }) ? [] : strange;
  // They count everything, so a number means the same whatever else is chosen.
  const counts = useMemo(() => ({
    low: items.filter((item) => inState(item, "low")).length,
    on_order: items.filter((item) => inState(item, "on_order")).length + arriving.filter((line) => line.itemId === null).length
  }), [items, arriving]);
  const nothing = shown.length === 0 && fresh.length === 0;
  const near = useNear(nothing ? text.trim() : "");
  const groups = near.items.length ? [{ key: "near", title: "Nothing is called that. Is it one of these?", place: null, items: near.items }] : found;
  // Somebody chose "Something I used", so a press on an amount means what was taken.
  const using = params.has("used");
  const added = useMemo(() => new Set(params.get("new")?.split(",")), [params]);

  useStartAtTop(screen, text);

  const want = useAct("save_stock", { said: ({ saved: [saved] }) => `${saved!.name}: ${say.amount(saved!.want!, saved!.unit)} on the shopping list`, next: ({ saved: [item] }) => ({ label: "Show", href: `/shopping?new=${item!.id}` }) });
  const buy = want.mutate;
  const actions = useMemo<RowActions>(() => ({
    edit: (item, what) => {
      setEditing(what && { id: item.id, what });
      if (!what) requestAnimationFrame(() => screen.current?.querySelector<HTMLElement>(`[data-item="${item.id}"] button`)?.focus());
    },
    toggle: (item) => setSelected((now) => {
      const next = new Set(now);
      if (!next.delete(item.id)) next.add(item.id);
      return next;
    }),
    move: setMoving,
    want: (item) => buy({ items: [{ item: item.id, want: usualBuy(item.unit) }] }),
    label: (item) => go(labelsFor([item])),
    change: (item) => flow.open("stock", { item })
  }), [buy, flow, go]);

  const hrefOf = useCallback((item: Item) => (item.kind === "machine" ? `/machines/${item.id}` : `/stock/${item.id}${address ? `?${address}` : ""}`), [address]);
  const list = `/stock${address ? `?${address}` : ""}`;

  if (!loaded) return <Page title="Stock" wide>{error ? <Problem error={error} onRetry={retry} /> : <Waiting rows={8} height="3.25rem" />}</Page>;
  // A printer alone is no stock. What is asked for by its code still opens.
  if (!code && arriving.length === 0 && items.every((item) => item.kind === "machine")) return <NothingYet />;
  return (
    <Page
      title="Stock" wide line={using ? "What did you use? Tap its amount." : headline(items)}
      actions={
        <div className={css.head}>
          <Menu
            label="More for stock" look="plain"
            items={[
              { label: "Count stock", icon: <ClipboardCheck />, onSelect: () => go("/stock/count") },
              { label: "Print labels", icon: <Tag />, onSelect: () => go("/stock/labels") },
              { label: "Choose several", icon: <ListChecks />, onSelect: () => setSelected(new Set()) },
              { label: "Find something I removed", icon: <History />, onSelect: () => go("/activity") },
              ...GROUPINGS.map((one) => ({ label: ARRANGED[one], current: one === grouping, onSelect: () => setGrouping(one) }))
            ]}
          />
          <Button look="main" icon={<Plus aria-hidden />} onClick={() => flow.open("stock")}>Add stock</Button>
        </div>
      }
    >
      <div ref={screen} className={cx(css.screen, openId && css.split)}>
        <div className={css.find} data-find>
          <SearchField
            value={filters.text} onChange={(typed) => setFilters({ text: typed })} autoFocus={wide && !code} focused={using && !code}
            onEnter={() => first && go(hrefOf(first))} onDown={() => screen.current?.querySelector<HTMLElement>("li[data-item] a[href], li[data-item] label > input")?.focus()}
          />
        </div>
        <div className={css.filters}><FilterBar filters={filters} onChange={setFilters} items={items} places={places} counts={counts} /></div>
        <div className={css.scroll} data-scroll={wide || undefined} data-list>
          <StockList
            groups={groups} about={`${text}|${filters.state}|${filters.kind}|${filters.category}|${filters.place}|${grouping}`} columns={wide && !openId && !ranked && grouping !== "none" ? 2 : 1}
            openId={openId} hrefOf={hrefOf} editing={editing} using={using} coming={coming} added={added} selected={selected} actions={actions} onPutAway={(things) => go(putAwayHref(things))}
          >
            {nothing && !near.asking && <NotFound filters={filters} near={near.items.length > 0} onClear={() => setFilters({ text: "", state: null, kind: null, category: null, place: null })} />}
            <Coming lines={fresh} />
            {!isFiltered(filters) && <Archived />}
          </StockList>
          {selected && (
            <BulkBar
              chosen={items.filter((item) => selected.has(item.id))} shown={shown.filter((item) => item.kind !== "machine")} places={places}
              onChoose={(chosen) => setSelected(new Set(chosen.map((item) => item.id)))} onDone={() => setSelected(null)}
            />
          )}
        </div>
        {code && <div className={css.open} data-scroll><ItemPane key={openId} code={code} closeHref={list} /></div>}
      </div>
      {moving && <MoveDialog items={[moving]} places={places} onClose={() => setMoving(null)} onDone={() => undefined} />}
      {params.has("put") && <PutAway ids={params.get("put")!.split(",")} onClose={() => setParams((now) => { now.delete("put"); return now; }, { replace: true })} />}
    </Page>
  );
}

/** Other words, another list: it starts at its first result, just below the search field. */
function useStartAtTop(screen: React.RefObject<HTMLDivElement | null>, text: string): void {
  useEffect(() => {
    const list = screen.current?.querySelector<HTMLElement>("[data-list]");
    if (!list || !text.trim()) return;
    list.scrollTop = 0;
    const under = screen.current!.querySelector("[data-find]")!.getBoundingClientRect().bottom;
    const { top } = list.getBoundingClientRect();
    if (top < under) window.scrollBy(0, top - under);
  }, [screen, text]);
}

/** Nothing has every word. The closest few may still be what was meant. They stay while the next letter is looked up. */
function useNear(text: string): { items: Item[]; asking: boolean } {
  const enabled = text.length > 1;
  const { data, isPending } = useOp("find_stock", { queries: [text || " "], limit: 5 }, { enabled });
  const [last, setLast] = useState(NONE);
  const items = !enabled ? NONE : (data?.results[0]?.items ?? last);
  if (items !== last) setLast(items);
  return { items, asking: enabled && isPending };
}
const NONE: Item[] = [];

function NotFound({ filters, near, onClear }: { filters: Filters; near: boolean; onClear: () => void }) {
  const flow = useFlow();
  const text = filters.text.trim();
  const others = Object.values({ ...filters, text: "" }).some((value) => value !== null && value !== "");
  const actions = <>{text && <Button look="main" icon={<Plus aria-hidden />} onClick={() => flow.open("stock", { name: text })}>Add it to stock</Button>}<Button onClick={onClear}>Show everything</Button></>;
  return (
    <div className={css.none}>
      {near ? <p>{actions}</p> : <Empty title={text ? `Nothing called "${text}"${others ? " with these filters" : ""}` : "Nothing here"} action={actions} />}
      {text && !others && <p className={css.gone}>Removed by mistake? Look in <Link href="/activity">All changes</Link>.</p>}
    </div>
  );
}

/** What was put away stays findable, at the very end. */
function Archived() {
  const [open, setOpen] = useState(false);
  const { data } = useOp("find_stock", { archived: true, limit: 500 });
  const items = data?.results[0]?.items ?? [];
  const back = useAct("save_stock", { said: (output) => `${output.saved[0]!.name} is back in stock` });
  if (items.length === 0) return null;
  if (!open) return <p className={css.archived}><Button size="small" onClick={() => setOpen(true)}>Show {say.plural(items.length, "archived thing")}</Button></p>;
  return (
    <section className={css.archived} aria-label="Archived">
      <h2>Archived</h2>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <Link href={`/stock/${item.id}`}>{item.name}</Link>
            <Button look="quiet" size="small" busy={back.isPending} onClick={() => back.mutate({ items: [{ item: item.id, archived: false }] })}>Bring back</Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function NothingYet() {
  const flow = useFlow();
  return (
    <Page title="Stock" line="What you own, how much, and where it is." wide>
      <Panel>
        <Empty icon={<Boxes aria-hidden />} title="Nothing in stock yet" action={<><Button look="main" icon={<Plus aria-hidden />} onClick={() => flow.open("stock")}>Add stock</Button><ButtonLink href="/connect">Let an assistant do it</ButtonLink></>}>
          Type or paste a list, such as "50 M3x12 screws, drawer 4". Or show an assistant photos of your drawers and ask it to write them down. Counting can wait.
        </Empty>
        <Archived />
      </Panel>
    </Page>
  );
}
