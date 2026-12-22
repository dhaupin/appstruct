/**
 * The conformance suite: the store port's contract, as code.
 *
 * It ships with the port so the tenth store inherits the invariants instead of
 * rediscovering them, and so a change to what an existing method means can be
 * caught by a case that fails on the old implementation.
 *
 * No test framework is imported. Each case throws on failure; wrap them in
 * whatever runner the implementing package uses.
 *
 * ```ts
 * for (const testCase of storeConformance(() => myStore())) {
 *   it(testCase.name, () => testCase.run());
 * }
 * ```
 */

import { money } from './money.js';
import {
  DuplicateIdempotencyKeyError,
  DuplicatePaymentIdError,
  RefundExceedsAmountError,
  VersionConflictError,
  type Payment,
  type PaymentStore,
} from './store.js';

export interface ConformanceCase {
  name: string;
  run(): Promise<void>;
}

function check(condition: unknown, message: string): void {
  if (!condition) throw new Error(`conformance: ${message}`);
}

function makePayment(overrides: Partial<Payment> = {}): Payment {
  return {
    id: 'pay_1',
    status: 'created',
    amount: money(1_000, 'USD'),
    refunded: money(0, 'USD'),
    version: 1,
    createdAt: 1_000,
    updatedAt: 1_000,
    idempotencyKey: 'key_1',
    ...overrides,
  };
}

export function storeConformance(
  createStore: () => PaymentStore | Promise<PaymentStore>,
): ConformanceCase[] {
  const cases: Array<{ name: string; run(store: PaymentStore): Promise<void> }> = [
    {
      name: 'stores a payment and reads it back',
      async run(store) {
        const payment = makePayment();
        await store.insert(payment);
        const found = await store.get(payment.id);
        check(found !== null, 'a stored payment must be readable');
        check(found!.status === 'created', `status must round-trip, got ${found!.status}`);
        check(found!.amount.amount === 1_000, 'amount must round-trip');
        check(found!.version === 1, `a new payment is version 1, got ${found!.version}`);
      },
    },
    {
      name: 'returns null for a payment that does not exist',
      async run(store) {
        check((await store.get('nope')) === null, 'an unknown id must read as null');
      },
    },
    {
      name: 'finds a payment by its idempotency key',
      async run(store) {
        const payment = makePayment({ idempotencyKey: 'order-42' });
        await store.insert(payment);
        const found = await store.findByIdempotencyKey('order-42');
        check(found !== null && found.id === payment.id, 'the key must resolve to its payment');
        check((await store.findByIdempotencyKey('order-43')) === null, 'an unused key must read as null');
      },
    },
    {
      name: 'refuses a duplicate idempotency key',
      async run(store) {
        await store.insert(makePayment({ id: 'pay_1', idempotencyKey: 'same' }));
        let rejected = false;
        try {
          await store.insert(makePayment({ id: 'pay_2', idempotencyKey: 'same' }));
        } catch (error) {
          rejected = error instanceof DuplicateIdempotencyKeyError;
        }
        check(rejected, 'a duplicate key must be rejected with DuplicateIdempotencyKeyError');
        check((await store.get('pay_2')) === null, 'the losing insert must not be stored');
      },
    },
    {
      name: 'reports a taken id as a duplicate id, not a duplicate key',
      async run(store) {
        await store.insert(makePayment({ id: 'pay_1', idempotencyKey: 'first' }));
        let rejected: unknown = null;
        try {
          await store.insert(makePayment({ id: 'pay_1', idempotencyKey: 'second' }));
        } catch (error) {
          rejected = error;
        }
        check(
          rejected instanceof DuplicatePaymentIdError,
          `a taken id must be rejected with DuplicatePaymentIdError, got ${String(rejected)}`,
        );
        check(
          !(rejected instanceof DuplicateIdempotencyKeyError),
          'a taken id must not be reported as a duplicate key: the caller would retry forever',
        );
        const stored = (await store.get('pay_1'))!;
        check(stored.idempotencyKey === 'first', 'the losing insert must not overwrite the row');
      },
    },
    {
      name: 'refuses a payment whose refund is larger than its charge',
      async run(store) {
        let rejected: unknown = null;
        try {
          await store.insert(
            makePayment({ refunded: money(1_001, 'USD'), amount: money(1_000, 'USD') }),
          );
        } catch (error) {
          rejected = error;
        }
        check(
          rejected instanceof RefundExceedsAmountError,
          `an over-refund must be rejected with RefundExceedsAmountError, got ${String(rejected)}`,
        );
        check((await store.get('pay_1')) === null, 'the refused payment must not be stored');
      },
    },
    {
      name: 'refuses an update whose refund is larger than its charge',
      async run(store) {
        await store.insert(makePayment());
        const current = (await store.get('pay_1'))!;
        let rejected: unknown = null;
        try {
          await store.update({ ...current, refunded: money(2_000, 'USD') }, current.version);
        } catch (error) {
          rejected = error;
        }
        check(
          rejected instanceof RefundExceedsAmountError,
          `an over-refund on update must be rejected with RefundExceedsAmountError, got ${String(rejected)}`,
        );
        const stored = (await store.get('pay_1'))!;
        check(stored.version === current.version, 'a refused update must not bump the version');
        check(stored.refunded.amount === 0, 'a refused update must not change refunded');
      },
    },
    {
      name: 'lets exactly one of two racing inserts with the same key win',
      async run(store) {
        const results = await Promise.allSettled([
          store.insert(makePayment({ id: 'race_a', idempotencyKey: 'race' })),
          store.insert(makePayment({ id: 'race_b', idempotencyKey: 'race' })),
        ]);
        const fulfilled = results.filter((result) => result.status === 'fulfilled');
        check(fulfilled.length === 1, `exactly one insert may win, got ${fulfilled.length}`);

        const stored = await store.findByIdempotencyKey('race');
        check(stored !== null, 'the winner must be findable by key');
        const loser = stored!.id === 'race_a' ? 'race_b' : 'race_a';
        check((await store.get(loser)) === null, 'the losing insert must not be stored');
      },
    },
    {
      name: 'applies an update at the current version and bumps it',
      async run(store) {
        await store.insert(makePayment());
        const current = (await store.get('pay_1'))!;

        const updated = await store.update({ ...current, status: 'requires_payment' }, current.version);
        check(updated.version === 2, `the store assigns version 2, got ${updated.version}`);
        check(updated.status === 'requires_payment', 'the update must be applied');

        const reread = (await store.get('pay_1'))!;
        check(reread.version === 2, 'the stored record must carry the new version');
      },
    },
    {
      name: 'refuses a stale update and leaves the record alone',
      async run(store) {
        await store.insert(makePayment());
        const current = (await store.get('pay_1'))!;
        await store.update({ ...current, status: 'requires_payment' }, 1);

        let conflicted = false;
        try {
          // A writer that read version 1 and is now late.
          await store.update({ ...current, status: 'canceled' }, 1);
        } catch (error) {
          conflicted = error instanceof VersionConflictError;
        }
        check(conflicted, 'a stale update must be rejected with VersionConflictError');
        check((await store.get('pay_1'))!.status === 'requires_payment', 'the stale write must not be applied');
      },
    },
    {
      name: 'appends ledger entries in order with strictly increasing seq',
      async run(store) {
        await store.insert(makePayment());
        const first = await store.append({ paymentId: 'pay_1', at: 1, type: 'a', data: null });
        const second = await store.append({ paymentId: 'pay_1', at: 2, type: 'b', data: null });
        const third = await store.append({ paymentId: 'pay_1', at: 3, type: 'c', data: null });

        check(first.seq === 1 && second.seq === 2 && third.seq === 3, 'seq must start at 1 and increase by 1');

        const ledger = await store.ledger('pay_1');
        check(ledger.map((entry) => entry.type).join(',') === 'a,b,c', 'the ledger must preserve append order');
        check((await store.ledger('pay_other')).length === 0, 'ledgers are per payment');
      },
    },
    {
      name: 'does not mutate earlier ledger entries when appending',
      async run(store) {
        await store.insert(makePayment());
        const first = await store.append({ paymentId: 'pay_1', at: 1, type: 'a', data: { n: 1 } });
        const snapshot = JSON.stringify(first);

        await store.append({ paymentId: 'pay_1', at: 2, type: 'b', data: null });
        check(JSON.stringify(first) === snapshot, 'an appended entry must never be rewritten');
        check((await store.ledger('pay_1'))[0].type === 'a', 'the first entry must still be first');
      },
    },
  ];

  return cases.map(({ name, run }) => ({
    name,
    run: async () => {
      const store = await createStore();
      await run(store);
    },
  }));
}
