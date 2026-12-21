# Changelog

## [Unreleased]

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
