/**
 * The conformance suite for `GrantStore`: the port's contract, as code.
 *
 * Same shape as `storeConformance`. No test framework is imported; each case
 * throws on failure, and the implementing package wraps them in its runner.
 *
 * ```ts
 * for (const testCase of grantConformance(() => myGrantStore())) {
 *   it(testCase.name, () => testCase.run());
 * }
 * ```
 */

import {
  DuplicateGrantIdError,
  GrantVersionConflictError,
  type Grant,
  type GrantStore,
} from './grant.js';
import type { ConformanceCase } from './conformance.js';

function check(condition: unknown, message: string): void {
  if (!condition) throw new Error(`grant conformance: ${message}`);
}

function makeGrant(overrides: Partial<Grant> = {}): Grant {
  return {
    id: 'grant_1',
    subject: 'user_1',
    kind: 'subscription',
    status: 'active',
    paymentId: 'pay_1',
    periodEnd: 2_000,
    version: 1,
    ...overrides,
  };
}

export function grantConformance(createStore: () => GrantStore | Promise<GrantStore>): ConformanceCase[] {
  const cases: Array<{ name: string; run(store: GrantStore): Promise<void> }> = [
    {
      name: 'stores a grant and reads it back',
      async run(store) {
        const grant = makeGrant({ metadata: { tier: 'pro', sites: '20' } });
        await store.insert(grant);

        const found = await store.get(grant.id);
        check(found !== null, 'a stored grant must be readable');
        check(found!.kind === 'subscription', `kind must round-trip, got ${found!.kind}`);
        check(found!.status === 'active', `status must round-trip, got ${found!.status}`);
        check(found!.periodEnd === 2_000, `periodEnd must round-trip, got ${found!.periodEnd}`);
        check(found!.metadata?.tier === 'pro', 'metadata must round-trip');
      },
    },
    {
      name: 'stores a manual grant with no payment and no period end',
      async run(store) {
        const grant = makeGrant({ id: 'grant_manual', kind: 'license', periodEnd: undefined, paymentId: undefined });
        await store.insert(grant);

        const found = await store.get('grant_manual');
        check(found !== null, 'a manual grant must be storable');
        check(found!.paymentId === undefined, 'a manual grant must not invent a payment');
        check(found!.periodEnd === undefined, 'a license may have no period end');
      },
    },
    {
      name: 'returns null for a grant that does not exist',
      async run(store) {
        check((await store.get('grant_missing')) === null, 'a missing grant must read as null');
      },
    },
    {
      name: 'refuses a duplicate id',
      async run(store) {
        await store.insert(makeGrant());
        let rejected = false;
        try {
          await store.insert(makeGrant({ subject: 'user_2' }));
        } catch (error) {
          rejected = error instanceof DuplicateGrantIdError;
        }
        check(rejected, 'a duplicate id must be rejected with DuplicateGrantIdError');
        check((await store.get('grant_1'))!.subject === 'user_1', 'the losing insert must not overwrite');
      },
    },
    {
      name: 'finds every grant for a subject, and only that subject',
      async run(store) {
        await store.insert(makeGrant({ id: 'grant_a', subject: 'user_1', kind: 'subscription' }));
        await store.insert(makeGrant({ id: 'grant_b', subject: 'user_1', kind: 'license', periodEnd: undefined }));
        await store.insert(makeGrant({ id: 'grant_c', subject: 'user_2' }));

        const found = await store.findBySubject('user_1');
        check(found.length === 2, `one subject may hold several grants, got ${found.length}`);
        check(
          found.map((grant) => grant.id).sort().join(',') === 'grant_a,grant_b',
          `wrong grants for the subject: ${found.map((grant) => grant.id).join(',')}`,
        );
        check((await store.findBySubject('user_none')).length === 0, 'an unknown subject has no grants');
      },
    },
    {
      name: 'applies an update at the current version and bumps it',
      async run(store) {
        await store.insert(makeGrant());
        const current = (await store.get('grant_1'))!;

        const updated = await store.update({ ...current, status: 'canceled' }, current.version);
        check(updated.version === 2, `the store assigns version 2, got ${updated.version}`);
        check(updated.status === 'canceled', 'the update must be applied');
        check(updated.periodEnd === 2_000, 'a cancellation must keep the period end');

        const stored = (await store.get('grant_1'))!;
        check(stored.version === 2 && stored.status === 'canceled', 'the update must be durable');
      },
    },
    {
      name: 'refuses a stale update and leaves the record alone',
      async run(store) {
        await store.insert(makeGrant());
        const current = (await store.get('grant_1'))!;
        await store.update({ ...current, status: 'past_due' }, current.version);

        let rejected = false;
        try {
          await store.update({ ...current, status: 'canceled' }, current.version);
        } catch (error) {
          rejected = error instanceof GrantVersionConflictError;
        }
        check(rejected, 'a stale update must be rejected with GrantVersionConflictError');
        check((await store.get('grant_1'))!.status === 'past_due', 'the loser must not be applied');
      },
    },
    {
      name: 'lets exactly one of two racing updates at one version win',
      async run(store) {
        await store.insert(makeGrant());
        const current = (await store.get('grant_1'))!;

        const results = await Promise.allSettled([
          store.update({ ...current, status: 'past_due' }, current.version),
          store.update({ ...current, status: 'canceled' }, current.version),
        ]);
        const fulfilled = results.filter((result) => result.status === 'fulfilled');
        check(fulfilled.length === 1, `exactly one update may win, got ${fulfilled.length}`);
        check((await store.get('grant_1'))!.version === 2, 'the winner must leave version 2');
      },
    },
    {
      name: 'does not leak a caller mutation into the stored grant',
      async run(store) {
        const grant = makeGrant({ metadata: { tier: 'pro' } });
        await store.insert(grant);
        const copy = (await store.get('grant_1'))!;
        (copy as { status: string }).status = 'expired';

        check((await store.get('grant_1'))!.status === 'active', 'a read must not alias the stored row');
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
