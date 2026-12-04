import { describe, expect, it } from "vitest";
import {
  commissionMembersIssue,
  defaultCommissionMembers,
  effectiveCommissionMembers,
  followAssigneeInMembers,
  followSubmitterInMembers,
  splitEvenly,
  splitOrderCommission,
} from "@/lib/commission-members";
import { buildPayroll, monthSpending, payrollTotalThu } from "@/lib/payroll";
import type { CommissionMember, Order, PaymentRecord } from "@/lib/types";

const members: CommissionMember[] = [
  { userId: "fan", role: "FANPAGE", percent: 5 },
  { userId: "legal-1", role: "LEGAL", percent: 10 },
  { userId: "legal-2", role: "LEGAL", percent: 8 },
];

describe("splitOrderCommission (công thức anh Đức, đơn 10tr)", () => {
  it("Fanpage 500k, G còn lại 9,4tr, Pháp lý 990k và 802k", () => {
    const out = splitOrderCommission({ g: 10_000_000, orderValue: 10_000_000, members, fuel: 100_000, fanpageRatio: 1 });
    expect(out.fanpageAmount).toBe(500_000);
    expect(out.remaining).toBe(9_400_000);
    expect(out.shares.map((s) => [s.userId, s.commission, s.fuel, s.total])).toEqual([
      ["fan", 500_000, 0, 500_000],
      ["legal-1", 940_000, 50_000, 990_000],
      ["legal-2", 752_000, 50_000, 802_000],
    ]);
  });

  it("một Pháp lý nhận đủ 100k xăng xe; không có Fanpage thì không trừ", () => {
    const out = splitOrderCommission({
      g: 10_000_000,
      orderValue: 10_000_000,
      members: [{ userId: "legal-1", role: "LEGAL", percent: 10 }],
      fuel: 100_000,
      fanpageRatio: 1,
    });
    expect(out.remaining).toBe(9_900_000);
    expect(out.shares[0]).toMatchObject({ commission: 990_000, fuel: 100_000, total: 1_090_000 });
  });

  it("tháng không có thu: không Fanpage, không xăng xe", () => {
    const out = splitOrderCommission({ g: 2_000_000, orderValue: 10_000_000, members, fuel: 0, fanpageRatio: 0 });
    expect(out.remaining).toBe(2_000_000);
    expect(out.shares.map((s) => s.userId)).toEqual(["legal-1", "legal-2"]);
    expect(out.shares[0].total).toBe(200_000);
  });

  it("Fanpage tính trên giá trị đơn, theo tỷ lệ tiền trả trong tháng", () => {
    const out = splitOrderCommission({ g: 6_000_000, orderValue: 10_000_000, members, fuel: 100_000, fanpageRatio: 1 });
    expect(out.fanpageAmount).toBe(500_000);
    expect(out.shares[0]).toMatchObject({ userId: "fan", base: 10_000_000, total: 500_000 });
    expect(out.remaining).toBe(5_400_000);
  });

  it("mỗi Phụ trách = G còn lại × % riêng, không nhận xăng xe", () => {
    const out = splitOrderCommission({
      g: 10_000_000,
      orderValue: 10_000_000,
      members: [
        ...members,
        { userId: "boss", role: "MANAGER", percent: 10 },
        { userId: "boss-2", role: "MANAGER", percent: 5 },
      ],
      fuel: 100_000,
      fanpageRatio: 1,
    });
    expect(out.remaining).toBe(9_400_000);
    expect(out.shares.map((s) => [s.userId, s.role, s.base, s.fuel, s.total])).toEqual([
      ["fan", "FANPAGE", 10_000_000, 0, 500_000],
      ["boss", "MANAGER", 9_400_000, 0, 940_000],
      ["boss-2", "MANAGER", 9_400_000, 0, 470_000],
      ["legal-1", "LEGAL", 9_400_000, 50_000, 990_000],
      ["legal-2", "LEGAL", 9_400_000, 50_000, 802_000],
    ]);
  });

  it("chia xăng xe lẻ không mất đồng nào", () => {
    expect(splitEvenly(100_000, 3)).toEqual([33_334, 33_333, 33_333]);
  });
});

describe("buildPayroll với nhiều người hưởng", () => {
  const order: Order = {
    id: "o1",
    orderNumber: "DNY-1",
    customerId: "c",
    customerName: "Khách",
    serviceId: "s",
    serviceName: "Dịch vụ",
    stage: "processing",
    channel: "direct",
    value: 10_000_000,
    assignedUserId: "legal-1",
    assignedUserName: "Pháp lý 1",
    submitterId: "legal-1",
    submitterName: "Pháp lý 1",
    attachments: [],
    licenseAttachments: [],
    approvalStatus: "none",
    approvalHistory: [],
    createdAt: "2026-11-01",
    month: "2026-11",
    needsVat: false,
    commissionMembers: members,
  } as Order;
  const payment = {
    id: "p1",
    orderId: "o1",
    orderNumber: "DNY-1",
    customerName: "Khách",
    totalAmount: 10_000_000,
    paidAmount: 10_000_000,
    status: "paid",
    installments: [
      { id: "i1", amount: 6_000_000, dueDate: "2026-11-05", paidDate: "2026-11-05", status: "paid" },
      { id: "i2", amount: 4_000_000, dueDate: "2026-12-05", paidDate: "2026-12-05", status: "paid" },
    ],
  } as unknown as PaymentRecord;

  it("xăng xe chỉ trả ở tháng đầu có thu; mỗi người một dòng", () => {
    const nov = buildPayroll([order], [payment], [], "2026-11");
    const byUser = new Map(nov.map((s) => [s.userId, s]));
    // Tháng 11 thu 6tr/10tr: Fanpage = 10tr × 5% × 60% = 300k; G còn lại = 6tr − 300k − 100k = 5,6tr
    expect(byUser.get("fan")?.total).toBe(300_000);
    expect(byUser.get("legal-1")?.total).toBe(560_000 + 50_000);
    expect(byUser.get("legal-2")?.total).toBe(448_000 + 50_000);
    expect(payrollTotalThu(byUser.get("legal-1")?.lines ?? [])).toBe(6_000_000);
    const spent = monthSpending(
      nov,
      [
        { id: "e1", orderId: "o1", amount: 200_000, status: "approved", requestedAt: "2026-11-02", reviewedAt: "2026-11-03" },
        { id: "e2", orderId: "o1", amount: 999_000, status: "pending", requestedAt: "2026-11-02" },
      ] as unknown as Parameters<typeof monthSpending>[1],
      "2026-11",
    );
    expect(spent).toEqual({ expenses: 200_000, fanpage: 300_000, total: 500_000 });

    const dec = buildPayroll([order], [payment], [], "2026-12");
    const decByUser = new Map(dec.map((s) => [s.userId, s]));
    // Tháng 12 thu 4tr: Fanpage 200k (tổng 2 tháng = 500k), không xăng xe; G còn lại = 3,8tr
    expect(decByUser.get("fan")?.total).toBe(200_000);
    expect(decByUser.get("legal-1")?.total).toBe(380_000);
    expect(decByUser.get("legal-1")?.lines[0].fuel).toBe(0);
  });
});

describe("helpers", () => {
  it("đơn cũ không có danh sách: người phụ trách là Pháp lý với % cũ", () => {
    expect(
      effectiveCommissionMembers({ assignedUserId: "u", assignedUserName: "U", commissionPercent: 7 }),
    ).toEqual([{ userId: "u", userName: "U", role: "LEGAL", percent: 7 }]);
  });

  it("kiểm tra danh sách", () => {
    expect(commissionMembersIssue(members)).toBeNull();
    expect(commissionMembersIssue([members[0]])).toBe("legalRequired");
    expect(commissionMembersIssue([members[0], { ...members[0], userId: "fan2" }, members[1]])).toBe("fanpageMaxOne");
    expect(commissionMembersIssue([members[1], members[1]])).toBe("duplicate");
    expect(commissionMembersIssue([{ ...members[1], percent: 120 }])).toBe("percentRange");
  });

  it("đổi người phụ trách kéo theo phần Pháp lý mặc định", () => {
    const one: CommissionMember[] = [{ userId: "a", role: "LEGAL", percent: 5 }];
    expect(followAssigneeInMembers(one, "a", "b")?.[0].userId).toBe("b");
    expect(followAssigneeInMembers(members, "legal-1", "b")).toBe(members);
  });

  it("mặc định: người phụ trách là Phụ trách 10%, người tạo là Pháp lý 5%", () => {
    expect(defaultCommissionMembers("boss", "me")).toEqual([
      { userId: "boss", role: "MANAGER", percent: 10 },
      { userId: "me", role: "LEGAL", percent: 5 },
    ]);
    const same = defaultCommissionMembers("me", "me");
    expect(same.map((m) => m.role)).toEqual(["MANAGER", "LEGAL"]);
    expect(commissionMembersIssue(same)).toBeNull();
    expect(commissionMembersIssue([...same, { userId: "x", role: "MANAGER", percent: 7 }])).toBeNull();
    expect(commissionMembersIssue([...same, same[0]])).toBe("duplicate");
  });

  it("đổi người phụ trách chỉ chuyển phần Phụ trách; đổi người tạo chuyển phần Pháp lý", () => {
    const list = defaultCommissionMembers("me", "me");
    expect(followAssigneeInMembers(list, "me", "boss")).toEqual([
      { userId: "boss", role: "MANAGER", percent: 10, userName: undefined },
      { userId: "me", role: "LEGAL", percent: 5 },
    ]);
    expect(followSubmitterInMembers(list, "me", "other")).toEqual([
      { userId: "me", role: "MANAGER", percent: 10 },
      { userId: "other", role: "LEGAL", percent: 5, userName: undefined },
    ]);
  });
});
