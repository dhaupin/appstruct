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

## Consumers

Five lanes, and one rule: **they adapt to the model**. A lane that cannot express
its case files a change here with a conformance case; it does not fork the model
and it does not put `db` into core.

| Lane | State | What it gives us |
| --- | --- | --- |
| `dhaupin/gistory` | requirements in `labs/prd-tiers.md`; prototype somewhere | tiers and pricing — the first real shape |
| `dhaupin/railyard` | named in T052 | |
| `dhaupin/synmergia` | named in T052 | |
| `weisync` | more built than Gistory, older, predates this model | prior art to read, not to copy |
| dogfood app | unnamed | if it needs a special case, the model is wrong |

Per lane we need: currencies (any zero-decimal?), refund policy (full, partial,
both), one-shot vs recurring, payouts or charges only, webhook events and who
verifies them, and whether stored amounts are tax-inclusive.

Those answers decide the next two ports — subscriptions/orders and webhooks —
which is why they are an issue (appstruct#27) rather than a guess in code.

## Producer adapter: Stripe first

PaymentIntents, not Charges: card data never enters this model, so there is no
PAN in any type and no PCI surface we own. The caller's idempotency key goes to
Stripe as `Idempotency-Key` — our store guarantees one payment per key and Stripe
guarantees one charge per key, and a retry after a timeout is exactly where those
two disagree.

`requires_action` is not one of our states and does not become one: the adapter
resolves it (fail with a reason, or hold in `processing` and look it up) and says
which.

## Not in scope

| Excluded | Why |
| --- | --- |
| tax calculation | jurisdiction-specific and a product decision |
| invoicing/PDF | presentation, and it changes more often than the ledger |
| a bundled provider | a socket stack in every consumer, and a dialect decision nobody asked for |
| auto-migrating | a dependency you cannot roll back |

## Open, with an issue each

| Issue | Subject |
| --- | --- |
| appstruct#25 | Stripe producer adapter |
| appstruct#26 | the db-backed store must pass `storeConformance` |
| appstruct#27 | consumer lanes and the use-case inventory |
| appstruct#28 | `lock`: port vant's stale+grace takeover (ours is behind) |
| appstruct#29 | `qos`: a monotonic clock cannot answer freshness after a forwards step |

Webhooks stay unscheduled until #27 says which events the lanes need: delivery,
retry and signature are three decisions and `qos` already owns the retry.
Subscriptions stay unscheduled for the same reason.
Metadata is `Record<string, string>` and unvalidated; whoever reconciles on it
needs a contract first.
