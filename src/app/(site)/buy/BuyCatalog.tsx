"use client";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/client";
import type { Catalog, CatalogItem, Receipt } from "@/lib/inventory-api";
import { CONTACT } from "@/lib/contact";
const copy = {
  en: {
    title: "Find your next phone",
    intro: (hours: number) =>
      `Reserve online for ${hours} hours. Pay and pick up at BH Tech in Panama City.`,
    search: "Search model, storage or color",
    all: "All conditions",
    available: "Available",
    reserve: "Reserve this device",
    empty:
      "No devices match your search. Check back soon or contact us on WhatsApp.",
    name: "Full name",
    phone: "WhatsApp (with country code)",
    email: "Email",
    cancel: "Cancel",
    send: (hours: number) => `Reserve for ${hours} hours`,
    sending: "Reserving…",
    terms:
      "Your contact details will be used to manage this reservation. Pay at pickup by cash, Yappy, or bank transfer.",
    confirm: "Reservation confirmed",
    inactive: "This reservation is no longer active",
    reference: "Reference",
    expires: "Expires",
    pickup: "Pickup at BH Tech",
    close: "Back to catalog",
    limit:
      "You already have active reservations. Please contact BH Tech for help.",
    rate: "Too many attempts. Please try again later or contact BH Tech.",
    error: "We couldn't reserve this device. Check your details and try again.",
    conflict:
      "This device or its price changed. Refresh the catalog or choose another device.",
    refresh: "Refresh catalog",
    photos: "Product photos",
    noPhoto: "Photo coming soon",
    accept: (hours: number) => `I understand the ${hours}-hour hold and in-store payment/pickup.`,
  },
  es: {
    title: "Encuentra tu próximo teléfono",
    intro: (hours: number) =>
      `Reserva en línea por ${hours} horas. Paga y retira en BH Tech, Ciudad de Panamá.`,
    search: "Buscar modelo, capacidad o color",
    all: "Todas las condiciones",
    available: "Disponible",
    reserve: "Reservar este equipo",
    empty:
      "No hay equipos que coincidan. Vuelve pronto o contáctanos por WhatsApp.",
    name: "Nombre completo",
    phone: "WhatsApp (con código de país)",
    email: "Correo electrónico",
    cancel: "Cancelar",
    send: (hours: number) => `Reservar por ${hours} horas`,
    sending: "Reservando…",
    terms:
      "Usaremos tus datos para gestionar esta reserva. Paga al retirar en efectivo, por Yappy o mediante transferencia bancaria.",
    confirm: "Reserva confirmada",
    inactive: "Esta reserva ya no está activa",
    reference: "Referencia",
    expires: "Vence",
    pickup: "Retiro en BH Tech",
    close: "Volver al catálogo",
    limit: "Ya tienes reservas activas. Contacta a BH Tech para ayudarte.",
    rate: "Demasiados intentos. Intenta más tarde o contacta a BH Tech.",
    error:
      "No pudimos reservar el equipo. Revisa tus datos e intenta nuevamente.",
    conflict:
      "El equipo o su precio cambió. Actualiza el catálogo o elige otro equipo.",
    refresh: "Actualizar catálogo",
    photos: "Fotos del producto",
    noPhoto: "Foto próximamente",
    accept: (hours: number) => `Entiendo la reserva de ${hours} horas y el pago/retiro en tienda.`,
  },
};
export default function BuyCatalog({ catalog }: { catalog: Catalog }) {
  const router = useRouter();
  const { lang } = useI18n(),
    t = copy[lang],
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState<CatalogItem | null>(null),
    [receipt, setReceipt] = useState<Receipt | null>(null),
    [hiddenListingIds, setHiddenListingIds] = useState<string[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [key, setKey] = useState(""),
    [photo, setPhoto] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null),
    name = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (selected || receipt) {
      dialog.current?.showModal();
      name.current?.focus();
    } else dialog.current?.close();
  }, [selected, receipt]);
  const amount = (value: number) =>
    new Intl.NumberFormat(lang === "es" ? "es-PA" : "en-US", {
      style: "currency",
      currency: "USD",
    }).format(value / 100);
  const rows = catalog.items.filter((item) =>
    item.availability === "available" && !hiddenListingIds.includes(item.id) &&
    [item.model, item.storage, item.color, item.condition[lang]]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  function open(item: CatalogItem) {
    setSelected(item);
    setPhoto(0);
    setError("");
    setReceipt(null);
    setKey(crypto.randomUUID());
  }
  function close() {
    if (busy) return;
    setSelected(null);
    setReceipt(null);
    setError("");
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy) return;
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/buy/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          listing_id: selected.id,
          price_cents: selected.price_cents,
          listing_version: selected.version,
          request_key: key,
          name: form.get("name"),
          phone: form.get("phone"),
          email: form.get("email"),
          language: lang,
        }),
      });
      if (!response.ok) {
        if (response.status === 409) router.refresh();
        const result = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw Error(
          result.error === "RATE_LIMIT"
            ? t.rate
            : result.error === "ACTIVE_LIMIT"
              ? t.limit
              : response.status === 409
                ? t.conflict
                : t.error,
        );
      }
      const result = (await response.json()) as Receipt;
      if (result.status === "reserved" && new Date(result.expires_at) > new Date())
        setHiddenListingIds((ids) => [...ids, selected.id]);
      setReceipt(result);
      setSelected(null);
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : t.error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:py-16">
      <p className="eyebrow">PrimeTeq Direct · BH Tech</p>
      <h1 className="mt-3 text-4xl font-extrabold tracking-tight text-ink sm:text-5xl">
        {t.title}
      </h1>
      <p className="mt-4 max-w-2xl text-lg text-muted">{t.intro(catalog.hold_hours)}</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <input
          type="search"
          aria-label={t.search}
          placeholder={t.search}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="min-w-0 flex-1 rounded-xl border border-line bg-white px-4 py-3"
        />
        <button
          className="btn btn-secondary"
          onClick={() => window.location.reload()}
        >
          {t.refresh}
        </button>
      </div>
      {!rows.length && (
        <p className="mt-10 rounded-2xl border border-line p-8 text-muted">
          {t.empty}{" "}
          <a
            className="font-bold text-brand underline"
            href={CONTACT.whatsappUrl}
          >
            WhatsApp
          </a>
        </p>
      )}
      <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((item) => (
          <article
            key={item.id}
            className="overflow-hidden rounded-2xl border border-line bg-white shadow-sm"
          >
            {item.photos?.[0] ? <Image
              unoptimized
              width={640}
              height={480}
              src={item.photos[0]}
              alt={`${item.model} ${item.color}`}
              className="aspect-[4/3] w-full object-contain bg-paper p-4"
              loading="lazy"
            /> : <div className="flex aspect-[4/3] items-center justify-center bg-paper p-4 text-muted">{t.noPhoto}</div>}
            <div className="space-y-3 p-5">
              <span
                className="inline-flex rounded-full bg-green-50 px-3 py-1 text-xs font-bold text-green-800"
              >
                {t.available}
              </span>
              <h2 className="text-xl font-extrabold">{item.model}</h2>
              <p className="text-muted">
                {item.storage} · {item.color}
              </p>
              <p className="whitespace-pre-wrap text-sm text-muted">
                {item.condition[lang]}
              </p>
              <p className="text-2xl font-extrabold">
                {amount(item.price_cents)}
              </p>
              <button
                className="btn btn-primary w-full"
                onClick={() => open(item)}
              >
                {t.reserve}
              </button>
            </div>
          </article>
        ))}
      </div>
      <dialog
        ref={dialog}
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        aria-labelledby="reservation-title"
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-2xl border border-line bg-white p-6 shadow-xl backdrop:bg-ink/50"
      >
        <h2 id="reservation-title" className="text-2xl font-extrabold">
          {receipt
            ? receipt.status === "reserved" &&
              new Date(receipt.expires_at) > new Date()
              ? t.confirm
              : t.inactive
            : selected?.model}
        </h2>
        {selected && (
          <>
            <div className="mt-4">
              {selected.photos?.[photo] ? <Image
                unoptimized
                width={640}
                height={480}
                src={selected.photos[photo]}
                alt={`${selected.model} ${selected.color}`}
                className="h-48 w-full object-contain"
              /> : <div className="flex h-48 items-center justify-center bg-paper text-muted">{t.noPhoto}</div>}
              <div className="mt-2 flex gap-2">
                {(selected.photos ?? []).map((url, index) => (
                  <button
                    type="button"
                    key={url}
                    aria-label={`${t.photos} ${index + 1}`}
                    aria-pressed={photo === index}
                    className="rounded border border-line px-3 py-1"
                    onClick={() => setPhoto(index)}
                  >
                    {index + 1}
                  </button>
                ))}
              </div>
            </div>
            <p className="mt-4 font-bold">
              {selected.storage} · {selected.color} ·{" "}
              {amount(selected.price_cents)}
            </p>
            <p className="mt-2 whitespace-pre-wrap text-sm text-muted">
              {selected.condition[lang]}
            </p>
            <form onSubmit={submit} className="mt-5 space-y-4">
              <label className="block text-sm font-bold">
                {t.name}
                <input
                  ref={name}
                  name="name"
                  required
                  minLength={2}
                  maxLength={100}
                  autoComplete="name"
                  className="mt-1 w-full rounded-lg border border-line px-3 py-2"
                />
              </label>
              <label className="block text-sm font-bold">
                {t.phone}
                <input
                  name="phone"
                  type="tel"
                  required
                  pattern="\+[1-9][0-9 ()\.\-]{7,22}"
                  maxLength={24}
                  placeholder="+507 6000 0000"
                  autoComplete="tel"
                  className="mt-1 w-full rounded-lg border border-line px-3 py-2"
                />
              </label>
              <label className="block text-sm font-bold">
                {t.email}
                <input
                  name="email"
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="email"
                  className="mt-1 w-full rounded-lg border border-line px-3 py-2"
                />
              </label>
              <p className="text-sm text-muted">{t.terms}</p>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" required className="mt-1" />
                {t.accept(catalog.hold_hours)}
              </label>
              {error && (
                <p role="alert" className="text-sm text-red-700">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-3">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={close}
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy}
                >
                  {busy ? t.sending : t.send(catalog.hold_hours)}
                </button>
              </div>
            </form>
          </>
        )}
        {receipt && (
          <div className="mt-5 space-y-4">
            <p>
              {receipt.item.model} · {amount(receipt.price_cents)}
            </p>
            <p className="break-all">
              <strong>{t.reference}:</strong> {receipt.reference}
            </p>
            <p>
              <strong>{t.expires}:</strong>{" "}
              {new Intl.DateTimeFormat(lang === "es" ? "es-PA" : "en-US", {
                dateStyle: "full",
                timeStyle: "short",
                timeZone: "America/Panama",
              }).format(new Date(receipt.expires_at))}{" "}
              (Panamá)
            </p>
            <p>
              <strong>{t.pickup}:</strong> {catalog.pickup.address[lang]}
            </p>
            <p className="text-sm text-muted">{t.terms}</p>
            <a
              href={CONTACT.whatsappUrl}
              className="inline-block font-bold text-brand underline"
            >
              WhatsApp {CONTACT.whatsapp}
            </a>
            <button
              className="btn btn-primary w-full"
              onClick={() => {
                close();
                window.location.reload();
              }}
            >
              {t.close}
            </button>
          </div>
        )}
      </dialog>
    </section>
  );
}
