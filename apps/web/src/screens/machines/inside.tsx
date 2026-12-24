/** What is in a slot, as it looks: a spool in its colour, or something that is not a spool. */
import { Layers, Wrench } from "lucide-react";
import type { Item } from "@benchledger/core/contract";
import { Spool } from "../../kit/index.js";
import css from "./inside.module.css";
import { colourOf, onSpool } from "./state.js";

export function Inside({ item, color, empty, spool = true }: { item?: Item | undefined; color?: string | null | undefined; empty?: boolean; /** False where nothing sits on a spool, such as in a mill. */ spool?: boolean }) {
  if (item ? onSpool(item) : spool || empty) return <Spool color={color ?? (item ? colourOf(item) : null)} empty={empty ?? false} size={30} />;
  return <span className={css.plain} aria-hidden>{item?.kind === "material" ? <Layers /> : <Wrench />}</span>;
}
