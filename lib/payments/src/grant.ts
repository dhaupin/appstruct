/**
 * The grant: what a buyer is entitled to, and which payment bought it.
 *
 * The ledger records money. This records entitlement, which is a different
 * question with a different lifetime: a payment is settled once, and a
 * subscription is entitled until its period ends. Keeping them in one row is how
 * a billing system ends up unable to answer "does this user still have pro?".
 *
 * Two kinds, because they fail differently:
 *
 *  - `subscription` renews, so it has a `periodEnd` and can be `past_due`.
 *  - `license` does not renew, so it may have no `periodEnd` at all and cannot
 *    be `past_due`. A lifetime purchase is a license.
 *
 * What is deliberately absent: plan names, limits, prices, provider references.
 * A tier is `metadata: { tier: 'pro', sites: '20' }`, because the package has no
 * business knowing what "pro" means and every product spells it differently.
 *
 * USAGE:
 * ```ts
 * const grants = createGrants({ store: memoryGrantStore() });
 * const grant = await grants.grant({ subject: 'user_1', kind: 'subscription', periodEnd: at, paymentId: 'pay_1' });
 * await grants.applyEvent({ type: 'cancel', id: grant.id });
 * ```
 */

/** Bumped when the port's meaning changes, not when it grows. */
export const GRANT_PORT_VERSION = 1;

export type GrantKind = 'subscription' | 'license';

/**
 * `canceled` is not `expired`. A cancellation stops the renewal and keeps the
 * access until `periodEnd`; expiry is what ends it.
 */
export type GrantStatus = 'active' | 'past_due' | 'canceled' | 'expired';

export interface Grant {
  readonly id: string;
  /** Who is entitled. An account id, a team id, a device id - the package does not care. */
  readonly subject: string;
  readonly kind: GrantKind;
  readonly status: GrantStatus;
  /**
   * The payment that bought it. Optional on purpose: a comp, a manual code or a
   * migration from another system has no payment row, and inventing one would
   * put a lie in the ledger.
   */
  readonly paymentId?: string;
  /** When access ends. Required for a subscription, optional for a license. */
  readonly periodEnd?: number;
  readonly metadata?: Readonly<Record<string, string>>;
  /** Assigned by the store: 1 on insert, `expectedVersion + 1` on update. */
  readonly version: number;
}

export interface GrantStore {
  /** Rejects with `DuplicateGrantIdError` when the id is taken. */
  insert(grant: Grant): Promise<void>;
  get(id: string): Promise<Grant | null>;
  findBySubject(subject: string): Promise<Grant[]>;
  /** Optimistic: rejects with `GrantVersionConflictError` unless the stored version matches. */
  update(grant: Omit<Grant, 'version'>, expectedVersion: number): Promise<Grant>;
}

export class GrantError extends Error {
  readonly code = 'GRANT_ERROR';
  constructor(message: string) {
    super(message);
    this.name = 'GrantError';
  }
}

export class GrantNotFoundError extends Error {
  readonly code = 'GRANT_NOT_FOUND';
  constructor(readonly grantId: string) {
    super(`grant: ${grantId} does not exist`);
    this.name = 'GrantNotFoundError';
  }
}

export class DuplicateGrantIdError extends Error {
  readonly code = 'DUPLICATE_GRANT_ID';
  constructor(readonly grantId: string) {
    super(`grant: id ${grantId} is already stored`);
    this.name = 'DuplicateGrantIdError';
  }
}

export class GrantVersionConflictError extends Error {
  readonly code = 'GRANT_VERSION_CONFLICT';
  constructor(readonly grantId: string, readonly expected: number, readonly actual: number) {
    super(`grant: ${grantId} is at version ${actual}, not ${expected}`);
    this.name = 'GrantVersionConflictError';
  }
}

export class InvalidGrantTransitionError extends Error {
  readonly code = 'INVALID_GRANT_TRANSITION';
  constructor(readonly event: string, readonly from: GrantStatus) {
    super(`grant: cannot ${event} a grant that is ${from}`);
    this.name = 'InvalidGrantTransitionError';
  }
}

/**
 * What the grant means right now, which is not always what `status` says.
 *
 * A canceled subscription keeps its access until `periodEnd`, and an `active`
 * one whose period has passed is no longer active. Nothing is written: a clock
 * is not an event, and a read that mutates a row is a read that can fail.
 */
export function effectiveStatus(grant: Grant, at: number): GrantStatus {
  if (grant.periodEnd === undefined) return grant.status;
  const ended = grant.status === 'active' || grant.status === 'past_due' || grant.status === 'canceled';
  if (ended && at >= grant.periodEnd) return 'expired';
  return grant.status;
}

/** Whether the grant entitles its subject at `at`. Expired and nothing else. */
export function isEntitled(grant: Grant, at: number): boolean {
  return effectiveStatus(grant, at) !== 'expired';
}

export interface GrantInput {
  readonly subject: string;
  readonly kind: GrantKind;
  readonly status?: GrantStatus;
  readonly paymentId?: string;
  readonly periodEnd?: number;
  readonly metadata?: Readonly<Record<string, string>>;
}

export type GrantEvent =
  | { readonly type: 'renew'; readonly id: string; readonly periodEnd: number }
  | { readonly type: 'cancel'; readonly id: string }
  | { readonly type: 'mark_past_due'; readonly id: string }
  | { readonly type: 'expire'; readonly id: string }
  | { readonly type: 'reactivate'; readonly id: string; readonly periodEnd?: number };

export interface GrantsOptions {
  store: GrantStore;
  /** Injected clock, so a test can cross a period end. Defaults to `Date.now`. */
  now?: () => number;
  newId?: () => string;
}

export interface Grants {
  /** Create a grant. The store assigns `version`; this assigns `id`. */
  grant(input: GrantInput): Promise<Grant>;
  /** Move a grant on an event. An event that changes nothing is a no-op. */
  applyEvent(event: GrantEvent): Promise<Grant>;
  get(id: string): Promise<Grant | null>;
  forSubject(subject: string): Promise<Grant[]>;
}

function defaultId(): string {
  const crypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (crypto?.randomUUID) return crypto.randomUUID();
  return `grant_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function assertInput(input: GrantInput): void {
  if (typeof input.subject !== 'string' || input.subject.length === 0) {
    throw new GrantError('a grant needs a subject');
  }
  if (input.kind !== 'subscription' && input.kind !== 'license') {
    throw new GrantError(`unknown grant kind: ${String(input.kind)}`);
  }
  if (input.periodEnd !== undefined && !Number.isFinite(input.periodEnd)) {
    throw new GrantError('periodEnd must be a finite timestamp');
  }
  if (input.kind === 'subscription' && input.periodEnd === undefined) {
    throw new GrantError('a subscription needs a periodEnd: it renews, so it has a period');
  }
  if (input.kind === 'license' && input.status === 'past_due') {
    throw new GrantError('a license cannot be past_due: it does not renew, so nothing is owed on it');
  }
  if (input.paymentId !== undefined && (typeof input.paymentId !== 'string' || input.paymentId.length === 0)) {
    throw new GrantError('paymentId must be a non-empty string when given');
  }
  if (input.metadata) {
    for (const [key, value] of Object.entries(input.metadata)) {
      if (typeof value !== 'string') throw new GrantError(`metadata.${key} must be a string`);
    }
  }
}

interface Transition {
  readonly status: GrantStatus;
  readonly periodEnd?: number;
}

function transitionOf(grant: Grant, event: GrantEvent): Transition {
  switch (event.type) {
    case 'renew':
      if (grant.kind === 'license') throw new InvalidGrantTransitionError('renew', grant.status);
      if (!Number.isFinite(event.periodEnd)) throw new GrantError('renew needs a finite periodEnd');
      if (grant.status === 'canceled') throw new InvalidGrantTransitionError('renew', grant.status);
      return { status: 'active', periodEnd: event.periodEnd };

    case 'cancel':
      if (grant.status === 'expired') throw new InvalidGrantTransitionError('cancel', grant.status);
      return { status: 'canceled', periodEnd: grant.periodEnd };

    case 'mark_past_due':
      if (grant.kind === 'license') throw new InvalidGrantTransitionError('mark past due', grant.status);
      if (grant.status === 'canceled' || grant.status === 'expired') {
        throw new InvalidGrantTransitionError('mark past due', grant.status);
      }
      return { status: 'past_due', periodEnd: grant.periodEnd };

    case 'expire':
      return { status: 'expired', periodEnd: grant.periodEnd };

    case 'reactivate': {
      if (event.periodEnd !== undefined && !Number.isFinite(event.periodEnd)) {
        throw new GrantError('reactivate needs a finite periodEnd when one is given');
      }
      const periodEnd = event.periodEnd ?? grant.periodEnd;
      if (grant.kind === 'subscription' && periodEnd === undefined) {
        throw new GrantError('reactivating a subscription needs a periodEnd');
      }
      return { status: 'active', periodEnd };
    }

    default:
      throw new GrantError(`unknown grant event: ${String((event as { type?: unknown }).type)}`);
  }
}

export function createGrants(options: GrantsOptions): Grants {
  if (!options?.store) throw new GrantError('a store is required');
  const { store } = options;
  const now = options.now ?? Date.now;
  const newId = options.newId ?? defaultId;

  const require = async (id: string): Promise<Grant> => {
    const found = await store.get(id);
    if (!found) throw new GrantNotFoundError(id);
    return found;
  };

  return {
    async grant(input) {
      assertInput(input);
      const id = newId();
      const created: Grant = {
        id,
        subject: input.subject,
        kind: input.kind,
        status: input.status ?? 'active',
        version: 1,
        ...(input.paymentId !== undefined ? { paymentId: input.paymentId } : {}),
        ...(input.periodEnd !== undefined ? { periodEnd: input.periodEnd } : {}),
        ...(input.metadata ? { metadata: { ...input.metadata } } : {}),
      };
      await store.insert(created);
      return created;
    },

    async applyEvent(event) {
      const grant = await require(event.id);
      const next = transitionOf(grant, event);

      // A webhook that arrives twice is normal. An event that changes nothing
      // must not bump the version, or two retries become a conflict.
      if (next.status === grant.status && next.periodEnd === grant.periodEnd) return grant;

      const { version, ...rest } = grant;
      const updated: Omit<Grant, 'version'> = {
        ...rest,
        status: next.status,
        ...(next.periodEnd !== undefined ? { periodEnd: next.periodEnd } : {}),
      };
      return store.update(updated, version);
    },

    get: (id) => store.get(id),

    forSubject: (subject) => store.findBySubject(subject),
  };
}
