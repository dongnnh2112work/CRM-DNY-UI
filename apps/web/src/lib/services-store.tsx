"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { loadJson, removeJson } from "@/lib/demo-storage";
import { parseFieldDefsConfig, planFieldDefsHydration, serializeFieldDefs } from "@/lib/field-defs";
import { MOCK_SERVICES, SERVICE_FIELD_DEFS } from "@/lib/mock-services";
import { SERVICE_LOCKED_FIELD_KEYS } from "@/lib/service-fields";
import { DEFAULT_LICENSE_WARN_MONTHS, licenseWarnMonthsOf } from "@/lib/order-helpers";
import type { FieldDefinition, Service, ServiceStatus } from "@/lib/types";
import { SERVICE_FIELDS_CONFIG_KEY, persistAndVerifyConfig } from "@/modules/config/api";

/** Pre-server era key — read once to migrate, then deleted. */
const LEGACY_FIELDS_KEY = "dny-crm-service-fields";

export type NewServiceInput = {
  name: string;
  code?: string;
  category: string;
  unitPrice?: number;
  processingDays: number;
  licenseExpiryWarnMonths?: number;
  customFields?: Record<string, unknown>;
};
export type UpdateServiceInput = Partial<Omit<Service, "id">>;

type ServicesContextValue = {
  services: Service[];
  fieldDefs: FieldDefinition[];
  ready: boolean;
  addService: (input: NewServiceInput) => Service;
  updateService: (id: string, patch: UpdateServiceInput) => Service | undefined;
  setServiceStatus: (id: string, status: ServiceStatus) => void;
  deleteService: (id: string) => void;
  replaceServices: (items: Service[]) => void;
  /** Persist shared column config (`crm.serviceFields`). Rejects when BE refuses / drops it. */
  saveFieldDefs: (defs: FieldDefinition[]) => Promise<void>;
  /** Apply `crm.serviceFields` from GET /config (`null` = not configured). */
  hydrateFieldDefs: (raw: unknown | null, opts: { canManage: boolean }) => void;
  getById: (id: string) => Service | undefined;
  resetToSeed: () => void;
};

function normalizeService(s: Service): Service {
  return {
    ...s,
    licenseExpiryWarnMonths: licenseWarnMonthsOf(s),
    customFields: s.customFields ?? {},
  };
}

const ServicesContext = createContext<ServicesContextValue | null>(null);

export function ServicesProvider({ children }: { children: ReactNode }) {
  const [services, setServices] = useState<Service[]>([]);
  const [fieldDefs, setFieldDefs] = useState<FieldDefinition[]>(SERVICE_FIELD_DEFS);
  // No browser storage to wait for anymore — data arrives from the API hydrator.
  const ready = true;

  const hydrateFieldDefs = useCallback((raw: unknown | null, opts: { canManage: boolean }) => {
    const legacy = parseFieldDefsConfig(loadJson<unknown>(LEGACY_FIELDS_KEY));
    removeJson(LEGACY_FIELDS_KEY);
    const plan = planFieldDefsHydration({
      remote: parseFieldDefsConfig(raw),
      legacy,
      seed: SERVICE_FIELD_DEFS,
      canManage: opts.canManage,
      lockedKeys: SERVICE_LOCKED_FIELD_KEYS,
    });
    setFieldDefs(plan.defs);
    if (plan.push) {
      void persistAndVerifyConfig(SERVICE_FIELDS_CONFIG_KEY, serializeFieldDefs(plan.defs)).catch(
        () => undefined,
      );
    }
  }, []);

  const replaceServices = useCallback((items: Service[]) => {
    setServices(items.map(normalizeService));
  }, []);

  const addService = useCallback((input: NewServiceInput) => {
    const created: Service = {
      name: input.name,
      code: input.code ?? "",
      category: input.category,
      unitPrice: input.unitPrice ?? 0,
      processingDays: input.processingDays,
      licenseExpiryWarnMonths: licenseWarnMonthsOf({
        licenseExpiryWarnMonths: input.licenseExpiryWarnMonths ?? DEFAULT_LICENSE_WARN_MONTHS,
      }),
      id: `s-${Date.now()}`,
      status: "active",
      createdAt: new Date().toISOString().slice(0, 10),
      customFields: input.customFields ?? {},
    };
    setServices((prev) => [...prev, created]);
    return created;
  }, []);

  const updateService = useCallback((id: string, patch: UpdateServiceInput) => {
    let updated: Service | undefined;
    setServices((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        updated = normalizeService({
          ...s,
          ...patch,
          customFields: patch.customFields !== undefined ? patch.customFields : s.customFields,
        });
        return updated;
      }),
    );
    return updated;
  }, []);

  const setServiceStatus = useCallback((id: string, status: ServiceStatus) => {
    setServices((prev) => prev.map((s) => (s.id === id ? { ...s, status } : s)));
  }, []);

  const deleteService = useCallback((id: string) => {
    setServices((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const saveFieldDefs = useCallback(async (defs: FieldDefinition[]) => {
    await persistAndVerifyConfig(SERVICE_FIELDS_CONFIG_KEY, serializeFieldDefs(defs));
    setFieldDefs(defs);
  }, []);

  const getById = useCallback(
    (id: string) => services.find((s) => s.id === id),
    [services],
  );

  const resetToSeed = useCallback(() => {
    setServices(MOCK_SERVICES.map(normalizeService));
    setFieldDefs(SERVICE_FIELD_DEFS);
  }, []);

  const value = useMemo(
    () => ({
      services,
      fieldDefs,
      ready,
      addService,
      updateService,
      setServiceStatus,
      deleteService,
      replaceServices,
      saveFieldDefs,
      hydrateFieldDefs,
      getById,
      resetToSeed,
    }),
    [
      services,
      fieldDefs,
      ready,
      addService,
      updateService,
      setServiceStatus,
      deleteService,
      replaceServices,
      saveFieldDefs,
      hydrateFieldDefs,
      getById,
      resetToSeed,
    ],
  );

  return <ServicesContext.Provider value={value}>{children}</ServicesContext.Provider>;
}

export function useServices() {
  const ctx = useContext(ServicesContext);
  if (!ctx) throw new Error("useServices must be used within ServicesProvider");
  return ctx;
}
