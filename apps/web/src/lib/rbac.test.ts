import { describe, expect, it } from "vitest";
import type { AuthUser } from "@/modules/auth/api";
import { ALL_PERMISSION_CODES } from "@/lib/permission-catalog";
import { getPayrollScope } from "@/lib/payroll";
import {
  PAGE_VIEW_PERMISSION,
  PERMISSION,
  allowAll,
  allowMutation,
  canCreateOrderRecord,
  canEditPage,
  canSeeMenuPage,
} from "@/lib/rbac";
import {
  DEFAULT_ROLE_PAGE_PERMISSIONS,
  SYSTEM_PAGES,
  emptyPagePermissions,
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
    expect(PAGE_VIEW_PERMISSION.payroll).toBeNull();
    expect(PAGE_VIEW_PERMISSION.config).toBeNull();
    expect(PAGE_VIEW_PERMISSION.emails).toBeNull();
    expect(PAGE_VIEW_PERMISSION.order_statuses).toBe(PERMISSION.configManage);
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
    expect(see("dashboard", apiUser, denied)).toBe(true);
    expect(see("config", apiUser, denied)).toBe(true);
    expect(see("emails", apiUser, denied)).toBe(true);
    expect(see("payroll", apiUser, denied)).toBe(true);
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

  it("shows payroll only with commission.view and order.view on a live session", () => {
    const denied = emptyPagePermissions();
    const companyOnly = session([PERMISSION.commissionView]);
    expect(see("payroll", companyOnly, denied)).toBe(false);

    const ownPay = session([PERMISSION.orderView], ["USER"]);
    expect(see("payroll", ownPay, denied)).toBe(false);
    expect(see("payroll", ownPay, staffMatrix)).toBe(false);
    const company = session([PERMISSION.orderView, PERMISSION.commissionView]);
    expect(see("payroll", company, denied)).toBe(true);
    expect(see("payroll", null, ctvMatrix)).toBe(false);
    expect(see("payroll", null, staffMatrix)).toBe(true);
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
    expect(canEditPage({ page: "order_statuses", apiUser: session([], ["MANAGER"]), matrix: adminMatrix })).toBe(
      false,
    );
    expect(canSeeMenuPage({ page: "config", apiUser: session([], ["MANAGER"]), matrix: emptyPagePermissions() })).toBe(
      true,
    );
  });

  it("does not let a live matrix edit flag open a page that has no backend edit capability", () => {
    const apiUser = session([PERMISSION.commissionView]);
    expect(accountantMatrix.payroll.edit).toBe(true);
    expect(canEditPage({ page: "payroll", apiUser, matrix: accountantMatrix })).toBe(false);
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

  it("uses commission.view plus order.view for company payroll on a live session", () => {
    expect(getPayrollScope(user, accountantMatrix, ACCOUNTING_PERMISSIONS)).toBe("all");
    expect(getPayrollScope(user, accountantMatrix, [PERMISSION.customerView])).toBe("none");
    expect(getPayrollScope(user, accountantMatrix, [PERMISSION.orderView])).toBe("none");
    expect(getPayrollScope(user, ctvMatrix, [PERMISSION.commissionView])).toBe("none");
    expect(accountantMatrix.payroll.edit).toBe(true);
  });

  it("ignores the matrix on a live session: order.view alone is none", () => {
    expect(getPayrollScope({ role: "lawyer" }, ctvMatrix, [PERMISSION.orderView])).toBe("none");
    expect(getPayrollScope({ role: "staff" }, staffMatrix, [PERMISSION.orderView])).toBe("none");
    expect(
      getPayrollScope({ role: "accounting" }, emptyPagePermissions(), [
        PERMISSION.orderView,
        PERMISSION.commissionView,
      ]),
    ).toBe("all");
  });

  it("keeps the mock matrix: payroll.edit is company-wide, view false is none", () => {
    expect(getPayrollScope(user, accountantMatrix, undefined)).toBe("all");
    expect(getPayrollScope({ role: "staff" }, staffMatrix, undefined)).toBe("self");
    expect(getPayrollScope({ role: "ctv_role" }, ctvMatrix, undefined)).toBe("none");
    expect(getPayrollScope(null, accountantMatrix, undefined)).toBe("none");
  });
});

/**
 * Permission unions copied from DYN_CRM_BACKEND prisma/seed.ts ROLE_GROUPS.
 * Only codes the UI gates on are listed; lead/contact/task codes do not change these asserts.
 */
const SEED_GROUPS: Record<string, string[]> = {
  "identity.admin": ["user.manage", "role.manage", "permission.manage"],
  "system.config": ["config.manage", "notification.view_own", "email.template.manage"],
  "crm.full": [
    "customer.view",
    "customer.create",
    "customer.update",
    "customer.delete",
    "customer.assign",
    "customer.import",
    "customer.export",
  ],
  "crm.manage": ["customer.view", "customer.create", "customer.update", "customer.assign", "customer.export"],
  "crm.read": ["customer.view"],
  "service.full": ["service.view", "service.create", "service.update", "service.archive"],
  "legal.full": ["contract.view", "contract.create", "contract.update", "contract.delete", "document.upload"],
  "legal.read_write": ["contract.view", "contract.create", "contract.update", "document.upload"],
  "legal.support": ["contract.view", "document.upload"],
  "finance.full": [
    "order.view",
    "order.create",
    "order.update",
    "order.delete",
    "order.assign",
    "order.change_stage",
    "order.approve",
    "payment.view",
    "payment.create",
    "payment.verify",
    "payment.void",
    "vat.view",
    "vat.create",
    "vat.issue",
    "vat.cancel",
    "expense.view",
    "expense.create",
    "expense.approve",
    "commission.view",
    "commission.calculate",
    "commission.approve",
    "commission.pay",
  ],
  "finance.read": ["order.view", "payment.view", "vat.view", "expense.view", "commission.view"],
  "order.approve": ["order.view", "order.approve", "order.change_stage"],
  "order.create_own": ["order.view", "order.create", "order.update", "payment.view", "payment.create"],
  "collab.admin": ["collaborator.view", "commission.view"],
  "collab.portal": ["customer.view", "commission.view", "notification.view_own"],
  "order.view": ["order.view"],
};

const SEED_ROLES: Record<string, string[]> = {
  SUPER_ADMIN: Object.keys(SEED_GROUPS),
  ADMIN: ["identity.admin", "crm.full", "service.full", "legal.full", "finance.full", "collab.admin", "system.config"],
  MANAGER: ["crm.manage", "legal.read_write", "finance.read", "order.approve", "service.full"],
  LAWYER: ["legal.full", "crm.read", "order.view"],
  LEGAL_ASSISTANT: ["legal.support", "crm.read"],
  ACCOUNTING: ["finance.full", "crm.read"],
  SALES: ["crm.full", "order.create_own", "service.full"],
  COLLABORATOR: ["collab.portal"],
};

function seedPermissions(role: string): string[] {
  const codes = new Set<string>();
  for (const group of SEED_ROLES[role]) {
    for (const code of SEED_GROUPS[group]) codes.add(code);
  }
  return [...codes];
}

describe("backend seed roles with an empty page matrix", () => {
  const denied = emptyPagePermissions();

  it.each(Object.keys(SEED_ROLES))("%s can open the dashboard and config without a matrix entry", (role) => {
    const apiUser = session(seedPermissions(role), [role]);
    expect(see("dashboard", apiUser, denied)).toBe(true);
    expect(see("config", apiUser, denied)).toBe(true);
  });

  it("follows each seed role's capabilities", () => {
    const expectRole = (role: string, page: SystemPageKey, visible: boolean) => {
      expect(see(page, session(seedPermissions(role), [role]), denied)).toBe(visible);
    };

    for (const role of ["SUPER_ADMIN", "ADMIN", "MANAGER", "LAWYER", "ACCOUNTING", "SALES"]) {
      expectRole(role, "orders", true);
      expectRole(role, "customers", true);
    }
    expectRole("LEGAL_ASSISTANT", "orders", false);
    expectRole("LEGAL_ASSISTANT", "customers", true);
    expectRole("COLLABORATOR", "orders", false);
    expectRole("COLLABORATOR", "customers", true);

    expectRole("SALES", "services", true);
    expectRole("ACCOUNTING", "services", false);
    expectRole("LEGAL_ASSISTANT", "services", false);
    expectRole("COLLABORATOR", "payments", false);
    expectRole("SALES", "payments", true);
    expectRole("ACCOUNTING", "vat", true);
    expectRole("SALES", "vat", false);

    expectRole("ADMIN", "emails", true);
    expectRole("COLLABORATOR", "emails", true);
    expectRole("SALES", "emails", false);
    expectRole("ACCOUNTING", "emails", false);
    expectRole("MANAGER", "emails", false);
    expectRole("LAWYER", "emails", false);

    expectRole("ADMIN", "users", true);
    expectRole("MANAGER", "users", false);

    for (const role of Object.keys(SEED_ROLES)) {
      const user = session(seedPermissions(role), [role]);
      const canConfigure = role === "SUPER_ADMIN" || role === "ADMIN";
      expect(canSeeMenuPage({ page: "order_statuses", apiUser: user, matrix: denied })).toBe(canConfigure);
      expect(canEditPage({ page: "order_statuses", apiUser: user, matrix: adminMatrix })).toBe(canConfigure);
      expect(canEditPage({ page: "config", apiUser: user, matrix: denied })).toBe(canConfigure);
    }
  });

  it("sets payroll scope from permissions, including collaborator commission.view without order.view", () => {
    const scope = (role: string) =>
      getPayrollScope({ role: role.toLowerCase() }, denied, seedPermissions(role));
    expect(scope("SUPER_ADMIN")).toBe("all");
    expect(scope("ADMIN")).toBe("all");
    expect(scope("MANAGER")).toBe("all");
    expect(scope("ACCOUNTING")).toBe("all");
    expect(scope("LAWYER")).toBe("none");
    expect(scope("SALES")).toBe("none");
    expect(scope("LEGAL_ASSISTANT")).toBe("none");
    expect(scope("COLLABORATOR")).toBe("none");
    expect(see("payroll", session(seedPermissions("COLLABORATOR"), ["COLLABORATOR"]), denied)).toBe(false);
    expect(see("payroll", session(seedPermissions("SALES"), ["SALES"]), denied)).toBe(false);
    expect(see("payroll", session(seedPermissions("LEGAL_ASSISTANT"), ["LEGAL_ASSISTANT"]), denied)).toBe(false);
  });

  it("requires order.create and contract.create before the create-order action", () => {
    const create = (role: string) => canCreateOrderRecord(session(seedPermissions(role), [role]));
    expect(create("SUPER_ADMIN")).toBe(true);
    expect(create("ADMIN")).toBe(true);
    expect(create("MANAGER")).toBe(false);
    expect(create("LAWYER")).toBe(false);
    expect(create("LEGAL_ASSISTANT")).toBe(false);
    expect(create("ACCOUNTING")).toBe(false);
    expect(create("SALES")).toBe(false);
    expect(create("COLLABORATOR")).toBe(false);
    expect(canCreateOrderRecord(null)).toBe(true);
    expect(allowAll(session([PERMISSION.customerAssign]), [PERMISSION.customerAssign, PERMISSION.customerUpdate])).toBe(
      false,
    );
    expect(
      allowAll(session([PERMISSION.customerAssign, PERMISSION.customerUpdate]), [
        PERMISSION.customerAssign,
        PERMISSION.customerUpdate,
      ]),
    ).toBe(true);
  });

  it("lets a custom role through without a matrix row", () => {
    const apiUser = session([PERMISSION.customerView, PERMISSION.orderView], ["CUSTOM_SALES_LEAD"]);
    expect(see("dashboard", apiUser, denied)).toBe(true);
    expect(see("customers", apiUser, denied)).toBe(true);
    expect(see("orders", apiUser, denied)).toBe(true);
    expect(see("payroll", apiUser, denied)).toBe(false);
    expect(getPayrollScope({ role: "custom_sales_lead" }, denied, apiUser.permissions)).toBe("none");
    expect(see("config", apiUser, denied)).toBe(true);
    expect(canEditPage({ page: "config", apiUser, matrix: denied })).toBe(false);
  });
});
