import { timingSafeEqual } from "node:crypto";
import { buyEnabled } from "@/lib/inventory-api";
import { processReservationNotifications } from "@/lib/reservation-notifications";
export const runtime = "nodejs";
export async function POST(request: Request) {
  const key = process.env.INVENTORY_API_KEY,
    actual = Buffer.from(request.headers.get("authorization") || ""),
    expected = Buffer.from(`Bearer ${key}`);
  if (
    !buyEnabled() ||
    !key ||
    key.length < 32 ||
    actual.length !== expected.length ||
    !timingSafeEqual(actual, expected)
  )
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return Response.json(await processReservationNotifications(), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return Response.json(
      { error: "Notification processing failed." },
      { status: 503 },
    );
  }
}
