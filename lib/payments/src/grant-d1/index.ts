/**
 * `@creadev.org/payments/grant-d1` - the `GrantStore` over a D1 binding.
 *
 * The same rules as `store-d1`: the DDL is data and never applied on
 * construction, the database is typed structurally so no workers-types are
 * needed, and the port's invariants are enforced where they can be.
 *
 * `GRANT_DDL` carries two shape rules, because a grant that contradicts itself
 * is worse than a missing one:
 *
 *  - a `subscription` has a `period_end`; a `license` may not have one required,
 *  - a `license` is never `past_due`, because nothing is owed on something that
 *    does not renew.
 */

import {
  DuplicateGrantIdError,
  GrantNotFoundError,
  GrantVersionConflictError,
  type Grant,
  type GrantKind,
  type GrantStatus,
  type GrantStore,
} from '../grant.js';
import type { D1Database } from '../store-d1/index.js';

export const GRANT_DDL = `
CREATE TABLE IF NOT EXISTS grants (
  id         TEXT PRIMARY KEY,
  subject    TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('subscription', 'license')),
  status     TEXT NOT NULL CHECK (status IN ('active', 'past_due', 'canceled', 'expired')),
  payment_id TEXT,
  period_end INTEGER,
  metadata   TEXT,
  version    INTEGER NOT NULL,
  CONSTRAINT grants_subscription_has_period CHECK (kind <> 'subscription' OR period_end IS NOT NULL),
  CONSTRAINT grants_license_not_past_due CHECK (kind <> 'license' OR status <> 'past_due')
);
CREATE INDEX IF NOT EXISTS grants_subject_idx ON grants (subject);
`;

interface Row {
  id: string;
  subject: string;
  kind: string;
  status: string;
  payment_id: string | null;
  period_end: number | null;
  metadata: string | null;
  version: number;
}

function toGrant(row: Row): Grant {
  return {
    id: row.id,
    subject: row.subject,
    kind: row.kind as GrantKind,
    status: row.status as GrantStatus,
    version: Number(row.version),
    ...(row.payment_id !== null ? { paymentId: row.payment_id } : {}),
    ...(row.period_end !== null ? { periodEnd: Number(row.period_end) } : {}),
    ...(row.metadata !== null ? { metadata: JSON.parse(row.metadata) as Record<string, string> } : {}),
  };
}

function constraintOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const match = /constraint failed: ([^:\n]+)/i.exec(message);
  return match ? match[1].trim() : '';
}

const SELECT_COLUMNS = 'id, subject, kind, status, payment_id, period_end, metadata, version';

export function createD1GrantStore(db: D1Database): GrantStore {
  return {
    async insert(grant: Grant): Promise<void> {
      try {
        await db
          .prepare(
            `INSERT INTO grants (${SELECT_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            grant.id,
            grant.subject,
            grant.kind,
            grant.status,
            grant.paymentId ?? null,
            grant.periodEnd ?? null,
            grant.metadata ? JSON.stringify(grant.metadata) : null,
            1,
          )
          .run();
      } catch (error) {
        if (constraintOf(error) === 'grants.id') throw new DuplicateGrantIdError(grant.id);
        throw error;
      }
    },

    async get(id: string): Promise<Grant | null> {
      const row = await db.prepare(`SELECT ${SELECT_COLUMNS} FROM grants WHERE id = ?`).bind(id).first<Row>();
      return row ? toGrant(row) : null;
    },

    async findBySubject(subject: string): Promise<Grant[]> {
      const result = await db
        .prepare(`SELECT ${SELECT_COLUMNS} FROM grants WHERE subject = ? ORDER BY id`)
        .bind(subject)
        .all<Row>();
      return (result.results ?? []).map(toGrant);
    },

    async update(grant: Omit<Grant, 'version'>, expectedVersion: number): Promise<Grant> {
      const row = await db
        .prepare(
          `UPDATE grants
              SET subject = ?, kind = ?, status = ?, payment_id = ?, period_end = ?, metadata = ?, version = version + 1
            WHERE id = ? AND version = ?
        RETURNING ${SELECT_COLUMNS}`,
        )
        .bind(
          grant.subject,
          grant.kind,
          grant.status,
          grant.paymentId ?? null,
          grant.periodEnd ?? null,
          grant.metadata ? JSON.stringify(grant.metadata) : null,
          grant.id,
          expectedVersion,
        )
        .first<Row>();

      if (row) return toGrant(row);

      // No row means either the grant is gone or someone else moved it first.
      // Reading the version is what tells the two apart, and a caller acts
      // differently on each: retry the update, or stop.
      const current = await db.prepare('SELECT version FROM grants WHERE id = ?').bind(grant.id).first<{ version: number }>();
      if (!current) throw new GrantNotFoundError(grant.id);
      throw new GrantVersionConflictError(grant.id, expectedVersion, Number(current.version));
    },
  };
}
