import { earliestDate, isInDateRange, type DateRangeValue } from "@/lib/date-range";
import { paymentsForCollection } from "@/lib/payment-visibility";
import { matchesTableQuery } from "@/lib/table-search";
import type { Order, PaymentRecord } from "@/lib/types";

export type PaymentsListInput = {
  statusFilter?: string;
  dateRange?: DateRangeValue | null;
  query?: string;
  /**
   * Off by default. Main lists every grouped contract, including ones whose
   * orders are all cancelled. Hiding those rows was the /payments default
   * added in the batch-2 receipt split and is what dropped loaded rows.
   */
  hideCancelled?: boolean;
  statusLabel?: (status: string) => string;
  installmentCount?: (payment: PaymentRecord) => number;
};

/**
 * Filters for /payments. Cancelled-only contracts stay visible unless
 * `hideCancelled` is set. Dashboard “Thanh toán sắp tới” does not use this.
 */
export function filterPaymentsList(
  payments: PaymentRecord[],
  orders: Order[],
  input: PaymentsListInput = {},
): PaymentRecord[] {
  const statusFilter = input.statusFilter ?? "all";
  const dateRange = input.dateRange ?? null;
  const query = input.query ?? "";
  const createdByOrder = new Map(orders.map((order) => [order.id, order.createdAt]));
  let list = input.hideCancelled ? paymentsForCollection(payments, orders) : [...payments];
  if (statusFilter !== "all") list = list.filter((payment) => payment.status === statusFilter);
  if (dateRange?.[0] || dateRange?.[1]) {
    list = list.filter((payment) =>
      isInDateRange(
        earliestDate(
          ...payment.installments.flatMap((installment) => [installment.dueDate, installment.paidDate]),
          createdByOrder.get(payment.orderId),
        ),
        dateRange,
      ),
    );
  }
  if (query.trim()) {
    list = list.filter((payment) =>
      matchesTableQuery(query, [
        payment.orderNumber,
        payment.customerName,
        payment.totalAmount,
        payment.paidAmount,
        payment.remaining,
        payment.status,
        input.statusLabel?.(payment.status) ?? payment.status,
        input.installmentCount?.(payment) ?? payment.installments.length,
      ]),
    );
  }
  return list;
}
