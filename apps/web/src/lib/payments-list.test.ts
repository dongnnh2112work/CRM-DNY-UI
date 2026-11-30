import { describe, expect, it } from "vitest";
import golden from "@/lib/payments-list.golden.json";
import fixture from "@/lib/payments-list.fixture.json";
import { filterPaymentsList } from "@/lib/payments-list";
import { regroupPaymentsWithOrders } from "@/lib/payments-regroup";
import { paymentsForCollection } from "@/lib/payment-visibility";
import { mapPaymentsToRecords } from "@/modules/payments/map-to-ui";
import type { ApiPayment } from "@/modules/payments/api";
import type { Order } from "@/lib/types";

/**
 * Golden rows were produced by running origin/main 6707e40
 * (`mapPaymentsToRecords` + the payments-store regroup, no cancelled filter)
 * on this fixture. 20 raw payments become 10 contract rows. The old
 * /payments default hid the 8 cancelled-only contracts and left the 2 live ones.
 */
describe("payments list matches main", () => {
  const orders = fixture.orders as Order[];
  const payments = fixture.payments as ApiPayment[];

  function visibleIds(hideCancelled = false) {
    const mapped = mapPaymentsToRecords(orders, payments);
    const grouped = regroupPaymentsWithOrders(orders, mapped);
    return filterPaymentsList(grouped, orders, { hideCancelled })
      .map((row) => row.id)
      .sort();
  }

  it("shows the same 10 grouped rows as main, including cancelled contracts", () => {
    const ids = visibleIds(false);
    expect(ids).toEqual([...golden.ids].sort());
    expect(ids).toHaveLength(golden.count);
    expect(new Set(ids).size).toBe(ids.length);
    expect(payments).toHaveLength(20);
  });

  it("hides cancelled contracts only when the toggle is on", () => {
    const mapped = mapPaymentsToRecords(orders, payments);
    const grouped = regroupPaymentsWithOrders(orders, mapped);
    const hidden = filterPaymentsList(grouped, orders, { hideCancelled: true });
    expect(paymentsForCollection(grouped, orders).map((row) => row.id).sort()).toEqual(
      hidden.map((row) => row.id).sort(),
    );
    expect(hidden.map((row) => row.orderNumber).sort()).toEqual(["DNY26111932PP", "DNY261119438B"]);
    expect(hidden).toHaveLength(2);
  });
});
