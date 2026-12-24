/** What can be done with several things at once. */
import { useState } from "react";
import { Archive, ArchiveRestore, MapPin, ShoppingCart, Tag } from "lucide-react";
import { useLocation } from "wouter";
import type { Item } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { usualBuy } from "../../flows/stock-units.js";
import { Button, say, useToast } from "../../kit/index.js";
import { isLow } from "./find.js";
import type { Place } from "./find.js";
import { MoveDialog } from "./places.js";
import css from "./bulk.module.css";

export const labelsFor = (items: readonly Item[]): string => `/stock/labels?items=${items.map((item) => item.id).join(",")}`;

interface BulkBarProps {
  chosen: readonly Item[];
  shown: readonly Item[];
  places: readonly Place[];
  onChoose: (items: readonly Item[]) => void;
  onDone: () => void;
}

export function BulkBar({ chosen, shown, places, onChoose, onDone }: BulkBarProps) {
  const [moving, setMoving] = useState(false);
  const [, go] = useLocation();
  const many = say.plural(chosen.length, "thing");
  const archived = chosen.length > 0 && chosen.every((item) => item.archivedAt);
  const toast = useToast();
  const listed = `${many} on the shopping list`;
  const want = useAct("save_stock", { said: listed, onDone });
  const buy = (): void => {
    // What is low is there by itself, with a better amount than this one.
    const items = chosen.filter((item) => !isLow(item)).map((item) => ({ item: item.id, want: item.want ?? usualBuy(item.unit) }));
    if (items.length) return want.mutate({ items });
    toast.show(listed);
    onDone();
  };
  const archive = useAct("save_stock", { said: archived ? `${many} back in stock` : `${many} archived`, onDone });
  const none = chosen.length === 0;
  const all = chosen.length === shown.length;
  return (
    <div className={css.bar} data-keep-clear role="region" aria-label="Selected things">
      <p aria-live="polite">{none ? "Choose what to change" : `${chosen.length} chosen`}</p>
      <Button look="quiet" size="small" onClick={() => onChoose(all ? [] : shown)}>{all ? "Choose none" : `Choose all ${shown.length}`}</Button>
      <Button look="quiet" size="small" className={css.done!} onClick={onDone}>Done</Button>
      <div className={css.actions}>
        <Button icon={<MapPin aria-hidden />} disabled={none} onClick={() => setMoving(true)}>Move</Button>
        <Button icon={<Tag aria-hidden />} disabled={none} onClick={() => go(labelsFor(chosen))}>Labels</Button>
        <Button icon={<ShoppingCart aria-hidden />} disabled={none} busy={want.isPending} onClick={buy}>Buy more</Button>
        <Button icon={archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />} disabled={none} busy={archive.isPending} onClick={() => archive.mutate({ items: chosen.map((item) => ({ item: item.id, archived: !archived })) })}>{archived ? "Bring back" : "Archive"}</Button>
      </div>
      {moving && <MoveDialog items={chosen} places={places} onClose={() => setMoving(false)} onDone={onDone} />}
    </div>
  );
}
