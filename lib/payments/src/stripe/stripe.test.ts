import { describe, expect, it } from 'vitest';
import { money } from '../money.js';
import type { Payment } from '../store.js';
import { createStripeConnector } from './connector.js';
import { StripeShapeError, checkoutSessionToSession, stripeEventToPaymentEvents } from './adapter.js';

const payment: Payment = {
  id: 'pay_1',
  status: 'created',
  amount: money(2_500, 'USD'),
  refunded: money(0, 'USD'),
  idempotencyKey: 'order-1',
  version: 1,
  createdAt: 1,
  updatedAt: 1,
};

interface Recorded {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: URLSearchParams;
}

/** A transport that records the request and replays one response. */
function fakeTransport(reply: { status?: number; json?: unknown; text?: string }) {
  const calls: Recorded[] = [];
  const fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>));
    calls.push({
      url,
      method: init.method ?? 'GET',
      headers,
      body: new URLSearchParams(String(init.body ?? '')),
    });
    const status = reply.status ?? 200;
    const body = reply.text ?? JSON.stringify(reply.json ?? {});
    return new Response(body, { status });
  };
  return { fetch, calls };
}

async function signature(secret: string, timestamp: number, payload: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  const signed = await crypto.subtle.sign('HMAC', key, encoder.encode(`${timestamp}.${payload}`));
  const hex = Array.from(new Uint8Array(signed), (b) => b.toString(16).padStart(2, '0')).join('');
  return `t=${timestamp},v1=${hex}`;
}

describe('the Stripe connector', () => {
  it('sends a checkout session that carries the payment id out and back', async () => {
    const transport = fakeTransport({
      json: { id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1', expires_at: 1_700_000_000 },
    });
    const gateway = createStripeConnector({ secretKey: 'sk_test_1', fetch: transport.fetch });

    const session = await gateway.createCheckout({
      payment,
      successUrl: 'https://example.com/ok',
      cancelUrl: 'https://example.com/no',
      metadata: { name: 'Pro plan' },
    });

    expect(session).toEqual({
      providerRef: 'cs_test_1',
      url: 'https://checkout.stripe.com/c/pay/cs_test_1',
      expiresAt: 1_700_000_000_000,
    });

    const call = transport.calls[0];
    expect(call.url).toBe('https://api.stripe.com/v1/checkout/sessions');
    expect(call.method).toBe('POST');
    expect(call.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(call.headers.Authorization).toBe('Bearer sk_test_1');
    expect(call.headers['Idempotency-Key']).toBe('checkout:pay_1');
    expect(call.body.get('mode')).toBe('payment');
    expect(call.body.get('client_reference_id')).toBe('pay_1');
    expect(call.body.get('line_items[0][price_data][unit_amount]')).toBe('2500');
    expect(call.body.get('line_items[0][price_data][currency]')).toBe('usd');
    expect(call.body.get('line_items[0][price_data][product_data][name]')).toBe('Pro plan');
    expect(call.body.get('payment_intent_data[metadata][payment_id]')).toBe('pay_1');
    expect(call.body.get('metadata[payment_id]')).toBe('pay_1');
  });

  it('derives the same idempotency key for the same payment, so a retry collapses', async () => {
    const transport = fakeTransport({ json: { id: 'cs_test_1', url: 'https://example.com/pay' } });
    const gateway = createStripeConnector({ secretKey: 'sk_test_1', fetch: transport.fetch });

    await gateway.createCheckout({ payment });
    await gateway.createCheckout({ payment });

    expect(transport.calls.map((call) => call.headers['Idempotency-Key'])).toEqual([
      'checkout:pay_1',
      'checkout:pay_1',
    ]);
  });

  it('refuses a session with no url instead of returning one', async () => {
    const transport = fakeTransport({ json: { id: 'cs_test_1', url: null } });
    const gateway = createStripeConnector({ secretKey: 'sk_test_1', fetch: transport.fetch });

    await expect(gateway.createCheckout({ payment })).rejects.toThrow(StripeShapeError);
  });

  it('surfaces the provider message and status on a failed call', async () => {
    const transport = fakeTransport({
      status: 402,
      json: { error: { message: 'Your card was declined.' } },
    });
    const gateway = createStripeConnector({ secretKey: 'sk_test_1', fetch: transport.fetch });

    await expect(gateway.createCheckout({ payment })).rejects.toThrow(/Your card was declined/);
  });

  it('opens a portal session without an idempotency key', async () => {
    const transport = fakeTransport({ json: { url: 'https://billing.stripe.com/p/session/1' } });
    const gateway = createStripeConnector({ secretKey: 'sk_test_1', fetch: transport.fetch });

    const portal = await gateway.createPortal({ customerRef: 'cus_1', returnUrl: 'https://example.com/account' });

    expect(portal.url).toBe('https://billing.stripe.com/p/session/1');
    expect(transport.calls[0].url).toBe('https://api.stripe.com/v1/billing_portal/sessions');
    expect(transport.calls[0].body.get('customer')).toBe('cus_1');
    expect(transport.calls[0].headers['Idempotency-Key']).toBeUndefined();
  });

  it('honours an apiBase, so a test or a proxy is not a code change', async () => {
    const transport = fakeTransport({ json: { id: 'cs_1', url: 'https://example.com/pay' } });
    const gateway = createStripeConnector({ secretKey: 'sk_test_1', fetch: transport.fetch, apiBase: 'http://localhost:12111/' });

    await gateway.createCheckout({ payment });

    expect(transport.calls[0].url).toBe('http://localhost:12111/v1/checkout/sessions');
  });
});

describe('the Stripe webhook', () => {
  const secret = 'whsec_test_1';
  const now = () => 1_700_000_000_000;

  const completedSession = JSON.stringify({
    id: 'evt_1',
    type: 'checkout.session.completed',
    created: 1_700_000_000,
    data: {
      object: {
        id: 'cs_test_1',
        client_reference_id: 'pay_1',
        amount_total: 2_500,
        currency: 'usd',
      },
    },
  });

  it('verifies the signature and normalizes the event', async () => {
    const transport = fakeTransport({});
    const gateway = createStripeConnector({ secretKey: 'sk_test_1', webhookSecret: secret, fetch: transport.fetch, now });
    const timestamp = 1_700_000_000;
    const header = await signature(secret, timestamp, completedSession);

    const events = await gateway.verifyWebhook(
      new Request('https://example.com/webhook', {
        method: 'POST',
        headers: { 'Stripe-Signature': header },
        body: completedSession,
      }),
    );

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'payment.succeeded',
      paymentId: 'pay_1',
      providerRef: 'cs_test_1',
      amount: { amount: 2_500, currency: 'USD' },
      id: 'evt_1',
      at: 1_700_000_000_000,
    });
  });

  it('refuses a body the signature does not cover', async () => {
    const transport = fakeTransport({});
    const gateway = createStripeConnector({ secretKey: 'sk_test_1', webhookSecret: secret, fetch: transport.fetch, now });
    const timestamp = 1_700_000_000;
    const header = await signature(secret, timestamp, completedSession);

    await expect(
      gateway.verifyWebhook(
        new Request('https://example.com/webhook', {
          method: 'POST',
          headers: { 'Stripe-Signature': header },
          body: completedSession.replace('2500', '1'),
        }),
      ),
    ).rejects.toThrow(/does not match/);
  });

  it('refuses a signature signed with another secret', async () => {
    const transport = fakeTransport({});
    const gateway = createStripeConnector({ secretKey: 'sk_test_1', webhookSecret: secret, fetch: transport.fetch, now });
    const header = await signature('whsec_other', 1_700_000_000, completedSession);

    await expect(
      gateway.verifyWebhook(
        new Request('https://example.com/webhook', {
          method: 'POST',
          headers: { 'Stripe-Signature': header },
          body: completedSession,
        }),
      ),
    ).rejects.toThrow(/does not match/);
  });

  it('refuses a replayed signature outside the tolerance window', async () => {
    const transport = fakeTransport({});
    const gateway = createStripeConnector({ secretKey: 'sk_test_1', webhookSecret: secret, fetch: transport.fetch, now });
    const header = await signature(secret, 1_600_000_000, completedSession);

    await expect(
      gateway.verifyWebhook(
        new Request('https://example.com/webhook', {
          method: 'POST',
          headers: { 'Stripe-Signature': header },
          body: completedSession,
        }),
      ),
    ).rejects.toThrow(/tolerance/);
  });

  it('refuses a request with no signature and a connector with no secret', async () => {
    const transport = fakeTransport({});
    const gateway = createStripeConnector({ secretKey: 'sk_test_1', webhookSecret: secret, fetch: transport.fetch, now });

    await expect(gateway.verifyWebhook(new Request('https://example.com/webhook', { method: 'POST', body: '{}' }))).rejects.toThrow(
      /no Stripe-Signature header/,
    );

    const noSecret = createStripeConnector({ secretKey: 'sk_test_1', fetch: transport.fetch, now });
    await expect(noSecret.verifyWebhook(new Request('https://example.com/webhook', { method: 'POST', body: '{}' }))).rejects.toThrow(
      /webhookSecret/,
    );
  });

  it('ignores a type it has no opinion about', async () => {
    const payload = JSON.stringify({ id: 'evt_9', type: 'customer.created', data: { object: { id: 'cus_1' } } });
    const transport = fakeTransport({});
    const gateway = createStripeConnector({ secretKey: 'sk_test_1', webhookSecret: secret, fetch: transport.fetch, now });
    const header = await signature(secret, 1_700_000_000, payload);

    const events = await gateway.verifyWebhook(
      new Request('https://example.com/webhook', {
        method: 'POST',
        headers: { 'Stripe-Signature': header },
        body: payload,
      }),
    );

    expect(events).toEqual([]);
  });
});

describe('the Stripe adapter', () => {
  it('refuses a completed session that lost the payment id', () => {
    expect(() =>
      stripeEventToPaymentEvents({
        type: 'checkout.session.completed',
        data: { object: { id: 'cs_1', amount_total: 100, currency: 'usd' } },
      }),
    ).toThrow(/client_reference_id/);
  });

  it('maps a failed intent and a refund onto the ledger vocabulary', () => {
    const failed = stripeEventToPaymentEvents({
      id: 'evt_2',
      type: 'payment_intent.payment_failed',
      created: 1_700_000_000,
      data: { object: { id: 'pi_1', metadata: { payment_id: 'pay_1' }, last_payment_error: { message: 'declined' } } },
    });
    expect(failed[0]).toMatchObject({ type: 'payment.failed', paymentId: 'pay_1', providerRef: 'pi_1', reason: 'declined' });

    const refunded = stripeEventToPaymentEvents({
      type: 'charge.refunded',
      data: { object: { id: 'ch_1', metadata: { payment_id: 'pay_1' }, amount_refunded: 1_000, currency: 'usd' } },
    });
    expect(refunded[0]).toMatchObject({
      type: 'payment.refunded',
      paymentId: 'pay_1',
      amount: { amount: 1_000, currency: 'USD' },
    });
  });

  it('refuses a refund that cannot name its payment', () => {
    expect(() =>
      stripeEventToPaymentEvents({ type: 'charge.refunded', data: { object: { id: 'ch_1', amount_refunded: 100 } } }),
    ).toThrow(/metadata.payment_id/);
  });

  it('requires a url on a session', () => {
    expect(() => checkoutSessionToSession({ id: 'cs_1' })).toThrow(StripeShapeError);
    expect(checkoutSessionToSession({ id: 'cs_1', url: 'https://example.com/pay' })).toEqual({
      providerRef: 'cs_1',
      url: 'https://example.com/pay',
    });
  });
});

describe('the gateway service with Stripe swapped in', () => {
  it('settles a payment end to end, and the same service takes a fake gateway unchanged', async () => {
    const { createPayments } = await import('../payments.js');
    const { memoryStore } = await import('../memory-store.js');

    const transport = fakeTransport({ json: { id: 'cs_live_1', url: 'https://checkout.stripe.com/c/pay/cs_live_1' } });
    const payments = createPayments({
      store: memoryStore(),
      gateway: createStripeConnector({ secretKey: 'sk_test_1', fetch: transport.fetch }),
      now: () => 1_700_000_000_000,
      newId: () => 'pay_live_1',
    });

    const created = await payments.create({ amount: money(2_500, 'USD'), idempotencyKey: 'order-9' });
    const { url, providerRef } = await payments.checkout(created.id, { successUrl: 'https://example.com/ok' });

    expect(url).toBe('https://checkout.stripe.com/c/pay/cs_live_1');
    expect(providerRef).toBe('cs_live_1');
    expect((await payments.get(created.id)).providerRef).toBe('cs_live_1');

    const settled = await payments.applyEvent({
      type: 'payment.succeeded',
      paymentId: created.id,
      providerRef,
      amount: money(2_500, 'USD'),
    });

    expect(settled.status).toBe('succeeded');
    const types = (await payments.ledger(created.id)).map((entry) => (entry as { type: string }).type);
    expect(types).toContain('payment.checkout_opened');
    expect(types[types.length - 1]).toBe('payment.succeeded');

    // The service is the same object shape for a gateway that never dials.
    const offline = createPayments({
      store: memoryStore(),
      gateway: { id: 'manual', capabilities: ['checkout'], createCheckout: async () => ({ providerRef: 'x', url: 'https://example.com/manual' }) },
      newId: () => 'pay_manual',
      now: () => 1,
    });
    const manual = await offline.create({ amount: money(100, 'USD'), idempotencyKey: 'k' });
    expect((await offline.checkout(manual.id)).url).toBe('https://example.com/manual');
  });
});
