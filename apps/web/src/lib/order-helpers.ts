import { numericContractNumber } from "@/lib/contract-number";
import { tt } from "@/lib/i18n";
import { sameOrderGroup } from "@/lib/order-group";
import type { Order, OrderAttachment } from "@/lib/types";

export const DEFAULT_LICENSE_WARN_MONTHS = 2;
export const MAX_LICENSE_WARN_MONTHS = 24;

export function licenseWarnMonthsOf(
  service?: { licenseExpiryWarnMonths?: number } | null,
): number {
  const n = service?.licenseExpiryWarnMonths;
  if (typeof n !== "number" || !Number.isFinite(n)) return DEFAULT_LICENSE_WARN_MONTHS;
  return Math.min(MAX_LICENSE_WARN_MONTHS, Math.max(1, Math.round(n)));
}

export function licenseWarnMonthsForOrder(
  order: Pick<Order, "serviceId">,
  services: Array<{ id: string; licenseExpiryWarnMonths?: number }>,
): number {
  return licenseWarnMonthsOf(services.find((s) => s.id === order.serviceId));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function looksLikeUuid(value: string | undefined | null): boolean {
  return UUID_RE.test(value?.trim() ?? "");
}

/** True when API/list already hydrated a usable display name (skip GET /:id lookup). */
export function hasHydratedName(value: string | undefined | null): boolean {
  const text = value?.trim();
  return Boolean(text && !looksLikeUuid(text));
}

/**
 * Human label for customer / staff fields.
 * Prefer JOIN name from API or lookup cache; never show a raw UUID in the UI.
 */
export function entityDisplayName(
  ...candidates: Array<string | null | undefined>
): string {
  for (const raw of candidates) {
    if (hasHydratedName(raw)) return raw!.trim();
  }
  return "—";
}

/** Catalog name when `serviceName` is still the service id from the API. */
export function serviceDisplayName(
  order: { serviceId?: string; serviceName?: string },
  services: Array<{ id: string; name: string }>,
): string {
  const byId = order.serviceId
    ? services.find((s) => s.id === order.serviceId)?.name?.trim()
    : undefined;
  const stored = order.serviceName?.trim();
  if (byId) return byId;
  if (stored && !looksLikeUuid(stored)) return stored;
  return "—";
}

/**
 * DNY + YY + MM + HHmm + 2 ký tự random (vd DNY26111927K3, ~13 ký tự).
 * Không dựa list đơn local (OWN / chưa hydrate) để tránh trùng orderNumber trên BE.
 * Hậu tố đơn con cùng HĐ vẫn là -1, -2 (xem splitDossierNumbers).
 */
export function nextDossierNumber(
  _orders: Array<Pick<Order, "orderNumber">> = [],
  from = new Date(),
): string {
  const yy = String(from.getFullYear()).slice(-2);
  const mm = String(from.getMonth() + 1).padStart(2, "0");
  const hh = String(from.getHours()).padStart(2, "0");
  const mi = String(from.getMinutes()).padStart(2, "0");
  const rand = Math.floor(Math.random() * 36 ** 2)
    .toString(36)
    .toUpperCase()
    .padStart(2, "0");
  return `DNY${yy}${mm}${hh}${mi}${rand}`;
}

export function deadlineFromService(processingDays: number, from = new Date()): string {
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + Math.max(0, Math.round(processingDays) || 0));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function nextContractNumber(orders: Array<Pick<Order, "contractNumber">>): number {
  let max = 0;
  for (const o of orders) {
    const n = numericContractNumber(o.contractNumber);
    if (n != null && n > max) max = n;
  }
  return max + 1;
}

export function isContractNumberTaken(
  orders: Order[],
  contractNumber: number,
  excludeOrderId?: string,
): boolean {
  const excludeIds = new Set<string>();
  if (excludeOrderId) {
    const current = orders.find((o) => o.id === excludeOrderId);
    for (const o of orders) {
      if (o.id === excludeOrderId || (current && sameOrderGroup(current, o))) {
        excludeIds.add(o.id);
      }
    }
  }
  return orders.some(
    (o) => !excludeIds.has(o.id) && numericContractNumber(o.contractNumber) === contractNumber,
  );
}

export type LicenseExpiryTone = "expired" | "expiring" | "ok" | "none";

export type LicenseExpirySummary = {
  tone: LicenseExpiryTone;
  label: string;
  earliestExpiresAt?: string;
};

/** Earliest non-deleted license expiry for tags / alerts. */
export function getOrderLicenseExpirySummary(
  order: Pick<Order, "licenseAttachments">,
  warnMonths = 2,
): LicenseExpirySummary {
  const dates = (order.licenseAttachments ?? [])
    .filter((a) => !a.deleted && a.expiresAt)
    .map((a) => a.expiresAt as string)
    .sort();

  if (dates.length === 0) {
    return { tone: "none", label: tt("license.none") };
  }

  const earliest = dates[0];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exp = new Date(`${earliest}T00:00:00`);
  if (Number.isNaN(exp.getTime())) {
    return { tone: "none", label: tt("license.none") };
  }

  if (exp.getTime() < today.getTime()) {
    return { tone: "expired", label: tt("license.expired"), earliestExpiresAt: earliest };
  }

  const warnUntil = new Date(today);
  warnUntil.setMonth(warnUntil.getMonth() + warnMonths);
  if (exp.getTime() <= warnUntil.getTime()) {
    return { tone: "expiring", label: tt("license.expiring"), earliestExpiresAt: earliest };
  }

  return { tone: "ok", label: tt("license.ok"), earliestExpiresAt: earliest };
}

export function licenseExpiryTagColor(tone: LicenseExpiryTone): string {
  if (tone === "expired") return "error";
  if (tone === "expiring") return "warning";
  if (tone === "ok") return "success";
  return "default";
}

export function monthsUntil(dateIso: string, from = new Date()): number {
  const target = new Date(`${dateIso}T00:00:00`);
  const start = new Date(from);
  start.setHours(0, 0, 0, 0);
  const ms = target.getTime() - start.getTime();
  return ms / (1000 * 60 * 60 * 24 * 30.44);
}

export function daysUntil(dateIso: string, from = new Date()): number {
  const target = new Date(`${dateIso}T00:00:00`);
  const start = new Date(from);
  start.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
}

export function normalizeCommissionPercent(value: unknown): number | undefined {
  if (value == null || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return undefined;
  if (n < 0) return 0;
  if (n > 100) return undefined;
  return n;
}

export function normalizeOrder(o: Order): Order {
  const legacy = o as Order & { commission?: number };
  const { commission: _legacyCommission, ...rest } = legacy;
  return {
    ...rest,
    needsVat: o.needsVat ?? false,
    licenseAttachments: (o.licenseAttachments ?? []).map((a: OrderAttachment) => ({ ...a })),
    approvalHistory: o.approvalHistory ?? [],
    attachments: o.attachments ?? [],
    commissionPercent: normalizeCommissionPercent(o.commissionPercent ?? _legacyCommission),
  };
}
