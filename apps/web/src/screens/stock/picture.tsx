/** What an item looks like: its photo, its colour as a spool, or the kind of thing it is. */
import { Bolt, Cpu, Layers, Printer, SprayCan, Wrench } from "lucide-react";
import type { Item, ItemKind, Specs } from "@benchledger/core/contract";
import { Cover, Mat, Spool } from "../../kit/index.js";
import css from "./picture.module.css";

const ICON: Record<ItemKind, typeof Bolt> = { part: Bolt, material: Layers, consumable: SprayCan, tool: Wrench, machine: Printer };

/** The colour written in the details, when there is one a screen can show. */
export function colorOf(specs: Specs): string | null {
  const found = Object.entries(specs).find(([key, value]) => /colou?r/iu.test(key) && /^#[0-9a-f]{6}$/iu.test(String(value)));
  return found ? String(found[1]) : null;
}

export function Picture({ item }: { item: Pick<Item, "name" | "kind" | "category" | "photoId" | "specs"> }) {
  const color = colorOf(item.specs);
  const Icon = item.kind === "part" && /electr|sensor|board/iu.test(item.category ?? "") ? Cpu : ICON[item.kind];
  const symbol = color ? <Spool color={color} size={30} /> : <Icon aria-hidden />;
  return <span className={css.picture}>{item.photoId ? <Mat scale={9} className={css.photo}><Cover id={item.photoId} name={item.name} /></Mat> : symbol}</span>;
}
