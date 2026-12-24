/** Finds a stock item by words, showing how many there are and where, so the right one is recognised. */
import { useDeferredValue, useState } from "react";
import { Search, X } from "lucide-react";
import type { ItemBrief } from "@benchledger/core/contract";
import { useOp } from "../../api/hooks.js";
import { Button, Dialog, IconButton, Tape, TextField, say } from "../../kit/index.js";
import { Maybe } from "./parts-maybe.js";
import css from "./parts-edit.module.css";

function Picked({ item, children }: { item: ItemBrief; children: React.ReactNode }) {
  return (
    <div className={css.picked}>
      <span><b>{item.name}</b><small>{say.stock(item)}</small></span>
      {item.location && <Tape size="small">{item.location}</Tape>}
      {children}
    </div>
  );
}

/** One item, or none. */
export function StockPicker({ item, maybe, suggest, onPick }: { item: ItemBrief | null; /** Has nearly the same name. */ maybe: ItemBrief | null; suggest: string; onPick: (item: ItemBrief | null) => void }) {
  const [looking, setLooking] = useState(false);
  return (
    <fieldset className={css.stock}>
      <legend>In your stock</legend>
      {item && !looking && (
        <Picked item={item}>
          <Button look="quiet" size="small" onClick={() => setLooking(true)}>Change</Button>
          <IconButton label={`Unlink ${item.name}`} onClick={() => onPick(null)}><X /></IconButton>
        </Picked>
      )}
      {!looking && maybe && <Maybe item={maybe}><Button onClick={() => onPick(maybe)}>Yes, use it</Button></Maybe>}
      {looking ? <Finder start={suggest} without={item ? [item.id] : []} onPick={(found) => { onPick(found); setLooking(false); }} onClose={() => setLooking(false)} /> : !item && <Button icon={<Search />} onClick={() => setLooking(true)}>Find it in stock</Button>}
    </fieldset>
  );
}

/** Other items that would do as well. */
export function Alternatives({ items, without, suggest, onChange }: { items: readonly ItemBrief[]; without: string | undefined; suggest: string; onChange: (items: ItemBrief[]) => void }) {
  const [looking, setLooking] = useState(false);
  return (
    <div className={css.stock}>
      {items.map((item) => <Picked key={item.id} item={item}><IconButton label={`Take out ${item.name}`} onClick={() => onChange(items.filter((one) => one.id !== item.id))}><X /></IconButton></Picked>)}
      {looking ? <Finder start={suggest} without={[...items.map((item) => item.id), ...(without ? [without] : [])]} onPick={(found) => { onChange([...items, found]); setLooking(false); }} onClose={() => setLooking(false)} /> : <Button icon={<Search />} onClick={() => setLooking(true)}>Find something that would do</Button>}
    </div>
  );
}

/** Answers "it is in my stock under another name": one press on it, and it is used. */
export function PickFromStock({ name, onPick, onClose }: { name: string; onPick: (item: ItemBrief) => void; onClose: () => void }) {
  return (
    <Dialog open title="Pick from stock" intro={`For ${name}`} onClose={onClose}>
      <Finder start="" without={[]} onPick={(item) => { onPick(item); onClose(); }} onClose={onClose} />
    </Dialog>
  );
}

function Finder({ start, without, onPick, onClose }: { start: string; without: readonly string[]; onPick: (item: ItemBrief) => void; onClose: () => void }) {
  const [text, setText] = useState(start);
  const query = useDeferredValue(text.trim());
  const { data, isFetching } = useOp("find_stock", query ? { queries: [query], limit: 8 } : { limit: 20 });
  const found = (data?.results[0]?.items ?? []).filter((item) => item.kind !== "machine" && !without.includes(item.id));
  return (
    <div
      className={css.finder}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Escape leaves the search first, not the whole dialog.
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <TextField
        label="Search your stock" hideLabel placeholder="Search your stock" enterKeyHint="search" value={text} autoFocus onFocus={(event) => event.target.select()} onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (found[0]) onPick(found[0]);
        }}
      />
      <ul aria-label="Found in stock">
        {found.map((item) => (
          <li key={item.id}>
            <button type="button" className={css.hit} onClick={() => onPick(item)}>
              <span><b>{item.name}</b><small>{say.stock(item)}</small></span>
              {item.location && <Tape size="small">{item.location}</Tape>}
            </button>
          </li>
        ))}
      </ul>
      {data && !isFetching && found.length === 0 && <p>Nothing in stock matches {query}.{/\s/u.test(query) && " Try fewer words."}</p>}
    </div>
  );
}
