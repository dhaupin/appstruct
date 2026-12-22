# AGENTS.md — @creadev.org/payments

> Canonical guide for agents working in this package. Part of
> [appstruct](https://appstruct.creadev.org); the root [AGENTS.md](../../AGENTS.md) still applies.

## TL;DR

1. This package must not import `@creadev.org/db` or a driver. Persistence is a
   port; the arrow from a store implementation to a database lives outside here.
2. Money is integer minor units and a currency code. Never add a float path, not
   even for display.
3. The state machine is the correctness story. An illegal move throws and names
   the legal set; it is never "allowed with a warning".
4. The store port is a **public contract**. A change to what an existing method
   means is major and needs a conformance case that fails on the old
   implementation. Additions are minor.
5. Every new invariant goes into `storeConformance`, not only into the memory
   store's tests. The memory store is the reference, not the definition.

## Layout

```
src/money.ts        integer minor units, currency, arithmetic that refuses drift
src/state.ts        statuses and the transition table
src/store.ts        the port, its version, and its errors
src/memory-store.ts a non-durable reference implementation
src/conformance.ts  the invariant suite that ships with the port
src/payments.ts     create/charge/refund/cancel over a store and a provider
src/gateway.ts      the gateway port: checkout, portal, webhook events
src/stripe/         adapter (pure mapping) + connector (fetch injected)
src/store-d1/       the store port over an injected D1 database
schema.sql          DDL as data, never applied
```

## Conventions

- `charge` records the local transition *before* the provider call; `refund`
  calls the provider *before* recording. The asymmetry is deliberate: an
  unrecorded charge is unrecoverable, an unrecorded refund is retryable.
- Idempotency is enforced by the store's unique key, never by a read-then-write
  in the facade. The facade replays the winner; it does not race.
- Errors carry a `code`: `MONEY_INVALID`, `INVALID_TRANSITION`,
  `PAYMENT_NOT_FOUND`, `DUPLICATE_IDEMPOTENCY_KEY`, `VERSION_CONFLICT`,
  `PAYMENT_INVALID`.

## Tasks

Rows are in the `PAY` lane, [`labs/tasks/PAY.md`](../../labs/tasks/PAY.md) — the
lane keeps the name it already had rather than `PAYMENTS`. Add one with
`npm run tasks -- add --lane PAY --title "..."` rather than by hand: a
hand-written row is how the `QOS` lane got two `T001`s. What shipped belongs in
`labs/tasks/log/<date>.md`.

## Open

- The Stripe connector is tested against a fake transport, not Stripe's sandbox.
  A sandbox run is still worth doing before the first live key.
- `@creadev.org/payments/store` (the db-backed store) is the next package; it is
  the only place allowed to depend on `db`.
- Metadata is `Record<string, string>` and unvalidated. Define what may go in it
  before anything reconciles on it.
