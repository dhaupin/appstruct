# @creadev.org/payments

> Money in integer minor units, a payment state machine, and ports for the store and the provider.

[Creadev](https://creadev.org) · [appstruct](https://appstruct.creadev.org) · [docs](https://docs.creadev.org/appstruct/payments/) · [npm](https://www.npmjs.com/package/@creadev.org/payments) · [appstruct npm](https://www.npmjs.com/package/appstruct) · [source](https://github.com/dhaupin/appstruct/tree/main/lib/payments)

[![npm](https://img.shields.io/npm/v/@creadev.org/payments)](https://www.npmjs.com/package/@creadev.org/payments)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Creadev](https://img.shields.io/badge/Creadev-creadev.org-6f42c1)](https://creadev.org)

The model: money in integer minor units, a payment state machine, a store port
with a conformance suite, and a provider port. No provider and no driver is
bundled, and this package imports neither `@creadev.org/db` nor a database.

## Install

```bash
npm install @creadev.org/payments
```

## Usage

```typescript
import { createPayments, money, memoryStore } from '@creadev.org/payments';

const payments = createPayments({ store: myStore(), provider: myProvider() });

const payment = await payments.create({
  amount: money(1_099, 'USD'),      // $10.99, as an integer
  idempotencyKey: 'order-4411',
});

await payments.charge(payment.id);
await payments.refund(payment.id, { amount: money(99, 'USD'), idempotencyKey: 'refund-4411-a' });
```

With a hosted gateway, the outcome arrives later, so the host settles it:

```typescript
const session = await payments.checkout(payment.id, { successUrl: 'https://app.example/paid' });
return Response.redirect(session.url);

// in the webhook route
for (const event of await gateway.verifyWebhook(request)) {
  await payments.applyEvent(event);
}
```

## Money

`{ amount: number, currency: string }`, where `amount` is a **safe integer of
minor units** and `currency` is upper-case ISO-4217. `1099 USD` is $10.99;
`1000 JPY` is ¥1000. Floats are refused at construction, because a payment
library that accepts `10.99` accepts rounding drift, and drift in a ledger is a
reconciliation ticket six weeks later.

| Function | Description |
|---|---|
| `money(amount, currency)` | Validate and freeze; refuses floats, negatives, bad codes |
| `add(a, b)`, `subtract(a, b)` | Same currency only; `subtract` throws rather than going negative |
| `sum(list)` | Non-empty list only: an empty sum has no currency |
| `equals(a, b)`, `isZero(a)` | Comparison |

## State machine

`created → requires_payment → processing → succeeded → partially_refunded → refunded`,
with `failed` and `canceled` reachable from the states that can actually fail or
be abandoned. `requires_payment → succeeded` is legal on its own: a hosted
checkout confirms on the provider's page and reports one outcome, so there is no
`processing` step for us to observe. Everything terminal is terminal: a failed payment is not retried in
place, so the attempt that failed stays legible in the ledger.

```typescript
assertTransition(payment.status, 'refunded');  // throws InvalidTransitionError, naming the legal set
canTransition(from, to);
allowedFrom(status);
isTerminal(status);
```

## The store port

```typescript
interface PaymentStore {
  insert(payment: Payment): Promise<void>;                                  // unique idempotency key
  get(id: string): Promise<Payment | null>;
  findByIdempotencyKey(key: string): Promise<Payment | null>;
  update(payment: Omit<Payment, 'version'>, expectedVersion: number): Promise<Payment>;
  append(entry: Omit<LedgerEntry, 'seq'>): Promise<LedgerEntry>;
  ledger(paymentId: string): Promise<LedgerEntry[]>;
}
```

| Invariant | Where it is enforced |
|---|---|
| an idempotency key is unique | the **store**, not a caller's read-then-write |
| two writers cannot both win | `update` at `expectedVersion`; the store assigns `+1` |
| the ledger is append-only and ordered | `append` never rewrites; `seq` strictly increases |

There is deliberately **no transaction** in this port. A database-backed store
can offer one through its own interface; requiring it here would exclude the
stores that are not.

### Conformance

```typescript
import { storeConformance } from '@creadev.org/payments';

for (const testCase of storeConformance(() => myStore())) {
  it(testCase.name, () => testCase.run());
}
```

Nine cases, no test framework imported. Any store that passes them inherits the
invariants above; a change to what an existing method *means* should arrive with
a case that fails on the old implementation.

### `memoryStore()`

A reference implementation and a way to start without a database. It passes the
conformance suite. It is **not durable** - a restart loses every payment - so do
not put it behind anything that takes money.

## The provider port

```typescript
interface Provider {
  charge(request: { payment: Payment; idempotencyKey: string }): Promise<ChargeResult>;
  refund?(request: { payment: Payment; amount: Money; idempotencyKey: string }): Promise<void>;
  /** `api` calls refund, `manual` says the host settles outside it, `none` refuses. */
  refunds?: 'api' | 'manual' | 'none';
}
```

Nothing is bundled: Stripe, Paddle and a bank transfer are all "something with
charge()", and this package knows none of their names.

A refund with no path is refused, not recorded. `refunds` is inferred from
`refund` when omitted, and a provider without one is `none`, so a host that
forgot to wire refunds gets an error instead of a ledger that says money went
back when none moved. `manual` is the explicit opt-in for a host that settles
refunds in a dashboard or by transfer; the ledger entry carries `manual: true`.

## The gateway port

`Provider` is a charge door: call it, get an answer. A hosted checkout cannot be
that - it hands back a URL, the payer leaves, and the outcome arrives as a
webhook - so the gateway is a second, optional port.

```typescript
interface PaymentGateway {
  id: string;
  capabilities: readonly ('charge' | 'checkout' | 'portal' | 'webhook')[];
  createCheckout?(request: { payment: Payment; successUrl?: string; cancelUrl?: string }): Promise<{ providerRef: string; url: string }>;
  createPortal?(request: { customerRef: string; returnUrl?: string }): Promise<{ url: string }>;
  verifyWebhook?(request: Request): Promise<PaymentEvent[]>;
}
```

`verifyWebhook` verifies the signature and normalizes, or throws. `applyEvent`
then maps one event onto the same state machine and ledger as `charge()`:

| event | effect |
| --- | --- |
| `payment.processing` | `created`/`requires_payment` → `processing` |
| `payment.succeeded` | → `succeeded`, recording `providerRef` |
| `payment.failed` | → `failed`, with the provider's reason |
| `payment.canceled` | → `canceled` |
| `payment.refunded` | `succeeded`/`partially_refunded` → `refunded`, by `amount` or the remainder |

Every event must carry the `paymentId` it round-tripped through the provider
(`client_reference_id` in Stripe), because the store port has no lookup by
provider reference. An event that already landed returns the payment unchanged,
so a provider retrying a webhook is free. An event whose `providerRef` belongs to
a different payment is refused.

Plans, subscriptions and entitlements are product policy and stay in the host.
This package records money and provider references, not what a plan means.

## Order of operations

`charge()` records `processing` **before** calling the provider, so a crash in
between leaves a payment that can be resolved by a provider lookup. The reverse
order would leave a charge with no record, which nothing can recover.

`refund()` calls the provider **before** recording, so a provider failure changes
nothing locally. The caller's idempotency key is recorded on the ledger entry and
sent to the provider: the ledger makes a retry replay instead of adding the
amount twice, and the provider's own key covers a crash between its call and our
row update.

## Schema

`schema.sql` ships as data and is never applied automatically. Apply it with your
own migration tool; expect to extend it, since two products will want different
reconciliation columns on the same tables.

## Subpaths

The core is the ledger and the ports. A provider, a driver and a host each live
behind their own entry point, so an app that only records money never loads
them.

| Import | What it is |
| --- | --- |
| `@creadev.org/payments` | money, the state machine, the ports, `createPayments` |
| `@creadev.org/payments/gateway` | the gateway port: checkout, portal, webhook events |
| `@creadev.org/payments/stripe` | the Stripe adapter (pure mapping) and connector (fetch injected) |
| `@creadev.org/payments/store-d1` | the store port over a D1 database |

### Stripe

The connector takes its transport as an argument. Nothing here reaches for a
global `fetch`, so a Worker, a Bun server and a Node process use the same code,
and a test asserts the request shape with no network.

```ts
import { createPayments, memoryStore, money } from '@creadev.org/payments';
import { createStripeConnector } from '@creadev.org/payments/stripe';

const gateway = createStripeConnector({
  secretKey: process.env.STRIPE_SECRET_KEY!,
  webhookSecret: process.env.STRIPE_WEBHOOK_SECRET!,
  fetch,
});

const payments = createPayments({ store, gateway });

const { url } = await payments.checkout(payment.id, { successUrl, cancelUrl });

// In the webhook endpoint, with the raw body:
const events = await gateway.verifyWebhook(request);
for (const event of events) await payments.applyEvent(event);
```

`createCheckout` sends the payment id out as `client_reference_id` and as
`payment_intent_data[metadata][payment_id]`, which is how a `charge.refunded` or
a failed intent finds its way back. The `Idempotency-Key` is derived from the
payment id, so a retry collapses onto the first session instead of opening a
second one.

`verifyWebhook` checks the `Stripe-Signature` HMAC over the raw body, refuses a
timestamp outside a 300-second window, and returns `[]` for an event type it has
no opinion about rather than throwing.

### D1

```ts
import { createD1Store, D1_DDL } from '@creadev.org/payments/store-d1';

await env.DB.exec(D1_DDL); // once, in your migration
const payments = createPayments({ store: createD1Store(env.DB) });
```

The uniqueness and the version guard are the database's: `idempotency_key` is
`UNIQUE`, and `update` is `WHERE id = ? AND version = ?`, so two isolates cannot
both settle a payment. `seq` is assigned inside the insert statement. It passes
`storeConformance`, which the test runs against real SQLite.

## License

MIT
