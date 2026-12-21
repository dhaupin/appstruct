# PRD — @creadev.org/payments

Status: 0.1.0 · 2026-12-21 · lane `PAY`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [TASKS.md](./TASKS.md)

## What it is for

More than one product takes money. Without a shared model each one invents its
own amount type, its own statuses, and its own way of charging twice when a
request is retried. This package is that model, and nothing else.

## Decisions

1. **Money is integer minor units and a currency code.** `0.1 + 0.2` is the
   reason. A float amount is a rounding bug with a delay fuse.
2. **The state machine is closed.** Every status lists its successors, and
   anything else throws with the legal set. Terminal means terminal: a failed
   payment is not retried in place, so the attempt that failed stays legible.
3. **The store port is a public contract with a conformance suite.** Any store
   that passes the nine cases inherits unique idempotency, optimistic
   concurrency and an append-only ledger. The tenth implementation should not
   rediscover those.
4. **Idempotency is enforced by the store.** A read-then-write in the facade is
   the race the key exists to lose; the facade replays the winner instead.
5. **No transaction in the port.** A database-backed store can offer one; a
   requirement here would exclude the stores that are not.
6. **No driver, no provider, no `db` dependency.** The core runs in a test, an
   edge runtime, or a reconciliation process. `@creadev.org/payments/store` is
   the one package allowed to depend on `db`.
7. **DDL is data.** `schema.sql` ships and is never applied. Two products on the
   same tables will want different reconciliation columns.
8. **The charge/refund asymmetry.** `charge` records `processing` before the
   external call, because an unrecorded charge is unrecoverable. `refund` calls
   the provider first, because a failed provider call should change nothing.

## Not in scope

| Excluded | Why |
| --- | --- |
| tax calculation | jurisdiction-specific and a product decision |
| invoicing/PDF | presentation, and it changes more often than the ledger |
| a bundled provider | a socket stack in every consumer, and a dialect decision nobody asked for |
| auto-migrating | a dependency you cannot roll back |

## Open

- Webhooks: delivery, retry and signature verification. `qos` has the retry
  already; the signature and the replay defence are the work.
- Subscriptions and orders: the shapes are not settled, and guessing here would
  freeze them into a port.
- Metadata validation: `Record<string, string>` today, unvalidated. Whoever
  reconciles on it will need a contract.
