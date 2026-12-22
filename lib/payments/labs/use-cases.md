# Consumer lanes: what the model has to carry

Appstruct issue #27. The rule it opens with is the one that matters: five lanes
adapt to the model, and the model does not grow five dialects. So this is an
inventory first, and a decision second, and the decision is written down here
rather than guessed in a port.

Read on 2026-12-22 from the repos themselves, not from memory. Every claim below
names the file it came from, or says that it was stated rather than read.

## The lanes

| Lane | Money today | Currencies | Refund policy | Shape | Payouts | Webhooks | Tax |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `dhaupin/gistory` | `srv/billing` with manual/none/Stripe adapters, ledger in D1 | unset (pricing table in `labs/prd-tiers.md` is cost-derived, no currency yet) | not implemented; refunds move a payment to `partially_refunded`/`refunded` (`labs/prd-billing.md` phases) | recurring plan **and** one-time lifetime licence | no | `customer.subscription.created/updated/deleted`, `checkout.session.completed`, `payment.failed`, `invoice.*`; raw-body HMAC verified in the connector | open question (`labs/prd-billing.md` "Tax/VAT and invoice ownership") |
| `weisync` | Stripe plugin behind a processor registry (`src/lib/billing/stripe-plugin.ts`), Supabase functions for webhooks | USD only, integer cents (`src/types/billing.ts`) | money refunds: none found; *credit* refunds on failed runs (`supabase/functions/execute-cron/index.ts`) | monthly and yearly subscription, plus metered credits | no | subscription lifecycle through the Supabase function; signature verified there | none found |
| `dhaupin/railyard` | none in code; **subscription tiers stated** (free 3 sites, pro 20, enterprise 100+) | - | - | recurring tiers, entitlement by limit | no | - | - |
| `dhaupin/synmergia` | none in code; **premium currency stated**, in-game and web store/checkout | premium currency **and** money | - | one-time currency packs, in-game **and** web checkout | no | - | - |
| our own dogfood app | none, unnamed | - | - | - | - | - | - |

The grep that found nothing in Railyard and Synmergia is still true: no `stripe`,
`payment`, `billing`, `currency`, `refund` or `subscription` in their PRDs, tasks
or source. But "no code" stopped meaning "no requirements" on 2026-12-22, when the
product owner stated both directly: Railyard sells subscription tiers (free 3
sites, pro 20, enterprise 100+), and Synmergia sells premium currency from an
in-game store and a web store.

That distinction is the reason this section changed shape. A lane with no code
and no stated requirement is not a constraint, and inventing one for it is how a
port gets a field nobody uses. A lane with a stated requirement and no code is a
constraint we cannot check against an implementation, so it is recorded as stated
rather than read, and the model is measured against it on paper.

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

## What the stated lanes add

Neither statement changes the decision below; both sharpen it.

**Railyard's tiers are the grant, with a number attached.** Free, pro and
enterprise are the same entitlement at three limits. The limit is not money and
does not belong in a ledger row: it is a field on the entitlement, and the app
enforces it. The tier name and the limit go in `Grant.metadata`, which is what
`metadata` is for.

**Synmergia is two ledgers, and only one of them is this package.** A currency
pack is bought once, for money, through hosted checkout - one product, one
payment, exactly finding 1 below. Spending the currency afterwards is the app's
own ledger, the same conclusion weisync reached for credits: the meter deducts
and refunds in the app, and only the purchase is money. Two consequences worth
writing down before someone models a wallet here:

- A wallet balance is not a payment, a refund or an order. If it lives in
  `payments`, every currency grant needs a fake payment row, and the ledger stops
  being a record of money that moved.
- In-game purchases may arrive through a platform store rather than a card. The
  grant shape does not care: `paymentId` points at whichever ledger row the
  purchase produced, and the provider is that row's business.

**The web store and the in-game store are one product and one entitlement.** Two
checkout surfaces, one grant. If they diverge, the divergence is in the checkout,
not in what the buyer is entitled to.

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

Shipped in `payments 0.5.0` as `createGrants`, `GrantStore`, `grantConformance`,
`memoryGrantStore()` and `@creadev.org/payments/grant-d1`. The store assigns
`version`, so `Grant` carries one; everything else here is as written.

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
- **Railyard:** whether the tiers are sold as recurring subscriptions (the grant
  supports it) or as one-time annual passes, and whether the site limit is
  enforced by the app or by the provider.
- **Synmergia:** where the wallet lives (it should be the app's store, not this
  ledger), whether in-game purchases go through a platform store, and whether
  currency packs expire. An expiring balance is a policy question, not a ledger
  field.
- **Anyone:** a second lane that needs metered money is the trigger for a usage
  port. One lane is not. Two lanes that need a wallet are the trigger for a
  wallet port - and that is still not this package's ledger.
