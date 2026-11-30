import {
  groupContractTotal,
  groupOrdersByContract,
  pickPrimaryOrder,
  presentGroupPayment,
  recalcPayment,
} from "@/lib/order-group";
import { mergePaymentOrderIds } from "@/lib/payment-visibility";
import type { Order, PaymentRecord } from "@/lib/types";

function paymentFromGroup(group: Order[], existing?: PaymentRecord): PaymentRecord {
  const primary = pickPrimaryOrder(group);
  const totalAmount = groupContractTotal(group);
  const ids = mergePaymentOrderIds(
    group.map((o) => o.id),
    existing?.groupedOrderIds,
  );
  const base: PaymentRecord = existing
    ? {
        ...existing,
        orderId: primary.id,
        orderNumber: primary.orderNumber,
        customerId: primary.customerId,
        customerName: primary.customerName,
        totalAmount,
        groupedOrderIds: ids,
        installments: existing.installments,
      }
    : {
        id: `pay-${primary.id}`,
        orderId: primary.id,
        orderNumber: primary.orderNumber,
        customerId: primary.customerId,
        customerName: primary.customerName,
        totalAmount,
        paidAmount: 0,
        remaining: totalAmount,
        status: "unpaid",
        installments: [],
        groupedOrderIds: ids,
      };
  return presentGroupPayment(recalcPayment(base), group);
}

function findExistingForGroup(group: Order[], prev: PaymentRecord[]): PaymentRecord | undefined {
  const ids = new Set(group.map((o) => o.id));
  return prev.find(
    (p) =>
      ids.has(p.orderId) ||
      p.groupedOrderIds?.some((id) => ids.has(id)) ||
      ids.has(String(p.id ?? "").replace(/^pay-/, "")),
  );
}

/**
 * Same regroup the payments store runs after hydrate.
 * One row per loaded contract (or per order when there is no contractId),
 * plus payment rows whose orders are not in `orders`.
 */
export function regroupPaymentsWithOrders(orders: Order[], records: PaymentRecord[]): PaymentRecord[] {
  if (!orders.length) return records;
  const grouped = groupOrdersByContract(orders).map((group) =>
    paymentFromGroup(group, findExistingForGroup(group, records)),
  );
  const covered = new Set(grouped.flatMap((p) => [p.orderId, ...(p.groupedOrderIds ?? [])]));
  const extras = records.filter((p) => {
    const ids = [p.orderId, ...(p.groupedOrderIds ?? [])];
    return !ids.some((id) => covered.has(id));
  });
  return [...grouped, ...extras];
}
