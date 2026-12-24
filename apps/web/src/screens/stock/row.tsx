/** One thing in stock. The amount is a button: press it and change it where it stands. */
import { memo } from "react";
import { Link } from "wouter";
import { BellRing, MapPin, Pencil, ShoppingCart, Tag, Truck } from "lucide-react";
import type { Item } from "@benchledger/core/contract";
import { Menu, Tape, cx, say } from "../../kit/index.js";
import { AmountEditor } from "./amount.js";
import { amountOf, isLow, isNotHereYet } from "./find.js";
import { LowMark, lowness } from "./low-mark.js";
import { Picture } from "./picture.js";
import { Warn, canWarn } from "./warn.js";
import css from "./row.module.css";

/** What is open below the row. */
export type RowEditing = "amount" | "warn" | null;

/** What a row can ask the list to do. One object for all rows, so rows only draw again when they change. */
export interface RowActions {
  edit: (item: Item, what: RowEditing) => void;
  toggle: (item: Item) => void;
  move: (item: Item) => void;
  want: (item: Item) => void;
  label: (item: Item) => void;
  change: (item: Item) => void;
}

interface RowProps {
  item: Item;
  /** Where the row leads. */
  href: string;
  /** Opening an item beside the list, when one is already open, should not pile up in the history. */
  replace: boolean;
  open: boolean;
  /** Left out where the group already says it. */
  showPlace: boolean;
  /** "2 pcs on the way, due tomorrow" */
  coming: string | undefined;
  editing: RowEditing;
  /** A new amount is what was used, not what was counted. */
  using: boolean;
  /** Added a moment ago. */
  added: boolean;
  /** Null when nothing is being selected. */
  selected: boolean | null;
  actions: RowActions;
}

export const StockRow = memo(function StockRow({ item, href, replace, open, showPlace, coming, editing, using, added, selected, actions }: RowProps) {
  const about = [item.brand, item.model].filter(Boolean).join(" ");
  const low = lowness(item);
  const name = <span className={css.name}>{item.name}</span>;
  return (
    <li className={css.row} data-item={item.id} data-open={open || added || undefined}>
      <div className={cx(css.line, selected !== null && css.choosing)}>
        <Picture item={item} />
        <div className={css.text}>
          {selected === null
            ? <Link href={href} replace={replace} className={css.link} aria-current={open ? "page" : undefined}>{name}</Link>
            : <label className={css.link}><input type="checkbox" checked={selected} onChange={() => actions.toggle(item)} />{name}</label>}
          {showPlace && <div className={css.place}>{item.location && <Tape size="small">{item.location}</Tape>}</div>}
          <div className={css.facts}>
            {added && <b>Just added</b>}
            {item.builtInto && <span>Built into {item.builtInto}</span>}
            {coming && <span className={css.coming}><Truck aria-hidden />{coming}</span>}
            {item.setAside > 0 && <span>{say.amount(item.setAside, item.unit)} reserved</span>}
            {about && <span className={css.about}>{about}</span>}
          </div>
        </div>
        {item.kind === "machine"
          ? <span className={css.have}>Have it</span>
          : <button type="button" className={css.amount} data-unknown={(item.quantity === null && !low) || undefined} data-low={low ?? undefined} aria-expanded={editing === "amount"} aria-label={`${item.name}: ${amountOf(item)}${low === "low" && item.quantity !== null ? ", low" : ""}. Change`} onClick={() => actions.edit(item, editing === "amount" ? null : "amount")}><LowMark item={item} />{amountOf(item)}</button>}
        <div className={css.menu}>
          <Menu
            label={`More for ${item.name}`}
            items={[
              { label: "Move", icon: <MapPin />, onSelect: () => actions.move(item) },
              // What is low is on the shopping list by itself.
              item.kind !== "machine" && !item.want && !isLow(item) && { label: "Put on the shopping list", icon: <ShoppingCart />, onSelect: () => actions.want(item) },
              canWarn(item) && !isNotHereYet(item) && { label: "Warn me when low", icon: <BellRing />, onSelect: () => actions.edit(item, "warn") },
              { label: "Print a label", icon: <Tag />, onSelect: () => actions.label(item) },
              { label: "Edit details", icon: <Pencil />, onSelect: () => actions.change(item) }
            ]}
          />
        </div>
      </div>
      {editing && <div className={css.editor}>{editing === "warn" ? <Warn item={item} onClose={() => actions.edit(item, null)} /> : <AmountEditor item={item} mode={using ? "use" : "count"} onClose={() => actions.edit(item, null)} />}</div>}
    </li>
  );
});
