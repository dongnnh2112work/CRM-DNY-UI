import { allocatePaymentShare, contractMoneyView } from "@/lib/order-group";
import { isUuid } from "@/lib/http/message";
import type { Order, PaymentInstallment, PaymentRecord } from "@/lib/types";

export type InstallmentAdjustment = {
  installment: PaymentInstallment;
  from: number;
  to: number;
  /** Ids the BE cancel endpoint needs to find this installment. */
  paymentId?: string;
  scheduleLineId?: string;
};

export type CancelPlan = {
  /** Phần đã thu (đã xác minh) của dịch vụ này — trần số tiền hoàn cho khách. */
  paidShare: number;
  /** Tổng đợt chưa thu của cả HĐ trước khi huỷ. */
  pendingTotal: number;
  /** Số HĐ còn phải thu sau khi huỷ (theo các dịch vụ còn lại). */
  remainingAfter: number;
  /** Các đợt chưa thu cần giảm để lịch thu khớp số còn phải thu. */
  adjustments: InstallmentAdjustment[];
  /** Phần thừa không giảm được vì đợt đó chưa có phiếu/dòng lịch trên hệ thống. */
  unadjustable: number;
};

function isOpen(installment: PaymentInstallment): boolean {
  return installment.status === "pending" || installment.status === "overdue";
}

function targetIds(installment: PaymentInstallment): { paymentId?: string; scheduleLineId?: string } {
  const paymentId =
    installment.paymentId && isUuid(installment.paymentId)
      ? installment.paymentId
      : installment.method && isUuid(installment.id)
        ? installment.id
        : undefined;
  const scheduleLineId =
    installment.scheduleLineId && isUuid(installment.scheduleLineId)
      ? installment.scheduleLineId
      : !paymentId && isUuid(installment.id)
        ? installment.id
        : undefined;
  return { paymentId, scheduleLineId };
}

/**
 * Kế hoạch khi huỷ một dịch vụ của HĐ.
 * Tổng HĐ giảm theo dịch vụ bị huỷ, nên đợt chưa thu thừa ra. Giảm từ đợt có hạn muộn nhất trở về trước.
 * Tiền đã thu của dịch vụ huỷ vẫn nằm trên dịch vụ đó (xem allocatePaymentShare); khách có thể được hoàn tối đa phần này.
 */
export function planServiceCancel(
  groupPayment: PaymentRecord | undefined,
  order: Order,
  siblings: Order[],
): CancelPlan {
  const group = siblings.length > 0 ? siblings : [order];
  const paidShare = allocatePaymentShare(groupPayment, order, group)?.paidAmount ?? 0;
  if (!groupPayment) {
    return { paidShare, pendingTotal: 0, remainingAfter: 0, adjustments: [], unadjustable: 0 };
  }

  const after = group.map((row) => (row.id === order.id ? { ...row, stage: "cancelled" } : row));
  const survivors = after.filter((row) => row.stage !== "cancelled");
  const remainingAfter =
    survivors.length === 0 ? 0 : Math.max(0, contractMoneyView(groupPayment, after).contractRemaining);

  const open = groupPayment.installments.filter(isOpen);
  const pendingTotal = open.reduce((sum, row) => sum + row.amount, 0);
  let excess = Math.max(0, pendingTotal - remainingAfter);

  const latestFirst = [...open].sort((a, b) => {
    const byDue = String(b.dueDate ?? "").localeCompare(String(a.dueDate ?? ""));
    if (byDue !== 0) return byDue;
    return String(b.id).localeCompare(String(a.id), "en", { numeric: true });
  });

  const adjustments: InstallmentAdjustment[] = [];
  let unadjustable = 0;
  for (const installment of latestFirst) {
    if (excess <= 0) break;
    const cut = Math.min(installment.amount, excess);
    if (cut <= 0) continue;
    const ids = targetIds(installment);
    if (!ids.paymentId && !ids.scheduleLineId) {
      unadjustable += cut;
      excess -= cut;
      continue;
    }
    adjustments.push({ installment, from: installment.amount, to: installment.amount - cut, ...ids });
    excess -= cut;
  }

  adjustments.sort((a, b) => String(a.installment.dueDate).localeCompare(String(b.installment.dueDate)));
  return { paidShare, pendingTotal, remainingAfter, adjustments, unadjustable };
}
