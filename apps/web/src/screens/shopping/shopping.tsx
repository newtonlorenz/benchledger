/** What to buy, and what is on its way. BenchLedger never buys anything itself. */
import { useParams } from "wouter";
import { Overview } from "./overview.js";
import { OrderPage } from "./order-page.js";

export default function Shopping() {
  const { order } = useParams<{ order?: string }>();
  return order ? <OrderPage key={order} id={decodeURIComponent(order)} /> : <Overview />;
}
