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
  customerFieldsManage: "customer.fields.manage",
  orderView: "order.view",
  orderCreate: "order.create",
  orderUpdate: "order.update",
  orderDelete: "order.delete",
  orderAssign: "order.assign",
  orderChangeStage: "order.change_stage",
  orderApprove: "order.approve",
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
  serviceFieldsManage: "service.fields.manage",
  commissionView: "commission.view",
  /** Nhập % hoa hồng và gán người tính lương trên đơn. */
  commissionEdit: "commission.edit",
  contractView: "contract.view",
  contractCreate: "contract.create",
  contractUpdate: "contract.update",
  collaboratorView: "collaborator.view",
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
 * `null` = không có một mã "xem trang" duy nhất. Khi có `apiUser`, quy tắc nằm trong
 * `canSeeMenuPage` (không đọc ma trận):
 * - `dashboard`, `config` — mọi phiên đang hoạt động. GET /config không cần permission.
 *   Sửa cấu hình server vẫn là `config.manage` (`PAGE_EDIT_PERMISSION` / PATCH).
 * - `payroll` — `commission.view` và `order.view` (`getPayrollScope` = all).
 *   Chỉ `order.view` (role User) không thấy menu lương.
 * - `emails` — `email.template.manage` hoặc `notification.view_own`.
 *
 * `order_statuses` = `config.manage` (PATCH /config/:key). Không theo tên role.
 */
export const PAGE_VIEW_PERMISSION: Record<SystemPageKey, string | null> = {
  dashboard: null,
  orders: PERMISSION.orderView,
  customers: PERMISSION.customerView,
  payments: PERMISSION.paymentView,
  expense_approvals: PERMISSION.expenseView,
  payroll: null,
  vat: PERMISSION.vatView,
  services: PERMISSION.serviceView,
  emails: null,
  users: PERMISSION.userManage,
  config: null,
  order_statuses: PERMISSION.configManage,
};

/**
 * Capability thay cho cột Sửa của ma trận khi có phiên BE.
 * Trang không có dòng ở đây: live không dùng ma trận (không có nút sửa theo BE).
 * Mock (không `apiUser`) vẫn theo `matrix.edit`.
 */
export const PAGE_EDIT_PERMISSION: Partial<Record<SystemPageKey, string>> = {
  orders: PERMISSION.orderUpdate,
  customers: PERMISSION.customerUpdate,
  payments: PERMISSION.paymentCreate,
  expense_approvals: PERMISSION.expenseApprove,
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

function seesLivePage(user: AuthUser, page: SystemPageKey): boolean {
  if (page === "dashboard" || page === "config") return true;
  if (page === "payroll") {
    return hasPermission(user, PERMISSION.orderView) && hasPermission(user, PERMISSION.commissionView);
  }
  if (page === "emails") {
    return (
      hasPermission(user, PERMISSION.emailTemplateManage) ||
      hasPermission(user, PERMISSION.notificationViewOwn)
    );
  }
  const cap = PAGE_VIEW_PERMISSION[page];
  if (!cap) return true;
  return hasPermission(user, cap);
}

/**
 * Menu + route guard.
 * Có `apiUser` → chỉ permission BE (kể cả role không có dòng ma trận).
 * Không có `apiUser` (mock) → ma trận: `view === false` thì ẩn, còn lại hiện.
 */
export function canSeeMenuPage(args: {
  page: SystemPageKey;
  apiUser: AuthUser | null | undefined;
  matrix?: RolePagePermissions | null;
}): boolean {
  if (args.apiUser) return seesLivePage(args.apiUser, args.page);
  if (args.matrix?.[args.page]?.view === false) return false;
  return true;
}

/**
 * Nút sửa / cấu hình trang.
 * Live → chỉ mã trong `PAGE_EDIT_PERMISSION` (ma trận không chặn, không mở).
 * Mock → `matrix.edit`.
 */
export function canEditPage(args: {
  page: SystemPageKey;
  apiUser: AuthUser | null | undefined;
  matrix?: RolePagePermissions | null;
}): boolean {
  if (args.apiUser) {
    const cap = PAGE_EDIT_PERMISSION[args.page];
    return cap ? hasPermission(args.apiUser, cap) : false;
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

/** Live: every code is required. Mock (no session): keep the control visible. */
export function allowAll(
  apiUser: AuthUser | null | undefined,
  permissions: readonly string[],
): boolean {
  if (!apiUser) return true;
  return permissions.every((code) => hasPermission(apiUser, code));
}

/**
 * Creating an order also POSTs a contract first, so both capabilities are required.
 */
export function canCreateOrderRecord(apiUser: AuthUser | null | undefined): boolean {
  return allowAll(apiUser, [PERMISSION.orderCreate, PERMISSION.contractCreate]);
}

export type ExpenseReviewBlock = "ok" | "no_permission" | "own_request";

export function expenseReviewBlock(args: {
  hasExpenseApprovePermission: boolean;
  currentUserId?: string;
  /** Người tạo đề nghị. Trùng người đang đăng nhập thì không được duyệt. */
  requestedById?: string;
  reviewerId?: string;
}): ExpenseReviewBlock {
  if (!args.hasExpenseApprovePermission) return "no_permission";
  if (args.currentUserId && args.requestedById && args.currentUserId === args.requestedById) {
    return "own_request";
  }
  return "ok";
}

export function canReviewExpense(args: {
  hasExpenseApprovePermission: boolean;
  currentUserId?: string;
  reviewerId?: string;
}) {
  return expenseReviewBlock(args) === "ok";
}
