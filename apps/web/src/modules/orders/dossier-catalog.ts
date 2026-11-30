import { nextDossierNumber } from "@/lib/order-helpers";
import { splitDossierNumbers } from "@/lib/order-group";

export const DOSSIER_CATALOG_PAGE_SIZE = 100;
export const DOSSIER_CATALOG_MAX_PAGES = 40;

export type OrderNumberPage = {
  items?: Array<{ orderNumber?: string | null }> | null;
  total?: number;
  pageSize?: number;
};

/**
 * Page through orders until `total` is covered, or the page cap is hit.
 * An empty in-memory store must not be treated as "no orders exist".
 */
export async function collectOrderNumbers(
  loadPage: (page: number, pageSize: number) => Promise<OrderNumberPage>,
): Promise<{ orderNumbers: string[]; complete: boolean }> {
  const numbers: string[] = [];
  let total = Number.POSITIVE_INFINITY;
  for (let page = 1; page <= DOSSIER_CATALOG_MAX_PAGES; page += 1) {
    const res = await loadPage(page, DOSSIER_CATALOG_PAGE_SIZE);
    const items = res.items ?? [];
    if (typeof res.total === "number" && Number.isFinite(res.total)) total = res.total;
    for (const item of items) {
      const orderNumber = item.orderNumber?.trim();
      if (orderNumber) numbers.push(orderNumber);
    }
    const size = res.pageSize && res.pageSize > 0 ? res.pageSize : DOSSIER_CATALOG_PAGE_SIZE;
    if (items.length === 0 || numbers.length >= total || page * size >= total) {
      return { orderNumbers: numbers, complete: true };
    }
  }
  return { orderNumbers: numbers, complete: numbers.length >= total };
}

/**
 * Mint dossier codes with the time+random generator.
 * A partial or OWN-scoped order list must not change the code or block
 * contract creation once the order form itself is valid.
 */
export function proposeDossierNumbers(count: number, from = new Date()): string[] {
  return splitDossierNumbers(nextDossierNumber([], from), Math.max(1, count));
}

/** Non-VAT contracts still need a unique string. Not parsed as a Số HĐ. */
export function placeholderContractNumber(now = Date.now()): string {
  return `DH-${now}`;
}

/** Delete a just-created draft only when no order was saved against it. */
export function shouldDeleteOrphanContract(createdOrderCount: number): boolean {
  return createdOrderCount === 0;
}
