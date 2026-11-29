# App Config API — FE contract

> **Status: LIVE** · Module: `system` · Swagger tag: `config`  
> Base: `/api/v1/config`

## Permissions

| Method | Path | Permission |
|--------|------|------------|
| GET | `/config` | authenticated (any) |
| GET | `/config/:key` | authenticated (any) |
| PATCH | `/config/:key` | `config.manage` — except `crm.customerFields` → `customer.fields.manage`, `crm.serviceFields` → `service.fields.manage` |

### Custom column definitions (shared, company-wide)

| Key | `valueJson` | Used by |
|-----|-------------|---------|
| `crm.customerFields` | `{ fields: FieldDefinition[] }` | `/customers` table + forms |
| `crm.serviceFields` | `{ fields: FieldDefinition[] }` | `/services` table + forms |

`FieldDefinition = { key, label, type: "text"|"number"|"date"|"select"|"checkbox", required, order, visible, options? }`.
FE layers these over the built-in seed columns; values live in `customFields` on the entity.

---

## Types

```ts
interface AppConfig {
  key: string;
  valueJson: unknown;
  createdAt: string;
  updatedAt: string;
}
```

## GET `/config`

**Query:** optional `key` — if set, returns single-item list or 404.

Response: `{ items: AppConfig[] }`

## PATCH `/config/:key`

Body: `{ valueJson: object | array }` — upserts the key.
