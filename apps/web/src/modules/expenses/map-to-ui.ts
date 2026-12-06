import { num } from "@/lib/http/message";
import { entityDisplayName } from "@/lib/order-helpers";
import type { OrderExpense, OrderExpenseStatus } from "@/lib/types";
import type { ApiExpense } from "@/modules/expenses/api";

/** Ghi vào reviewNote khi hủy phiếu — backend chỉ có reject, UI tách “đã hủy”. */
export const EXPENSE_VOID_NOTE = "VOIDED";

export function isExpenseVoid(status: string, reviewNote?: string | null): boolean {
  return status.toUpperCase() === "REJECTED" && (reviewNote ?? "").trim() === EXPENSE_VOID_NOTE;
}

function mapStatus(status: string, reviewNote?: string | null): OrderExpenseStatus {
  const s = status.toUpperCase();
  if (s === "APPROVED") return "approved";
  if (isExpenseVoid(s, reviewNote)) return "cancelled";
  if (s === "REJECTED") return "rejected";
  return "pending";
}

export function mapApiExpenseToUi(
  e: ApiExpense,
  orderNumber?: string,
  names: { requestedByName?: string; reviewedByName?: string } = {},
): OrderExpense {
  const bank = splitBank(e.description);
  const resolvedOrderNumber = orderNumber || e.orderNumber || undefined;
  const requestedByName = entityDisplayName(names.requestedByName, e.requestedByName);
  const reviewedByName = e.reviewedByUserId
    ? entityDisplayName(names.reviewedByName, e.reviewedByName)
    : undefined;
  return {
    id: e.id,
    orderId: e.orderId,
    orderNumber: resolvedOrderNumber,
    projectName: resolvedOrderNumber || e.title,
    amount: num(e.amount),
    title: e.title,
    note: e.note ?? e.description ?? undefined,
    requestedById: e.requestedByUserId,
    requestedByName: requestedByName === "—" ? "" : requestedByName,
    requestedAt: (e.requestedAt || e.createdAt).slice(0, 10),
    payeeName: e.payeeName ?? "",
    bankAccount: bank.bankAccount,
    bankName: bank.bankName,
    status: mapStatus(e.status, e.reviewNote),
    reviewedById: e.reviewedByUserId ?? undefined,
    reviewedByName: reviewedByName === "—" ? undefined : reviewedByName,
    reviewedAt: e.reviewedAt?.slice(0, 10),
    reviewNote: e.reviewNote ?? undefined,
  };
}

const BANK_SEPARATOR = " · ";

/**
 * Ngân hàng và STK lưu chung trong description dạng "Ngân hàng · STK".
 * Luôn giữ dấu phân cách khi có ít nhất một giá trị, để nhập thiếu một ô vẫn đọc lại đúng ô.
 */
export function joinBankDescription(bankName?: string | null, bankAccount?: string | null): string | undefined {
  const name = String(bankName ?? "").trim();
  const account = String(bankAccount ?? "").trim();
  if (!name && !account) return undefined;
  return `${name}${BANK_SEPARATOR}${account}`;
}

export function splitBank(description?: string | null) {
  if (!description?.includes(BANK_SEPARATOR.trim())) return { bankName: "", bankAccount: "" };
  const idx = description.indexOf(BANK_SEPARATOR.trim());
  const bankName = description.slice(0, idx);
  const bankAccount = description.slice(idx + BANK_SEPARATOR.trim().length);
  return { bankName: bankName.trim(), bankAccount: bankAccount.trim() };
}
