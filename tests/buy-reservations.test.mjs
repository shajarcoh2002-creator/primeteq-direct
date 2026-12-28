import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as crypto from "node:crypto";
import ts from "typescript";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
const compile = (path) =>
  ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
async function moduleAt(path, mocks, extras = {}) {
  const context = vm.createContext({
    Request,
    Response,
    URL,
    AbortSignal,
    Buffer,
    console,
    ...extras,
  });
  const loaded = new vm.SourceTextModule(compile(path), { context });
  await loaded.link(async (name) => {
    assert.ok(name in mocks, name);
    return new vm.SyntheticModule(
      Object.keys(mocks[name]),
      function () {
        for (const [k, v] of Object.entries(mocks[name])) this.setExport(k, v);
      },
      { context },
    );
  });
  await loaded.evaluate();
  return loaded.namespace;
}
const mockItem = {
  id: "public-listing",
  model: "Synthetic Phone",
  storage: "128GB",
  color: "Blue",
  condition: { es: "Excelente", en: "Excellent" },
  price_cents: 25000,
  photos: [
    "/api/storefront/photos/photo-1",
    "https://untrusted.invalid/secret",
  ],
  availability: "available",
};

test("catalog requests are server authenticated, uncached and only use approved photo paths", async () => {
  let request;
  const api = await moduleAt(
    "src/lib/inventory-api.ts",
    { "server-only": {} },
    {
      process: {
        env: {
          INVENTORY_API_KEY: "synthetic-key-".repeat(4),
          INVENTORY_API_URL: "https://inventory.example.invalid",
          BUY_ENABLED: "true",
        },
      },
      fetch: async (url, options) => {
        request = { url, options };
        return Response.json({ items: [mockItem], hold_hours: 48, pickup: {} });
      },
    },
  );
  const result = await api.getCatalog();
  assert.equal(
    request.url,
    "https://inventory.example.invalid/api/storefront/catalog",
  );
  assert.equal(request.options.cache, "no-store");
  assert.ok(
    request.options.headers.Authorization.startsWith("Bearer synthetic"),
  );
  assert.deepEqual(Array.from(result.items[0].photos), [
    "https://inventory.example.invalid/api/storefront/photos/photo-1",
  ]);
  assert.ok(!JSON.stringify(result).includes("synthetic-key"));
});

test("missing, null and empty photos render a bilingual placeholder and duration follows hold_hours", async () => {
  const items = [undefined, null, [], [null, "", "https://untrusted.invalid/photo"]].map((photos, i) => ({ ...mockItem, id: `listing-${i}`, photos }));
  const api = await moduleAt("src/lib/inventory-api.ts", { "server-only": {} }, {
    process: { env: { INVENTORY_API_KEY: "synthetic-key-".repeat(4), INVENTORY_API_URL: "https://inventory.example.invalid" } },
    fetch: async () => Response.json({ items, hold_hours: 24, pickup: {} }),
  });
  const catalog = await api.getCatalog();
  assert.ok(catalog.items.every(item => item.photos.length === 0));
  for (const lang of ["en", "es"]) {
    const ui = await moduleAt("src/app/(site)/buy/BuyCatalog.tsx", {
      react: React,
      "react/jsx-runtime": jsxRuntime,
      "next/image": { default: () => { throw Error("No image should render without a source"); } },
      "next/navigation": { useRouter: () => ({ refresh() {} }) },
      "@/i18n/client": { useI18n: () => ({ lang }) },
      "@/lib/contact": { CONTACT: { whatsappUrl: "https://example.invalid" } },
    });
    const reserved = { ...catalog.items[0], id: "held-listing", model: "Held Phone", availability: "reserved" };
    const html = renderToStaticMarkup(React.createElement(ui.default, {
      catalog: { ...catalog, items: [...catalog.items, reserved] },
    }));
    assert.doesNotMatch(html, /Held Phone/);
    assert.equal((html.match(new RegExp(lang === "en" ? "Photo coming soon" : "Foto próximamente", "g")) || []).length, 4);
    assert.match(html, lang === "en" ? /24 hours/ : /24 horas/);
    assert.match(html, lang === "en" ? /Add to cart/ : /Agregar al carrito/);
    assert.doesNotMatch(html, /Reserve this device|Reservar este equipo|name="phone"/);
    assert.ok(!html.includes("48"));
  }
});

test("reservation proxy blocks cross-origin requests, ignores client rate identity and forwards only allowlisted data", async () => {
  let forwarded,
    called = 0;
  const after = [];
  const api = await moduleAt("src/app/api/buy/reservations/route.ts", {
    "node:crypto": crypto,
    "next/server": { after: (fn) => after.push(fn) },
    "@/lib/inventory-api": {
      buyEnabled: () => true,
      inventoryConfig: () => ({ key: "test-key" }),
      inventoryRequest: async (path, options) => {
        called++;
        forwarded = JSON.parse(options.body);
        return { reference: "PT-synthetic", hold_hours: 48 };
      },
      InventoryError: class extends Error {},
    },
    "@/lib/reservation-notifications": {
      processReservationNotifications: async () => {},
    },
  });
  const body = {
    listing_id: "listing",
    price_cents: 25000,
    name: "Test",
    email: "test@example.invalid",
    phone: "+50760000000",
    language: "en",
    request_key: "test-request-key",
    client_hash: "spoofed",
    status: "sold",
    purchase_cost: 1,
  };
  assert.equal(
    (
      await api.POST(
        new Request("https://site.example.invalid/api/buy/reservations", {
          method: "POST",
          headers: { origin: "https://attacker.invalid" },
          body: JSON.stringify(body),
        }),
      )
    ).status,
    403,
  );
  assert.equal(called, 0);
  const response = await api.POST(
    new Request("https://site.example.invalid/api/buy/reservations", {
      method: "POST",
      headers: {
        origin: "https://site.example.invalid",
        "x-vercel-forwarded-for": "192.0.2.1",
      },
      body: JSON.stringify(body),
    }),
  );
  assert.equal(response.status, 200);
  assert.match(forwarded.client_hash, /^[a-f0-9]{64}$/);
  assert.equal(forwarded.status, undefined);
  assert.equal(forwarded.purchase_cost, undefined);
  assert.equal(after.length, 1);

  const cartResponse = await api.POST(
    new Request("https://site.example.invalid/api/buy/reservations", {
      method: "POST", headers: { origin: "https://site.example.invalid" },
      body: JSON.stringify({ ...body, items: [
        { listing_id: "a", listing_version: 1, price_cents: 25000, private_notes: "private" },
        { listing_id: "b", listing_version: 2, price_cents: 30000, status: "sold" },
      ] }),
    }),
  );
  assert.equal(cartResponse.status, 200);
  assert.deepEqual(forwarded.items, [
    { listing_id: "a", price_cents: 25000, listing_version: 1 },
    { listing_id: "b", price_cents: 30000, listing_version: 2 },
  ]);
  assert.equal(forwarded.listing_id, undefined);
  assert.equal(after.length, 2);
});

test("reservation errors do not reveal upstream errors or configuration", async () => {
  class InventoryError extends Error {
    constructor(message, status) {
      super(message);
      this.status = status;
    }
  }
  const mocks = {
    "node:crypto": crypto,
    "next/server": { after: () => {} },
    "@/lib/inventory-api": {
      buyEnabled: () => true,
      inventoryConfig: () => ({ key: "synthetic" }),
      inventoryRequest: async () => {
        throw new InventoryError("SECRET upstream SQL 123", 409);
      },
      InventoryError,
    },
    "@/lib/reservation-notifications": {
      processReservationNotifications: async () => {},
    },
  };
  const api = await moduleAt("src/app/api/buy/reservations/route.ts", mocks);
  const response = await api.POST(
    new Request("https://site.example.invalid/api/buy/reservations", {
      method: "POST",
      headers: { origin: "https://site.example.invalid" },
      body: "{}",
    }),
  );
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "UNAVAILABLE");
});

test("customer confirmations are bilingual, escape user text and describe expired holds accurately", async () => {
  const api = await moduleAt("src/lib/reservation-notifications.ts", {
    "server-only": {},
    "./email": { sendEmail: async () => ({ ok: true }) },
    "./contact": { CONTACT: { whatsapp: "+507 6000 0000" } },
    "./locations": {
      DEFAULT_DROPOFF: { address: { en: "Plaza Pacífica (Super 99), BH Tech store", es: "Plaza Pacífica (Super 99), local BH Tech" }, area: "Punta Paitilla, Ciudad de Panamá" },
    },
    "./inventory-api": { inventoryRequest: async () => ({ jobs: [] }) },
  });
  const job = {
    reference: "PT-R-26-0041",
    name: "<script>bad</script>",
    language: "en",
    price_cents: 25000,
    item_json: JSON.stringify({ ...mockItem, model: "iPhone 17 256GB Unlocked A3258/A3519/A3520/A3521", storage: "256GB" }),
    expires_at: new Date(Date.UTC(new Date().getUTCFullYear() + 1, 11, 26, 0, 42)).toISOString(),
    status: "reserved",
    hold_hours: 24,
  };
  const english = api.reservationMessage(job);
  assert.equal(english.subject, "Your PrimeTeq reservation is confirmed · PT-R-26-0041");
  assert.match(english.text, /Device: iPhone 17 \(256 GB, unlocked\)/);
  assert.match(english.text, /Pick up by: December 25, \d{4}\n/);
  assert.match(english.text, /cash, Yappy, or bank transfer/);
  assert.doesNotMatch(english.text, /A3258|\bcard\b|\d:\d\d\s?[AP]M/i);
  assert.ok(!english.html.includes("<script>"));
  assert.ok(english.html.includes("&lt;script&gt;"));
  const spanish = api.reservationMessage({ ...job, language: "es" });
  assert.match(spanish.text, /Fecha límite de retiro: 25 de diciembre de \d{4}\n/);
  assert.match(spanish.text, /en efectivo, por Yappy o mediante transferencia bancaria/);
  assert.match(spanish.text, /Equipo: iPhone 17 \(256 GB, liberado\)/);
  assert.doesNotMatch(spanish.text, /tarjeta/);
  assert.match(
    api.reservationMessage({ ...job, status: "expired" }).text,
    /no longer active/,
  );
  const order = { ...job, item_json: JSON.stringify({ ...mockItem, order_items: [
    { model: "iPhone 17", storage: "256GB", price_cents: 25000 },
    { model: "iPhone 17 Pro", storage: "512GB", price_cents: 50000 },
  ] }) };
  const grouped = api.reservationMessage(order);
  assert.match(grouped.text, /Order number: PT-R-26-0041/);
  assert.match(grouped.text, /Device: iPhone 17 Pro \(512 GB\) · \$500\.00 USD/);
  assert.match(grouped.text, /Amount due at pickup: \$750\.00 USD/);
  assert.match(api.reservationMessage({ ...order, language: "es" }).text, /Número de pedido: PT-R-26-0041/);
  assert.doesNotMatch(api.reservationMessage({ ...order, status: "partial" }).text, /Amount due at pickup/);
});


test("launch email test requires admin, closed Buy, same origin and real SMTP; recipients and templates are fixed", async () => {
  let admin = false, enabled = false, smtp = true;
  const sent = [];
  const route = await moduleAt("src/app/admin/reservation-email-test/route.ts", {
    "node:crypto": { randomUUID: () => "synthetic-test-id" },
    "@/lib/auth": { isAdmin: async () => admin },
    "@/lib/email": { get emailConfigured() { return smtp; } },
    "@/lib/inventory-api": { buyEnabled: () => enabled },
    "@/lib/reservation-notifications": { deliverReservationNotification: async j => { sent.push(j); return true; } },
  });
  const req = origin => new Request("https://site.example/admin/reservation-email-test", { method: "POST", headers: { origin }, body: "email=outsider@example.invalid" });
  assert.equal((await route.GET()).status, 401);
  assert.equal((await route.POST(req("https://site.example"))).status, 401);
  admin = true; enabled = true;
  assert.equal((await route.POST(req("https://site.example"))).status, 409);
  enabled = false;
  assert.equal((await route.POST(req("https://other.example"))).status, 403);
  assert.equal(sent.length, 0);
  const response = await route.POST(req("https://site.example"));
  assert.equal(response.status, 200);
  assert.equal(sent.length, 3);
  assert.deepEqual(sent.map(j => [j.channel, j.language, j.email]), [
    ["customer_email", "es", "orenhashemi@gmail.com"],
    ["customer_email", "en", "orenhashemi@gmail.com"],
    ["store_email", "en", "orenhashemi@gmail.com"],
  ]);
  assert.ok(sent.every(j => j.reference.startsWith("EMAIL-TEST-") && j.item_json.includes("no device reserved")));
});


test("launch email test cannot succeed with missing SMTP or delivery errors and never returns raw errors", async () => {
  let calls = 0;
  const mocks = {
    "node:crypto": { randomUUID: () => "synthetic-test-id" },
    "@/lib/auth": { isAdmin: async () => true },
    "@/lib/email": { emailConfigured: false },
    "@/lib/inventory-api": { buyEnabled: () => false },
    "@/lib/reservation-notifications": { deliverReservationNotification: async () => { calls++; throw new Error("PRIVATE-SMTP-DETAIL"); } },
  };
  const req = () => new Request("https://site.example/admin/reservation-email-test", { method: "POST", headers: { origin: "https://site.example" } });
  const missing = await moduleAt("src/app/admin/reservation-email-test/route.ts", mocks);
  assert.equal((await missing.POST(req())).status, 503);
  assert.equal(calls, 0);
  mocks["@/lib/email"].emailConfigured = true;
  const failed = await moduleAt("src/app/admin/reservation-email-test/route.ts", mocks);
  const response = await failed.POST(req());
  assert.equal(response.status, 502);
  const body = await response.text();
  assert.equal(JSON.parse(body).ok, false);
  assert.ok(!body.includes("PRIVATE-SMTP-DETAIL"));
  assert.equal(calls, 3);
});
