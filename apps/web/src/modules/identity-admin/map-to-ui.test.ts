import { describe, expect, it } from "vitest";
import {
  mapApiRoleCodeToUi,
  roleCodesForSave,
  uiRoleToApiCodes,
} from "@/modules/identity-admin/map-to-ui";

describe("mapApiRoleCodeToUi", () => {
  it("maps seed roles exactly and keeps custom codes", () => {
    expect(mapApiRoleCodeToUi("SUPER_ADMIN")).toBe("super_admin");
    expect(mapApiRoleCodeToUi("ADMIN")).toBe("admin");
    expect(mapApiRoleCodeToUi("MANAGER")).toBe("manager");
    expect(mapApiRoleCodeToUi("LAWYER")).toBe("lawyer");
    expect(mapApiRoleCodeToUi("LEGAL_ASSISTANT")).toBe("legal_assistant");
    expect(mapApiRoleCodeToUi("ACCOUNTING")).toBe("accountant");
    expect(mapApiRoleCodeToUi("USER")).toBe("staff");
    expect(mapApiRoleCodeToUi("SALES")).toBe("staff");
    expect(mapApiRoleCodeToUi("STAFF")).toBe("staff");
    expect(mapApiRoleCodeToUi("COLLABORATOR")).toBe("ctv_role");
    expect(mapApiRoleCodeToUi("CUSTOM_COLLAB_LEAD")).toBe("custom_collab_lead");
    expect(mapApiRoleCodeToUi("CTV_NORTH")).toBe("ctv_north");
  });

  it("does not rewrite a custom code when turning the UI key back into an API code", () => {
    expect(uiRoleToApiCodes("custom_collab_lead")).toEqual(["CUSTOM_COLLAB_LEAD"]);
    expect(uiRoleToApiCodes("ctv_north")).toEqual(["CTV_NORTH"]);
    expect(uiRoleToApiCodes("manager")).toEqual(["MANAGER"]);
  });

  it("sends USER for the staff role (SALES was renamed to USER on the backend)", () => {
    expect(uiRoleToApiCodes("staff")).toEqual(["USER"]);
  });
});

describe("roleCodesForSave", () => {
  it("keeps secondary roles when the selection did not change", () => {
    const saved = roleCodesForSave({
      previous: ["SALES", "LAWYER"],
      selected: ["LAWYER", "SALES"],
      fallbackUiRole: "staff",
    });
    expect(saved.changed).toBe(false);
    expect([...saved.codes].sort()).toEqual(["LAWYER", "SALES"]);
  });

  it("sends the full set only after the admin changes it", () => {
    const saved = roleCodesForSave({
      previous: ["SALES", "LAWYER"],
      selected: ["SALES"],
    });
    expect(saved.changed).toBe(true);
    expect(saved.codes).toEqual(["SALES"]);
  });

  it("does not replace a legacy STAFF code with SALES when the form still shows it", () => {
    const saved = roleCodesForSave({
      previous: ["STAFF", "MANAGER"],
      selected: ["STAFF", "MANAGER"],
      fallbackUiRole: "staff",
    });
    expect(saved.changed).toBe(false);
    expect(saved.codes).toEqual(["STAFF", "MANAGER"]);
  });

  it("falls back to the previous set when the form submits no roles", () => {
    const saved = roleCodesForSave({
      previous: ["ACCOUNTING", "SALES"],
      selected: [],
    });
    expect(saved.changed).toBe(false);
    expect(saved.codes).toEqual(["ACCOUNTING", "SALES"]);
  });
});
