/** The one mark for what is low: a triangle, or a red cross when nothing is left. The amount beside it says the rest. */
import type { Item } from "@benchledger/core/contract";
import { StockMark } from "../../kit/index.js";
import { isLow } from "./find.js";

/** Null when nobody has to do anything about it. */
export const lowness = (item: Item): "low" | "out" | null => (isLow(item) ? (item.quantity === 0 || item.level === "out" ? "out" : "low") : null);

export function LowMark({ item }: { item: Item }) {
  const low = lowness(item);
  return low && <StockMark status={low} quiet />;
}
