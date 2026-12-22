# Changelog

## [Unreleased]

## [0.5.1] - 2026-12-22

The D1 binding types come from `@creadev.org/db/d1` instead of being declared
here. `store-d1` and `security`'s D1 rate-limit store had two copies of the same
shape and they had drifted: `success` was optional here and required there,
`run()` was generic there and not here.

- `D1Database`, `D1PreparedStatement` and `D1Result` are re-exported, so an
  import of `store-d1` is unchanged.
- New dependency on `@creadev.org/db` (types only at this call site; the package
  is on the dependency list because a consumer needs it resolved either way).


## [0.5.0] - 2026-12-22

The grant port, decided in #76 and implemented here: entitlement is a different
record from money, and every lane was reimplementing it.

- `Grant` with `kind: 'subscription' | 'license'`, `status`, optional
  `paymentId`, optional `periodEnd`, and `metadata` for the tier. No plan names,
  limits, prices or provider references in the package.
- `GrantStore` port with `insert`, `get`, `findBySubject` and a version-guarded
  `update`; `grantConformance` (nine cases) and `memoryGrantStore()`.
- `createGrants({ store, now?, newId? })` with `grant`, `applyEvent`, `get` and
  `forSubject`. `applyEvent` refuses an illegal transition by name and treats an
  event that changes nothing as a no-op, so a redelivered webhook is not a
  conflict.
- `effectiveStatus(grant, at)` and `isEntitled(grant, at)`: a canceled grant
  keeps access until `periodEnd`, and an active one past its period end reads as
  expired without anything being written.
- A subscription requires `periodEnd`; a license may omit it and cannot be
  `past_due`. Both rules are enforced in the service and in `GRANT_DDL`.
- `@creadev.org/payments/grant-d1`: `createD1GrantStore` and `GRANT_DDL` as data.
  `insert` and `update` are one statement each; a failed update tells a missing
  grant from a stale version.

## [0.4.0] - 2026-12-22

The store now refuses what the port promised it refused. `STORE_PORT_VERSION` is
2: a third-party store that allowed any of these has to change.

- `DuplicatePaymentIdError`: a taken `payments.id` is no longer reported as
  `DuplicateIdempotencyKeyError`. Both columns are `UNIQUE`, and a caller that
  retries on a replayed key retries forever on an id it will never get back.
- `RefundExceedsAmountError`: `refunded` may never exceed `amount`, on `insert`
  and on `update`. The service refuses an over-refund first; the store refuses it
  because the service is not the only writer.
- `D1_DDL` carries the guarantees, not only the columns: `CHECK (refunded >= 0)`,
  `CHECK (amount >= 0)`, `CONSTRAINT payments_refund_within_amount CHECK
  (refunded <= amount)`, and `BEFORE UPDATE` / `BEFORE DELETE` triggers on
  `payment_ledger` that `RAISE(ABORT, 'payment_ledger is append-only')`. SQLite
  has no `REVOKE`, so a trigger is how the `revoke` in `schema.sql` becomes true
  of a D1 database.
- `storeConformance` gains three cases: a taken id is its own error, an
  over-refund on insert is refused, an over-refund on update is refused without
  bumping the version. `memoryStore()` implements all three.
- Tests run against real SQLite: the ledger refuses `UPDATE` and `DELETE` at the
  database, a refund written straight past the store is refused by the
  constraint, and `D1_DDL` applies twice without error.

## [0.3.1] - 2026-12-22

`append()` returned the latest ledger row instead of the row it inserted, so
concurrent appends all reported the same `seq`.

- `append()` now inserts with `RETURNING`, so the seq a caller receives is the one
  its own statement assigned. The insert was already atomic; the read-back was
  not, and 20 concurrent appends returned `20, 20, 20, ...` while the stored
  ledger was correctly `1..20`.
- `update()` had the same read-back and now uses `RETURNING` too: a `SELECT`
  after a version-guarded `UPDATE` can observe a later writer and report a version
  this caller never wrote. It also removes a round trip.
- Both changes need `RETURNING`, which is SQLite 3.35 or later - what D1 and
  `node:sqlite` both ship.
- Tests: the 20-append case asserts 1..20 exactly once each and that every entry
  carries its own payload; a statement count pins both methods to one statement,
  which is what makes the race impossible rather than unlikely.

## [0.3.0] - 2026-12-22

The provider split: the ledger stays here, a provider and a driver move behind
their own entry points.

- `@creadev.org/payments/gateway` is the gateway port as its own entry point.
  `PaymentGateway`, `CheckoutRequest`, `CheckoutSession`, `PortalRequest`,
  `PortalSession`, `PaymentEvent` and `PaymentEventType`. The root export still
  carries them, so nothing breaks.
- `@creadev.org/payments/stripe` is the first provider: an adapter that maps
  Stripe objects into this package's vocabulary and a connector that owns the
  wire. The connector takes `fetch` as an argument, so a Worker, a Bun server and
  a Node process use the same code and a test asserts the request shape with no
  network.
  - `createCheckout` sends `client_reference_id` and
    `payment_intent_data[metadata][payment_id]`, and derives the
    `Idempotency-Key` from the payment id, so a retry collapses onto the first
    session rather than opening a second one.
  - `verifyWebhook` checks the `Stripe-Signature` HMAC over the raw body,
    compares in constant time, refuses a timestamp outside a 300-second window,
    and returns `[]` for a type it has no opinion about instead of throwing.
  - A session with no `url` and an event that cannot name its payment both
    throw: one sends the payer to `null`, the other would settle the wrong row.
- `@creadev.org/payments/store-d1` is the store port over a D1 database. The
  database is typed structurally, so the module compiles without
  `@cloudflare/workers-types`. `idempotency_key` is `UNIQUE`, `update` is
  `WHERE id = ? AND version = ?`, and `seq` is assigned inside the insert
  statement. `D1_DDL` ships as data and is never applied on construction. It
  passes `storeConformance`, run in the test against real SQLite.
- The core imports neither provider nor driver, and still does not: the arrow is
  core → port, connector → port.

Additive. No existing export changed meaning.

## [0.2.0] - 2026-12-22

Hosted checkout, webhook settlement, and refunds that cannot lie.

- `PaymentGateway`: an optional second port with `createCheckout`,
  `createPortal` and `verifyWebhook`, plus `capabilities`. `Provider` is a charge
  door and cannot express a hosted checkout, which returns a URL and settles
  later.
- `Payments.checkout(paymentId, input?)`: moves the payment to
  `requires_payment`, records the session's `providerRef`, and returns the URL.
- `Payments.applyEvent(event)`: settles a normalized `PaymentEvent` through the
  existing state machine. A repeat of an event that already landed returns the
  payment unchanged; an event whose `providerRef` belongs to another payment is
  refused.
- `requires_payment -> succeeded` is now a legal transition. A hosted checkout
  confirms on the provider's page, so there is no `processing` step to record.
- `Provider.refunds` (`'api' | 'manual' | 'none'`) and a refund with no path is
  refused instead of recorded. `'manual'` is the explicit opt-in for a host that
  settles refunds outside the API and marks the ledger entry.
- `refund()` records its idempotency key on the ledger entry and replays the
  first result on a retry, so the same key cannot add to `refunded` twice.
- Breaking: a provider without `refund` no longer records refunds. Pass
  `refunds: 'manual'` to keep the old behaviour deliberately.

## [0.1.2] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states integer money and the transition rules, which the
  README's API table cannot carry.

## [0.1.1] - 2026-12-21

Released from the appstruct monorepo, which is now this package's home.
The API is unchanged.

## [0.1.0] - 2026-12-21

The model, not the providers.

- `money`, `add`, `subtract`, `sum`, `equals`, `isZero`: integer minor units and
  an ISO-4217 code. Floats, negatives and unsafe integers are refused at
  construction; `subtract` throws rather than returning a negative.
- Payment state machine: `created`, `requires_payment`, `processing`,
  `succeeded`, `failed`, `canceled`, `partially_refunded`, `refunded`, with
  `assertTransition` erroring with the legal set and `failed`/`canceled`/
  `refunded` terminal.
- `PaymentStore` port (`insert`, `get`, `findByIdempotencyKey`, `update`,
  `append`, `ledger`), versioned separately from the provider port via
  `STORE_PORT_VERSION`.
- `storeConformance`: nine cases covering unique idempotency (including the
  racing insert), optimistic concurrency, and an append-only ordered ledger.
  No test framework is imported.
- `memoryStore()`: a reference implementation that passes the suite. Not durable.
- `createPayments({ store, provider?, now?, newId? })` with `create`, `charge`,
  `refund`, `cancel`, `get`, `ledger`. `create` is idempotent by key and replay
  returns the winner of a race rather than an error.
- `Provider` port: `charge` and an optional `refund`. Nothing bundled.
- `schema.sql`: DDL as data, with a unique idempotency index, a refund check
  constraint, and no update/delete on the ledger.
