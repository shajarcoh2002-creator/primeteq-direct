import "server-only";
import { sendEmail } from "./email";
import { CONTACT } from "./contact";
import { DEFAULT_DROPOFF } from "./locations";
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
type OrderItem = { model?: string; storage?: string; price_cents: number };
const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
function deviceLabel(item: { model?: string; storage?: string }, es: boolean) {
  const input = String(item.model || "");
  const capacity = /\b\d+(?:\.\d+)?\s*(?:GB|TB)\b/i;
  const unlocked = /\b(?:factory unlocked|carrier unlocked|sim unlocked|unlocked|liberado|desbloqueado)\b/i;
  const storage = (String(item.storage || "").match(capacity)?.[0] || input.match(capacity)?.[0] || "")
    .replace(/\s*(GB|TB)$/i, " $1").toUpperCase();
  const model = input.replace(/\bA\d{4}(?:\s*[/,;]\s*A\d{4})*\b/gi, "")
    .replace(/\b\d+(?:\.\d+)?\s*(?:GB|TB)\b/gi, "")
    .replace(unlocked, "").replace(/\(\s*\)|\[\s*\]/g, "")
    .replace(/\s+/g, " ").replace(/^[\s,;/·-]+|[\s,;/·-]+$/g, "");
  const name = model || (es ? "Equipo" : "Device");
  const specs = [storage, unlocked.test(input) ? (es ? "liberado" : "unlocked") : ""].filter(Boolean);
  return { name, display: specs.length ? `${name} (${specs.join(", ")})` : name };
}

export function reservationMessage(job: Job) {
  const es = job.language === "es",
    item = JSON.parse(job.item_json) as OrderItem & { order_items?: OrderItem[] };
  const orderItems = item.order_items;
  const amount = (cents: number) => new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(cents / 100) + " USD";
  const expiry = new Intl.DateTimeFormat(es ? "es-PA" : "en-US", {
    dateStyle: "long",
    timeZone: "America/Panama",
  }).format(new Date(job.expires_at));
  const active =
    job.status === "reserved" && new Date(job.expires_at) > new Date();
  const device = deviceLabel(item, es);
  const subject = `${active
    ? es ? "Tu reserva en PrimeTeq está confirmada" : "Your PrimeTeq reservation is confirmed"
    : es ? "Actualización de tu reserva en PrimeTeq" : "Update on your PrimeTeq reservation"} · ${job.reference}`;
  const greeting = es ? `Hola, ${job.name}:` : `Hi ${job.name},`;
  const intro = active
    ? orderItems && orderItems.length > 1
      ? es ? "Tus equipos están reservados para retirar en BH Tech." : "Your devices are reserved for pickup at BH Tech."
      : es ? `Tu ${device.name} está reservado para retirar en BH Tech.` : `Your ${device.name} is reserved for pickup at BH Tech.`
    : job.status === "partial"
      ? es ? "La disponibilidad de algunos equipos cambió. Contacta a BH Tech antes de visitar la tienda."
        : "Availability changed for part of your order. Contact BH Tech before visiting the store."
    : es ? "Esta reserva ya no está activa. Contacta a BH Tech antes de visitar la tienda."
      : "This reservation is no longer active. Contact BH Tech before visiting the store.";
  const details = es ? "Detalles de la reserva" : "Reservation details";
  const summary = [
    [orderItems ? (es ? "Número de pedido" : "Order number") : (es ? "Número de reserva" : "Reservation number"), job.reference],
    ...(orderItems && orderItems.length > 1
      ? orderItems.map((line) => [es ? "Equipo" : "Device", `${deviceLabel(line, es).display} · ${amount(line.price_cents)}`])
      : [[es ? "Equipo" : "Device", device.display]]),
    ...(active ? [
      [es ? "Monto a pagar al retirar" : "Amount due at pickup",
        amount(orderItems?.reduce((sum, line) => sum + line.price_cents, 0) ?? job.price_cents)],
      [es ? "Fecha límite de retiro" : "Pick up by", expiry],
    ] : []),
  ];
  const pickup = es ? "Retiro y pago" : "Pickup and payment";
  const address = [
    `BH Tech, ${DEFAULT_DROPOFF.address[job.language].replace(/, (?:BH Tech store|local BH Tech)$/i, "")}`,
    es ? DEFAULT_DROPOFF.area : DEFAULT_DROPOFF.area.replace("Ciudad de Panamá", "Panama City"),
  ];
  const payment = es
    ? `Al llegar, muestra este correo o indica tu número de ${orderItems ? "pedido" : "reserva"}. Puedes pagar en efectivo, por Yappy o mediante transferencia bancaria.`
    : `When you arrive, show this email or give your ${orderItems ? "order" : "reservation"} number. You can pay by cash, Yappy, or bank transfer.`;
  const help = es
    ? `¿Necesitas ayuda con el retiro? Responde a este correo o escríbenos por WhatsApp al ${CONTACT.whatsapp}.`
    : `Need help with pickup? Reply to this email or message us on WhatsApp at ${CONTACT.whatsapp}.`;
  const signoff = es ? ["Gracias,", "El equipo de PrimeTeq Direct"] : ["Thank you,", "The PrimeTeq Direct team"];
  const text = [
    greeting, intro, [details, ...summary.map(([label, value]) => `${label}: ${value}`)].join("\n"),
    ...(active ? [[pickup, ...address].join("\n"), payment] : []), help, signoff.join("\n"),
  ].join("\n\n");
  const heading = (value: string) => `<h2 style="font-size:17px;margin:24px 0 8px">${escape(value)}</h2>`;
  const paragraph = (value: string) => `<p style="margin:0 0 16px">${escape(value)}</p>`;
  const html = `<div lang="${job.language}" style="font:16px/1.5 Arial,sans-serif;max-width:600px;margin:auto;color:#142638">
    ${paragraph(greeting)}${paragraph(intro)}
    ${heading(details)}
    <div style="background:#f2f5f8;color:#142638;border:1px solid #d8e1ea;border-radius:8px;padding:12px 16px">
      ${summary.map(([label, value]) => `<div style="margin:4px 0"><strong>${escape(label)}:</strong> ${escape(value)}</div>`).join("")}
    </div>
    ${active ? `${heading(pickup)}<p style="margin:0 0 16px">${address.map(escape).join("<br>")}</p>${paragraph(payment)}` : "<br>"}
    ${paragraph(help)}<p style="margin:0">${signoff.map(escape).join("<br>")}</p>
  </div>`;
  return { subject, text, html };
}
export async function deliverReservationNotification(job: Job): Promise<boolean> {
  const message = reservationMessage(job),
    item = JSON.parse(job.item_json) as OrderItem & { order_items?: OrderItem[] };
  if (job.channel === "customer_email")
    return (await sendEmail({ to: job.email, ...message })).ok;
  if (job.channel === "store_email")
    return (
      await sendEmail({
        to: process.env.RESERVATIONS_NOTIFY_EMAIL || CONTACT.email,
        subject: `Website ${item.order_items ? "order" : "reservation"} ${job.reference}`,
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
    (item.order_items || [item]).map((line) => deviceLabel(line, job.language === "es").display).join(" / "),
    `USD ${((item.order_items?.reduce((sum, line) => sum + line.price_cents, 0) ?? job.price_cents) / 100).toFixed(2)}`,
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
