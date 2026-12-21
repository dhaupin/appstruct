---
permalink: /
layout: default
title: creadev-payments docs
description: Integer money, a payment state machine, and store and provider ports with a conformance suite - no provider and no database bundled.
nav_order: 1
---

# creadev-payments docs

`@creadev.org/payments` is the shape of a payment before it is a payment
provider's problem: money as integer minor units, a state machine that only moves
where it is allowed to, a store port with a conformance suite, and a provider
port. No provider and no driver is bundled, and the package imports neither
`@creadev.org/db` nor a database.

```bash
npm install @creadev.org/payments
```

The [README](https://github.com/dhaupin/appstruct/tree/main/lib/payments#readme)
carries install, a worked example, and every port in full. This page carries the
three decisions a caller has to live with.

## Money is an integer of minor units

`{ amount, currency }`, where `amount` is a safe integer of minor units and
`currency` is upper-case ISO-4217. `1099 USD` is $10.99; `1000 JPY` is ¥1000.

`money()` refuses a float at construction. A library that accepts `10.99` accepts
rounding drift, and drift in a ledger is a reconciliation ticket six weeks later.
`add` and `subtract` are same-currency only, `subtract` throws rather than going
negative, and `sum` refuses an empty list because an empty sum has no currency.

## Terminal means terminal

```text
created → requires_payment → processing → succeeded → partially_refunded → refunded
```

`failed` and `canceled` are reachable from the states that can actually fail or be
abandoned. Everything terminal stays terminal: a failed payment is not retried in
place, so the attempt that failed remains legible in the ledger.

`assertTransition(from, to)` throws `InvalidTransitionError` naming the legal set
rather than the rule it broke, because that is the message a caller can act on.

## The two ports

| Port | The host supplies | The package guarantees |
| --- | --- | --- |
| `PaymentStore` | `insert`, `get`, `findByIdempotencyKey`, `update`, `append`, `ledger` | an idempotency key is unique in the **store**, two writers cannot both win at one `expectedVersion`, and the ledger is append-only with strictly increasing `seq` |
| `Provider` | `charge`, optional `refund` | nothing is bundled: Stripe, Paddle and a bank transfer are all "something with `charge()`" |

There is deliberately no transaction in the store port. A database-backed store
can offer one through its own interface; requiring it here would exclude the
stores that are not databases.

`storeConformance(() => myStore())` returns nine cases with no test framework
imported. Any store that passes them inherits the invariants above, and a change
to what a method *means* should arrive with a case that fails on the old
implementation. `memoryStore()` is a reference implementation that passes them -
and is not durable, so it does not belong behind anything that takes money.

## Order of operations

`charge()` records `processing` **before** calling the provider, so a crash in
between leaves a payment that a provider lookup can resolve. The reverse order
would leave a charge with no record, which nothing recovers.

`refund()` calls the provider **before** recording, so a provider failure changes
nothing locally.

`schema.sql` ships as data and is never applied automatically. Apply it with your
own migration tool and expect to extend it: two products want different
reconciliation columns on the same tables.
