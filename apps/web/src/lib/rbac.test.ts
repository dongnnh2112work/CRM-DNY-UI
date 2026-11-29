import { describe, expect, it } from "vitest";
import type { AuthUser } from "@/modules/auth/api";
import { ALL_PERMISSION_CODES } from "@/lib/permission-catalog";
import { getPayrollScope } from "@/lib/payroll";
import {
  MATRIX_ONLY_MENU_PAGES,
  PAGE_VIEW_PERMISSION,
  PERMISSION,
  allowMutation,
  canEditPage,
  canSeeMenuPage,
} from "@/lib/rbac";
import {
  DEFAULT_ROLE_PAGE_PERMISSIONS,
  SYSTEM_PAGES,
  emptyPagePermissions,
  fullPagePermissions,
  type RolePagePermissions,
  type SystemPageKey,
} from "@/lib/types";

function session(permissions: string[], roleCodes: string[] = ["ACCOUNTING"]): AuthUser {
  return {
    id: "user-1",
    email: "user@example.com",
    displayName: "User",
    status: "ACTIVE",
    roleCodes,
    permissions,
  };
}

/** finance.full + crm.read + order.view, as seeded for ACCOUNTING. crm.read is view-only. */
const ACCOUNTING_PERMISSIONS = [
  PERMISSION.customerView,
  PERMISSION.orderView,
  PERMISSION.orderCreate,
  PERMISSION.orderUpdate,
  PERMISSION.orderAssign,
  PERMISSION.orderChangeStage,
  PERMISSION.paymentView,
  PERMISSION.paymentCreate,
  PERMISSION.paymentVerify,
  PERMISSION.paymentVoid,
  PERMISSION.expenseView,
  PERMISSION.expenseCreate,
  PERMISSION.expenseApprove,
  PERMISSION.vatView,
  PERMISSION.vatCreate,
  PERMISSION.vatIssue,
  PERMISSION.vatCancel,
  PERMISSION.commissionView,
  PERMISSION.serviceView,
];

const accountantMatrix = DEFAULT_ROLE_PAGE_PERMISSIONS.accountant;
const staffMatrix = DEFAULT_ROLE_PAGE_PERMISSIONS.staff;
const ctvMatrix = DEFAULT_ROLE_PAGE_PERMISSIONS.ctv_role;
const adminMatrix = DEFAULT_ROLE_PAGE_PERMISSIONS.admin;

function see(page: SystemPageKey, apiUser: AuthUser | null, matrix: RolePagePermissions | null) {
  return canSeeMenuPage({ page, apiUser, matrix });
}

describe("canSeeMenuPage", () => {
  it("maps the obvious pages onto catalog capabilities", () => {
    expect(PAGE_VIEW_PERMISSION.orders).toBe(PERMISSION.orderView);
    expect(PAGE_VIEW_PERMISSION.customers).toBe(PERMISSION.customerView);
    expect(PAGE_VIEW_PERMISSION.payments).toBe(PERMISSION.paymentView);
    expect(PAGE_VIEW_PERMISSION.vat).toBe(PERMISSION.vatView);
    expect(PAGE_VIEW_PERMISSION.expense_approvals).toBe(PERMISSION.expenseView);
    expect(PAGE_VIEW_PERMISSION.payroll).toBe(PERMISSION.commissionView);
    expect(PAGE_VIEW_PERMISSION.config).toBe(PERMISSION.configManage);
    expect(PAGE_VIEW_PERMISSION.order_statuses).toBe(PERMISSION.configManage);
    expect(MATRIX_ONLY_MENU_PAGES).toEqual(["dashboard"]);
    expect(PAGE_VIEW_PERMISSION.dashboard).toBeNull();
  });

  it("lets ACCOUNTING see customers and orders even though the legacy matrix hides them", () => {
    const apiUser = session(ACCOUNTING_PERMISSIONS);
    expect(accountantMatrix.customers.view).toBe(false);
    expect(accountantMatrix.orders.view).toBe(false);
    expect(see("customers", apiUser, accountantMatrix)).toBe(true);
    expect(see("orders", apiUser, accountantMatrix)).toBe(true);
    expect(see("payments", apiUser, accountantMatrix)).toBe(true);
    expect(see("vat", apiUser, accountantMatrix)).toBe(true);
    expect(see("expense_approvals", apiUser, accountantMatrix)).toBe(true);
    expect(see("payroll", apiUser, accountantMatrix)).toBe(true);
  });

  it("lets SUPER_ADMIN permissions open every mapped page when the matrix denies them", () => {
    const apiUser = session([...ALL_PERMISSION_CODES], ["SUPER_ADMIN"]);
    const denied = emptyPagePermissions();
    for (const page of SYSTEM_PAGES) {
      const key = page.key;
      if (PAGE_VIEW_PERMISSION[key]) {
        expect(see(key, apiUser, denied)).toBe(true);
      }
    }
    expect(see("dashboard", apiUser, denied)).toBe(false);
    expect(see("dashboard", apiUser, fullPagePermissions())).toBe(true);
  });

  it("hides customers when the live session lacks customer.view, even if the matrix allows them", () => {
    const apiUser = session(
      ACCOUNTING_PERMISSIONS.filter((code) => code !== PERMISSION.customerView),
      ["SALES"],
    );
    expect(staffMatrix.customers.view).toBe(true);
    expect(see("customers", apiUser, staffMatrix)).toBe(false);
    expect(see("orders", apiUser, staffMatrix)).toBe(true);
  });

  it("falls back to the legacy matrix when there is no backend session", () => {
    expect(see("customers", null, accountantMatrix)).toBe(false);
    expect(see("orders", null, accountantMatrix)).toBe(false);
    expect(see("payments", null, accountantMatrix)).toBe(true);
    expect(see("dashboard", null, accountantMatrix)).toBe(true);
    expect(see("payroll", null, accountantMatrix)).toBe(true);
    expect(see("orders", null, ctvMatrix)).toBe(true);
    expect(see("customers", null, ctvMatrix)).toBe(false);
    expect(see("customers", null, staffMatrix)).toBe(true);
    expect(see("dashboard", null, null)).toBe(true);
  });

  it("shows company payroll from commission.view and keeps own-pay on the matrix", () => {
    const company = session([PERMISSION.commissionView]);
    const denied = emptyPagePermissions();
    expect(see("payroll", company, denied)).toBe(true);

    const ownOnly = session([PERMISSION.customerView], ["SALES"]);
    expect(see("payroll", ownOnly, staffMatrix)).toBe(true);
    expect(see("payroll", ownOnly, denied)).toBe(false);
    expect(see("payroll", ownOnly, ctvMatrix)).toBe(false);
  });

  it("does not let a custom role's empty matrix hide pages the backend grants", () => {
    const apiUser = session([PERMISSION.customerView, PERMISSION.orderView], ["custom_sales_lead"]);
    const matrix = emptyPagePermissions();
    expect(see("customers", apiUser, matrix)).toBe(true);
    expect(see("orders", apiUser, matrix)).toBe(true);
    expect(see("services", apiUser, matrix)).toBe(false);
  });
});

describe("canEditPage", () => {
  it("follows backend edit capabilities for a live session", () => {
    const apiUser = session(ACCOUNTING_PERMISSIONS);
    expect(canEditPage({ page: "orders", apiUser, matrix: accountantMatrix })).toBe(true);
    expect(canEditPage({ page: "customers", apiUser, matrix: staffMatrix })).toBe(false);
    expect(accountantMatrix.customers.edit).toBe(false);
    expect(staffMatrix.customers.edit).toBe(true);
  });

  it("uses matrix.edit only when there is no backend session", () => {
    expect(canEditPage({ page: "customers", apiUser: null, matrix: staffMatrix })).toBe(true);
    expect(canEditPage({ page: "customers", apiUser: null, matrix: accountantMatrix })).toBe(false);
    expect(canEditPage({ page: "orders", apiUser: null, matrix: ctvMatrix })).toBe(false);
    expect(canEditPage({ page: "order_statuses", apiUser: null, matrix: adminMatrix })).toBe(false);
  });

  it("lets config.manage edit stage settings even when the admin matrix hides them", () => {
    expect(adminMatrix.order_statuses.edit).toBe(false);
    const apiUser = session([PERMISSION.configManage], ["ADMIN"]);
    expect(canEditPage({ page: "order_statuses", apiUser, matrix: adminMatrix })).toBe(true);
    expect(canSeeMenuPage({ page: "order_statuses", apiUser, matrix: adminMatrix })).toBe(true);
  });
});

describe("allowMutation", () => {
  it("keeps ungated buttons in mock mode and checks the live permission", () => {
    expect(allowMutation(null, PERMISSION.customerUpdate)).toBe(true);
    expect(allowMutation(session([PERMISSION.customerView]), PERMISSION.customerUpdate)).toBe(false);
    expect(allowMutation(session([PERMISSION.orderUpdate]), PERMISSION.orderUpdate)).toBe(true);
  });
});

describe("getPayrollScope", () => {
  const user = { role: "accountant" };

  it("uses commission.view for company payroll and ignores matrix.edit on a live session", () => {
    expect(getPayrollScope(user, accountantMatrix, ACCOUNTING_PERMISSIONS)).toBe("all");
    expect(getPayrollScope(user, accountantMatrix, [PERMISSION.customerView])).toBe("self");
    expect(accountantMatrix.payroll.edit).toBe(true);
  });

  it("hides own pay when the matrix says payroll.view is false and commission.view is absent", () => {
    expect(getPayrollScope({ role: "ctv_role" }, ctvMatrix, [PERMISSION.orderView])).toBe("none");
    expect(getPayrollScope({ role: "staff" }, staffMatrix, [PERMISSION.orderView])).toBe("self");
  });

  it("keeps the mock matrix: payroll.edit is company-wide, view false is none", () => {
    expect(getPayrollScope(user, accountantMatrix, undefined)).toBe("all");
    expect(getPayrollScope({ role: "staff" }, staffMatrix, undefined)).toBe("self");
    expect(getPayrollScope({ role: "ctv_role" }, ctvMatrix, undefined)).toBe("none");
    expect(getPayrollScope(null, accountantMatrix, undefined)).toBe("none");
  });
});
