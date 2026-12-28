"use client";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/client";
import type { Catalog, CatalogItem, CheckoutReceipt } from "@/lib/inventory-api";
import { CONTACT } from "@/lib/contact";
const copy = {
  en: {
    title: "Find your next phone",
    intro: (hours: number) => `Shop phones online and pick up at BH Tech in Panama City. We hold your devices for ${hours} hours after checkout.`,
    search: "Search model, storage or color",
    all: "All conditions",
    available: "Available",
    add: "Add to cart",
    added: "In cart",
    detail: "View details",
    cart: "Cart",
    checkout: "Checkout",
    remove: "Remove",
    total: "Total due at pickup",
    emptyCart: "Your cart is empty.",
    unavailableItem: "A device in your cart is no longer available.",
    cartLimit: "You can order up to three devices at a time.",
    cartHold: (hours: number) => `Devices are held for ${hours} hours after you place your order.`,
    empty:
      "No devices match your search. Check back soon or contact us on WhatsApp.",
    name: "Full name",
    phone: "WhatsApp (with country code)",
    email: "Email",
    send: "Place order",
    sending: "Placing order…",
    terms:
      "We’ll use your contact details to confirm your order. Pay at pickup by cash, Yappy, or bank transfer.",
    confirm: "Order confirmed",
    inactive: "This order is no longer active",
    reference: "Order number",
    expires: "Pick up by",
    pickup: "Pickup at BH Tech",
    close: "Back to catalog",
    limit:
      "You can have up to three devices held at a time. Please contact BH Tech for help.",
    rate: "Too many attempts. Please try again later or contact BH Tech.",
    error: "We couldn't confirm your order. Check your details and try again.",
    conflict:
      "A device or its price changed. Review your cart before trying again.",
    refresh: "Refresh catalog",
    photos: "Product photos",
    noPhoto: "Photo coming soon",
    accept: (hours: number) => `I understand the ${hours}-hour hold and in-store payment/pickup.`,
  },
  es: {
    title: "Encuentra tu próximo teléfono",
    intro: (hours: number) => `Compra teléfonos en línea y retíralos en BH Tech, Ciudad de Panamá. Guardamos tus equipos durante ${hours} horas después de confirmar tu pedido.`,
    search: "Buscar modelo, capacidad o color",
    all: "Todas las condiciones",
    available: "Disponible",
    add: "Agregar al carrito",
    added: "En el carrito",
    detail: "Ver detalles",
    cart: "Carrito",
    checkout: "Finalizar compra",
    remove: "Quitar",
    total: "Total a pagar al retirar",
    emptyCart: "Tu carrito está vacío.",
    unavailableItem: "Un equipo de tu carrito ya no está disponible.",
    cartLimit: "Puedes pedir hasta tres equipos a la vez.",
    cartHold: (hours: number) => `Guardaremos tus equipos durante ${hours} horas después de que hagas tu pedido.`,
    empty:
      "No hay equipos que coincidan. Vuelve pronto o contáctanos por WhatsApp.",
    name: "Nombre completo",
    phone: "WhatsApp (con código de país)",
    email: "Correo electrónico",
    send: "Hacer pedido",
    sending: "Procesando pedido…",
    terms:
      "Usaremos tus datos para confirmar tu pedido. Paga al retirar en efectivo, por Yappy o mediante transferencia bancaria.",
    confirm: "Pedido confirmado",
    inactive: "Este pedido ya no está activo",
    reference: "Número de pedido",
    expires: "Fecha límite de retiro",
    pickup: "Retiro en BH Tech",
    close: "Volver al catálogo",
    limit: "Puedes tener hasta tres equipos reservados a la vez. Contacta a BH Tech si necesitas ayuda.",
    rate: "Demasiados intentos. Intenta más tarde o contacta a BH Tech.",
    error:
      "No pudimos confirmar tu pedido. Revisa tus datos e intenta nuevamente.",
    conflict:
      "Un equipo o su precio cambió. Revisa tu carrito antes de intentarlo de nuevo.",
    refresh: "Actualizar catálogo",
    photos: "Fotos del producto",
    noPhoto: "Foto próximamente",
    accept: (hours: number) => `Entiendo la reserva de ${hours} horas y el pago/retiro en tienda.`,
  },
};
const CART_KEY = "primeteq-buy-cart";
const CART_LIMIT = 3;
type View = "details" | "cart" | "checkout" | "receipt";

export default function BuyCatalog({ catalog }: { catalog: Catalog }) {
  const router = useRouter();
  const { lang } = useI18n(),
    t = copy[lang],
    [query, setQuery] = useState(""),
    [view, setView] = useState<View | null>(null),
    [selected, setSelected] = useState<CatalogItem | null>(null),
    [receipt, setReceipt] = useState<CheckoutReceipt | null>(null),
    [cart, setCart] = useState<string[]>([]),
    [cartLoaded, setCartLoaded] = useState(false),
    [announcement, setAnnouncement] = useState(""),
    [hiddenListingIds, setHiddenListingIds] = useState<string[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [photo, setPhoto] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null),
    name = useRef<HTMLInputElement>(null),
    checkoutAttempt = useRef<{ key: string; payload: string } | null>(null),
    submission = useRef(false);
  useEffect(() => {
    let canceled = false;
    // Restore the browser cart after hydration, before writing the initial empty cart.
    queueMicrotask(() => {
      if (canceled) return;
      try {
        const stored: unknown = JSON.parse(window.localStorage.getItem(CART_KEY) || "[]");
        if (Array.isArray(stored)) {
          const ids = stored.filter((id): id is string => typeof id === "string");
          setCart([...new Set(ids)].slice(0, CART_LIMIT));
        }
      } catch { /* Cart still works when browser storage is unavailable. */ }
      setCartLoaded(true);
    });
    return () => { canceled = true; };
  }, []);
  useEffect(() => {
    if (cartLoaded) {
      try { window.localStorage.setItem(CART_KEY, JSON.stringify(cart)); }
      catch { /* Keep the cart in memory when browser storage is unavailable. */ }
    }
  }, [cart, cartLoaded]);
  useEffect(() => {
    if (view && !dialog.current?.open) dialog.current?.showModal();
    if (!view) dialog.current?.close();
    if (view === "checkout") name.current?.focus();
  }, [view]);
  const amount = (value: number) =>
    new Intl.NumberFormat(lang === "es" ? "es-PA" : "en-US", {
      style: "currency",
      currency: "USD",
    }).format(value / 100);
  const available = catalog.items.filter((item) => item.availability === "available" && !hiddenListingIds.includes(item.id));
  const cartItems = cart.map((id) => available.find((item) => item.id === id));
  const total = cartItems.reduce((sum, item) => sum + (item?.price_cents || 0), 0);
  const canCheckout = cart.length > 0 && cartItems.every(Boolean);
  const rows = available.filter((item) =>
    [item.model, item.storage, item.color, item.condition[lang]]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  function open(item: CatalogItem) {
    setSelected(item);
    setPhoto(0);
    setView("details");
  }
  function add(item: CatalogItem) {
    if (cart.includes(item.id)) {
      setView("cart");
      return;
    }
    if (cart.length >= CART_LIMIT) {
      setAnnouncement(t.cartLimit);
      return;
    }
    setCart((current) => current.includes(item.id) || current.length >= CART_LIMIT ? current : [...current, item.id]);
    setAnnouncement(`${item.model} · ${t.added}`);
    if (view === "details") setView("cart");
  }
  function close() {
    if (busy) return;
    setView(null);
    setReceipt(null);
    setError("");
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCheckout || submission.current) return;
    submission.current = true;
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const payload = {
      items: cartItems.flatMap((item) => item ? [{
        listing_id: item.id, price_cents: item.price_cents, listing_version: item.version,
      }] : []),
      name: form.get("name"),
      phone: form.get("phone"),
      email: form.get("email"),
      language: lang,
    };
    const serialized = JSON.stringify(payload);
    if (checkoutAttempt.current?.payload !== serialized) {
      checkoutAttempt.current = { key: crypto.randomUUID(), payload: serialized };
    }
    try {
      const response = await fetch("/api/buy/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, request_key: checkoutAttempt.current.key }),
      });
      if (!response.ok) {
        const result = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        if (response.status === 409 && result.error !== "ACTIVE_LIMIT") {
          router.refresh();
          setView("cart");
        }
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
      const result = (await response.json()) as CheckoutReceipt;
      setHiddenListingIds((ids) => [...ids, ...result.reservations
        .filter((line) => line.status === "reserved" && new Date(line.expires_at) > new Date())
        .map((line) => line.item.id)]);
      setCart([]);
      setReceipt(result);
      setView("receipt");
      checkoutAttempt.current = null;
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : t.error);
    } finally {
      setBusy(false);
      submission.current = false;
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
          onClick={() => router.refresh()}
        >
          {t.refresh}
        </button>
        <button className="btn btn-primary" onClick={() => { setError(""); setView("cart"); }}>
          {t.cart} ({cart.length})
        </button>
      </div>
      <p role="status" className="mt-2 min-h-5 text-sm text-muted">{announcement}</p>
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
            className="flex flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-sm"
          >
            {item.photos?.[0] ? <Image
              unoptimized
              width={640}
              height={480}
              src={item.photos[0]}
              alt={`${item.model} ${item.color}`}
              className="aspect-[4/3] w-full shrink-0 object-contain bg-paper p-4"
              loading="lazy"
            /> : <div className="flex aspect-[4/3] shrink-0 items-center justify-center bg-paper p-4 text-muted">{t.noPhoto}</div>}
            <div className="flex flex-1 flex-col gap-3 p-5">
              <span
                className="inline-flex self-start rounded-full bg-green-50 px-3 py-1 text-xs font-bold text-green-800"
              >
                {t.available}
              </span>
              <h2 className="text-xl font-extrabold">
                <button type="button" className="text-left hover:underline" onClick={() => open(item)}
                  aria-label={`${t.detail}: ${item.model}`}>{item.model}</button>
              </h2>
              <p className="text-muted">
                {item.storage} · {item.color}
              </p>
              <p className="whitespace-pre-wrap text-sm text-muted">
                {item.condition[lang]}
              </p>
              <p className="mt-auto text-2xl font-extrabold">
                {amount(item.price_cents)}
              </p>
              <button
                className="btn btn-primary w-full"
                onClick={() => add(item)}
              >
                {cart.includes(item.id) ? t.added : t.add}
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
          {view === "receipt" && receipt
            ? receipt.reservations.some((line) => line.status === "reserved") && new Date(receipt.expires_at) > new Date()
              ? t.confirm
              : t.inactive
            : view === "checkout" ? t.checkout : view === "cart" ? t.cart : selected?.model}
        </h2>
        {view === "details" && selected && (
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
            {announcement === t.cartLimit && <p role="status" className="mt-3 text-sm text-muted">{announcement}</p>}
            <div className="mt-5 flex flex-wrap justify-end gap-3">
              <button className="btn btn-secondary" onClick={close}>{t.close}</button>
              <button className="btn btn-primary" onClick={() => add(selected)}>
                {cart.includes(selected.id) ? t.added : t.add}
              </button>
            </div>
          </>
        )}
        {(view === "cart" || view === "checkout") && (
          <div className="mt-4 space-y-3">
            {!cart.length && <p className="text-muted">{t.emptyCart}</p>}
            <ul className="divide-y divide-line">
              {cart.map((id, index) => {
                const item = cartItems[index];
                return <li key={id} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <span>{item ? <><strong>{item.model}</strong><br />{amount(item.price_cents)}</> : t.unavailableItem}</span>
                  {view === "cart" && <button type="button" className="font-semibold text-brand underline" onClick={() => {
                    setCart((current) => current.filter((entry) => entry !== id));
                    setError("");
                  }}>{t.remove}</button>}
                </li>;
              })}
            </ul>
            {!!cart.length && <p><strong>{t.total}:</strong> {amount(total)}</p>}
            <p className="text-sm text-muted">{t.cartHold(catalog.hold_hours)}</p>
            {view === "cart" && <>
              {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
              <div className="flex flex-wrap justify-end gap-3">
                <button className="btn btn-secondary" onClick={close}>{t.close}</button>
                <button className="btn btn-primary" disabled={!canCheckout} onClick={() => { setError(""); setView("checkout"); }}>{t.checkout}</button>
              </div>
            </>}
          </div>
        )}
        {view === "checkout" && (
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
                  pattern="\+[1-9][0-9 \(\).\-]{7,22}"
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
                  onClick={() => { setError(""); setView("cart"); }}
                >
                  {t.cart}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy || !canCheckout}
                >
                  {busy ? t.sending : t.send}
                </button>
              </div>
            </form>
        )}
        {view === "receipt" && receipt && (
          <div className="mt-5 space-y-4">
            <ul className="space-y-1">{receipt.reservations.map((line) =>
              <li key={line.reference}>{line.item.model} · {amount(line.price_cents)}</li>,
            )}</ul>
            <p><strong>{t.total}:</strong> {amount(receipt.price_cents)}</p>
            <p className="break-all">
              <strong>{t.reference}:</strong> {receipt.reference}
            </p>
            <p>
              <strong>{t.expires}:</strong>{" "}
              {new Intl.DateTimeFormat(lang === "es" ? "es-PA" : "en-US", {
                dateStyle: "long",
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
              onClick={close}
            >
              {t.close}
            </button>
          </div>
        )}
      </dialog>
    </section>
  );
}
