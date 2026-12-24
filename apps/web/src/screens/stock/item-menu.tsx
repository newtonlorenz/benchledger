/** Editing, labelling, putting out of the way and removing one item. */
import { Archive, ArchiveRestore, ArrowDownToLine, ArrowUpFromLine, BellRing, ClipboardCheck, Pencil, Tag, Trash2 } from "lucide-react";
import { useLocation } from "wouter";
import type { Item } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { useFlow } from "../../flows/index.js";
import { Button, Menu } from "../../kit/index.js";
import { labelsFor } from "./bulk.js";
import { isNotHereYet, isOneTool } from "./find.js";
import type { Open } from "./item-amount.js";
import css from "./item.module.css";
import { canWarn } from "./warn.js";

export function ItemMenu({ item, closeHref, onOpen }: { item: Item; closeHref: string; /** Opens the field for it, beside the amount. */ onOpen: (what: Open) => void }) {
  const flow = useFlow();
  const [, go] = useLocation();
  const archived = item.archivedAt !== null;
  const here = !archived && !isNotHereYet(item);
  const one = here && isOneTool(item);
  const save = useAct("save_stock", { said: archived ? `${item.name} is back in stock` : `${item.name} archived` });
  const remove = useAct("remove", { said: `${item.name} removed`, onDone: () => go(closeHref) });
  return (
    <div className={css.menu}>
      <Button icon={<Pencil aria-hidden />} onClick={() => flow.open("stock", { item })}>Edit</Button>
      <Menu
        label={`More for ${item.name}`} look="plain"
        items={[
          one && { label: "Count", icon: <ClipboardCheck />, onSelect: () => onOpen("count") },
          one && { label: "Used some", icon: <ArrowUpFromLine />, onSelect: () => onOpen("use") },
          one && { label: "Got more", icon: <ArrowDownToLine />, onSelect: () => onOpen("add") },
          here && canWarn(item) && { label: "Warn me when low", icon: <BellRing />, onSelect: () => onOpen("warn") },
          !archived && { label: "Print a label", icon: <Tag />, onSelect: () => go(labelsFor([item])) },
          { label: archived ? "Bring back" : "Archive, keep its history", icon: archived ? <ArchiveRestore /> : <Archive />, onSelect: () => save.mutate({ items: [{ item: item.id, archived: !archived }] }) },
          { label: "Remove, it was a mistake", icon: <Trash2 />, danger: true, onSelect: () => remove.mutate({ id: item.id }) }
        ]}
      />
    </div>
  );
}
