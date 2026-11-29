import { describe, expect, it, vi } from "vitest";
import { nextDossierNumber } from "@/lib/order-helpers";
import { splitDossierNumbers } from "@/lib/order-group";

describe("nextDossierNumber", () => {
  it("uses DNY + yy + mm + HHmm + 2-char random (short)", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const from = new Date(2026, 10, 29, 19, 27, 0); // 29 Nov 2026 19:27
    const code = nextDossierNumber([], from);
    expect(code).toBe("DNY2611192700");
    expect(code.length).toBeLessThanOrEqual(14);
    vi.restoreAllMocks();
  });

  it("does not depend on the local orders list", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const from = new Date(2026, 10, 29, 19, 27, 0);
    const withPeers = nextDossierNumber(
      [{ orderNumber: "DNY261199" } as never, { orderNumber: "DNY261150" } as never],
      from,
    );
    const empty = nextDossierNumber([], from);
    expect(withPeers).toBe(empty);
    vi.restoreAllMocks();
  });

  it("still supports multi-service child suffixes", () => {
    vi.spyOn(Math, "random").mockReturnValue(10 / 36 ** 2);
    const base = nextDossierNumber([], new Date(2026, 10, 29, 7, 5, 0));
    expect(splitDossierNumbers(base, 3)).toEqual([base, `${base}-1`, `${base}-2`]);
    vi.restoreAllMocks();
  });
});
