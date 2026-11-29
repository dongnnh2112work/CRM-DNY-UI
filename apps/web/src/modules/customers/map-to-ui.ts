import { packIndustryOrField, unpackIndustryOrField } from "@/lib/customer-channel";
import type { Customer, CustomerStatus } from "@/lib/types";
import type { ApiCustomer, CreateCustomerBody, UpdateCustomerBody } from "@/modules/customers/types";
import { isUuid } from "@/lib/http/message";
import { isReservedCustomFieldKey } from "@/lib/field-defs";
import { CUSTOMER_CORE_FIELD_KEYS } from "@/lib/customer-helpers";

function isEmptyCustomValue(v: unknown) {
  return v === undefined || v === null || v === "";
}

/**
 * Custom values for the wire. `industry` stays in `industryOrField`, core keys never go here.
 * With `previous` (update) only changed keys are sent; keys that were cleared go as `null`.
 */
export function toWireCustomFields(
  next: Record<string, unknown> | undefined,
  previous?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (next === undefined) return undefined;
  const skip = (key: string) => isReservedCustomFieldKey(key, CUSTOMER_CORE_FIELD_KEYS);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(next)) {
    if (skip(key) || isEmptyCustomValue(value)) continue;
    if (previous && JSON.stringify(previous[key]) === JSON.stringify(value)) continue;
    out[key] = value;
  }
  if (previous) {
    for (const key of Object.keys(previous)) {
      if (skip(key) || isEmptyCustomValue(previous[key])) continue;
      if (isEmptyCustomValue(next[key])) out[key] = null;
    }
  }
  return Object.keys(out).length ? out : undefined;
}

function mapCustomerStatus(raw: string | null | undefined): CustomerStatus {
  const key = (raw ?? "").trim().toLowerCase();
  return (key || "active") as CustomerStatus;
}

export function mapApiCustomerToUi(c: ApiCustomer): Customer {
  const { channel, industry } = unpackIndustryOrField(c.industryOrField);
  return {
    id: c.id,
    name: c.displayName || c.legalName,
    phone: c.phone ?? "",
    email: c.email ?? "",
    company: c.type === "COMPANY" ? c.legalName : undefined,
    taxCode: c.taxId ?? undefined,
    owner: c.ownerId,
    status: mapCustomerStatus(c.status),
    createdAt: c.createdAt.slice(0, 10),
    usedServiceIds: [],
    customFields: { ...(c.customFields ?? {}), ...(industry ? { industry } : {}) },
    channel,
  };
}

export function mapUiCustomerToApi(input: {
  name: string;
  phone?: string;
  email?: string;
  company?: string;
  taxCode?: string;
  owner?: string;
  status?: string;
  customFields?: Record<string, unknown>;
  channel?: string;
}): CreateCustomerBody {
  const company = input.company?.trim();
  const industry =
    typeof input.customFields?.industry === "string" ? input.customFields.industry : undefined;
  const body: CreateCustomerBody = {
    type: company ? "COMPANY" : "INDIVIDUAL",
    legalName: company || input.name,
    displayName: input.name,
    phone: input.phone || undefined,
    email: input.email || undefined,
    taxId: input.taxCode || undefined,
    industryOrField: packIndustryOrField(input.channel, industry),
    status: input.status?.trim() || undefined,
  };
  const customFields = toWireCustomFields(input.customFields);
  if (customFields) body.customFields = customFields;
  if (isUuid(input.owner)) body.ownerId = input.owner;
  return body;
}

export function mapUiCustomerPatchToApi(
  input: Partial<{
    name: string;
    phone: string;
    email: string;
    company: string;
    taxCode: string;
    owner: string;
    status: string;
    customFields: Record<string, unknown>;
    /** Values before the edit — lets us send only the keys that changed. */
    previousCustomFields: Record<string, unknown>;
    channel: string;
  }>,
): UpdateCustomerBody {
  const patch: UpdateCustomerBody = {};
  if (input.name != null || input.company != null) {
    const company = input.company?.trim();
    if (company) {
      patch.type = "COMPANY";
      patch.legalName = company;
    } else if (input.name) {
      patch.type = "INDIVIDUAL";
      patch.legalName = input.name;
    }
    if (input.name) patch.displayName = input.name;
  }
  if (input.phone !== undefined) patch.phone = input.phone || undefined;
  if (input.email !== undefined) patch.email = input.email || undefined;
  if (input.taxCode !== undefined) patch.taxId = input.taxCode || undefined;
  if (input.status !== undefined) patch.status = input.status;
  if (input.channel !== undefined || input.customFields !== undefined) {
    const industry =
      input.customFields && typeof input.customFields.industry === "string"
        ? input.customFields.industry
        : undefined;
    patch.industryOrField = packIndustryOrField(input.channel, industry);
  }
  const customFields = toWireCustomFields(input.customFields, input.previousCustomFields);
  if (customFields) patch.customFields = customFields;
  if (isUuid(input.owner)) patch.ownerId = input.owner;
  return patch;
}
