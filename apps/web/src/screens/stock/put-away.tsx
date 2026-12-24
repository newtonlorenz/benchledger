/** After a delivery or a long list: one thing after the other, each to its place. */
import { useEffect, useState } from "react";
import { useAct } from "../../api/hooks.js";
import { Button, Dialog, say } from "../../kit/index.js";
import { Picture } from "./picture.js";
import { PlacePicker } from "./places.js";
import { useStock } from "./use-stock.js";
import css from "./places.module.css";

/** `ids` may hold things that have a place already. They are left where they are. */
export function PutAway({ ids, onClose }: { ids: readonly string[]; onClose: () => void }) {
  const { items, places, loaded } = useStock();
  const [done, setDone] = useState<readonly string[]>([]);
  const left = ids.flatMap((id) => items.find((item) => item.id === id && !item.location && !done.includes(id)) ?? []);
  const item = left[0];
  const next = (id: string): void => setDone((now) => [...now, id]);
  const save = useAct("save_stock", { said: ({ saved: [saved] }) => `${saved!.name}: ${saved!.location}`, onDone: (_, { items: [sent] }) => next(sent!.item!) });
  const finished = loaded && !item;
  useEffect(() => {
    if (finished) onClose();
  }, [finished, onClose]);
  if (!item) return null;
  const count = done.length + left.length;
  return (
    <Dialog open onClose={onClose} title="Where is it?" intro={count > 1 ? `${done.length + 1} of ${count}` : undefined} actions={<Button onClick={() => next(item.id)}>{left.length > 1 ? "Skip this one" : "Not now"}</Button>}>
      <div className={css.away}>
        <Picture item={item} />
        <p><b>{item.name}</b><small>{say.stock(item)}</small></p>
      </div>
      <PlacePicker key={item.id} places={places} current={null} busy={save.isPending} onPick={(location) => location && save.mutate({ items: [{ item: item.id, location }] })} />
    </Dialog>
  );
}
