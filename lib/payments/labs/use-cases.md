# Consumer lanes: what the model has to carry

Appstruct issue #27. The rule it opens with is the one that matters: five lanes
adapt to the model, and the model does not grow five dialects. So this is an
inventory first, and a decision second, and the decision is written down here
rather than guessed in a port.

Read on 2026-12-22 from the repos themselves, not from memory. Every claim below
names the file it came from.

## The lanes

| Lane | Money today | Currencies | Refund policy | Shape | Payouts | Webhooks | Tax |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `dhaupin/gistory` | `srv/billing` with manual/none/Stripe adapters, ledger in D1 | unset (pricing table in `labs/prd-tiers.md` is cost-derived, no currency yet) | not implemented; refunds move a payment to `partially_refunded`/`refunded` (`labs/prd-billing.md` phases) | recurring plan **and** one-time lifetime licence | no | `customer.subscription.created/updated/deleted`, `checkout.session.completed`, `payment.failed`, `invoice.*`; raw-body HMAC verified in the connector | open question (`labs/prd-billing.md` "Tax/VAT and invoice ownership") |
| `weisync` | Stripe plugin behind a processor registry (`src/lib/billing/stripe-plugin.ts`), Supabase functions for webhooks | USD only, integer cents (`src/types/billing.ts`) | money refunds: none found; *credit* refunds on failed runs (`supabase/functions/execute-cron/index.ts`) | monthly and yearly subscription, plus metered credits | no | subscription lifecycle through the Supabase function; signature verified there | none found |
| `dhaupin/railyard` | none | - | - | - | - | - | - |
| `dhaupin/synmergia` | none | - | - | - | - | - | - |
| our own dogfood app | none, unnamed | - | - | - | - | - | - |

Two lanes have requirements. Railyard and Synmergia have none, and the grep that
found nothing is the evidence: no `stripe`, `payment`, `billing`, `currency`,
`refund` or `subscription` in their PRDs, tasks or source. A lane with no
requirements is not a constraint on the model, and inventing one for it is how a
port gets a field nobody uses.

`weisync` is the prior art, not a target: it is older, it is built, and it
predates this model. It is read here for what it proves is needed, not copied.

## What the two real lanes agree on

1. **Hosted checkout, one product at a time.** Neither lane builds a cart. Gistory
   uses hosted Checkout for a plan and for a lifetime licence; weisync opens a
   Checkout session for one plan. Nothing in either needs line items, quantities,
   shipping, or an order total the app computes.
2. **The provider is the subscription's source of truth.** Gistory says it
   directly: "needs a provider subscription to be the source of truth"
   (`labs/prd-billing.md`). Weisync's webhook handler already treats the provider
   event as the state change.
3. **Integer minor units, one currency.** Weisync is USD cents. Gistory's money
   is the package's `Money`, which is minor units plus a code. No lane is
   multi-currency at once, and neither has a zero-decimal currency, so the
   package's "integer minor units and a code" is enough and no exponent table is
   needed yet.
4. **A lapse is an entitlement question, not a payment question.** Gistory asks
   what happens when Pro lapses (read-only, downgrade, grace) and leaves it open;
   weisync answers it with plan limits in `PLAN_CATALOG`. Both keep entitlements
   out of the ledger, and both are right to: the ledger records money that moved.

## The decision: neither subscriptions nor orders. A grant.

The issue asks to choose between a subscriptions port, an orders port, or
neither. The evidence says a fourth thing, and it is smaller than either.

A **grant** is what a subject is entitled to, and where it came from:

```ts
interface Grant {
  readonly id: string;
  readonly subject: string;            // an account, a device, a licence holder
  readonly kind: 'subscription' | 'license';
  readonly status: 'active' | 'past_due' | 'canceled' | 'expired';
  readonly paymentId?: string;         // the ledger row that bought it, when there is one
  readonly periodEnd?: number;         // absent for a licence: it does not renew
  readonly metadata?: Readonly<Record<string, string>>;
}
```

Why a grant and not a subscription port:

- **Gistory needs both kinds from one port.** A plan renews; a lifetime licence
  does not. Two ports would mean two stores and two conformance suites for one
  product's two buttons, and the second one (`license`) would be a subscription
  with `periodEnd: undefined` and a different name.
- **The ledger already owns the money.** `payments` records the charge, the
  refund and the events. A subscription port that also recorded amounts would be
  a second ledger, which is the divergence this family exists to avoid.
- **It is the shape both lanes already invented.** Gistory normalizes to
  `subscription.active/updated/canceled`, `payment.failed` and `license.granted`.
  Weisync resolves plan limits from a status. Neither has a concept of an order.

Why not orders: no lane has a cart, a line item, a quantity, a shipping address,
or a tax calculation it owns. Stripe's Checkout session is the order, and the
moment we model one we own cart semantics that nobody asked for. If a lane ever
needs it, that lane files a change here with a conformance case, per the rule.

Why not subscriptions alone: it cannot express a lifetime licence without a
special case, and a special case in a port is a dialect.

## What this does not decide

- **Tax.** Both lanes leave it open. Stripe Tax computes it inside Checkout, and
  storing a tax-inclusive total is a decision per product. The model should not
  take a position until one lane does; the `Money` we store is whatever the
  provider charged, and a tax breakdown is a provider object, not ours.
- **Dunning and grace.** `past_due` is a status; how long it lasts is policy.
  Gistory's open question stays open, in `srv/billing`, which is where policy
  belongs.
- **Metered billing.** Weisync meters credits, but the meter is the app's: it
  deducts and refunds credits in Postgres functions, and only the subscription
  itself is money. A usage-record port would be a sixth dialect for one lane, so
  it waits for a second lane that needs it.

## What changed since the issue was written

Three of Gistory's blockers in `labs/prd-billing.md` are now shipped, which
shrinks this issue's scope:

| Gistory said | Now |
| --- | --- |
| "Appstruct needs a `settle`/`applyExternal` path and optional gateway capabilities" | `payments 0.3.0` ships `applyEvent`, the gateway port and the Stripe connector |
| "#59 D1/SQLite store that passes `storeConformance`" | `@creadev.org/payments/store-d1` ships and passes it against real SQLite |
| "#61 `qosFetch` idempotency-key hook for unsafe retries" | `qos 0.5.0` ships `idempotencyKey`, and refuses `retryUnsafeMethods` without one |

So Gistory's phase 3 ("Gistory keeps its own gateway") is the part to revisit:
the connector it would keep is now a package, and keeping a second copy is the
divergence this issue exists to prevent.

## Open, and who answers

- **Gistory:** adopt `@creadev.org/payments/stripe` and delete
  `connectors/billing/stripe.ts`, or file what the connector cannot express.
- **Gistory:** the currency for the paid tiers, once pricing is derived from cost.
- **Weisync:** whether the credit meter stays in Postgres (it should) and whether
  money refunds are ever issued (today: no).
- **Anyone:** a second lane that needs metered money is the trigger for a usage
  port. One lane is not.
