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
import {
  parseFieldDefsConfig,
  pinFieldAfter,
  planFieldDefsHydration,
  serializeFieldDefs,
} from "@/lib/field-defs";
import { CUSTOMER_FIELD_DEFS } from "@/lib/mock-customers";
import type { Customer, CustomerStatus, FieldDefinition } from "@/lib/types";
import { CUSTOMER_FIELDS_CONFIG_KEY, persistAndVerifyConfig } from "@/modules/config/api";

/** Pre-server era key — read once to migrate, then deleted. */
const LEGACY_FIELDS_KEY = "dny-crm-customer-fields";

export type NewCustomerInput = {
  name: string;
  phone: string;
  email?: string;
  company?: string;
  taxCode?: string;
  address?: string;
  owner: string;
  status?: CustomerStatus;
  usedServiceIds?: string[];
  customFields?: Record<string, unknown>;
  channel?: Customer["channel"];
};

type CustomersContextValue = {
  customers: Customer[];
  fieldDefs: FieldDefinition[];
  ready: boolean;
  replaceCustomers: (items: Customer[]) => void;
  addCustomer: (input: NewCustomerInput) => Customer;
  addCustomers: (items: Customer[]) => void;
  updateCustomer: (id: string, patch: Partial<Omit<Customer, "id">>) => void;
  deleteCustomer: (id: string) => void;
  /** Persist shared column config (`crm.customerFields`). Rejects when BE refuses / drops it. */
  saveFieldDefs: (defs: FieldDefinition[]) => Promise<void>;
  /** Apply `crm.customerFields` from GET /config (`null` = not configured). */
  hydrateFieldDefs: (raw: unknown | null, opts: { canManage: boolean }) => void;
  getById: (id: string) => Customer | undefined;
};

const CustomersContext = createContext<CustomersContextValue | null>(null);

export function CustomersProvider({ children }: { children: ReactNode }) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [fieldDefs, setFieldDefs] = useState<FieldDefinition[]>(() =>
    pinFieldAfter(CUSTOMER_FIELD_DEFS, "createdAt", "name", CUSTOMER_FIELD_DEFS),
  );
  // No browser storage to wait for anymore — data arrives from the API hydrator.
  const ready = true;

  const hydrateFieldDefs = useCallback((raw: unknown | null, opts: { canManage: boolean }) => {
    const legacy = parseFieldDefsConfig(loadJson<unknown>(LEGACY_FIELDS_KEY));
    removeJson(LEGACY_FIELDS_KEY);
    const plan = planFieldDefsHydration({
      remote: parseFieldDefsConfig(raw),
      legacy,
      seed: CUSTOMER_FIELD_DEFS,
      canManage: opts.canManage,
      lockedKeys: CUSTOMER_LOCKED_FIELD_KEYS,
    });
    const next = pinFieldAfter(plan.defs, "createdAt", "name", CUSTOMER_FIELD_DEFS);
    setFieldDefs(next);
    if (plan.push) {
      void persistAndVerifyConfig(CUSTOMER_FIELDS_CONFIG_KEY, serializeFieldDefs(next)).catch(
        () => undefined,
      );
    }
  }, []);

  const replaceCustomers = useCallback((items: Customer[]) => {
    setCustomers(items);
  }, []);

  const addCustomer = useCallback((input: NewCustomerInput) => {
    const created: Customer = {
      id: `c-${Date.now()}`,
      name: input.name,
      phone: input.phone,
      email: input.email ?? "",
      company: input.company,
      taxCode: input.taxCode,
      address: input.address,
      owner: input.owner,
      status: input.status ?? "lead",
      createdAt: new Date().toISOString().slice(0, 10),
      usedServiceIds: input.usedServiceIds ?? [],
      customFields: input.customFields ?? {},
      channel: input.channel,
    };
    setCustomers((prev) => [...prev, created]);
    return created;
  }, []);

  const addCustomers = useCallback((items: Customer[]) => {
    setCustomers((prev) => [...prev, ...items]);
  }, []);

  const updateCustomer = useCallback((id: string, patch: Partial<Omit<Customer, "id">>) => {
    setCustomers((prev) =>
      prev.map((c) =>
        c.id === id
          ? {
              ...c,
              ...patch,
              customFields: patch.customFields !== undefined ? patch.customFields : c.customFields,
            }
          : c,
      ),
    );
  }, []);

  const deleteCustomer = useCallback((id: string) => {
    setCustomers((prev) => prev.filter((c) => c.id !== id));
  }, []);

  const saveFieldDefs = useCallback(async (defs: FieldDefinition[]) => {
    const next = pinFieldAfter(defs, "createdAt", "name", CUSTOMER_FIELD_DEFS);
    await persistAndVerifyConfig(CUSTOMER_FIELDS_CONFIG_KEY, serializeFieldDefs(next));
    setFieldDefs(next);
  }, []);

  const getById = useCallback((id: string) => customers.find((c) => c.id === id), [customers]);

  const value = useMemo(
    () => ({
      customers,
      fieldDefs,
      ready,
      replaceCustomers,
      addCustomer,
      addCustomers,
      updateCustomer,
      deleteCustomer,
      saveFieldDefs,
      hydrateFieldDefs,
      getById,
    }),
    [
      customers,
      fieldDefs,
      ready,
      replaceCustomers,
      addCustomer,
      addCustomers,
      updateCustomer,
      deleteCustomer,
      saveFieldDefs,
      hydrateFieldDefs,
      getById,
    ],
  );

  return <CustomersContext.Provider value={value}>{children}</CustomersContext.Provider>;
}

export function useCustomers() {
  const ctx = useContext(CustomersContext);
  if (!ctx) throw new Error("useCustomers must be used within CustomersProvider");
  return ctx;
}

export const CUSTOMER_LOCKED_FIELD_KEYS = [
  "name",
  "phone",
  "email",
  "company",
  "taxCode",
  "address",
  "owner",
  "status",
  "usedServiceIds",
  "channel",
  "createdAt",
];
