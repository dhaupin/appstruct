import { describe, expect, it } from 'vitest';
import {
  InvalidTransitionError,
  PaymentError,
  PaymentNotFoundError,
  createPayments,
  memoryStore,
  money,
  type ChargeRequest,
  type Money,
  type Provider,
} from './index';

function probeProvider(result: { status?: 'succeeded' | 'failed'; reason?: string } = {}) {
  const charges: ChargeRequest[] = [];
  const refunds: Money[] = [];
  const provider: Provider = {
    charge: async (request) => {
      charges.push(request);
      return { providerRef: 'ch_test_1', status: result.status ?? 'succeeded', reason: result.reason };
    },
    refund: async (request) => {
      refunds.push(request.amount);
    },
  };
  return { provider, charges, refunds };
}

function setup(providerResult: { status?: 'succeeded' | 'failed' } = {}) {
  const store = memoryStore();
  const probe = probeProvider(providerResult);
  let clock = 1_000;
  let counter = 0;
  const payments = createPayments({
    store,
    provider: probe.provider,
    now: () => (clock += 1),
    newId: () => `pay_${++counter}`,
  });
  return { store, payments, probe };
}

describe('create', () => {
  it('is idempotent by key', async () => {
    const { store, payments } = setup();
    const first = await payments.create({ amount: money(1_000, 'USD'), idempotencyKey: 'order-1' });
    const second = await payments.create({ amount: money(1_000, 'USD'), idempotencyKey: 'order-1' });

    expect(second.id).toBe(first.id);
    expect(second.status).toBe('created');
    expect(await store.findByIdempotencyKey('order-1')).not.toBeNull();
    expect((await payments.ledger(first.id)).length).toBe(1);
  });

  it('resolves two concurrent creates to one payment', async () => {
    const { payments } = setup();
    const [a, b] = await Promise.all([
      payments.create({ amount: money(500, 'USD'), idempotencyKey: 'race' }),
      payments.create({ amount: money(500, 'USD'), idempotencyKey: 'race' }),
    ]);
    expect(a.id).toBe(b.id);
  });

  it('requires a key', async () => {
    const { payments } = setup();
    await expect(payments.create({ amount: money(100, 'USD'), idempotencyKey: '' })).rejects.toThrow(PaymentError);
  });
});

describe('charge', () => {
  it('records processing before the provider call, then succeeded', async () => {
    const { payments, probe, store } = setup();
    const created = await payments.create({ amount: money(1_000, 'USD'), idempotencyKey: 'o1' });
    const charged = await payments.charge(created.id);

    expect(charged.status).toBe('succeeded');
    expect(charged.providerRef).toBe('ch_test_1');
    expect(charged.version).toBe(3);
    expect(probe.charges).toHaveLength(1);

    const ledger = await store.ledger(created.id);
    expect(ledger.map((entry) => entry.type)).toEqual([
      'payment.created',
      'payment.processing',
      'payment.succeeded',
    ]);
  });

  it('ends in failed when the provider says so', async () => {
    const { payments } = setup({ status: 'failed' });
    const created = await payments.create({ amount: money(1_000, 'USD'), idempotencyKey: 'o1' });
    const charged = await payments.charge(created.id);

    expect(charged.status).toBe('failed');
    expect(charged.providerRef).toBe('ch_test_1');
  });

  it('refuses a second charge of a succeeded payment', async () => {
    const { payments } = setup();
    const created = await payments.create({ amount: money(1_000, 'USD'), idempotencyKey: 'o1' });
    await payments.charge(created.id);

    await expect(payments.charge(created.id)).rejects.toBeInstanceOf(InvalidTransitionError);
  });

  it('refuses to charge without a provider', async () => {
    const payments = createPayments({ store: memoryStore() });
    const created = await payments.create({ amount: money(100, 'USD'), idempotencyKey: 'o1' });
    await expect(payments.charge(created.id)).rejects.toThrow(/requires a provider/);
  });
});

describe('refund', () => {
  it('handles a partial refund, then the rest', async () => {
    const { payments, store, probe } = setup();
    const created = await payments.create({ amount: money(1_000, 'USD'), idempotencyKey: 'o1' });
    await payments.charge(created.id);

    const partial = await payments.refund(created.id, {
      amount: money(400, 'USD'),
      idempotencyKey: 'r1',
    });
    expect(partial.status).toBe('partially_refunded');
    expect(partial.refunded).toEqual({ amount: 400, currency: 'USD' });

    const rest = await payments.refund(created.id, {
      amount: money(600, 'USD'),
      idempotencyKey: 'r2',
    });
    expect(rest.status).toBe('refunded');
    expect(rest.refunded).toEqual({ amount: 1_000, currency: 'USD' });

    expect(probe.refunds).toEqual([
      { amount: 400, currency: 'USD' },
      { amount: 600, currency: 'USD' },
    ]);
    const ledger = await store.ledger(created.id);
    expect(ledger.map((entry) => entry.type)).toContain('payment.partially_refunded');
    expect(ledger.map((entry) => entry.type)).toContain('payment.refunded');
  });

  it('refunds the whole amount when none is given', async () => {
    const { payments } = setup();
    const created = await payments.create({ amount: money(750, 'USD'), idempotencyKey: 'o1' });
    await payments.charge(created.id);

    const refunded = await payments.refund(created.id, { idempotencyKey: 'r1' });
    expect(refunded.status).toBe('refunded');
    expect(refunded.refunded.amount).toBe(750);
  });

  it('refuses more than is left, and changes nothing', async () => {
    const { payments, probe } = setup();
    const created = await payments.create({ amount: money(1_000, 'USD'), idempotencyKey: 'o1' });
    await payments.charge(created.id);

    await expect(
      payments.refund(created.id, { amount: money(1_001, 'USD'), idempotencyKey: 'r1' }),
    ).rejects.toThrow(/exceeds/);

    expect(probe.refunds).toHaveLength(0);
    expect((await payments.get(created.id)).status).toBe('succeeded');
  });

  it('refuses a zero refund and a wrong currency', async () => {
    const { payments } = setup();
    const created = await payments.create({ amount: money(1_000, 'USD'), idempotencyKey: 'o1' });
    await payments.charge(created.id);

    await expect(payments.refund(created.id, { amount: money(0, 'USD'), idempotencyKey: 'r1' })).rejects.toThrow(
      /greater than zero/,
    );
    await expect(payments.refund(created.id, { amount: money(10, 'EUR'), idempotencyKey: 'r2' })).rejects.toThrow(
      /cannot refund EUR/,
    );
  });

  it('refuses a refund before the payment succeeded', async () => {
    const { payments } = setup();
    const created = await payments.create({ amount: money(1_000, 'USD'), idempotencyKey: 'o1' });
    await expect(payments.refund(created.id, { idempotencyKey: 'r1' })).rejects.toBeInstanceOf(
      InvalidTransitionError,
    );
  });
});

describe('cancel and lookup', () => {
  it('cancels an unpaid payment', async () => {
    const { payments } = setup();
    const created = await payments.create({ amount: money(100, 'USD'), idempotencyKey: 'o1' });
    expect((await payments.cancel(created.id)).status).toBe('canceled');
  });

  it('refuses to cancel a paid one', async () => {
    const { payments } = setup();
    const created = await payments.create({ amount: money(100, 'USD'), idempotencyKey: 'o1' });
    await payments.charge(created.id);
    await expect(payments.cancel(created.id)).rejects.toBeInstanceOf(InvalidTransitionError);
  });

  it('reports a missing payment by id', async () => {
    const { payments } = setup();
    await expect(payments.get('nope')).rejects.toBeInstanceOf(PaymentNotFoundError);
    await expect(payments.charge('nope')).rejects.toBeInstanceOf(PaymentNotFoundError);
  });
});
