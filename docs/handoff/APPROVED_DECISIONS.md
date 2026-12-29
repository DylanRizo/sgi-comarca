# SGI La Comarca — Approved Decisions

This file summarizes durable decisions already backed by versioned sources. It
does not resolve open legacy questions. When details matter, consult the linked
ADR, architecture document, migration, and tests.

## Business

- On 2026-12-29 the owner approved
  [ADR-033](../decisions/ADR-033-treasury-adjustment-rejection.md): another partner may
  reject a pending Treasury adjustment, and whoever asked for it may withdraw it. Neither
  moves money, both need a reason, and assistants can do neither. Code, two migrations and
  local tests are authorized; merge, staging migration and deployment are not. The same
  day the owner authorized releasing ADR-032 to staging switched off and creating its
  three categories. The switch and the key keep their own approval.
- On 2026-12-28 the owner approved [ADR-032](../decisions/ADR-032-mcp-finance-write.md):
  a separate key that records in Finances and Treasury through the existing services, with
  a preview by default, a mandatory reference and no approval of adjustments. Code, a
  constraint-only migration and local tests are authorized. Merge, migration, deployment,
  the new categories, the switch and the key each need their own approval.
- On 2026-12-27 the owner asked the finance key to also show stock by warehouse, sales by
  seller and movements by person, including team names. See
  [ADR-031](../decisions/ADR-031-mcp-finance-read.md).
- On 2026-12-24 the owner asked for finance reads through MCP and approved merging,
  migrating and deploying them to staging. They use a separate key, so existing assistant
  keys do not gain access. See [ADR-031](../decisions/ADR-031-mcp-finance-read.md).
- On 2026-12-24 the owner approved a fourth read-only tool for assistant keys, listing
  products to restock with units sold in 30 days, without amounts, customers or
  sellers. See [ADR-030](../decisions/ADR-030-mcp-assistant-keys.md).
- On 2026-12-23 the owner chose terminal assistants (Claude Code, Codex and
  Gemini CLI) with one revocable key each as the next MCP phase, ahead of web
  apps. [ADR-030](../decisions/ADR-030-mcp-assistant-keys.md) covers code, one
  constraint-only migration and local tests. Merge, staging migration,
  deployment, activation and real keys were not approved.
- On 2026-12-20 and 2026-12-21 the owner approved the five-code staging
  promotion with MCP disabled, verified TLS, a 60-minute read-only window
  in private ChatGPT and a separate 30-minute maximum revocation test
  with cleanup. Both windows are closed. The owner subsequently authorized
  commit, push, PR and full validation of the wider catalog. Merge and staging
  deployment are conditional on passing validation and keeping MCP disabled.
  No new window, wider data access or production access was approved.
- [ADR-026](../decisions/ADR-026-mcp.md) records approval for a disabled-by-default
  ChatGPT catalog pilot. The owner approved two OAuth discovery
  documents and one code exchange, SGI session consent, revocation and ten
  minutes of read-only access to available products. Fields are code, name,
  total quantity, selling price and price issue. Subsequent authorization
  covers an isolated HTTPS trial with synthetic data and testing a private
  ChatGPT connection. Two separately approved Cloudflare Quick Tunnel windows
  of up to 60 minutes each ended on 2026-12-16. The owner approved removing
  both temporary ChatGPT registrations and their connections after revocation.
  On 2026-12-17 the owner authorized continuing with a stable HTTPS trial
  for the isolated synthetic catalog. The owner also approved committing
  and pushing the MCP, tests, docs and Linux image check to the public
  branch `codex/mcp-foundation` and running the check on standard GitHub
  Actions. After the workspace review, the owner authorized one Render
  [lab window](../deployment/mcp-catalog-lab.md) of up to one hour on
  2026-12-17, including build, synthetic tests and suspension of the
  isolated free service. The owner then authorized one further window
  of up to one hour on the same free service for direct testing in the
  owner's ChatGPT with synthetic data. Both windows have expired. The
  [delayed suspension](CURRENT_STATE.md#arranque-en-frío-y-suspensión-tardía-del-laboratorio)
  was outside the authorized period. On 2026-12-18 the owner approved
  one additional Cloudflare Quick Tunnel of up to 60 minutes, with a
  temporary private ChatGPT plugin, synthetic data and automatic local
  cutoff. The tunnel closed on the same day after 20 minutes and 24 seconds.
  Both grants were revoked. Render must remain suspended. Any further window, public image
  publication or merge needs separate approval. No staging
  or production change, real data, paid service, schema change or new
  permission was approved.
  On 2026-12-19 the owner authorized preparing a read-only inventory
  pilot. Local controls and synthetic verification are in scope. Selecting
  operational identities, granting permissions, sharing real data with
  ChatGPT and deployment remain separate decisions. See the
  [inventory pilot plan](../integrations/mcp-inventory-pilot.md).
  The owner then approved exact-code lookups for five variants and automatic selection
  of the first five active, in-stock variants by ascending code. The
  selection was frozen in private storage on 2026-12-20. No permission
  changes, new accounts or external connections were authorized by that
  selection.
  On 2026-12-20 the owner separately approved one dedicated staging
  reader with only `inventory.read`. Provisioning and the direct grant
  were audited and verified. The account is pending activation. Invitations,
  activation, deployment and ChatGPT access to real inventory remain
  outside this approval.
  Later on 2026-12-20 the owner authorized issuing one activation
  invitation. Issuance was verified. The owner sets the password privately.
  No authorization for deployment or ChatGPT access was added.

- ADR-024 adds the owner-approved Marketplace bot monitor. The bot sends
  installation-bound commercial snapshots over outbound HTTPS with its own
  `marketplace-bot.sync` credential. Catalog credentials keep `inventory.read`.
  Staff with `sales.read` or `integrations.manage` can consult the monitor.
  Remote commands require `integrations.manage` and the separate control flag,
  whose default is false. The staging consultation pilot was deployed on
  2026-11-17 after green CI, verified full backup/restore and the additive schema
  migration. The owner then explicitly approved administrative control and one
  listing-review request after the client tests and a fresh verified checkpoint.
  Both control options are enabled in staging and the request completed with
  one queue audit and one result audit. The existing permission catalog governs
  access. See
  [ADR-024](../decisions/ADR-024-marketplace-bot-monitoring-and-control.md) and
  [the verified release](../deployment/marketplace-monitor-pilot.md).

- ADR-023 (2026-10-20) introduces product technical specifications, measurement
  chart per SKU, material composition description, and multimedia/photo links.
  Fields are accessible for read to all operational staff with catalog read
  access. The owner approved a delegable `products.specifications.manage`
  capability, initially granted explicitly to ADMIN and Luden. It also requires
  effective `products.manage`, honors DENY and is managed through the audited
  access panel, not usernames. The schema migration with fresh verified backup
  and separate staging RBAC update to 28 permissions are explicitly approved. See
  [ADR-023](../decisions/ADR-023-product-enrichment-and-specs.md).

- ADR-022 (2026-10-19), approved through the owner's implementation request,
  preserves one immutable full `SalePayment` and adds immutable allocation
  parts for hybrid payments. The sum must equal the sale total atomically;
  partial settlements remain unsupported. Closing previews use the recorded
  receipt/parts, and ADR-021 reassigns that same receipt with all parts intact.
  No historical payment, closing snapshot or permission is rewritten. See
  [ADR-022](../decisions/ADR-022-split-payment-recording.md).

- ADR-021 (2026-10-18) adds the owner-approved paid-duplicate exception: the
  active ADMIN with effective `sales.cancel` may atomically cancel a paid
  completed operational duplicate, restore its stock and link its one existing
  immutable payment to an already recorded completed unpaid replacement with
  equal date, currency and total. A closed day, partial correction, refund,
  physical deletion or correction chain is not supported. Other cancellation
  rules below remain unchanged. See
  [ADR-021](../decisions/ADR-021-duplicate-paid-sale-correction.md).

- Monetary values use PostgreSQL `NUMERIC`/Prisma `Decimal`; the principal
  currency is NIO and the presentation symbol is C$.
- Timestamps are stored in UTC and presented in `America/Managua`.
- Approved warehouses are `CASA_DYLAN`, `CASA_LUDEN`, and `CASA_JEAN`; legacy
  route text does not create warehouses automatically.
- Initial users are Dylan, Samantha, Jean, and Luden. Legacy person text does
  not create accounts or permissions.
- A sale may contain multiple items from multiple warehouses. A sale in transit
  consumes inventory when created; confirmation does not deduct it again.
- Cancellation is total, never partial. Only an eligible unpaid/in-transit sale
  can be cancelled; stock returns exactly once to each original warehouse.
  `sales.cancel` is initially a direct grant only to Dylan. Sales behavior is an
  approved target rule, not an assertion that the sales module is implemented.
- Operational `saleNumber` values are generated by PostgreSQL from a dedicated
  sequence, never accepted from the client and never derived with `MAX + 1`.
  The approved human-readable form is `VTA-` plus nine zero-padded digits (for
  example `VTA-000000001`). Values are unique and immutable; sequence gaps are
  accepted. Legacy identifiers remain separate legacy evidence.
- Fulfillment and payment are separate concerns. Confirming an in-transit sale
  changes only the fulfillment status to `COMPLETED`; it does not set
  `paymentStatus` to `PAID`, touch inventory, or append another stock movement.
- A completed pending operational sale can be marked paid only through the
  idempotent payment command. It creates one immutable full-payment document
  with the sale total/currency, server timestamp, required payment method and
  responsible user, then changes only `paymentStatus` to `PAID`. It never
  touches inventory. Partial payments, refunds and payment edits are outside
  V1; cancelled sales display payment as not applicable. See
  [ADR-018](../decisions/ADR-018-sale-payment-recording.md).
- Every `Sale` has an explicit, immutable `SaleOrigin` of `OPERATIONAL` or
  `LEGACY_IMPORT`, with no database default. API-created sales are always
  `OPERATIONAL`; a future importer must choose `LEGACY_IMPORT` explicitly.
  `LEGACY_UNKNOWN` is valid only for `LEGACY_IMPORT`, and legacy support must
  not relax constraints that protect operational sales.
- An operational sale belongs by default to the authenticated user who creates
  it. A caller may explicitly attribute it to another active user. Operational
  rows created by the earlier web form with `seller_user_id = NULL` resolve
  their creator as seller on reads and aggregates without rewriting history;
  legacy rows do not inherit their technical importer as seller.
- An operational sale is created only as `IN_TRANSIT` or `COMPLETED`, according
  to the bounded intent supplied by the client and validated by the server. It
  always starts with `paymentStatus = PENDING`; the client cannot provide the
  payment status or create a paid sale. Both initial states consume inventory
  exactly once. Confirmation changes `IN_TRANSIT` to `COMPLETED` without an
  inventory or payment write. Only `IN_TRANSIT + PENDING` is cancellable, and
  cancellation restores inventory exactly once; `COMPLETED` is not
  cancellable.
- The authoritative operational price/cost source for a sale line is the unique
  `InventoryBalance` identified by product and warehouse. The service reads
  `currentUnitPrice`, `currentUnitCost`, `priceReviewRequired`, and
  `costReviewRequired` while the balance is locked. It does not consult or
  write `ProductWarehouseValuation`, which remains append-only historical
  evidence.
- A missing product/warehouse balance rejects the complete sale with a typed
  domain error and HTTP 422. `currentUnitCost` is always server-owned: `NULL`
  rejects the sale, zero is valid and remains zero, and the client never sends
  a cost.
- `currentUnitPrice` is the reference price. The client may omit `unitPrice` or
  supply a non-negative override. Omission uses the reference; if the reference
  is `NULL` and no override exists, the complete sale is rejected with HTTP
  422. A supplied value different from the reference is persisted as the price
  snapshot and audited with both values in sanitized metadata.
- `priceReviewRequired` and `costReviewRequired` do not block an operational
  sale. The selected values remain usable under DEC-015, and the audit event
  records the affected product, warehouse, and review flags without exposing
  private data.
- The server always recalculates `lineSubtotal`, `subtotal`, shipping
  allocation, and `total` with Decimal values. The client never supplies a line
  subtotal, aggregate subtotal, total, shipping allocation, or cost. Although
  legacy Ventas had an editable unit-price column, it trusted browser
  calculations and had no cost column; immutable price/cost snapshot semantics
  and canonical server calculation are new FASE 7A/7B guarantees.

- Finanzas derives sales income when reading and never persists it. A stored
  financial entry is always a manual one, so automatic sales income cannot be
  duplicated by construction, and cancelling a sale corrects the aggregate on
  its own. Only completed sales count; in-transit and cancelled never do. No
  read ever deletes rows: the legacy automatic rows remain raw evidence and
  stay out of the aggregate.
- The daily closing difference keeps the legacy formula, `real cash + real
  digital − system sales`. Expenses do not take part and are presented
  separately, so historical and new closings stay comparable.
- A closing is `Cuadrado` when the absolute difference is below a configurable
  tolerance that defaults to the legacy 0.5. Each closing records the
  tolerance actually applied.
- Saving a closing reports the in-transit sales of that date and does not
  touch them. A closing never cancels a sale or restores inventory as a side
  effect; cancelling remains an explicit human action under `sales.cancel`.

- A closing may be reopened while the configured window, counted in days after
  its business date, has not passed; the window lives in configuration and
  defaults to 30 days. Later closings never block reopening an earlier one,
  because each closing keeps its own frozen figures. A reopened closing stays
  reopened: re-closing does not exist, and the database enforces the single
  `CLOSED → REOPENED` transition.

See [ADR-010](../decisions/ADR-010-finances-closings-rules.md) for DEC-019,
DEC-022, DEC-023, DEC-024 and DEC-025.

- [ADR-025](../decisions/ADR-025-treasury.md) approves the Treasury pilot design
  subject to acceptance tests. For the pilot's courier handovers, delivery
  determines the income date and the seller's actual receipt in America/Managua
  determines the cash-flow and closing date. Each handover belongs to one
  closing. Late entries use a separate reconciliation annex when the closing
  already exists. General cash-basis reconciliation requires its own decision
  after the pilot. ADR-025 also records the opening cut, the approval threshold,
  the exchange-rate replacement rule and the estimated freight policy for T3.
  On 2026-12-10 the owner explicitly authorized and completed the T1 staging
  release with a privately retained full backup verified by restoration, the
  additive migration, the 31-permission catalog and API/web deployment. Direct
  approver assignments and the first real opening retain separate gates. See
  [release evidence](../deployment/treasury-t1-pilot.md).

- [ADR-027](../decisions/ADR-027-crm-native.md) approves the native CRM, phases
  CRM-1 to CRM-4. On 2026-12-22 the owner authorized merging them, migrating the
  staging database in use, declaring the four `crm.*` permissions without
  grants, seeding the proposed channels and stages, and deploying API and web to
  staging. Linking sales to customers stays off until its own authorization.
  Only new operational sales may ever be linked, never by automatic matching.
  The personal-data policy and the other open points in ADR-027 remain pending.
  Later that day the owner asked for the four team members to hold all four
  `crm.*` permissions as direct grants; `finances.read` was not widened, so
  amounts stay visible only to those who already had it.
- On 2026-12-22 the owner approved stage A of
  [ADR-029](../decisions/ADR-029-whatsapp-channel.md): a `wa.me` link on the
  WhatsApp contacts of a CRM record, with no prefilled text and nothing recorded
  automatically. Because the business only sells in Nicaragua for now, an
  eight-digit number is treated as Nicaraguan (+505) when building that link; the
  stored value and duplicate detection do not change. Stages B and C, and ADR-028,
  remain proposed. Commits and deployment keep their own authorization.
- On 2026-12-22 the owner made the Neon database created that day the primary
  one for the pilot and the original database its contingency. This does not
  open the production gates. Refreshing the contingency copy replaces its data
  and needs its own authorization. See
  [release evidence](../deployment/crm-pilot.md#base-de-datos).

See [ADR-009](../decisions/ADR-009-sales-pricing-cost.md) for DEC-014/DEC-015
and the operational pricing boundary.

## RBAC

- Roles are `ADMIN`, `PARTNER`, `INVENTORY_MANAGER`, `SALES`, `FINANCE`, and
  `READ_ONLY`.
- Authorization is deny-by-default and based on explicit permission codes.
- `ADMIN` grants exactly `integrations.manage`, `users.read`,
  `users.roles.manage`, `users.invitations.create`,
  `users.credentials.revoke`, `users.sessions.revoke`, and
  `users.status.manage`, plus ADR-023's delegable catalog capability
  `products.specifications.manage`; it is not a superuser or bypass.
- `FINANCE` grants `finances.read`, `finances.manual.create`, `closings.read`,
  `closings.create`, `closings.reopen`, `inventory.valuation.manage`,
  `treasury.read`, and `treasury.manage`. Treasury adjustment approval is a
  separate direct permission; T1 deployment did not assign it to any person.
- `INVENTORY_MANAGER` grants `products.manage`, `stock-receipts.create`,
  `inventory.adjust`, `inventory.read`, `inventory.audit.create`,
  `transfers.create`, `reports.read`, and `analytics.read`.
- `SALES` grants `sales.create`, `sales.confirm_in_transit`, `sales.read`,
  `sales.record_payment`, `reports.read`, and `analytics.read`.
- `sales.read` is implemented in the versioned bootstrap manifest and granted
  only by `SALES`. Sales GET endpoints must require it. `ADMIN`, `FINANCE`,
  `INVENTORY_MANAGER`, `PARTNER`, and `READ_ONLY` do not receive it implicitly,
  and a direct `DENY` continues to prevail. Applying the bootstrap change to
  staging remains a separate unauthorized persistent gate.
- `PARTNER` and `READ_ONLY` have no grants initially.
- Dylan has `ADMIN`, `FINANCE`, `INVENTORY_MANAGER`, and `SALES`, plus direct
  `sales.cancel` and `inventory.audit.approve`. Samantha has `FINANCE`,
  `INVENTORY_MANAGER`, and `SALES`.
  Jean and Luden have `INVENTORY_MANAGER` and `SALES`; Luden initially receives
  direct `products.specifications.manage` (ADR-023).
- A direct active `DENY` wins over any direct or role grant. There are no
  wildcards, prefix matching, role inheritance, or ADMIN bypass.
- `inventory.read`, `inventory.adjust`, and `transfers.create` remain separate
  capabilities even though the initial inventory-manager role has all three.

See [authorization-matrix.md](../architecture/authorization-matrix.md) and
[ADR-007](../decisions/ADR-007-phase-3b-authentication-authorization.md).

- ADR-020 (2026-10-02): once a database is in use, people's roles and
  exceptions belong to the administration panel, not to the manifest. The
  panel never assigns or removes `ADMIN` (exactly one remains); grants
  administrator-only permissions (`sales.cancel`, `inventory.audit.approve` and
  the seven administrative `ADMIN` role permissions) only to the ADMIN; and never denies the
  ADMIN `users.read` or `users.roles.manage`. `db:bootstrap` and
  `auth:recover-admin` validate the exact catalog plus those invariants instead
  of per-person assignments. Disabled users can be reactivated with
  `users.status.manage`. See
  [ADR-020](../decisions/ADR-020-user-access-administration.md).

## Authentication and HTTP security

- Activation invitations use a cryptographically random 32-byte, one-time
  token, expire after 24 hours, and store only its SHA-256.
- Passwords contain 12–128 Unicode code points, are normalized to NFC, preserve
  spaces without trimming, and pass blocklist/similarity checks. Hashing is
  Argon2id with the currently approved 65536 KiB / 3 iterations / parallelism 4
  / 32-byte hash parameters.
- Sessions use opaque random tokens with hash-only persistence, 30-minute idle
  expiry and 8-hour absolute expiry in an `HttpOnly`, `SameSite=Lax` cookie
  (`Secure` in production). Authentication uses neither JWT nor Web Storage.
- Session renewal under concurrent requests is monotonic: `last_seen_at` and
  idle expiry cannot move backwards, while idle expiry remains bounded by the
  absolute expiry. Concurrency must not weaken revocation, active-user checks,
  or effective-permission evaluation.
- Routes are private by default. The public production routes are health, readiness,
  activation, login and the bounded Alexa OAuth token exchange enumerated in
  `AGENTS.md`.
- Authenticated mutations use session-derived CSRF protection. Host, Origin,
  CORS, trust proxy, and Helmet are explicit. Swagger is not mounted.
- The last enabled ADMIN cannot be deactivated or have the credential revoked
  administratively. Session revocation, logout, normal password change, and the
  approved local break-glass recovery remain possible.

## Alexa read-only integration

- On 2026-09-09 the owner approved a real, private-Development Alexa
  integration for inventory and in-transit sales reads only. This approval
  covers implementation and local verification; staging migration, deployment,
  configuration and account linking remain a separate operational gate.
- Account linking uses OAuth 2.0 Authorization Code with PKCE S256 and exact
  `inventory.read` and `sales.read` scopes. The owner-approved renewal fix of
  2026-09-12 uses one-hour access tokens, rotating 180-day refresh tokens and a
  non-extending 60-second reuse grace for a just-rotated refresh token;
  persistence remains SHA-256-only for codes/tokens.
- The only new public route for Alexa is `POST /api/v1/alexa/oauth/token`, protected as a
  server-to-server route by exact Host plus OAuth client authentication. Voice
  requests use a dedicated bearer-token guard and revalidate current user,
  credential and RBAC state.
- The rate limit is 30 voice requests per linked account per minute. Link,
  token, revoke and query events are audited without secrets or spoken slots.
- Audible data is restricted to product, warehouse, stock quantity/unit and
  the number/date/product/quantity/warehouse projection of in-transit sales.
  Prices, costs, totals, payment, customer/contact/address, staff identities,
  observations and other free text are excluded. Alexa has no business-write
  route or intent.

See [ADR-016](../decisions/ADR-016-alexa-read-only-poc.md) and the
[connection guide](../integrations/alexa-real-integration.md).

## Legacy profiling and import

- Profiling is deterministic and read-only; importing is raw-first and
  preserves original row identity and `rawData`.
- Waves 1–2 preserve all 2,064 source rows; no row is silently dropped because
  parsing, duplication, an orphan, or a business decision is unresolved.
- The approved unit catalog contains 14 Units and the versioned alias
  `Unidad → Unidades`.
- For DGGR-X, the approved canonical source row materializes once and the
  duplicate remains raw evidence; no automatic merge or fabricated code.
- For CCWH-L, the latest valid snapshot determines the balance; valid valuation
  observations remain append-only and quantities are not summed.
- Inventario is authoritative for the initial balance when it differs from
  Movimientos. Differences remain reconciliation evidence.
- Warehouse-specific price/cost is preserved without averaging. A zero cost
  remains zero and requires review; it is not replaced silently.
- Two inventory rows without faithful `observedAt` create balances when otherwise
  valid but no valuation. They remain reconciliation issues; no artificial date
  is invented and `observedAt` remains required by the schema.
- Legacy Movimientos, Ventas, Finanzas, CierresDiarios, Entrada de Productos,
  and Grupos were preserved raw-only outside their approved Waves 1–2 business
  entities. Their later mappings remain gated.
- Persistent import uses positive target verification, checkpoints, an empty
  target guard, one transaction, immutable evidence, and explicit authorization.

See [ADR-008](../decisions/ADR-008-legacy-import-boundaries.md),
[phase-4-importer.md](../migration/phase-4-importer.md), and
[open-decisions.md](../legacy/open-decisions.md).

## Inventory

- Every stock change creates an immutable `InventoryMovement`; historical
  ledger rows are never edited or deleted manually.
- A balance is unique per product/warehouse and approved commands cannot leave
  it negative.
- An adjustment is atomic: lock balance, validate signed delta and reason,
  update balance, append `ADJUSTMENT`, and append one audit event or roll back
  all effects.
- A transfer is atomic across origin and destination and creates an immutable
  `InventoryTransfer`, its item, one negative `TRANSFER_OUT`, one positive
  `TRANSFER_IN`, both balance updates, and exactly one
  `inventory.transferred` audit event.
- The database enforces one complete coherent OUT/IN pair per transfer item.
  Product, warehouse, actor, and magnitude must match the transfer document.
- Consolidated product stock does not change. A missing destination balance may
  be created at zero inside the transaction.
- Transfer locks follow a deterministic order and concurrency tests cover
  same-origin, adjustment/transfer, crossed transfers, and missing destination.
- Transfer idempotency is scoped by actor. Only a SHA-256 of the key and a
  canonical request hash are persisted; the original key is never stored.
  Same key/payload replays without effects; another payload returns 409.
- Transfers do not create, copy, or modify `ProductWarehouseValuation`.
- On 2026-09-26 the owner approved transfer valuation inheritance. Inside the
  transfer transaction, with both balances locked, a destination whose
  `currentUnitCost` is `NULL` takes the origin's cost and `costReviewRequired`;
  independently, a destination whose `currentUnitPrice` is `NULL` takes the
  origin's price and `priceReviewRequired`. An existing destination cost or
  price is never overwritten, even when it differs from the origin, and a
  `NULL` origin value leaves the destination `NULL`. Inheritance lives only in
  `InventoryBalance`; `inventory.transferred` records what was inherited in
  `metadata.inheritedValuation`. Balances affected before this rule are not
  corrected automatically.

See [ADR-004](../decisions/ADR-004-inventory-ledger.md),
[ADR-019](../decisions/ADR-019-transfer-valuation-inheritance.md),
[transaction-design.md](../architecture/transaction-design.md), and
[phase-6a-transfer-foundation.md](../database/phase-6a-transfer-foundation.md).

## Operations

- El piloto gratuito de staging para cuatro usuarios usa dos servicios web de
  Render Free y PostgreSQL 18 en Neon Free. Es una excepción temporal y no una
  aprobación de producción. Migraciones, bootstrap, invitaciones, importaciones
  y operaciones reales conservan gates separados. Ver
  [ADR-013](../decisions/ADR-013-free-staging-pilot.md).
- El staging piloto usa `sgi.lacomarcanic.com` para la web y
  `api-sgi.lacomarcanic.com` para la API. El dominio raíz, `www`, correo y tienda
  permanecen fuera del alcance; los dominios `onrender.com` siguen habilitados
  como respaldo. Esto no selecciona un dominio de producción. Ver
  [ADR-014](../decisions/ADR-014-staging-custom-domains.md).

- Development, staging, and future production are separate environments.
  Credentials and sessions are not copied between them.
- Real staging writes require a specific human-approved gate, positive target
  verification, and the operational checkpoint required by that gate.
- Schema migrations, bootstrap/RBAC changes, and persistent imports are never
  hidden inside application startup or unrelated tasks.
- Operational recovery uses verified full checkpoints/restores where approved;
  never compensate a failed import by manually deleting ledger or imported
  rows.
- Private sources, reports, environment files, and backups remain outside Git.
