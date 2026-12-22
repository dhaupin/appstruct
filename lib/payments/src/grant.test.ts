import { describe, expect, it } from 'vitest';
import { grantConformance } from './grant-conformance.js';
import { memoryGrantStore } from './grant-memory.js';
import {
  GrantError,
  GrantNotFoundError,
  InvalidGrantTransitionError,
  createGrants,
  effectiveStatus,
  isEntitled,
  type Grant,
} from './grant.js';

const grantsOver = (now = 1_000) => createGrants({ store: memoryGrantStore(), now: () => now });

describe('one port, three products', () => {
  it('models Gistory pro-monthly, pro-yearly and pro-lifetime with no second store', async () => {
    const grants = grantsOver();

    const monthly = await grants.grant({
      subject: 'user_1',
      kind: 'subscription',
      paymentId: 'pay_monthly',
      periodEnd: 31_000,
      metadata: { plan: 'pro-monthly' },
    });
    const yearly = await grants.grant({
      subject: 'user_1',
      kind: 'subscription',
      paymentId: 'pay_yearly',
      periodEnd: 366_000,
      metadata: { plan: 'pro-yearly' },
    });
    const lifetime = await grants.grant({
      subject: 'user_1',
      kind: 'license',
      paymentId: 'pay_lifetime',
      metadata: { plan: 'pro-lifetime' },
    });

    const held = await grants.forSubject('user_1');
    expect(held.map((grant) => grant.id).sort()).toEqual([monthly.id, yearly.id, lifetime.id].sort());
    expect(held.filter((grant) => grant.kind === 'subscription')).toHaveLength(2);
    expect(held.filter((grant) => grant.kind === 'license')).toHaveLength(1);
    expect(lifetime.periodEnd).toBeUndefined();
    expect(held.every((grant) => grant.version === 1)).toBe(true);
  });

  it('carries a Railyard tier in metadata, with no new field', async () => {
    const grants = grantsOver();
    const pro = await grants.grant({
      subject: 'account_9',
      kind: 'subscription',
      periodEnd: 31_000,
      metadata: { tier: 'pro', sites: '20' },
    });

    const found = (await grants.get(pro.id))!;
    expect(found.metadata).toEqual({ tier: 'pro', sites: '20' });
    expect(found.metadata?.sites).toBe('20');
  });

  it('attaches a Synmergia currency pack to its payment, and keeps the wallet out', async () => {
    const grants = grantsOver();
    const pack = await grants.grant({
      subject: 'player_4',
      kind: 'license',
      paymentId: 'pay_pack',
      metadata: { pack: 'gold', currency: 'USD', coins: '2500' },
    });

    expect(pack.paymentId).toBe('pay_pack');
    // The wallet is the product's store. A grant that grew a balance column
    // would be a wallet this package is now responsible for.
    expect(Object.keys(pack).sort()).toEqual(
      ['id', 'kind', 'metadata', 'paymentId', 'status', 'subject', 'version'].sort(),
    );
  });

  it('grants manually with no payment row', async () => {
    const grants = grantsOver();
    const comped = await grants.grant({ subject: 'user_2', kind: 'license', metadata: { reason: 'support' } });

    expect(comped.paymentId).toBeUndefined();
    expect((await grants.get(comped.id))!.paymentId).toBeUndefined();
  });
});

describe('what a grant refuses', () => {
  it('refuses a subscription with no period end', async () => {
    const grants = grantsOver();
    await expect(grants.grant({ subject: 'user_1', kind: 'subscription' })).rejects.toThrow(/periodEnd/);
  });

  it('refuses a license that is past due', async () => {
    const grants = grantsOver();
    await expect(grants.grant({ subject: 'user_1', kind: 'license', status: 'past_due' })).rejects.toThrow(
      /past_due/,
    );
  });

  it('refuses an empty subject and a non-string metadata value', async () => {
    const grants = grantsOver();
    await expect(grants.grant({ subject: '', kind: 'license' })).rejects.toThrow(/subject/);
    await expect(
      grants.grant({ subject: 'user_1', kind: 'license', metadata: { sites: 20 as unknown as string } }),
    ).rejects.toThrow(/metadata\.sites/);
  });

  it('refuses an unknown kind', async () => {
    const grants = grantsOver();
    await expect(grants.grant({ subject: 'user_1', kind: 'rental' as never })).rejects.toThrow(GrantError);
  });
});

describe('events', () => {
  const activeSubscription = async (grants: ReturnType<typeof grantsOver>) =>
    grants.grant({ subject: 'user_1', kind: 'subscription', periodEnd: 31_000 });

  it('cancels, keeps the period end, and lets access run to it', async () => {
    let now = 1_000;
    const grants = createGrants({ store: memoryGrantStore(), now: () => now });
    const created = await activeSubscription(grants);

    const canceled = await grants.applyEvent({ type: 'cancel', id: created.id });
    expect(canceled.status).toBe('canceled');
    expect(canceled.periodEnd).toBe(31_000);
    expect(canceled.version).toBe(2);

    now = 30_999;
    expect(effectiveStatus(canceled, now)).toBe('canceled');
    expect(isEntitled(canceled, now)).toBe(true);

    now = 31_000;
    expect(effectiveStatus(canceled, now)).toBe('expired');
    expect(isEntitled(canceled, now)).toBe(false);
  });

  it('does not bump the version when an event changes nothing', async () => {
    const grants = grantsOver();
    const created = await activeSubscription(grants);

    const once = await grants.applyEvent({ type: 'cancel', id: created.id });
    const twice = await grants.applyEvent({ type: 'cancel', id: created.id });

    expect(twice.version).toBe(once.version);
    expect(twice.status).toBe('canceled');
  });

  it('renews a subscription to a new period end and back to active', async () => {
    const grants = grantsOver();
    const created = await activeSubscription(grants);
    await grants.applyEvent({ type: 'mark_past_due', id: created.id });

    const renewed = await grants.applyEvent({ type: 'renew', id: created.id, periodEnd: 61_000 });
    expect(renewed.status).toBe('active');
    expect(renewed.periodEnd).toBe(61_000);
  });

  it('refuses to renew a license, which has nothing to renew', async () => {
    const grants = grantsOver();
    const license = await grants.grant({ subject: 'user_1', kind: 'license' });

    await expect(grants.applyEvent({ type: 'renew', id: license.id, periodEnd: 61_000 })).rejects.toThrow(
      InvalidGrantTransitionError,
    );
  });

  it('refuses to mark a license past due', async () => {
    const grants = grantsOver();
    const license = await grants.grant({ subject: 'user_1', kind: 'license' });

    await expect(grants.applyEvent({ type: 'mark_past_due', id: license.id })).rejects.toThrow(
      InvalidGrantTransitionError,
    );
  });

  it('expires, and refuses to cancel what already expired', async () => {
    const grants = grantsOver();
    const created = await activeSubscription(grants);

    const expired = await grants.applyEvent({ type: 'expire', id: created.id });
    expect(expired.status).toBe('expired');

    await expect(grants.applyEvent({ type: 'cancel', id: created.id })).rejects.toThrow(
      InvalidGrantTransitionError,
    );
  });

  it('reactivates a canceled subscription with a new period end', async () => {
    const grants = grantsOver();
    const created = await activeSubscription(grants);
    await grants.applyEvent({ type: 'cancel', id: created.id });

    const again = await grants.applyEvent({ type: 'reactivate', id: created.id, periodEnd: 91_000 });
    expect(again.status).toBe('active');
    expect(again.periodEnd).toBe(91_000);
  });

  it('names the event and the status it could not leave', async () => {
    const grants = grantsOver();
    const created = await activeSubscription(grants);
    await grants.applyEvent({ type: 'cancel', id: created.id });

    let thrown: unknown = null;
    try {
      await grants.applyEvent({ type: 'renew', id: created.id, periodEnd: 61_000 });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(InvalidGrantTransitionError);
    expect((thrown as Error).message).toContain('renew');
    expect((thrown as Error).message).toContain('canceled');
  });

  it('refuses an event for a grant that does not exist', async () => {
    const grants = grantsOver();
    await expect(grants.applyEvent({ type: 'cancel', id: 'grant_missing' })).rejects.toThrow(GrantNotFoundError);
  });

  it('refuses an unknown event type', async () => {
    const grants = grantsOver();
    const created = await activeSubscription(grants);
    await expect(
      grants.applyEvent({ type: 'refund' as never, id: created.id } as never),
    ).rejects.toThrow(/unknown grant event/);
  });
});

describe('effectiveStatus', () => {
  const base: Grant = {
    id: 'g',
    subject: 's',
    kind: 'subscription',
    status: 'active',
    periodEnd: 1_000,
    version: 1,
  };

  it('expires an active grant at its period end, without writing anything', () => {
    expect(effectiveStatus(base, 999)).toBe('active');
    expect(effectiveStatus(base, 1_000)).toBe('expired');
    expect(base.status).toBe('active');
  });

  it('leaves a license with no period end alone', () => {
    expect(effectiveStatus({ ...base, kind: 'license', periodEnd: undefined }, 10 ** 12)).toBe('active');
  });

  it('keeps an already expired grant expired', () => {
    expect(effectiveStatus({ ...base, status: 'expired' }, 0)).toBe('expired');
  });
});

describe('memoryGrantStore', () => {
  for (const testCase of grantConformance(() => memoryGrantStore())) {
    it(testCase.name, () => testCase.run());
  }
});
