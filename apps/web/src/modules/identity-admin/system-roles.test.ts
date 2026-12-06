import { describe, expect, it } from "vitest";
import { isSystemRoleCode } from "./api";

describe("isSystemRoleCode", () => {
  it("flags the three built-in roles in any case", () => {
    for (const code of ["SUPER_ADMIN", "ADMIN", "USER", "user", " admin "]) {
      expect(isSystemRoleCode(code)).toBe(true);
    }
  });

  it("lets custom roles through", () => {
    for (const code of ["TELESALE", "KE_TOAN_TRUONG", "", null, undefined]) {
      expect(isSystemRoleCode(code)).toBe(false);
    }
  });
});
