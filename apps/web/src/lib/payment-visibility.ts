import type { Order, PaymentRecord } from "@/lib/types";

export function linkedPaymentOrderIds(payment: Pick<PaymentRecord, "orderId" | "groupedOrderIds">): string[] {
  const raw = payment.groupedOrderIds?.length ? payment.groupedOrderIds : [payment.orderId];
  return [...new Set(raw.map((id) => id?.trim()).filter((id): id is string => Boolean(id)))];
}

/**
 * Ids shown on a regrouped payment row.
 * Loaded orders are included, and so are ids already on the record that are
 * not in memory (OWN scope). Dropping those ids made a partial contract look
 * fully loaded and fully cancelled.
 */
export function mergePaymentOrderIds(loadedIds: string[], existingIds?: string[] | null): string[] {
  return [...new Set([...loadedIds, ...(existingIds ?? [])].map((id) => id.trim()).filter(Boolean))];
}

/**
 * Hide a collection row only when every linked order id is loaded and every
 * one of those orders is cancelled. A missing id (order not in memory) keeps
 * the row — otherwise an OWN-scoped list that only contains a cancelled
 * sibling removes payments main still shows.
 */
export function isCancelledOnlyPayment(payment: PaymentRecord, orders: Order[]): boolean {
  const ids = linkedPaymentOrderIds(payment);
  if (ids.length === 0) return false;
  const byId = new Map(orders.map((order) => [order.id, order]));
  const linked = ids.map((id) => byId.get(id));
  if (linked.some((order) => order == null)) return false;
  return linked.every((order) => order!.stage === "cancelled");
}

/** Dashboard “Thanh toán sắp tới” and the optional /payments toggle. Not the default list. */
export function paymentsForCollection(payments: PaymentRecord[], orders: Order[]): PaymentRecord[] {
  return payments.filter((payment) => !isCancelledOnlyPayment(payment, orders));
}

/** Dashboard “Thanh toán sắp tới”: bỏ nhóm đã hủy và các dòng đã thu đủ. */
export function upcomingCollectionPayments(payments: PaymentRecord[], orders: Order[]): PaymentRecord[] {
  return paymentsForCollection(payments, orders).filter((payment) => payment.status !== "paid");
}
