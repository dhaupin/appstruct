/**
 * An in-memory `GrantStore` that passes `grantConformance`.
 *
 * It exists so the suite has a reference implementation and so a product can
 * start without a database. It is **not durable**: a restart loses every grant,
 * and a lost grant is a customer who paid and has nothing.
 */

import {
  DuplicateGrantIdError,
  GrantNotFoundError,
  GrantVersionConflictError,
  type Grant,
  type GrantStore,
} from './grant.js';

const clone = <T>(value: T): T => structuredClone(value);

export function memoryGrantStore(): GrantStore {
  const grants = new Map<string, Grant>();

  return {
    async insert(grant: Grant): Promise<void> {
      if (grants.has(grant.id)) throw new DuplicateGrantIdError(grant.id);
      grants.set(grant.id, clone({ ...grant, version: 1 }));
    },

    async get(id: string): Promise<Grant | null> {
      const found = grants.get(id);
      return found ? clone(found) : null;
    },

    async findBySubject(subject: string): Promise<Grant[]> {
      return [...grants.values()]
        .filter((grant) => grant.subject === subject)
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((grant) => clone(grant));
    },

    async update(grant: Omit<Grant, 'version'>, expectedVersion: number): Promise<Grant> {
      const current = grants.get(grant.id);
      if (!current) throw new GrantNotFoundError(grant.id);
      if (current.version !== expectedVersion) {
        throw new GrantVersionConflictError(grant.id, expectedVersion, current.version);
      }
      const next: Grant = clone({ ...grant, version: expectedVersion + 1 });
      grants.set(next.id, next);
      return clone(next);
    },
  };
}
