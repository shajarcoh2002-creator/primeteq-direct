import { randomUUID } from "node:crypto";
import { isAdmin } from "@/lib/auth";
import { emailConfigured } from "@/lib/email";
import { buyEnabled } from "@/lib/inventory-api";
import { deliverReservationNotification } from "@/lib/reservation-notifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const customerInbox = "orenhashemi@gmail.com";

async function allowed() {
  if (!(await isAdmin())) return Response.json({ error: "Admin sign-in required." }, { status: 401, headers });
  if (buyEnabled()) return Response.json({ error: "Launch test is disabled while Buy is live." }, { status: 409, headers });
}

export async function GET() {
  const denied = await allowed();
  if (denied) return denied;
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Reservation email launch test</title><h1>Reservation email launch test</h1><p>Sends the real Spanish and English customer templates to ${customerInbox} and one store alert to the configured store inbox. Subjects contain EMAIL-TEST. No device is published, reserved or sold.</p><form method="post"><button type="submit">Send controlled test emails</button></form></html>`, {
    headers: { ...headers, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" },
  });
}

export async function POST(request: Request) {
  const denied = await allowed();
  if (denied) return denied;
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return Response.json({ error: "Same-origin request required." }, { status: 403, headers });
  if (!emailConfigured)
    return Response.json({ error: "SMTP is not configured; no test emails were sent." }, { status: 503, headers });
  const reference = `EMAIL-TEST-${randomUUID()}`;
  const base = {
    id: reference, lease_token: "", reference,
    name: "EMAIL TEST (no reservation created)", phone: "TEST - no customer phone",
    email: customerInbox, price_cents: 0,
    item_json: JSON.stringify({ model: "EMAIL TEST - no device reserved", storage: "" }),
    expires_at: new Date(Date.now() + 48 * 3600000).toISOString(), hold_hours: 48, status: "reserved",
  };
  const cases = [
    { channel: "customer_email", language: "es" as const, reference: `${reference}-ES` },
    { channel: "customer_email", language: "en" as const, reference: `${reference}-EN` },
    { channel: "store_email", language: "en" as const, reference: `${reference}-STORE` },
  ];
  const results = [];
  for (const test of cases) {
    let accepted = false;
    try { accepted = await deliverReservationNotification({ ...base, ...test }); } catch { /* Return no SMTP secrets or raw errors. */ }
    results.push({ ...test, smtp_accepted: accepted });
  }
  const ok = results.every(r => r.smtp_accepted);
  return Response.json({ ok, reference, results, note: "SMTP acceptance is not inbox confirmation. Check all three emails before enabling Buy. No inventory records were changed." }, { status: ok ? 200 : 502, headers });
}
