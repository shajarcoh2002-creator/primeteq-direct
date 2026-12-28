import "server-only";
export type CatalogItem = {
  id: string;
  version: number;
  model: string;
  storage: string;
  color: string;
  condition: { es: string; en: string };
  price_cents: number;
  currency: string;
  photos: string[];
  availability: "available" | "reserved";
};
export type Catalog = {
  items: CatalogItem[];
  hold_hours: number;
  pickup: { name: string; address: { es: string; en: string } };
};
export type Receipt = {
  reference: string;
  status: string;
  expires_at: string;
  price_cents: number;
  currency: string;
  item: CatalogItem;
  hold_hours: number;
};
export type CheckoutReceipt = {
  reference: string;
  expires_at: string;
  price_cents: number;
  reservations: Receipt[];
};
export const buyEnabled = () => process.env.BUY_ENABLED === "true";
export class InventoryError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}
export function inventoryConfig() {
  const origin = new URL(
    process.env.INVENTORY_API_URL || "https://manager.primeteqdirect.com",
  );
  if (
    origin.protocol !== "https:" &&
    !(process.env.NODE_ENV !== "production" && origin.hostname === "127.0.0.1")
  )
    throw new Error("Inventory API must use HTTPS.");
  const key = process.env.INVENTORY_API_KEY;
  if (!key || key.length < 32)
    throw new Error("Inventory integration is not configured.");
  return { origin: origin.origin, key };
}
export async function inventoryRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const { origin, key } = inventoryConfig();
  const response = await fetch(`${origin}/api/storefront/${path}`, {
    ...options,
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
      ...options.headers,
    },
    signal: AbortSignal.timeout(12000),
  });
  const body = (await response.json()) as T & { error?: string; code?: string };
  if (!response.ok)
    throw new InventoryError(
      body.error || "Inventory request failed.",
      response.status,
      body.code,
    );
  return body;
}
export async function getCatalog(): Promise<Catalog> {
  const catalog = await inventoryRequest<Catalog>("catalog");
  const { origin } = inventoryConfig();
  return {
    ...catalog,
    items: catalog.items.map((item) => ({
      ...item,
      photos: (Array.isArray(item.photos) ? item.photos : [])
        .filter((path) =>
          typeof path === "string" && /^\/api\/storefront\/photos\/[a-zA-Z0-9-]+$/.test(path),
        )
        .map((path) => `${origin}${path}`),
    })),
  };
}
