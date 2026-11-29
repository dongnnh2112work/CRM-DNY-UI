import type { AuthUser } from "@/modules/auth/api";
import type { RolePagePermissions, SystemPageKey } from "@/lib/types";

/** Capability codes from Authorization.md — nguồn sự thật = GET /auth/me.permissions */
export const PERMISSION = {
  customerView: "customer.view",
  customerCreate: "customer.create",
  customerUpdate: "customer.update",
  customerDelete: "customer.delete",
  customerAssign: "customer.assign",
  customerImport: "customer.import",
  customerExport: "customer.export",
  orderView: "order.view",
  orderCreate: "order.create",
  orderUpdate: "order.update",
  orderDelete: "order.delete",
  orderAssign: "order.assign",
  orderChangeStage: "order.change_stage",
  paymentView: "payment.view",
  paymentCreate: "payment.create",
  paymentVerify: "payment.verify",
  paymentVoid: "payment.void",
  expenseView: "expense.view",
  expenseCreate: "expense.create",
  expenseApprove: "expense.approve",
  vatView: "vat.view",
  vatCreate: "vat.create",
  vatIssue: "vat.issue",
  vatCancel: "vat.cancel",
  serviceView: "service.view",
  serviceCreate: "service.create",
  serviceUpdate: "service.update",
  serviceArchive: "service.archive",
  commissionView: "commission.view",
  userManage: "user.manage",
  roleManage: "role.manage",
  permissionManage: "permission.manage",
  configManage: "config.manage",
  documentUpload: "document.upload",
  emailTemplateManage: "email.template.manage",
  notificationViewOwn: "notification.view_own",
} as const;

/**
 * Permission tối thiểu để thấy menu / mở route (phương án A).
 *
 * Khi có phiên BE (`apiUser`), trang có mã ở đây chỉ nhìn `permissions` —
 * ma trận mock (`DEFAULT_ROLE_PAGE_PERMISSIONS` / `crm.pagePermissions`)
 * không được giấu trang BE đã cấp, cũng không được mở trang BE từ chối.
 *
 * `null` = catalog không có capability "xem trang":
 * - `dashboard` — không có mã `*.view`. Vẫn theo ma trận (mock và live).
 *
 * `payroll` map `commission.view` (bảng lương cả công ty). Phiếu "lương của tôi"
 * không có mã riêng: thiếu `commission.view` thì vẫn theo ma trận, không bị cấm cứng.
 *
 * `config` map `config.manage` (cùng mã với giai đoạn đơn).
 */
export const PAGE_VIEW_PERMISSION: Record<SystemPageKey, string | null> = {
  dashboard: null,
  orders: PERMISSION.orderView,
  customers: PERMISSION.customerView,
  payments: PERMISSION.paymentView,
  expense_approvals: PERMISSION.expenseView,
  payroll: PERMISSION.commissionView,
  vat: PERMISSION.vatView,
  services: PERMISSION.serviceView,
  emails: PERMISSION.emailTemplateManage,
  users: PERMISSION.userManage,
  config: PERMISSION.configManage,
  order_statuses: PERMISSION.configManage,
};

/**
 * Trang không có capability "xem" trong catalog.
 * Menu/route của các trang này giữ ma trận cũ kể cả khi đã đăng nhập BE.
 */
export const MATRIX_ONLY_MENU_PAGES = ["dashboard"] as const satisfies readonly SystemPageKey[];

/**
 * Capability thay cho cột Sửa của ma trận khi có phiên BE.
 * Trang không có dòng ở đây vẫn theo `matrix.edit` (kể cả live).
 */
export const PAGE_EDIT_PERMISSION: Partial<Record<SystemPageKey, string>> = {
  orders: PERMISSION.orderUpdate,
  customers: PERMISSION.customerUpdate,
  payments: PERMISSION.paymentCreate,
  expense_approvals: PERMISSION.expenseApprove,
  payroll: PERMISSION.commissionView,
  vat: PERMISSION.vatCreate,
  services: PERMISSION.serviceUpdate,
  emails: PERMISSION.emailTemplateManage,
  users: PERMISSION.userManage,
  config: PERMISSION.configManage,
  order_statuses: PERMISSION.configManage,
};

export function hasPermission(user: AuthUser | null | undefined, code: string) {
  return Boolean(user?.permissions?.includes(code));
}

/**
 * Menu + route guard.
 * Live session + page đã map capability → chỉ BE.
 * Không có `apiUser` (mock) → ma trận: `view === false` thì ẩn, còn lại hiện.
 * Payroll: có `commission.view` thì hiện bất chấp ma trận; không có thì ma trận
 * quyết định phiếu lương cá nhân.
 */
export function canSeeMenuPage(args: {
  page: SystemPageKey;
  apiUser: AuthUser | null | undefined;
  matrix?: RolePagePermissions | null;
}): boolean {
  const cap = PAGE_VIEW_PERMISSION[args.page];
  if (args.apiUser && cap) {
    if (hasPermission(args.apiUser, cap)) return true;
    if (args.page !== "payroll") return false;
  }
  if (args.matrix?.[args.page]?.view === false) return false;
  return true;
}

/**
 * Nút sửa / cấu hình trang.
 * Live + có mã trong `PAGE_EDIT_PERMISSION` → chỉ BE (ma trận không chặn, không mở).
 * Mock, hoặc trang không có mã sửa → `matrix.edit`.
 */
export function canEditPage(args: {
  page: SystemPageKey;
  apiUser: AuthUser | null | undefined;
  matrix?: RolePagePermissions | null;
}): boolean {
  if (args.apiUser) {
    const cap = PAGE_EDIT_PERMISSION[args.page];
    if (cap) return hasPermission(args.apiUser, cap);
  }
  return Boolean(args.matrix?.[args.page]?.edit);
}

/**
 * Nút đang luôn hiện (không đọc ma trận).
 * Có phiên BE → cần đúng permission. Không có phiên → giữ nút để mock chạy.
 */
export function allowMutation(apiUser: AuthUser | null | undefined, permission: string): boolean {
  if (!apiUser) return true;
  return hasPermission(apiUser, permission);
}

export type ExpenseReviewBlock = "ok" | "no_permission";

export function expenseReviewBlock(args: {
  hasExpenseApprovePermission: boolean;
  currentUserId?: string;
  reviewerId?: string;
}): ExpenseReviewBlock {
  if (!args.hasExpenseApprovePermission) return "no_permission";
  return "ok";
}

export function canReviewExpense(args: {
  hasExpenseApprovePermission: boolean;
  currentUserId?: string;
  reviewerId?: string;
}) {
  return expenseReviewBlock(args) === "ok";
}
