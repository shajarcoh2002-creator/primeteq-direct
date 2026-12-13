# Reservation launch handoff

## Current state

PR #1 was approved and merged. Buy remains disabled unless `BUY_ENABLED=true`.
The follow-up fixes handle omitted/null/empty photo arrays and render a bilingual
placeholder in cards and the reservation dialog. Public copy uses catalog
`hold_hours`; customer email uses the notification job's `hold_hours`, calculated
from the saved reservation timestamps by the paired inventory update. Inventory's
configured duration remains 48 hours. Deploy the paired inventory PR before enabling Buy.

Launch with an empty catalog. The owner will review photos, set public prices and
publish devices afterward in Inventory Manager > Website shop.

## Hosting and DNS

Production `INVENTORY_API_URL=https://manager.primeteqdirect.com` (no trailing path).
It is already live on **Cloudflare Workers**, Worker `primeline-inventory-manager`,
with Cloudflare D1 and private R2 storage. Its custom domain and HTTPS are working.
**No DNS change is needed.** Preserve existing manager records, website records and
Google Workspace email records; do not point manager to Vercel or an IP address.
This URL is the intended production endpoint, not confirmation that the new API
has been deployed/enabled yet.

## Secure key exchange

No live integration key is included in this repository or launch message.
Use an existing shared password-manager vault or a recipient-restricted encrypted
secret-sharing service agreed by both maintainers. Confirm the secure channel
before generating/provisioning the key. Do not send the key, a bearer-sharing link
or credentials in chat, email, PR comments, build output or screenshots.

Generate one cryptographically random 32-byte value (64 hex characters) per
environment. Provision the production value as Cloudflare Worker secret
`STOREFRONT_API_KEY` and Vercel Production secret `INVENTORY_API_KEY`.
Use a different staging value with only the isolated staging backend and Vercel
Preview. No `NEXT_PUBLIC_` prefix. Do not rotate unrelated credentials.

## Vercel owner: prepare Production, keep disabled

Set these in the existing `prime-teq / primeteq-direct` project, **Production only**:

| Variable | Value |
| --- | --- |
| `BUY_ENABLED` | `false` |
| `INVENTORY_API_URL` | `https://manager.primeteqdirect.com` |
| `INVENTORY_API_KEY` | Production key from the agreed secure channel |
| `RESERVATIONS_NOTIFY_EMAIL` | `sales@primeteqdirect.com` |
| `RESERVATIONS_WHATSAPP_TEMPLATE` | Name of the separately approved reservation utility template |
| `RESERVATIONS_WHATSAPP_TEMPLATE_LANG` | `es` |
| `RESERVATIONS_WHATSAPP_TO` | `50767472722` |

Preserve existing Neon, admin, SMTP, `WHATSAPP_TOKEN` and
`WHATSAPP_PHONE_NUMBER_ID` settings. Confirm the existing SMTP transport can send
customer and store confirmations. The owner approved email-first launch on
December 13, 2026; Meta credentials and a WhatsApp template are deferred. No new Neon tables or online checkout settings
are needed. Variable changes require a new deployment/redeployment to take effect.

The reservation WhatsApp template needs eight body parameters: reservation
reference; model/storage; USD price; customer name; customer WhatsApp/email;
expiration timestamp (label UTC); BH Tech pickup location; inventory manager URL.
Do not substitute the trade-in template. See `browse-and-reserve.md`.

## Inventory maintainer: prepare backend

Apply `0026_website_reservations.sql` to isolated staging first. Before production,
compare against the current production schema, record a recoverable backup/bookmark,
apply only this additive migration, and verify existing records and constraints.
Never replay earlier imports, transactions or migration 0025.

Deploy the paired inventory PR (including duration metadata for notification jobs),
verify its exact commit at `/__release.json`, and configure:

- Secret `STOREFRONT_API_KEY`: matching production value from the secure exchange.
- `STOREFRONT_ENABLED=true`: only after the migration is verified.
- `STOREFRONT_NOTIFICATION_URL=https://primeteqdirect.com/api/inventory-notifications`.
- `STOREFRONT_WHATSAPP_ENABLED=false`: email-first launch; enable only after Meta setup and delivery verification.

Preserve the existing hourly schedule and Phonecheck, stock history, employee
accounts, sessions, existing secrets and bindings. Nothing is automatically published.

## Preview and release sequence

1. Merge the reviewed follow-up website fixes. Keep Production `BUY_ENABLED=false`.
2. Prepare a separate staging Worker/database/bucket and secret with synthetic
   devices/contacts. Supply its actual HTTPS URL and key to Vercel Preview only.
   Do not copy production credentials or customer data into Preview.
3. Vercel owner deploys a Preview with `BUY_ENABLED=true` and staging settings.
   Use test mail transport and Meta test credentials/approved test recipients.
   Preview must not inherit production messaging credentials.
4. Verify missing photos and an empty catalog, Spanish/English duration and email,
   simultaneous customers competing for one device, request retries, cancellation,
   expiration, conflicting stock allocations and paid pickup in synthetic staging.
   Confirm customer and store email delivery/acknowledgement; WhatsApp is deferred;
   local outbox previews do not prove delivery. Provide sanitized results/logs,
   deployment URL and commit SHA, never credentials or customer details.
5. Finish the production inventory setup above and publish the updated privacy
   policy covering reservation contacts stored in inventory. Complete a controlled production email notification test before accepting
   real customer reservations.
6. After both maintainers confirm readiness, Vercel owner sets Production
   `BUY_ENABLED=true` and redeploys the approved main commit. Share the deployed
   commit SHA and deployment result. Verify Buy navigation and an empty live catalog.

To stop new reservations, set website `BUY_ENABLED=false` and redeploy. Keep the
inventory integration enabled while existing holds still need expiry, fulfillment
or cancellation. Do not delete holds or replay sales as a rollback.


## December 13 continuation

The inventory schema migration has been applied once with before/after audits;
never replay it. Hosted staging exercised the reservation and staff pickup flows.
The original source workbook is now served only after inventory authentication.
The reservation privacy notice is prepared in Spanish and English in this branch.
Website PR #2 still needs its required independent approval. Keep Production Buy
disabled until the approved main commit is deployed, paired inventory code/flags
are ready, and actual customer/store email delivery is verified. WhatsApp will be
added later; the inventory opt-in flag prevents creating undeliverable jobs.
