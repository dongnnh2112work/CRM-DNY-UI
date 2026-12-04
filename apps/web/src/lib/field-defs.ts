import type { FieldDefinition, FieldType } from "@/lib/types";

const FIELD_TYPES: readonly FieldType[] = ["text", "number", "date", "select", "checkbox"];

/**
 * Keys a custom column must never use: `licenseExpiryWarnMonths` lives inside service
 * `customFields` on the wire, `industry` is packed into `industryOrField` for customers.
 */
export const RESERVED_CUSTOM_FIELD_KEYS: readonly string[] = ["licenseExpiryWarnMonths", "industry"];

export function isReservedCustomFieldKey(key: string, systemKeys: Iterable<string> = []): boolean {
  if (RESERVED_CUSTOM_FIELD_KEYS.includes(key)) return true;
  for (const k of systemKeys) if (k === key) return true;
  return false;
}

/**
 * Re-add seed columns missing from the stored list. With `keepKeys`, only those keys come back
 * (the locked system columns): a deletable seed column the user removed stays removed.
 */
export function mergeSeedFieldDefs(
  stored: FieldDefinition[],
  seed: FieldDefinition[],
  keepKeys?: Iterable<string>,
): FieldDefinition[] {
  const have = new Set(stored.map((d) => d.key));
  const keep = keepKeys ? new Set(keepKeys) : null;
  const missing = seed.filter((d) => !have.has(d.key) && (!keep || keep.has(d.key)));
  if (missing.length === 0) return stored;
  return [...stored, ...missing].sort((a, b) => a.order - b.order);
}

function normalizeFieldDef(raw: unknown, index: number): FieldDefinition | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const key = typeof r.key === "string" ? r.key.trim() : "";
  if (!key) return null;
  const label = typeof r.label === "string" && r.label.trim() ? r.label.trim() : key;
  const type = FIELD_TYPES.includes(r.type as FieldType) ? (r.type as FieldType) : "text";
  const order = typeof r.order === "number" && Number.isFinite(r.order) ? r.order : index + 1;
  const def: FieldDefinition = {
    key,
    label,
    type,
    required: r.required === true,
    order,
    visible: r.visible !== false,
  };
  if (Array.isArray(r.options)) {
    const options = r.options.filter((o): o is string => typeof o === "string");
    if (options.length) def.options = options;
  }
  return def;
}

/**
 * Read `crm.customerFields` / `crm.serviceFields` (`{ fields: FieldDefinition[] }`, a bare array
 * or a JSON string). Returns `null` when the config does not exist / is unusable so callers can
 * tell "not configured yet" apart from "configured with no columns".
 */
export function parseFieldDefsConfig(raw: unknown): FieldDefinition[] | null {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  const list = Array.isArray(value)
    ? value
    : value && typeof value === "object" && Array.isArray((value as { fields?: unknown }).fields)
      ? (value as { fields: unknown[] }).fields
      : null;
  if (!list) return null;
  const seen = new Set<string>();
  const out: FieldDefinition[] = [];
  list.forEach((item, i) => {
    const def = normalizeFieldDef(item, i);
    if (!def || seen.has(def.key)) return;
    seen.add(def.key);
    out.push(def);
  });
  return out;
}

/** Payload for PATCH /config/:key — clean objects (no `undefined`) so the verify step can compare. */
export function serializeFieldDefs(defs: FieldDefinition[]): { fields: FieldDefinition[] } {
  const fields = [...defs]
    .sort((a, b) => a.order - b.order)
    .map((d, i): FieldDefinition => {
      const out: FieldDefinition = {
        key: d.key,
        label: d.label,
        type: d.type,
        required: d.required === true,
        order: i + 1,
        visible: d.visible,
      };
      if (d.options?.length) out.options = [...d.options];
      return out;
    });
  return { fields };
}

/**
 * Remote defs layered over the code seed. Missing system columns (`keepKeys`, or every seed
 * column when omitted) come back automatically; deleted deletable columns do not.
 */
export function resolveFieldDefs(
  remote: FieldDefinition[] | null,
  seed: FieldDefinition[],
  keepKeys?: Iterable<string>,
): FieldDefinition[] {
  if (!remote) return seed;
  return [...mergeSeedFieldDefs(remote, seed, keepKeys)].sort((a, b) => a.order - b.order);
}

/** User-added columns (anything not in the seed). */
export function customFieldDefsOf(defs: FieldDefinition[], seed: FieldDefinition[]): FieldDefinition[] {
  const seedKeys = new Set(seed.map((d) => d.key));
  return defs.filter((d) => !seedKeys.has(d.key));
}

/**
 * Decide what to show and whether to push the old per-browser config to the server (one time).
 * - Server config present → it wins; legacy is ignored.
 * - No server config + legacy has custom columns + user may manage → push legacy once.
 * - Otherwise legacy is dropped (caller deletes the old localStorage key either way).
 */
export function planFieldDefsHydration(args: {
  remote: FieldDefinition[] | null;
  legacy: FieldDefinition[] | null;
  seed: FieldDefinition[];
  canManage: boolean;
  /** Seed columns that cannot be deleted; only these are re-added when missing. */
  lockedKeys?: Iterable<string>;
}): { defs: FieldDefinition[]; push: FieldDefinition[] | null } {
  const { remote, legacy, seed, canManage, lockedKeys } = args;
  if (remote) return { defs: resolveFieldDefs(remote, seed, lockedKeys), push: null };
  if (canManage && legacy && customFieldDefsOf(legacy, seed).length > 0) {
    const defs = resolveFieldDefs(legacy, seed);
    return { defs, push: defs };
  }
  return { defs: seed, push: null };
}

/** Keep `fieldKey` visible immediately after `anchorKey` (e.g. createdAt next to name). */
export function pinFieldAfter(
  defs: FieldDefinition[],
  fieldKey: string,
  anchorKey: string,
  seed: FieldDefinition[],
): FieldDefinition[] {
  const seedField = seed.find((d) => d.key === fieldKey);
  const rest = defs.filter((d) => d.key !== fieldKey).sort((a, b) => a.order - b.order);
  const field = defs.find((d) => d.key === fieldKey) ?? seedField;
  if (!field) return defs;
  const insertAt = Math.max(0, rest.findIndex((d) => d.key === anchorKey) + 1);
  const next = [...rest];
  next.splice(insertAt, 0, { ...field, visible: true });
  return next.map((d, i) => ({ ...d, order: i + 1 }));
}
