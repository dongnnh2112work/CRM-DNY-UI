import { describe, expect, it } from "vitest";
import {
  PERMISSION_IMPLIES,
  applyPermissionImplies,
  applyVisiblePermissionChange,
  impliedLockedCodes,
} from "@/lib/permission-implies";
import { PERMISSION } from "@/lib/rbac";

const view = PERMISSION.serviceView;
const archive = PERMISSION.serviceArchive;
const customer = PERMISSION.customerView;

describe("PERMISSION_IMPLIES", () => {
  it("selects service.archive together with service.view", () => {
    expect(PERMISSION_IMPLIES).toEqual({
      [view]: [archive],
    });
  });
});

describe("applyPermissionImplies", () => {
  it("appends implied codes after the original selection", () => {
    expect(applyPermissionImplies([customer, view, PERMISSION.customerCreate])).toEqual([
      customer,
      view,
      PERMISSION.customerCreate,
      archive,
    ]);
  });

  it("does not duplicate a code that is already selected", () => {
    const input = [archive, view, view];
    expect(applyPermissionImplies(input)).toEqual([archive, view]);
    expect(input).toEqual([archive, view, view]);
  });

  it("leaves service.archive in place when service.view is absent", () => {
    expect(applyPermissionImplies([archive, customer])).toEqual([archive, customer]);
  });

  it("is unchanged when applied twice", () => {
    const once = applyPermissionImplies([view, PERMISSION.customerCreate]);
    expect(applyPermissionImplies(once)).toEqual(once);
  });

  it("returns an empty list for an empty selection", () => {
    expect(applyPermissionImplies([])).toEqual([]);
  });

  it("keeps unknown codes in their original order", () => {
    expect(applyPermissionImplies(["custom.one", "custom.two"])).toEqual(["custom.one", "custom.two"]);
  });
});

describe("impliedLockedCodes", () => {
  it("locks service.archive while service.view is selected", () => {
    expect(impliedLockedCodes([view])).toEqual(new Set([archive]));
    expect(impliedLockedCodes([view, archive, customer])).toEqual(new Set([archive]));
  });

  it("does not lock service.archive once service.view is unchecked", () => {
    expect(impliedLockedCodes([archive])).toEqual(new Set());
    expect(impliedLockedCodes([customer])).toEqual(new Set());
    expect(impliedLockedCodes([])).toEqual(new Set());
  });

  it("does not lock the source code", () => {
    expect(impliedLockedCodes([view]).has(view)).toBe(false);
  });
});

describe("applyVisiblePermissionChange", () => {
  it("checks archive when view is checked, even if archive is filtered out of the list", () => {
    expect(applyVisiblePermissionChange([customer], [customer, view], [customer, view])).toEqual([
      customer,
      view,
      archive,
    ]);
    expect(applyVisiblePermissionChange([], [view], [view, archive])).toEqual([view, archive]);
  });

  it("keeps a filtered-out archive selection when another visible permission changes", () => {
    expect(applyVisiblePermissionChange([view, archive, customer], [view], [view, customer])).toEqual([
      view,
      archive,
    ]);
  });

  it("keeps archive when view is unchecked, including when the disabled box is omitted from the event", () => {
    expect(applyVisiblePermissionChange([view, archive], [archive], [view, archive])).toEqual([archive]);
    expect(applyVisiblePermissionChange([view, archive], [], [view, archive])).toEqual([archive]);
    expect(applyVisiblePermissionChange([view, archive, customer], [customer], [view, customer])).toEqual([
      archive,
      customer,
    ]);
  });

  it("lets the admin uncheck archive after view is already off", () => {
    expect(applyVisiblePermissionChange([archive, customer], [customer], [archive, customer])).toEqual([customer]);
  });

  it("preserves hidden codes that are not part of the rule", () => {
    expect(applyVisiblePermissionChange([customer, "custom.hidden"], ["lead.view"], ["lead.view"])).toEqual([
      customer,
      "custom.hidden",
      "lead.view",
    ]);
  });

  it("does not duplicate archive when it was already selected before view", () => {
    expect(applyVisiblePermissionChange([archive], [archive, view], [view, archive])).toEqual([archive, view]);
  });
});
