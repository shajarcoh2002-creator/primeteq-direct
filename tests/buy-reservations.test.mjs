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
      "@/i18n/client": { useI18n: () => ({ lang }) },
      "@/lib/contact": { CONTACT: { whatsappUrl: "https://example.invalid" } },
    });
    const html = renderToStaticMarkup(React.createElement(ui.default, { catalog }));
    assert.equal((html.match(new RegExp(lang === "en" ? "Photo coming soon" : "Foto próximamente", "g")) || []).length, 4);
    assert.match(html, lang === "en" ? /24 hours/ : /24 horas/);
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
      DEFAULT_DROPOFF: {},
      locationLine: (_, lang) =>
        lang === "es" ? "Tienda BH Tech" : "BH Tech store",
    },
    "./inventory-api": { inventoryRequest: async () => ({ jobs: [] }) },
  });
  const job = {
    reference: "PT-test",
    name: "<script>bad</script>",
    language: "en",
    price_cents: 25000,
    item_json: JSON.stringify(mockItem),
    expires_at: new Date(Date.now() + 48 * 3600000).toISOString(),
    status: "reserved",
    hold_hours: 24,
  };
  const english = api.reservationMessage(job);
  assert.match(english.text, /reserved for 24 hours/);
  assert.match(english.text, /cash, Yappy or card/);
  assert.ok(!english.html.includes("<script>"));
  assert.ok(english.html.includes("&lt;script&gt;"));
  assert.match(
    api.reservationMessage({ ...job, language: "es" }).text,
    /reservado por 24 horas/,
  );
  assert.match(
    api.reservationMessage({ ...job, status: "expired" }).text,
    /no longer active/,
  );
});
