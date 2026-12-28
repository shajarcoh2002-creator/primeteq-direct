import { createHash } from "node:crypto";
import { after } from "next/server";
import {
  buyEnabled,
  inventoryConfig,
  InventoryError,
  inventoryRequest,
  type CheckoutReceipt,
  type Receipt,
} from "@/lib/inventory-api";
import { processReservationNotifications } from "@/lib/reservation-notifications";
export const runtime = "nodejs";
export async function POST(request: Request) {
  if (!buyEnabled())
    return Response.json({ error: "UNAVAILABLE" }, { status: 503 });
  const target = new URL(request.url),
    origin = request.headers.get("origin");
  const host = request.headers.get("host") || target.host;
  const protocol =
    (
      request.headers.get("x-forwarded-proto") ||
      target.protocol.replace(":", "")
    )
      .split(",")[0]
      .trim() + ":";
  let sameOrigin = false;
  try {
    const source = new URL(origin || "");
    sameOrigin = source.host === host && source.protocol === protocol;
  } catch {
    /* Missing/malformed origin fails closed. */
  }
  if (!sameOrigin)
    return Response.json({ error: "INVALID_ORIGIN" }, { status: 403 });
  try {
    const text = await request.text();
    if (text.length > 5000)
      return Response.json({ error: "INVALID_REQUEST" }, { status: 400 });
    const body = JSON.parse(text),
      { key } = inventoryConfig();
    const source =
      request.headers.get("x-vercel-forwarded-for") ||
      request.headers.get("x-forwarded-for")?.split(",")[0] ||
      "unknown";
    const clientHash = createHash("sha256")
      .update(`${key}:${source}`)
      .digest("hex");
    const items = body.items;
    if (items !== undefined && (!Array.isArray(items) || items.length < 1 || items.length > 3 ||
        items.some((item) => !item || typeof item !== "object" || Array.isArray(item)))) {
      return Response.json({ error: "INVALID_REQUEST" }, { status: 400 });
    }
    const listingFields = (item: Record<string, unknown>) => ({
      listing_id: item.listing_id,
      price_cents: item.price_cents,
      listing_version: item.listing_version,
    });
    // Forward only customer input and a server-derived rate limit identity.
    const receipt = await inventoryRequest<Receipt | CheckoutReceipt>("reservations", {
      method: "POST",
      body: JSON.stringify({
        ...(Array.isArray(items) ? { items: items.map(listingFields) } : listingFields(body)),
        request_key: body.request_key,
        name: body.name,
        email: body.email,
        phone: body.phone,
        language: body.language,
        client_hash: clientHash,
      }),
    });
    after(async () => {
      try {
        await processReservationNotifications();
      } catch {
        /* Inventory's scheduled retry owns delivery. */
      }
    });
    return Response.json(receipt, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    const status =
      error instanceof InventoryError && [400, 409, 429].includes(error.status)
        ? error.status
        : 503;
    // Do not expose upstream configuration, SQL errors or customer data.
    return Response.json(
      {
        error:
          status === 429
            ? "RATE_LIMIT"
            : error instanceof InventoryError && error.code === "ACTIVE_LIMIT"
              ? "ACTIVE_LIMIT"
              : status === 409
                ? "UNAVAILABLE"
                : status === 400
                  ? "INVALID_REQUEST"
                  : "TEMPORARILY_UNAVAILABLE",
      },
      { status },
    );
  }
}
