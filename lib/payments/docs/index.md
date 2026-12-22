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
| `PaymentStore` | `insert`, `get`, `findByIdempotencyKey`, `update`, `append`, `ledger` | an idempotency key is unique in the **store**, a taken id is refused as its own error, two writers cannot both win at one `expectedVersion`, `refunded` never exceeds `amount`, and the ledger is append-only with strictly increasing `seq` |
| `Provider` | `charge`, optional `refund`, optional `refunds` mode | nothing is bundled: Stripe, Paddle and a bank transfer are all "something with `charge()`" |
| `PaymentGateway` | `createCheckout`, `createPortal`, `verifyWebhook` | nothing is bundled, and settlement is ours: a verified event goes through the same state machine as a charge |

There is deliberately no transaction in the store port. A database-backed store
can offer one through its own interface; requiring it here would exclude the
stores that are not databases.

`storeConformance(() => myStore())` returns twelve cases with no test framework
imported. Any store that passes them inherits the invariants above, and a change
to what a method *means* should arrive with a case that fails on the old
implementation. `memoryStore()` is a reference implementation that passes them -
and is not durable, so it does not belong behind anything that takes money.

Three of those cases exist because the store is the last writer before the
database, and a caller is not the only writer:

- **A taken id is not a taken key.** `payments.id` and `payments.idempotency_key`
  are both `UNIQUE`, and `DuplicatePaymentIdError` is a separate error from
  `DuplicateIdempotencyKeyError` because a caller retries on one and not on the
  other. Reporting a taken id as a replayed key is a retry loop with no exit.
- **A refund cannot exceed its charge.** The service already refuses an
  over-refund before it reaches a store; the store refuses it because the service
  is not the only writer, and `RefundExceedsAmountError` is what both of them
  throw.
- **The ledger is append-only at the database.** `D1_DDL` in
  `@creadev.org/payments/store-d1` carries `BEFORE UPDATE` and `BEFORE DELETE`
  triggers that `RAISE(ABORT)`, because SQLite has no `REVOKE` to mirror the
  `revoke update, delete` in `schema.sql`. A ledger you can rewrite is a ledger
  that cannot prove anything.

## The grant: entitlement, not money

The ledger records money. A grant records what the buyer is entitled to, and
which payment bought it. They are different lifetimes: a payment settles once,
a subscription is entitled until its period ends, and keeping both in one row is
how a billing system ends up unable to answer "does this user still have pro?".

```ts
const grants = createGrants({ store: memoryGrantStore() });

const pro = await grants.grant({
  subject: 'user_1',
  kind: 'subscription',          // renews: periodEnd is required
  periodEnd: at,
  paymentId: 'pay_1',
  metadata: { tier: 'pro', sites: '20' },
});

await grants.applyEvent({ type: 'cancel', id: pro.id });
```

Two kinds, because they fail differently: a `subscription` renews, so it has a
`periodEnd` and can be `past_due`; a `license` does not renew, so it may have no
`periodEnd` at all and cannot be `past_due`. A lifetime purchase is a license.

What is deliberately absent: plan names, limits, prices, provider references. A
tier is `metadata: { tier: 'pro', sites: '20' }`, because the package has no
business knowing what "pro" means. `paymentId` is optional, because a comp or a
manual code has no payment row and inventing one would put a lie in the ledger.

`canceled` is not `expired`. A cancellation stops the renewal and keeps access
until `periodEnd`; expiry is what ends it. `effectiveStatus(grant, at)` answers
what the grant means right now without writing anything, because a clock is not
an event and a read that mutates a row is a read that can fail.

Events are explicit and an event that changes nothing is a no-op, so a webhook
delivered twice does not become a version conflict:

| event | from | to |
| --- | --- | --- |
| `renew` | active, past_due | active, new `periodEnd` |
| `cancel` | active, past_due | canceled, `periodEnd` kept |
| `mark_past_due` | active | past_due |
| `expire` | active, past_due, canceled | expired |
| `reactivate` | canceled, past_due, expired | active |

Anything else throws `InvalidGrantTransitionError` naming the event and the
status it could not leave. `GrantStore` gets `grantConformance` (nine cases) and
`memoryGrantStore()`; `@creadev.org/payments/grant-d1` is the D1 store, with
`GRANT_DDL` as data.

## A hosted checkout is a second door, not a second model

`charge()` assumes the host calls the provider and gets an answer. A hosted
checkout cannot: it hands back a URL, the payer leaves, and the outcome arrives
later as a webhook. `charge()` has no way to say "ask me again on Thursday", so
the gateway is a separate optional port rather than a widened `ChargeResult`.

```text
create() -> requires_payment --checkout()--> provider page
                                     |
                          verifyWebhook() -> applyEvent()
                                     |
                          succeeded / failed / canceled
```

`applyEvent` is the settlement path, and it is idempotent in the way a webhook
needs: an event that already landed returns the payment unchanged, so a provider
retrying delivery is free. Two things it will not do:

- **Guess the payment.** The event must carry the `paymentId` that round-tripped
  through the provider, because the store port has no lookup by provider
  reference. A gateway that cannot carry it back cannot settle.
- **Accept a stranger's event.** An event whose `providerRef` belongs to a
  different payment is refused rather than applied to the row it names.

`requires_payment -> succeeded` is a legal move on its own. The provider
confirmed on its own page, so there is no `processing` step for us to observe,
and inventing one would put an event in the ledger that never happened.

Plans, subscriptions and entitlements are not here. They are product policy: this
records money and provider references, not what a plan means.

## A refund needs a path

`Provider.refund` is optional, and that used to be a silent failure: a host that
never wired it recorded a local refund with no money behind it. Now a refund is
refused unless the provider has a path.

| `refunds` | What happens |
| --- | --- |
| `api` (default when `refund` exists) | the provider is called, then the row moves |
| `manual` | the host settles it elsewhere, the ledger entry says `manual: true` |
| `none` (default when `refund` is absent) | refused, and nothing is recorded |

The caller's idempotency key is written on the ledger entry as well as sent to
the provider. The ledger makes a retry replay the first result instead of adding
the amount to `refunded` twice; the provider's own key covers the narrower crash
between its call and our row update. Both are needed because a store without a
transaction cannot close that window from our side.

## Subpaths and the provider split

`@creadev.org/payments` is the ledger. `@creadev.org/payments/stripe` is one
provider, `@creadev.org/payments/store-d1` is one store, and
`@creadev.org/payments/gateway` is the port both the core and a provider agree
on. An app that records money without a provider loads none of them.

The split exists so the dependency arrow points one way: the connector imports
the port, the core imports the port, and the core never imports the connector.
That is what lets one product take hosted Checkout from Stripe while another
uses `charge()` against a different provider, with no branch in the service.

### What the connector owns, and what it refuses

The connector owns the wire: form encoding, the auth header, the idempotency
key, and the signature check. It does not own policy. It will not decide that an
event is a duplicate (the ledger does), that an amount is wrong (the state
machine does), or that a plan has lapsed (the host does).

Two refusals are deliberate:

- A session with no `url` throws. Returning one sends the payer to `null`.
- An event that cannot name its payment throws. Stripe has no lookup by session,
  so the id travels on `client_reference_id` and `metadata.payment_id`; an event
  that lost it cannot settle, and guessing would settle the wrong row.

An unknown event type returns `[]`. Throwing there would make the endpoint fail
on a type Stripe adds tomorrow, which is a worse failure than ignoring it.

### A read-back is not the row you wrote

`append()` assigns `seq` with `MAX(seq) + 1` inside the insert, which SQLite
applies atomically, and then returns that row through `RETURNING`. The second
half matters as much as the first. The original shape inserted, then asked for
`ORDER BY seq DESC LIMIT 1`, and under concurrent appends every caller reported
the last seq: 20 appends returned `20, 20, 20, ...` while the stored ledger was
correctly `1..20`. The ledger was right and the answer was wrong, which is the
failure a conformance suite that appends sequentially cannot see.

`update()` is the same rule for the same reason. The version is assigned by
SQLite in the `UPDATE ... WHERE id = ? AND version = ?`, so the row comes back
from that statement; a `SELECT` afterwards can observe a later writer and report
a version this caller never wrote.

So the rule for this store: **a value the database assigned is read from the
statement that assigned it.** `RETURNING` is the tool, and it needs SQLite 3.35
or later, which is what D1 and `node:sqlite` both ship.

### Why the store is a subpath and not a dependency

The core still imports no driver. `store-d1` types its database structurally, so
the module compiles without `@cloudflare/workers-types`, and a test can hand it a
`node:sqlite` handle. The DDL is exported rather than executed on construction: a
store that migrates when it is built is a store that races its own second
instance.

## Order of operations

`charge()` records `processing` **before** calling the provider, so a crash in
between leaves a payment that a provider lookup can resolve. The reverse order
would leave a charge with no record, which nothing recovers.

`refund()` calls the provider **before** recording, so a provider failure changes
nothing locally, and a retry with the same key replays the recorded result.

`schema.sql` ships as data and is never applied automatically. Apply it with your
own migration tool and expect to extend it: two products want different
reconciliation columns on the same tables.
