import { normalizeCommissionPercent } from "@/lib/order-helpers";
import type { CommissionMember, CommissionRole, Order } from "@/lib/types";

/** % mặc định của Chuyên viên Pháp lý. */
export const DEFAULT_COMMISSION_PERCENT = 5;
/** % mặc định theo vai trò khi gán người vào đơn. */
export const DEFAULT_ROLE_PERCENT: Record<CommissionRole, number> = {
  FANPAGE: 0,
  MANAGER: 10,
  LEGAL: DEFAULT_COMMISSION_PERCENT,
};
const ROLE_ORDER: Record<CommissionRole, number> = { FANPAGE: 0, MANAGER: 1, LEGAL: 2 };
/** Hỗ trợ xăng xe cho Chuyên viên Pháp lý, mỗi đơn một lần. */
export const FUEL_ALLOWANCE_PER_ORDER = 100_000;

type RawMember = {
  userId?: string | null;
  userName?: string | null;
  role?: string | null;
  percent?: string | number | null;
};

export function mapCommissionMembers(raw: RawMember[] | null | undefined): CommissionMember[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: CommissionMember[] = [];
  for (const m of raw) {
    if (!m?.userId) continue;
    const role = m.role && m.role in ROLE_ORDER ? (m.role as CommissionRole) : null;
    if (!role) continue;
    out.push({
      userId: m.userId,
      userName: m.userName?.trim() || undefined,
      role,
      percent: normalizeCommissionPercent(m.percent) ?? DEFAULT_ROLE_PERCENT[role],
    });
  }
  return out.sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);
}

/**
 * Danh sách dùng để tính lương. Đơn chưa có danh sách (dữ liệu cũ / mock):
 * người phụ trách là Pháp lý với % cũ, trống thì null (hiện "chưa nhập %").
 */
export function effectiveCommissionMembers(
  order: Pick<Order, "assignedUserId" | "assignedUserName" | "commissionPercent" | "commissionMembers">,
): { userId: string; userName?: string; role: CommissionRole; percent: number | null }[] {
  if (order.commissionMembers?.some((m) => m.role === "LEGAL")) return order.commissionMembers;
  const others = (order.commissionMembers ?? []).filter((m) => m.role !== "LEGAL");
  const percent = order.commissionPercent;
  return [
    ...others,
    {
      userId: order.assignedUserId,
      userName: order.assignedUserName,
      role: "LEGAL" as const,
      percent: typeof percent === "number" && Number.isFinite(percent) ? percent : null,
    },
  ];
}

/**
 * Danh sách mặc định cho form (khớp BE): người phụ trách là Phụ trách 10%,
 * người tạo là Chuyên viên Pháp lý 5%. Một người có thể giữ cả hai vai trò.
 */
export function defaultCommissionMembers(assignedUserId?: string, submitterId?: string): CommissionMember[] {
  const legal = submitterId || assignedUserId;
  return [
    ...(assignedUserId ? [{ userId: assignedUserId, role: "MANAGER" as const, percent: DEFAULT_ROLE_PERCENT.MANAGER }] : []),
    ...(legal ? [{ userId: legal, role: "LEGAL" as const, percent: DEFAULT_ROLE_PERCENT.LEGAL }] : []),
  ];
}

export type CommissionMembersIssue =
  | "legalRequired"
  | "fanpageMaxOne"
  | "managerMaxOne"
  | "duplicate"
  | "percentRange"
  | "userMissing";

export function commissionMembersIssue(members: Partial<CommissionMember>[] | undefined): CommissionMembersIssue | null {
  const list = members ?? [];
  if (list.some((m) => !m.userId)) return "userMissing";
  if (list.some((m) => typeof m.percent !== "number" || !Number.isFinite(m.percent) || m.percent < 0 || m.percent > 100)) {
    return "percentRange";
  }
  if (list.filter((m) => m.role === "FANPAGE").length > 1) return "fanpageMaxOne";
  if (list.filter((m) => m.role === "MANAGER").length > 1) return "managerMaxOne";
  if (!list.some((m) => m.role === "LEGAL")) return "legalRequired";
  const keys = new Set(list.map((m) => `${m.role}:${m.userId}`));
  if (keys.size !== list.length) return "duplicate";
  return null;
}

export function sameCommissionMembers(a: CommissionMember[] | undefined, b: CommissionMember[] | undefined): boolean {
  const key = (list: CommissionMember[] | undefined) =>
    (list ?? [])
      .map((m) => `${m.role}:${m.userId}:${m.percent}`)
      .sort()
      .join("|");
  return key(a) === key(b);
}

function moveRole(
  members: CommissionMember[],
  role: CommissionRole,
  from: string | undefined,
  to: string,
): CommissionMember[] {
  return members
    .filter((m) => !(m.role === role && m.userId === to))
    .map((m) => (m.role === role && m.userId === from ? { ...m, userId: to, userName: undefined } : m));
}

/**
 * Đổi người phụ trách (khớp BE): phần Phụ trách của người cũ chuyển sang người mới.
 * Đơn cũ chưa có Phụ trách: nếu chỉ có 1 Pháp lý và đó là người cũ, chuyển phần đó.
 */
export function followAssigneeInMembers(
  members: CommissionMember[] | undefined,
  previousAssignee: string | undefined,
  nextAssignee: string | undefined,
): CommissionMember[] | undefined {
  if (!members || !nextAssignee || previousAssignee === nextAssignee) return members;
  const manager = members.filter((m) => m.role === "MANAGER");
  if (manager.length > 0) {
    return manager[0].userId === previousAssignee ? moveRole(members, "MANAGER", previousAssignee, nextAssignee) : members;
  }
  const legal = members.filter((m) => m.role === "LEGAL");
  if (legal.length !== 1 || legal[0].userId !== previousAssignee) return members;
  return moveRole(members, "LEGAL", previousAssignee, nextAssignee);
}

/** Đổi người tạo trên form tạo đơn: nếu chỉ có 1 Pháp lý và đó là người tạo cũ, chuyển sang người mới. */
export function followSubmitterInMembers(
  members: CommissionMember[] | undefined,
  previousSubmitter: string | undefined,
  nextSubmitter: string | undefined,
): CommissionMember[] | undefined {
  if (!members || !nextSubmitter || previousSubmitter === nextSubmitter) return members;
  const legal = members.filter((m) => m.role === "LEGAL");
  if (legal.length !== 1 || legal[0].userId !== previousSubmitter) return members;
  return moveRole(members, "LEGAL", previousSubmitter, nextSubmitter);
}

/** Chia số nguyên `total` thành `n` phần gần đều (phần dư cho người đứng trước). */
export function splitEvenly(total: number, n: number): number[] {
  if (n <= 0) return [];
  const base = Math.trunc(total / n);
  let rest = total - base * n;
  return Array.from({ length: n }, () => {
    if (rest === 0) return base;
    const step = rest > 0 ? 1 : -1;
    rest -= step;
    return base + step;
  });
}

export type CommissionShare = {
  userId: string;
  userName?: string;
  role: CommissionRole;
  percent: number | null;
  /** Cơ sở tính %: giá trị đơn cho Fanpage, G còn lại cho Phụ trách và Pháp lý. */
  base: number;
  /** Phần hoa hồng theo % (null khi thiếu %). */
  commission: number | null;
  /** Phần xăng xe (chỉ Pháp lý, chỉ tháng trả xăng xe). */
  fuel: number;
  /** commission + fuel; null khi thiếu %. */
  total: number | null;
};

/**
 * Chia hoa hồng một đơn trong một tháng, theo thứ tự:
 * 1. Fanpage = giá trị đơn × fanpage%, chia theo tỷ lệ tiền khách trả trong tháng
 * 2. Xăng xe (nếu tháng này trả) chia đều cho Pháp lý
 * 3. G còn lại = G − Fanpage tháng này − xăng xe, với G = thu − chi trong tháng
 * 4. Phụ trách = G còn lại × % (không có xăng xe)
 * 5. Mỗi Pháp lý = G còn lại × % riêng + phần xăng xe
 * Số âm giữ nguyên (hoàn tiền / chi lớn hơn thu).
 */
export function splitOrderCommission(input: {
  g: number;
  /** Giá trị đơn (trước VAT): cơ sở tính Fanpage. */
  orderValue: number;
  members: { userId: string; userName?: string; role: CommissionRole; percent: number | null }[];
  fuel: number;
  /** Phần giá trị đơn được trả trong tháng = thu tháng / tổng phải thu (0 nếu không thu). */
  fanpageRatio: number;
}): { fanpageAmount: number; fuel: number; remaining: number; shares: CommissionShare[] } {
  const fanpage = input.fanpageRatio !== 0 ? input.members.find((m) => m.role === "FANPAGE") : undefined;
  const legal = input.members.filter((m) => m.role === "LEGAL");
  const fuel = legal.length > 0 ? input.fuel : 0;
  const fanpageAmount =
    fanpage?.percent != null
      ? Math.round((fanpage.percent / 100) * input.orderValue * input.fanpageRatio)
      : 0;
  const remaining = input.g - fanpageAmount - fuel;
  const fuelShares = splitEvenly(fuel, legal.length);
  const shares: CommissionShare[] = [];
  if (fanpage) {
    const commission = fanpage.percent != null ? fanpageAmount : null;
    shares.push({ ...fanpage, base: input.orderValue, commission, fuel: 0, total: commission });
  }
  for (const m of input.members.filter((x) => x.role === "MANAGER")) {
    const commission = m.percent != null ? Math.round((m.percent / 100) * remaining) : null;
    shares.push({ ...m, base: remaining, commission, fuel: 0, total: commission });
  }
  legal.forEach((m, i) => {
    const commission = m.percent != null ? Math.round((m.percent / 100) * remaining) : null;
    const fuelShare = fuelShares[i] ?? 0;
    shares.push({
      ...m,
      base: remaining,
      commission,
      fuel: fuelShare,
      total: commission == null ? null : commission + fuelShare,
    });
  });
  return { fanpageAmount, fuel, remaining, shares };
}
