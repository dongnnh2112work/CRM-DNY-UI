import { describe, expect, it } from "vitest";
import {
  customFieldDefsOf,
  isReservedCustomFieldKey,
  parseFieldDefsConfig,
  planFieldDefsHydration,
  resolveFieldDefs,
  serializeFieldDefs,
} from "@/lib/field-defs";
import type { FieldDefinition } from "@/lib/types";

const SEED: FieldDefinition[] = [
  { key: "name", label: "Tên", type: "text", required: true, order: 1, visible: true },
  { key: "industry", label: "Ngành", type: "text", order: 2, visible: false },
];

const CUSTOM: FieldDefinition = {
  key: "budget",
  label: "Ngân sách",
  type: "number",
  required: false,
  order: 3,
  visible: true,
};

describe("parseFieldDefsConfig", () => {
  it("reads { fields } objects, bare arrays and JSON strings", () => {
    expect(parseFieldDefsConfig({ fields: [CUSTOM] })).toEqual([CUSTOM]);
    expect(parseFieldDefsConfig([CUSTOM])).toEqual([CUSTOM]);
    expect(parseFieldDefsConfig(JSON.stringify({ fields: [CUSTOM] }))).toEqual([CUSTOM]);
  });

  it("returns null for missing / unusable config, [] for an empty list", () => {
    expect(parseFieldDefsConfig(null)).toBeNull();
    expect(parseFieldDefsConfig(undefined)).toBeNull();
    expect(parseFieldDefsConfig("not json")).toBeNull();
    expect(parseFieldDefsConfig({ other: 1 })).toBeNull();
    expect(parseFieldDefsConfig({ fields: [] })).toEqual([]);
  });

  it("drops invalid rows and duplicate keys, and fills defaults", () => {
    const out = parseFieldDefsConfig({
      fields: [{ key: "a", type: "weird" }, { label: "no key" }, "x", { key: "a", label: "dup" }],
    });
    expect(out).toEqual([
      { key: "a", label: "a", type: "text", required: false, order: 1, visible: true },
    ]);
  });
});

describe("serializeFieldDefs", () => {
  it("sorts, renumbers and omits undefined properties", () => {
    const { fields } = serializeFieldDefs([
      { ...CUSTOM, order: 9, options: undefined },
      { key: "name", label: "Tên", type: "text", order: 1, visible: true },
    ]);
    expect(fields.map((f) => f.key)).toEqual(["name", "budget"]);
    expect(fields.map((f) => f.order)).toEqual([1, 2]);
    expect(Object.keys(fields[1])).not.toContain("options");
  });
});

describe("resolveFieldDefs / customFieldDefsOf", () => {
  it("layers remote defs over the seed and re-adds missing seed columns", () => {
    const defs = resolveFieldDefs([{ ...SEED[0], visible: false }, CUSTOM], SEED);
    expect(defs.map((d) => d.key)).toEqual(["name", "industry", "budget"]);
    expect(defs.find((d) => d.key === "name")?.visible).toBe(false);
  });

  it("keeps a deleted deletable seed column deleted, re-adds only locked ones", () => {
    // SEED[1] ("industry") was deleted by the user; "name" is locked and missing too.
    const defs = resolveFieldDefs([CUSTOM], SEED, ["name"]);
    expect(defs.map((d) => d.key)).toEqual(["name", "budget"]);
  });

  it("deletes a custom column for good", () => {
    expect(resolveFieldDefs([SEED[0]], SEED, ["name"]).map((d) => d.key)).toEqual(["name"]);
  });

  it("falls back to the seed without remote config", () => {
    expect(resolveFieldDefs(null, SEED)).toEqual(SEED);
  });

  it("lists only user-added columns", () => {
    expect(customFieldDefsOf([...SEED, CUSTOM], SEED)).toEqual([CUSTOM]);
  });
});

describe("planFieldDefsHydration", () => {
  it("prefers the server config and never pushes legacy over it", () => {
    const plan = planFieldDefsHydration({ remote: [CUSTOM], legacy: [CUSTOM], seed: SEED, canManage: true });
    expect(plan.push).toBeNull();
    expect(plan.defs.map((d) => d.key)).toContain("budget");
  });

  it("does not bring back a deleted deletable seed column from the server config", () => {
    const plan = planFieldDefsHydration({
      remote: [SEED[0]],
      legacy: null,
      seed: SEED,
      canManage: true,
      lockedKeys: ["name"],
    });
    expect(plan.defs.map((d) => d.key)).toEqual(["name"]);
  });

  it("pushes legacy custom columns once when the user may manage and the server has none", () => {
    const plan = planFieldDefsHydration({ remote: null, legacy: [...SEED, CUSTOM], seed: SEED, canManage: true });
    expect(plan.push?.map((d) => d.key)).toContain("budget");
  });

  it("drops legacy for users without manage permission", () => {
    const plan = planFieldDefsHydration({ remote: null, legacy: [...SEED, CUSTOM], seed: SEED, canManage: false });
    expect(plan.push).toBeNull();
    expect(plan.defs).toEqual(SEED);
  });

  it("does not push a legacy list that only has seed columns", () => {
    const plan = planFieldDefsHydration({ remote: null, legacy: SEED, seed: SEED, canManage: true });
    expect(plan.push).toBeNull();
  });
});

describe("isReservedCustomFieldKey", () => {
  it("blocks industry, licenseExpiryWarnMonths and system keys", () => {
    expect(isReservedCustomFieldKey("industry")).toBe(true);
    expect(isReservedCustomFieldKey("licenseExpiryWarnMonths")).toBe(true);
    expect(isReservedCustomFieldKey("name", new Set(["name"]))).toBe(true);
    expect(isReservedCustomFieldKey("budget", new Set(["name"]))).toBe(false);
  });
});
