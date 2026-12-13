# Browse and reserve integration

The inventory manager owns listings, approved photos, availability, customer holds,
notification jobs and completed sales. The website stores no second stock ledger
and needs no new Neon tables. The existing trade-in flow and its pricing remain separate.

## Release gates

- All work goes through a branch and reviewed PR. Never push or merge directly to main.
- Keep `BUY_ENABLED=false` until isolated staging passes and inventory is ready.
- Vercel preview deployments must use a staging inventory API and staging key, never
  production inventory credentials or production mail/WhatsApp credentials.
- Inventory's additive `0026_website_reservations.sql` migration must be compared with
  the actual target schema, backed up and applied separately. Deployment never applies SQL.
- Configure one generated secret of at least 32 characters through provider secret
  settings: inventory `STOREFRONT_API_KEY`, website `INVENTORY_API_KEY`. Do not commit it.
- Inventory needs `STOREFRONT_ENABLED=true` after its migration, and
  `STOREFRONT_NOTIFICATION_URL=https://primeteqdirect.com/api/inventory-notifications`.
- Website needs `INVENTORY_API_URL=https://manager.primeteqdirect.com`, existing SMTP
  credentials, and the reservation notification settings in `.env.example`.
- Enable `BUY_ENABLED=true` only on the intended environment. Navigation and `/buy`
  switch together. Drafts are unpublished; staff must review photos and publish each device.

## API contract

All JSON integration requests use `Authorization: Bearer <integration key>` from
server to server, with no CORS access to stock or customer information.

- `GET /api/storefront/catalog`: sanitized listing IDs, model, storage, color,
  Spanish/English condition, USD price in cents, approved image paths, available/reserved.
  No IMEI, cost, profit, supplier, employee or customer fields.
- `POST /api/storefront/reservations`: `listing_id`, `listing_version`, `price_cents`, `request_key`
  (random UUID retained for retries), `name`, `phone` (E.164), `email`, `language`
  (`es`/`en`), `client_hash` (website derives a salted IP digest; never trusts the browser).
  Returns reference, exact expiration, locked price and item snapshot. A changed price
  or competing hold returns 409. Retry the same request key after a network timeout.
- `POST /api/storefront/notifications`: atomically lease up to 12 pending delivery jobs
  for five minutes. Customer details are accessible only to this authenticated worker.
- `PATCH /api/storefront/notifications`: acknowledge `id`, `lease_token`, `ok`.
  Successes stay sent. Failures retry after an hour; abandoned leases can be reclaimed.
- Approved image delivery is the only intentionally public inventory endpoint.
  Photos are checked by staff and stripped of embedded metadata before storage.

The website reservation proxy verifies same origin, allowlists submitted fields and
never returns upstream errors or secrets. Inventory applies per-source attempt limits
and a maximum of three simultaneous holds per email or WhatsApp number.

## Status and operations

A successful reservation holds stock for exactly 48 hours. Database guards prevent
competing invoices, marketplace assignments, sales, transfers and active repairs.
Expiry is checked directly in availability and allocation queries/triggers; it does not
wait for a scheduled job. Hourly maintenance updates historical status and retries alerts.

Inventory > Website shop lets staff edit selling prices and bilingual descriptions,
upload/review/hide/restore product photos, publish/unpublish Panama devices, see
customer holds, cancel holds and record a paid pickup. Pickup requires explicit payment
confirmation and cash/Yappy/card; price comes from the reservation, not the current
listing. The hold-to-sale conversion and existing sales ledger insert are transactional.
There is no payment processor and no card data is collected. Reservation, payment method
and sale record are distinct so a future online payment adapter can be added.

## Notifications

Each successful hold creates durable jobs for customer email, store email and store
WhatsApp. Customer email follows their chosen language. The website uses its existing
SMTP transport. `after()` attempts delivery immediately; inventory's hourly scheduled
handler calls the protected worker endpoint for retries. Jobs are leased and
acknowledged independently; no new reservation is created by a notification retry.
Delivery is at least once: a provider accepting a message followed by an acknowledgement
failure can cause a duplicate notification. It cannot create a duplicate hold or sale.
Local outbox files are previews only and do not prove live SMTP delivery.

Set `RESERVATIONS_WHATSAPP_TEMPLATE` to a separately approved utility template; do not
reuse the trade-in payout template. Eight parameters in order:

1. Reservation reference
2. Model and storage
3. USD selling price
4. Customer name
5. WhatsApp number and email
6. Expiration (UTC ISO timestamp; label the template accordingly)
7. BH Tech pickup location
8. Inventory manager URL

Missing configuration or provider failures remain pending and visible to inventory
staff. Actual SMTP/Meta delivery requires configured provider access and a controlled
release test; synthetic tests do not send real messages.

## Validation

Run `npm ci`, `npm run typecheck`, `npm test`, `npm run lint`, `npm run build`.
The paired inventory PR has additional in-memory SQLite tests for stock conflicts,
expiry, notifications, public field privacy and paid pickup. Before release, use an
isolated staging database/bucket to test two customers racing for one unit, retries,
48-hour expiry, cancellation, a paid pickup, and Spanish/English confirmations.

To disable new reservations, set `BUY_ENABLED=false`. Do not disable the inventory flag
while live holds exist: its status calculation and maintenance must continue until
those holds are fulfilled/cancelled/expired. Database guards remain installed. No
rollback may delete active customer holds or replay historical sales/imports.
