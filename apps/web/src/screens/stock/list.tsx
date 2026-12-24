/** The rows, by place, by category or by how well they match. Draws more as you get near the end. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { ClipboardCheck } from "lucide-react";
import type { Item } from "@benchledger/core/contract";
import { Button, ButtonLink, Tape, cx } from "../../kit/index.js";
import { deal, firstRows } from "./find.js";
import type { Group } from "./find.js";
import { StockRow } from "./row.js";
import type { RowActions, RowEditing } from "./row.js";
import { askWhere } from "./use-stock.js";
import css from "./list.module.css";

const STEP = 80;

interface StockListProps {
  groups: readonly Group[];
  /** Changes when a different list is asked for, which starts from the top again. */
  about: string;
  columns: number;
  openId: string | null;
  hrefOf: (item: Item) => string;
  /** Which item is being changed in its row, and what of it. */
  editing: { id: string; what: RowEditing } | null;
  /** Somebody came to write down what they used. */
  using: boolean;
  /** By item code: "2 pcs on the way, due tomorrow". */
  coming: ReadonlyMap<string, string>;
  /** The codes of what was added a moment ago. */
  added: ReadonlySet<string>;
  /** Null when nothing is being selected. */
  selected: ReadonlySet<string> | null;
  actions: RowActions;
  /** Asks for a place for everything in the group that has none. */
  onPutAway: (items: readonly Item[]) => void;
  /** Below the last row, once all are drawn. */
  children?: ReactNode;
}

export function StockList({ groups, about, columns, openId, hrefOf, editing, using, coming, added, selected, actions, onPutAway, children }: StockListProps) {
  const box = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const total = groups.reduce((sum, group) => sum + group.items.length, 0);
  /** The last row that has to be there: the open one, or one that was just added. */
  const neededAt = useMemo(() => groups.flatMap((group) => group.items).findLastIndex((item) => item.id === openId || added.has(item.id)), [groups, openId, added]);
  const firstAdded = useMemo(() => groups.flatMap((group) => group.items).find((item) => added.has(item.id))?.id, [groups, added]);
  const [grown, setGrown] = useState({ about, rows: STEP });
  // A new list starts short; what is asked for always has its row.
  const limit = Math.max(grown.about === about ? grown.rows : STEP, neededAt + 10);
  const more = limit < total;
  const dealt = useMemo(() => deal(firstRows(groups, limit), columns), [groups, limit, columns]);

  useEffect(() => {
    if (!more || !end.current) return;
    if (!("IntersectionObserver" in window)) return setGrown({ about, rows: total });
    const watcher = new IntersectionObserver((seen) => seen.some((entry) => entry.isIntersecting) && setGrown({ about, rows: limit + STEP }), { root: box.current!.closest("[data-scroll]"), rootMargin: "1200px 0px" });
    watcher.observe(end.current);
    return () => watcher.disconnect();
  }, [more, about, limit, total]);

  useEffect(() => {
    if (firstAdded) box.current!.querySelector(`[data-item="${CSS.escape(firstAdded)}"]`)?.scrollIntoView({ block: "center" });
  }, [firstAdded, added]);

  // Opening or closing an item changes the width of the list. The row that was pressed stays in view.
  const wasOpen = useRef(openId);
  useLayoutEffect(() => {
    const id = openId ?? wasOpen.current;
    wasOpen.current = openId;
    const row = id && box.current?.querySelector(`[data-item="${CSS.escape(id)}"]`);
    if (!row) return;
    const { top, bottom } = row.getBoundingClientRect();
    const frame = box.current!.closest("[data-scroll]")?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
    if (top < frame.top + 50 || bottom > frame.bottom) row.scrollIntoView({ block: "center" });
  }, [openId, columns]);

  const step = (event: KeyboardEvent): void => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const links = [...box.current!.querySelectorAll<HTMLElement>("li[data-item] a[href], li[data-item] label > input")];
    const at = links.indexOf(event.target as HTMLElement);
    if (at < 0) return;
    event.preventDefault();
    links[at + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
  };

  return (
    <div ref={box} onKeyDown={step}>
      <div className={css.columns} data-columns={columns}>
        {dealt.map((column, n) => (
          <div key={n} className={css.column}>
            {column.map((group) => (
              <section key={group.key} className={css.group} aria-label={group.title ?? "Stock"}>
                {group.title && (
                  <header className={css.head}>
                    <h2 className={cx(!group.place && css.plain)}>{group.place ? <Tape>{group.title}</Tape> : group.title}</h2>
                    {group.place && <ButtonLink size="small" icon={<ClipboardCheck aria-hidden />} href={`/stock/count?place=${encodeURIComponent(group.place)}`} aria-label={`Count ${group.place}`}>Count</ButtonLink>}
                    {group.key === "" && <Button size="small" onClick={() => onPutAway(group.items)}>{askWhere(group.items.length)}</Button>}
                  </header>
                )}
                <ul>
                  {group.items.map((item) => (
                    <StockRow
                      key={item.id} item={item} href={hrefOf(item)} replace={openId !== null} open={item.id === openId} showPlace={!group.place} coming={coming.get(item.id)} added={added.has(item.id)} using={using} actions={actions}
                      editing={editing?.id === item.id ? editing.what : null} selected={selected ? selected.has(item.id) : null}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ))}
      </div>
      {more ? <div ref={end} className={css.end} aria-hidden /> : children}
    </div>
  );
}
