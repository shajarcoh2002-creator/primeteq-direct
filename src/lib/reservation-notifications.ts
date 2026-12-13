import "server-only";
import { sendEmail } from "./email";
import { CONTACT } from "./contact";
import { DEFAULT_DROPOFF, locationLine } from "./locations";
import { inventoryRequest } from "./inventory-api";

type Job = {
  id: string;
  channel: string;
  lease_token: string;
  reference: string;
  name: string;
  phone: string;
  email: string;
  language: "es" | "en";
  price_cents: number;
  item_json: string;
  expires_at: string;
  hold_hours: number;
  status: string;
};
const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export function reservationMessage(job: Job) {
  const es = job.language === "es",
    item = JSON.parse(job.item_json),
    amount = new Intl.NumberFormat(es ? "es-PA" : "en-US", {
      style: "currency",
      currency: "USD",
    }).format(job.price_cents / 100);
  const expiry = new Intl.DateTimeFormat(es ? "es-PA" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Panama",
  }).format(new Date(job.expires_at));
  const active =
    job.status === "reserved" && new Date(job.expires_at) > new Date();
  const subject = es
    ? `Reserva ${job.reference} - PrimeTeq Direct`
    : `Reservation ${job.reference} - PrimeTeq Direct`;
  const lines = es
    ? [
        `Hola ${job.name},`,
        active
          ? `Tu dispositivo está reservado por ${job.hold_hours} horas.`
          : "Esta reserva ya no está activa. Contacta a BH Tech antes de visitar la tienda.",
        `${item.model} ${item.storage || ""} · ${amount}`,
        `Referencia: ${job.reference}`,
        `Vence: ${expiry} (hora de Panamá)`,
        locationLine(DEFAULT_DROPOFF, "es"),
        "Paga y retira en tienda: efectivo, Yappy o tarjeta. No se ha cobrado ningún pago en línea.",
        `WhatsApp: ${CONTACT.whatsapp}`,
      ]
    : [
        `Hi ${job.name},`,
        active
          ? `Your device is reserved for ${job.hold_hours} hours.`
          : "This reservation is no longer active. Contact BH Tech before visiting the store.",
        `${item.model} ${item.storage || ""} · ${amount}`,
        `Reference: ${job.reference}`,
        `Expires: ${expiry} (Panama time)`,
        locationLine(DEFAULT_DROPOFF, "en"),
        "Pay and pick up in store: cash, Yappy or card. No online payment has been charged.",
        `WhatsApp: ${CONTACT.whatsapp}`,
      ];
  const text = lines.join("\n\n");
  return {
    subject,
    text,
    html: `<div style="font:16px Arial;max-width:600px;color:#142638">${lines.map((line) => `<p>${escape(line)}</p>`).join("")}</div>`,
  };
}
export async function deliverReservationNotification(job: Job): Promise<boolean> {
  const message = reservationMessage(job),
    item = JSON.parse(job.item_json);
  if (job.channel === "customer_email")
    return (await sendEmail({ to: job.email, ...message })).ok;
  if (job.channel === "store_email")
    return (
      await sendEmail({
        to: process.env.RESERVATIONS_NOTIFY_EMAIL || CONTACT.email,
        subject: `Website reservation ${job.reference}`,
        text: `${job.name}\n${job.phone}\n${job.email}\nStatus: ${job.status}\n${message.text}`,
        html: `<p>${escape(job.name)} · ${escape(job.phone)} · ${escape(job.email)}</p><p>Status: ${escape(job.status)}</p>${message.html}`,
      })
    ).ok;
  if (job.channel !== "store_whatsapp") return false;
  if (job.status !== "reserved" || new Date(job.expires_at) <= new Date())
    return true;
  const token = process.env.WHATSAPP_TOKEN,
    number = process.env.WHATSAPP_PHONE_NUMBER_ID,
    template = process.env.RESERVATIONS_WHATSAPP_TEMPLATE;
  if (!token || !number || !template) return false;
  const fields = [
    job.reference,
    `${item.model} ${item.storage || ""}`,
    `USD ${(job.price_cents / 100).toFixed(2)}`,
    job.name,
    `${job.phone} ${job.email}`,
    job.expires_at,
    "BH Tech - Plaza Pacífica, Paitilla",
    `https://manager.primeteqdirect.com/`,
  ].map((value) => value.replace(/\s+/g, " ").trim());
  const response = await fetch(
    `https://graph.facebook.com/v21.0/${number}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: process.env.RESERVATIONS_WHATSAPP_TO || CONTACT.managerWhatsapp,
        type: "template",
        template: {
          name: template,
          language: {
            code: process.env.RESERVATIONS_WHATSAPP_TEMPLATE_LANG || "es",
          },
          components: [
            {
              type: "body",
              parameters: fields.map((text) => ({ type: "text", text })),
            },
          ],
        },
      }),
      signal: AbortSignal.timeout(10000),
    },
  );
  return response.ok;
}
export async function processReservationNotifications() {
  const { jobs } = await inventoryRequest<{ jobs: Job[] }>("notifications", {
    method: "POST",
  });
  // Leases on the inventory side prevent overlap between immediate and scheduled workers.
  await Promise.allSettled(
    jobs.map(async (job) => {
      let ok = false;
      try {
        ok = await deliverReservationNotification(job);
      } catch {
        /* Durable retry stays in inventory. */
      }
      await inventoryRequest("notifications", {
        method: "PATCH",
        body: JSON.stringify({ id: job.id, lease_token: job.lease_token, ok }),
      });
    }),
  );
  return { processed: jobs.length };
}
