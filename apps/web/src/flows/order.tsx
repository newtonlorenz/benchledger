/** Opens an order from anywhere: the form for a new one, the order itself for one that exists. */
import { useEffect } from "react";
import { useLocation } from "wouter";
import type { FlowComponent } from "./index.js";
import { OrderForm } from "./order-form.js";

const OrderFlow: FlowComponent<"order"> = ({ order, lines, supplier, onClose }) => {
  const [, go] = useLocation();
  const existing = order && `/shopping/${order.id}${order.status === "arrived" || order.status === "cancelled" ? "" : "?receive"}`;
  useEffect(() => {
    if (!existing) return;
    go(existing);
    onClose();
  }, [existing, go, onClose]);
  return existing ? null : <OrderForm lines={lines} supplier={supplier} onClose={onClose} />;
};
export default OrderFlow;
