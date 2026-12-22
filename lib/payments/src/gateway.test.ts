import { describe, expect, it } from 'vitest';
import {
  InvalidTransitionError,
  PaymentError,
  createPayments,
  memoryStore,
  money,
  type CheckoutRequest,
  type Payment,
  type PaymentEvent,
  type PaymentGateway,
  type PaymentStore,
  type Provider,
} from './index';

const USD = 'USD';

function gatewayOf(overrides: Partial<PaymentGateway> = {}) {
  const checkouts: CheckoutRequest[] = [];
  const gateway: PaymentGateway = {
    id: 'test-gateway',
    capabilities: ['checkout', 'portal', 'webhook'],
    createCheckout: async (request) => {
      checkouts.push(request);
      return { providerRef: `cs_test_${checkouts.length}`, url: `https://pay.test/${request.payment.id}` };
    },
    createPortal: async () => ({ url: 'https://portal.test' }),
    verifyWebhook: async () => [],
    ...overrides,
  };
  return { gateway, checkouts };
}

function providerOf(options: { refund?: boolean; refunds?: Provider['refunds'] } = {}) {
  const refundCalls: Array<{ amount: number; idempotencyKey: string }> = [];
  const provider: Provider = {
    charge: async () => ({ providerRef: 'ch_test_1', status: 'succeeded' }),
    refunds: options.refunds,
    ...(options.refund === false
      ? {}
      : {
          refund: async (request) => {
            refundCalls.push({ amount: request.amount.amount, idempotencyKey: request.idempotencyKey });
          },
        }),
  };
  return { provider, refundCalls };
}

function setup(
  options: { gateway?: PaymentGateway; provider?: Provider; store?: PaymentStore } = {},
) {
  const store = options.store ?? memoryStore();
  const gateway = gatewayOf();
  let clock = 1_000;
  let counter = 0;
  const payments = createPayments({
    store,
    provider: options.provider ?? providerOf().provider,
    gateway: options.gateway ?? gateway.gateway,
    now: () => (clock += 1),
    newId: () => `pay_${++counter}`,
  });
  return { store, payments, gateway };
}

async function checkoutPayment(payments: ReturnType<typeof setup>['payments']): Promise<Payment> {
  const created = await payments.create({ amount: money(2_000, USD), idempotencyKey: 'order-1' });
  const result = await payments.checkout(created.id);
  return result.payment;
}

function event(payment: Payment, type: PaymentEvent['type'], extra: Partial<PaymentEvent> = {}): PaymentEvent {
  return { type, paymentId: payment.id, providerRef: payment.providerRef ?? 'cs_test_1', ...extra };
}

describe('checkout', () => {
  it('records the intent, then the session, without moving to processing', async () => {
    const { payments, store, gateway } = setup();
    const created = await payments.create({ amount: money(2_000, USD), idempotencyKey: 'order-1' });

    const result = await payments.checkout(created.id, { successUrl: 'https://app.test/ok' });

    expect(result.url).toBe('https://pay.test/pay_1');
    expect(result.providerRef).toBe('cs_test_1');
    expect(result.payment.status).toBe('requires_payment');
    expect(result.payment.providerRef).toBe('cs_test_1');
    expect(gateway.checkouts[0].successUrl).toBe('https://app.test/ok');

    const ledger = await store.ledger(created.id);
    expect(ledger.map((entry) => entry.type)).toEqual([
      'payment.created',
      'payment.checkout_opened',
      'payment.checkout_created',
    ]);
  });

  it('refuses without a gateway that can create a checkout', async () => {
    const payments = createPayments({ store: memoryStore() });
    const created = await payments.create({ amount: money(2_000, USD), idempotencyKey: 'order-1' });

    await expect(payments.checkout(created.id)).rejects.toThrow(PaymentError);
  });

  it('refuses a gateway that returns no url', async () => {
    const broken = gatewayOf({
      createCheckout: async () => ({ providerRef: 'cs_x', url: '' }),
    });
    const { payments } = setup({ gateway: broken.gateway });
    const created = await payments.create({ amount: money(2_000, USD), idempotencyKey: 'order-1' });

    await expect(payments.checkout(created.id)).rejects.toThrow(/no url and providerRef/);
  });

  it('refuses to open a checkout on a payment that is already settled', async () => {
    const { payments } = setup();
    const opened = await checkoutPayment(payments);
    await payments.applyEvent(event(opened, 'payment.succeeded'));

    await expect(payments.checkout(opened.id)).rejects.toThrow(InvalidTransitionError);
  });
});

describe('applyEvent', () => {
  it('settles a hosted checkout straight to succeeded', async () => {
    const { payments, store } = setup();
    const opened = await checkoutPayment(payments);

    const settled = await payments.applyEvent(event(opened, 'payment.succeeded'));

    expect(settled.status).toBe('succeeded');
    expect(settled.providerRef).toBe('cs_test_1');
    expect((await store.ledger(opened.id)).at(-1)?.type).toBe('payment.succeeded');
  });

  it('replays a duplicated event without a second ledger entry', async () => {
    const { payments, store } = setup();
    const opened = await checkoutPayment(payments);
    const settled = await payments.applyEvent(event(opened, 'payment.succeeded'));
    const before = (await store.ledger(opened.id)).length;

    const again = await payments.applyEvent(event(settled, 'payment.succeeded'));

    expect(again.version).toBe(settled.version);
    expect((await store.ledger(opened.id)).length).toBe(before);
  });

  it('fails a payment from processing and keeps the reason', async () => {
    const { payments, store } = setup();
    const created = await payments.create({ amount: money(2_000, USD), idempotencyKey: 'order-1' });
    const processing = await payments.applyEvent(event({ ...created, providerRef: 'pi_1' }, 'payment.processing'));

    const failed = await payments.applyEvent(
      event(processing, 'payment.failed', { reason: 'card_declined' }),
    );

    expect(failed.status).toBe('failed');
    const last = (await store.ledger(created.id)).at(-1);
    expect((last?.data as { reason?: string }).reason).toBe('card_declined');
  });

  it('refuses an event whose providerRef belongs to another payment', async () => {
    const { payments } = setup();
    const opened = await checkoutPayment(payments);

    await expect(
      payments.applyEvent(event(opened, 'payment.succeeded', { providerRef: 'cs_someone_else' })),
    ).rejects.toThrow(/does not belong/);
  });

  it('refuses an event without the payment id it must round-trip', async () => {
    const { payments } = setup();

    await expect(
      payments.applyEvent({ type: 'payment.succeeded', providerRef: 'cs_1' } as PaymentEvent),
    ).rejects.toThrow(/paymentId/);
  });

  it('refuses an unknown event type', async () => {
    const { payments } = setup();
    const opened = await checkoutPayment(payments);

    await expect(
      payments.applyEvent(event(opened, 'payment.exploded' as PaymentEvent['type'])),
    ).rejects.toThrow(/unknown event type/);
  });

  it('applies a provider-initiated partial refund, then the rest', async () => {
    const { payments } = setup();
    const opened = await checkoutPayment(payments);
    const settled = await payments.applyEvent(event(opened, 'payment.succeeded'));

    const partial = await payments.applyEvent(
      event(settled, 'payment.refunded', { amount: money(500, USD) }),
    );
    expect(partial.status).toBe('partially_refunded');
    expect(partial.refunded.amount).toBe(500);

    const rest = await payments.applyEvent(event(partial, 'payment.refunded'));
    expect(rest.status).toBe('refunded');
    expect(rest.refunded.amount).toBe(2_000);
  });

  it('refuses a refund event larger than the payment', async () => {
    const { payments } = setup();
    const opened = await checkoutPayment(payments);
    const settled = await payments.applyEvent(event(opened, 'payment.succeeded'));

    await expect(
      payments.applyEvent(event(settled, 'payment.refunded', { amount: money(9_000, USD) })),
    ).rejects.toThrow(/exceeds/);
  });

  it('refuses to settle a payment that never opened a checkout', async () => {
    const { payments } = setup();
    const created = await payments.create({ amount: money(2_000, USD), idempotencyKey: 'order-1' });

    await expect(payments.applyEvent(event(created, 'payment.succeeded'))).rejects.toThrow(
      InvalidTransitionError,
    );
  });
});

describe('refund safety', () => {
  it('refuses a refund when the provider has no refund path, and records nothing', async () => {
    const { provider } = providerOf({ refund: false });
    const { payments, store } = setup({ provider });
    const created = await payments.create({ amount: money(2_000, USD), idempotencyKey: 'order-1' });
    const charged = await payments.charge(created.id);
    const before = (await store.ledger(created.id)).length;

    await expect(
      payments.refund(charged.id, { idempotencyKey: 'refund-1' }),
    ).rejects.toThrow(/cannot refund/);

    expect((await payments.get(charged.id)).status).toBe('succeeded');
    expect((await payments.get(charged.id)).refunded.amount).toBe(0);
    expect((await store.ledger(created.id)).length).toBe(before);
  });

  it('records a manual refund when the provider says it settles outside the API', async () => {
    const { provider, refundCalls } = providerOf({ refund: false, refunds: 'manual' });
    const { payments, store } = setup({ provider });
    const created = await payments.create({ amount: money(2_000, USD), idempotencyKey: 'order-1' });
    const charged = await payments.charge(created.id);

    const refunded = await payments.refund(charged.id, { idempotencyKey: 'refund-1' });

    expect(refunded.status).toBe('refunded');
    expect(refundCalls).toHaveLength(0);
    const last = (await store.ledger(created.id)).at(-1);
    expect((last?.data as { manual?: boolean }).manual).toBe(true);
    expect((last?.data as { refundKey?: string }).refundKey).toBe('refund-1');
  });

  it('refuses to start when refunds: "api" has no implementation', () => {
    const { provider } = providerOf({ refund: false, refunds: 'api' });

    expect(() => createPayments({ store: memoryStore(), provider })).toThrow(/needs a refund/);
  });

  it('replays a retried refund instead of applying it twice', async () => {
    const { provider, refundCalls } = providerOf();
    const { payments, store } = setup({ provider });
    const created = await payments.create({ amount: money(2_000, USD), idempotencyKey: 'order-1' });
    const charged = await payments.charge(created.id);

    const first = await payments.refund(charged.id, { amount: money(500, USD), idempotencyKey: 'refund-1' });
    const retry = await payments.refund(charged.id, { amount: money(500, USD), idempotencyKey: 'refund-1' });

    expect(first.refunded.amount).toBe(500);
    expect(retry.refunded.amount).toBe(500);
    expect(retry.version).toBe(first.version);
    expect(refundCalls).toHaveLength(1);
    const refundEntries = (await store.ledger(created.id)).filter((entry) =>
      entry.type.startsWith('payment.partially_refunded') || entry.type === 'payment.refunded',
    );
    expect(refundEntries).toHaveLength(1);
  });

  it('lets a different key refund the remainder but never past the amount', async () => {
    const { payments } = setup();
    const created = await payments.create({ amount: money(2_000, USD), idempotencyKey: 'order-1' });
    const charged = await payments.charge(created.id);

    await payments.refund(charged.id, { amount: money(1_500, USD), idempotencyKey: 'refund-1' });

    await expect(
      payments.refund(charged.id, { amount: money(1_500, USD), idempotencyKey: 'refund-2' }),
    ).rejects.toThrow(/exceeds/);

    const rest = await payments.refund(charged.id, { amount: money(500, USD), idempotencyKey: 'refund-3' });
    expect(rest.status).toBe('refunded');
  });

  it('requires a refund key', async () => {
    const { payments } = setup();
    const created = await payments.create({ amount: money(2_000, USD), idempotencyKey: 'order-1' });
    const charged = await payments.charge(created.id);

    await expect(payments.refund(charged.id, {} as { idempotencyKey: string })).rejects.toThrow(
      /idempotency key is required/,
    );
  });
});
