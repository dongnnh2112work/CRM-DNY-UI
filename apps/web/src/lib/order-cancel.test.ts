import { describe, expect, it } from "vitest";
import { groupContractTotal, recalcPayment } from "@/lib/order-group";
import { planServiceCancel } from "@/lib/order-cancel";
import type { Order, PaymentInstallment, PaymentRecord } from "@/lib/types";

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function order(id: string, orderNumber: string, value: number, stage = "processing"): Order {
  return { id, orderNumber, value, stage, contractId: "c1", createdAt: "2026-01-01" } as unknown as Order;
}

function inst(
  n: number,
  amount: number,
  dueDate: string,
  status: PaymentInstallment["status"],
): PaymentInstallment {
  return { id: U(n), paymentId: U(n), method: "BANK_TRANSFER", amount, dueDate, status, paidDate: status === "paid" ? dueDate : undefined };
}

function pay(siblings: Order[], installments: PaymentInstallment[]): PaymentRecord {
  return recalcPayment({
    id: "pay-1",
    orderId: siblings[0].id,
    orderNumber: siblings[0].orderNumber,
    customerId: "cus",
    customerName: "Khách",
    totalAmount: groupContractTotal(siblings),
    paidAmount: 0,
    remaining: 0,
    status: "unpaid",
    installments,
    groupedOrderIds: siblings.map((s) => s.id),
  });
}

describe("planServiceCancel", () => {
  const A = order("a", "DNY1", 3_000_000);
  const B = order("b", "DNY1-1", 3_000_000);
  const C = order("c", "DNY1-2", 3_000_000);
  const siblings = [A, B, C];

  it("3 dịch vụ 9tr, đã thu 50%: huỷ 1 dịch vụ thì giảm phần thừa từ đợt cuối", () => {
    const record = pay(siblings, [
      inst(1, 4_500_000, "2026-01-10", "paid"),
      inst(2, 2_500_000, "2026-02-10", "pending"),
      inst(3, 2_000_000, "2026-03-10", "pending"),
    ]);
    const plan = planServiceCancel(record, C, siblings);
    expect(plan.paidShare).toBe(1_500_000);
    expect(plan.pendingTotal).toBe(4_500_000);
    // 2 dịch vụ còn lại 6tr, đã thu 3tr phần của chúng → còn 3tr.
    expect(plan.remainingAfter).toBe(3_000_000);
    expect(plan.adjustments.map((a) => [a.paymentId, a.from, a.to])).toEqual([[U(3), 2_000_000, 500_000]]);
    const after = 4_500_000 - plan.adjustments.reduce((s, a) => s + a.from - a.to, 0);
    expect(after).toBe(plan.remainingAfter);
  });

  it("không đổi gì khi các đợt chưa thu đã nhỏ hơn số còn phải thu", () => {
    const record = pay(siblings, [inst(1, 1_000_000, "2026-01-10", "pending")]);
    const plan = planServiceCancel(record, C, siblings);
    expect(plan.adjustments).toEqual([]);
    expect(plan.paidShare).toBe(0);
  });

  it("huỷ dịch vụ cuối cùng còn lại thì đưa mọi đợt chưa thu về 0", () => {
    const rest = [A, { ...B, stage: "cancelled" } as Order, { ...C, stage: "cancelled" } as Order];
    const record = pay(rest, [inst(1, 1_000_000, "2026-01-10", "pending")]);
    const plan = planServiceCancel(record, A, rest);
    expect(plan.remainingAfter).toBe(0);
    expect(plan.adjustments.map((a) => a.to)).toEqual([0]);
  });

  it("đợt chưa có phiếu trên hệ thống thì báo phần không giảm được", () => {
    const record = pay(siblings, [
      { id: "pi-1", amount: 9_000_000, dueDate: "2026-02-01", status: "pending" },
    ]);
    const plan = planServiceCancel(record, C, siblings);
    expect(plan.adjustments).toEqual([]);
    expect(plan.unadjustable).toBe(3_000_000);
  });
});
