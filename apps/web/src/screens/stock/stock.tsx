/** Stock. Answers three questions in a few seconds: do I have it, how many, and where is it? */
import { useParams } from "wouter";
import { ItemPage } from "./item.js";
import { StockScreen } from "./screen.js";
import { WIDE, useMedia } from "./use-stock.js";

export default function Stock() {
  const { item } = useParams<{ item?: string }>();
  const wide = useMedia(WIDE);
  // An item sits beside the list where there is room, and has the screen to itself where there is not.
  if (item && !wide) return <ItemPage code={item} />;
  return <StockScreen code={item ?? null} wide={wide} />;
}
