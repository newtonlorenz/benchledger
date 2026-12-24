/** What is ordered but was never in stock. It has no row to stand on yet, so it gets one here. */
import { Truck } from "lucide-react";
import { Link } from "wouter";
import type { ArrivingLine, Item } from "@benchledger/core/contract";
import { say } from "../../kit/index.js";
import list from "./list.module.css";
import css from "./row.module.css";

/** "due Friday", or nothing when nobody knows. The first one counts when several orders are on their way. */
const dueOf = (lines: readonly ArrivingLine[]): string | null => {
  const [first] = lines.flatMap((line) => line.expectedAt ?? []).sort();
  return first ? say.dueWords(first) : null;
};

/** "2 pcs on the way, due tomorrow" */
export const sayComing = (item: Item, arriving: readonly ArrivingLine[]): string => [`${say.amount(item.onOrder, item.unit)} on the way`, dueOf(arriving.filter((line) => line.itemId === item.id))].filter(Boolean).join(", ");

export function Coming({ lines }: { lines: readonly ArrivingLine[] }) {
  if (lines.length === 0) return null;
  return (
    <section className={list.group} aria-label="On its way">
      <header className={list.head}><h2>On its way, not in stock yet</h2></header>
      <ul>
        {lines.map((line, n) => (
          <li key={n} className={css.row}>
            <div className={css.line}>
              <span className={css.truck}><Truck aria-hidden /></span>
              <div className={css.text}>
                <Link href={`/shopping/${line.orderId}`} className={css.link}><span className={css.name}>{line.name}</span></Link>
                <div className={css.facts}><span>{[line.supplier, dueOf([line])].filter(Boolean).join(", ")}</span></div>
              </div>
              <span className={css.have}>{say.amount(line.quantity, line.unit)} on the way</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
