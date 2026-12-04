import {
  buildOrderCashflow,
  cashflowForMonth,
  currentYearMonth,
  yearMonthOf,
  type OrderCashflow,
} from "@/lib/order-cashflow";
import {
  effectiveCommissionMembers,
  FUEL_ALLOWANCE_PER_ORDER,
  splitOrderCommission,
} from "@/lib/commission-members";
import { allocatePaymentShare, siblingOrders } from "@/lib/order-group";
import type { Order, OrderExpense, PaymentRecord, RolePagePermissions } from "@/lib/types";

/**
 * Live (`apiPermissions` được truyền, kể cả mảng rỗng):
 * - `all` = `commission.view` và `order.view` (bảng cả công ty).
 * - còn lại `none`. Chỉ `order.view` (role User) không còn thấy "Lương của tôi" (2026-12-04).
 * Ma trận không tham gia khi đã có phiên BE.
 *
 * Mock (`apiPermissions` undefined): `payroll.edit` → all, `payroll.view === false` → none, còn lại self.
 */
export type PayrollScope = "all" | "self" | "none";

export function getPayrollScope(
  user: { role: string } | null | undefined,
  perms: RolePagePermissions | null | undefined,
  apiPermissions?: string[] | null,
): PayrollScope {
  if (!user) return "none";
  if (apiPermissions != null) {
    const orderView = apiPermissions.includes("order.view");
    const company = apiPermissions.includes("commission.view") && orderView;
    return company ? "all" : "none";
  }
  if (perms?.payroll?.edit) return "all";
  if (perms?.payroll?.view === false) return "none";
  return "self";
}

export type PayrollSlipActor = {
  id: string;
  role: string;
  name?: string;
};

/**
 * Users-store record wins when it is already loaded. Otherwise the session
 * (`/auth/me`) is enough to open a slip — the page must not stay on a spinner
 * only because `useUsers().currentUser` is still empty.
 */
export function payrollSlipActor(input: {
  storeUser?: { id: string; role: string; name?: string } | null;
  sessionUser?: { id: string; displayName?: string | null; roleCodes?: string[] | null } | null;
}): PayrollSlipActor | null {
  if (input.storeUser?.id) {
    return { id: input.storeUser.id, role: input.storeUser.role, name: input.storeUser.name };
  }
  const session = input.sessionUser;
  if (!session?.id) return null;
  const role = session.roleCodes?.find((code) => code.trim())?.trim() || "staff";
  const name = session.displayName?.trim();
  return { id: session.id, role, name: name || undefined };
}

export function mayRenderPayrollSlip(actor: PayrollSlipActor | null | undefined): actor is PayrollSlipActor {
  return Boolean(actor?.id);
}

export type PayrollLine = {
  orderId: string;
  orderNumber: string;
  customerName: string;
  serviceName: string;
  thu: number;
  chi: number;
  /** G = thu − chi của đơn trong tháng. */
  net: number;
  /** Vai trò của nhân viên trên đơn. */
  role: "FANPAGE" | "MANAGER" | "LEGAL";
  /** null khi đơn chưa nhập %. Không dùng 0 im lặng. */
  commissionPercent: number | null;
  commissionMissing: boolean;
  /** Cơ sở tính %: giá trị đơn (Fanpage) hoặc G còn lại = G − Fanpage − xăng xe (Phụ trách, Pháp lý). */
  base: number;
  /** Phần theo %; null khi thiếu %. */
  commission: number | null;
  /** Phần xăng xe của người này trong tháng (Pháp lý, tháng đầu có thu). */
  fuel: number;
  /** commission + fuel. null khi thiếu %. Âm giữ nguyên — không kẹp về 0. */
  salary: number | null;
};

export type StaffPayroll = {
  userId: string;
  userName: string;
  orderCount: number;
  total: number;
  lines: PayrollLine[];
};

export function monthNet(flow: OrderCashflow, month: string): number {
  const row = cashflowForMonth(flow, month);
  return row.thu - row.chi;
}

/** Thiếu % → null (UI hiện "chưa nhập %"). 0% là số đã nhập. Net âm vẫn ra lương âm. */
export function orderSalary(percent: number | null | undefined, net: number): number | null {
  if (typeof percent !== "number" || !Number.isFinite(percent)) return null;
  return Math.round((percent / 100) * net);
}

/** Xăng xe trả một lần, vào tháng đầu tiên đơn có thu đã xác minh. */
export function fuelMonth(flow: OrderCashflow): string | undefined {
  return flow.months.find((row) => row.thu > 0)?.month;
}

export function collectPayrollMonths(
  orders: Order[],
  payments: PaymentRecord[],
  expenses: OrderExpense[],
  extra: string[] = [currentYearMonth()],
): string[] {
  const months = new Set<string>(extra.filter(Boolean));
  for (const o of orders) {
    if (o.month) months.add(o.month);
  }
  for (const p of payments) {
    for (const i of p.installments) {
      const m = yearMonthOf(i.paidDate ?? i.dueDate);
      if (m) months.add(m);
    }
  }
  for (const e of expenses) {
    const m = yearMonthOf(e.reviewedAt ?? e.requestedAt);
    if (m) months.add(m);
  }
  return [...months].sort();
}

function staffDisplayName(
  userId: string,
  fallback?: string,
  nameById?: Map<string, string>,
): string {
  const fromMap = nameById?.get(userId);
  if (fromMap && fromMap !== userId) return fromMap;
  if (fallback && fallback !== userId) return fallback;
  return fromMap || fallback || userId;
}

export function buildPayroll(
  orders: Order[],
  payments: PaymentRecord[],
  expenses: OrderExpense[],
  month: string,
  nameById?: Map<string, string>,
): StaffPayroll[] {
  const expByOrder = new Map<string, OrderExpense[]>();
  for (const e of expenses) {
    if (!e.orderId) continue;
    const list = expByOrder.get(e.orderId) ?? [];
    list.push(e);
    expByOrder.set(e.orderId, list);
  }

  const byStaff = new Map<string, StaffPayroll>();

  for (const order of orders) {
    // Đơn hủy vẫn giữ thu đã xác minh và chi đã duyệt. Bỏ qua sẽ làm lương tăng
    // (chi rơi khỏi phiếu, thu bị dồn sang đơn còn lại).
    const siblings = siblingOrders(orders, order);
    const groupPay = payments.find(
      (p) => p.orderId === order.id || p.groupedOrderIds?.includes(order.id),
    );
    const share = allocatePaymentShare(groupPay, order, siblings);
    const flow = buildOrderCashflow(share, expByOrder.get(order.id) ?? []);
    const row = cashflowForMonth(flow, month);
    // Xăng xe trả một lần, vào tháng đầu đơn có thu.
    const firstPaidMonth = fuelMonth(flow) === month;
    // Fanpage = giá trị đơn × %, chia theo tiền khách trả từng tháng.
    const payable = share?.totalAmount && share.totalAmount > 0 ? share.totalAmount : order.value;
    const fanpageRatio = payable > 0 ? row.thu / payable : 0;
    const fuel = firstPaidMonth ? FUEL_ALLOWANCE_PER_ORDER : 0;
    if (row.thu === 0 && row.chi === 0 && !firstPaidMonth) continue;

    const net = row.thu - row.chi;
    const split = splitOrderCommission({
      g: net,
      orderValue: order.value,
      members: effectiveCommissionMembers(order),
      fuel,
      fanpageRatio,
    });

    for (const share of split.shares) {
      const line: PayrollLine = {
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerName: order.customerName,
        serviceName: order.serviceName,
        thu: row.thu,
        chi: row.chi,
        net,
        role: share.role,
        commissionPercent: share.percent,
        commissionMissing: share.percent == null,
        base: share.base,
        commission: share.commission,
        fuel: share.fuel,
        salary: share.total,
      };

      const fallbackName =
        share.userName ?? (share.userId === order.assignedUserId ? order.assignedUserName : undefined);
      const displayName = staffDisplayName(share.userId, fallbackName, nameById);
      const current = byStaff.get(share.userId) ?? {
        userId: share.userId,
        userName: displayName,
        orderCount: 0,
        total: 0,
        lines: [],
      };
      // Upgrade UUID placeholder when a real name arrives later in the loop / map.
      if (current.userName === current.userId && displayName !== current.userId) {
        current.userName = displayName;
      }
      current.lines.push(line);
      if (line.salary != null) current.total += line.salary;
      current.orderCount = new Set(current.lines.map((l) => l.orderId)).size;
      byStaff.set(share.userId, current);
    }
  }

  return [...byStaff.values()].sort((a, b) => a.userName.localeCompare(b.userName, "vi"));
}

/** Tổng thu trong tháng của các đơn người này được tính lương (mỗi đơn một lần dù có 2 vai trò). */
export function payrollTotalThu(lines: PayrollLine[]): number {
  const byOrder = new Map<string, number>();
  for (const line of lines) byOrder.set(line.orderId, line.thu);
  let sum = 0;
  for (const thu of byOrder.values()) sum += thu;
  return sum;
}

/**
 * Tổng chi của công ty trong tháng (Dashboard):
 * khoản chi đã duyệt (theo tháng duyệt) + hoa hồng trả cho Chuyên viên Fanpage.
 */
export function monthSpending(
  payroll: StaffPayroll[],
  expenses: OrderExpense[],
  month: string,
): { expenses: number; fanpage: number; total: number } {
  let expenseSum = 0;
  for (const e of expenses) {
    if (e.status !== "approved") continue;
    if (yearMonthOf(e.reviewedAt ?? e.requestedAt) === month) expenseSum += e.amount;
  }
  let fanpage = 0;
  for (const staff of payroll) {
    for (const line of staff.lines) {
      if (line.role === "FANPAGE" && line.salary != null) fanpage += line.salary;
    }
  }
  return { expenses: expenseSum, fanpage, total: expenseSum + fanpage };
}
