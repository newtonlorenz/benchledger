/** Something in stock with nearly the same name as a part. Only a person can say whether it is the same thing. */
import type { ReactNode } from "react";
import type { ItemBrief } from "@benchledger/core/contract";
import { saidOf } from "./parts-sense.js";
import css from "./parts-maybe.module.css";

export function Maybe({ item, children }: { item: ItemBrief; /** The answers. */ children: ReactNode }) {
  const said = saidOf(item);
  return (
    <div className={css.maybe}>
      <p><b>{item.name}</b>{said && `, ${said}`}. Is it this one?</p>
      <div className={css.answers}>{children}</div>
    </div>
  );
}
