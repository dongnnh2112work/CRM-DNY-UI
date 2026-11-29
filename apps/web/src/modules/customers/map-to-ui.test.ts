import { describe, expect, it } from "vitest";
import {
  mapApiCustomerToUi,
  mapUiCustomerPatchToApi,
  mapUiCustomerToApi,
  toWireCustomFields,
} from "@/modules/customers/map-to-ui";
import type { ApiCustomer } from "@/modules/customers/types";

const BASE: ApiCustomer = {
  id: "c1",
  type: "INDIVIDUAL",
  ownerId: "u1",
  industryOrField: null,
  legalName: "A",
  displayName: "A",
  phone: null,
  email: null,
  taxId: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

describe("mapApiCustomerToUi customFields", () => {
  it("reads customFields from the API and keeps industry packing", () => {
    const ui = mapApiCustomerToUi({
      ...BASE,
      industryOrField: "__ch:website__Tech",
      customFields: { budget: 5 },
    });
    expect(ui.customFields.budget).toBe(5);
    expect(ui.customFields.industry).toBe("Tech");
  });

  it("tolerates a missing / null customFields", () => {
    expect(mapApiCustomerToUi(BASE).customFields).toEqual({});
    expect(mapApiCustomerToUi({ ...BASE, customFields: null }).customFields).toEqual({});
  });
});

describe("toWireCustomFields", () => {
  it("strips reserved/core keys and empty values on create", () => {
    expect(
      toWireCustomFields({ budget: 5, industry: "Tech", name: "x", note: "", other: null }),
    ).toEqual({ budget: 5 });
  });

  it("returns undefined when nothing is left", () => {
    expect(toWireCustomFields({ industry: "Tech" })).toBeUndefined();
    expect(toWireCustomFields(undefined)).toBeUndefined();
  });

  it("sends only changed keys on update and null for cleared ones", () => {
    expect(
      toWireCustomFields({ budget: 6, same: "x" }, { budget: 5, same: "x", gone: "y" }),
    ).toEqual({ budget: 6, gone: null });
  });

  it("omits customFields when nothing changed", () => {
    expect(toWireCustomFields({ a: 1 }, { a: 1 })).toBeUndefined();
  });
});

describe("request bodies", () => {
  it("includes customFields on create", () => {
    const body = mapUiCustomerToApi({ name: "A", customFields: { budget: 5, industry: "Tech" } });
    expect(body.customFields).toEqual({ budget: 5 });
    expect(body.industryOrField).toContain("Tech");
  });

  it("does not send customFields for status-only patches", () => {
    expect(mapUiCustomerPatchToApi({ status: "archived" })).not.toHaveProperty("customFields");
  });

  it("diffs against previousCustomFields on update", () => {
    const patch = mapUiCustomerPatchToApi({
      customFields: { budget: 6 },
      previousCustomFields: { budget: 5 },
    });
    expect(patch.customFields).toEqual({ budget: 6 });
  });
});
