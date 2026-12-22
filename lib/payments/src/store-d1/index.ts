/**
 * `@creadev.org/payments/store-d1`
 *
 * The store port over a D1 database. The database is injected and typed
 * structurally, so this module imports no driver: a Cloudflare binding, a
 * `node:sqlite` handle behind a shim, and a test all satisfy the same interface.
 *
 * The port's three promises are the database's job here, not a caller's:
 *
 *  1. `idempotency_key` is `UNIQUE`, so the second insert loses in SQLite rather
 *     than in a read-then-write race between two isolates.
 *  2. `update` is `... WHERE id = ? AND version = ?`, so a stale writer changes
 *     zero rows and is told the version it lost to.
 *  3. `seq` is assigned inside the insert (`MAX(seq) + 1` in the same statement),
 *     which SQLite applies atomically, and the ledger has no update path. The
 *     insert also RETURNs the row, because assigning the seq atomically and then
 *     reading "the latest row" in a second statement hands the caller a seq that
 *     belongs to another event.
 *
 * `D1_DDL` is the schema. It is exported rather than run on import: a store that
 * migrates on construction is a store that can drop a table when two instances
 * start at once.
 *
 * The DDL carries the guarantees, not only the columns. `CHECK (refunded <=
 * amount)` refuses an over-refund a caller could otherwise write straight
 * through the store, and the two triggers make "append-only" true of the
 * database: SQLite has no `REVOKE`, so `BEFORE UPDATE`/`BEFORE DELETE` raising
 * `ABORT` is the equivalent of the `revoke` in `schema.sql`. A table with the
 * right columns and none of the refusals is a table that stores a wrong ledger
 * faithfully.
 */

import type { LedgerEntry, Payment, PaymentStore } from '../store.js';
import {
  DuplicateIdempotencyKeyError,
  DuplicatePaymentIdError,
  PaymentNotFoundError,
  RefundExceedsAmountError,
  VersionConflictError,
} from '../store.js';
import type { PaymentStatus } from '../state.js';

export interface D1Result<T = unknown> {
  results?: T[];
  success?: boolean;
  meta?: { changes?: number; last_row_id?: number };
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result<unknown>>;
}

export interface D1Database {
  prepare(sql: string): D1PreparedStatement;
}

export const D1_DDL = `
CREATE TABLE IF NOT EXISTS payments (
  id              TEXT PRIMARY KEY,
  status          TEXT NOT NULL,
  amount          INTEGER NOT NULL CHECK (amount >= 0),
  currency        TEXT NOT NULL,
  refunded        INTEGER NOT NULL DEFAULT 0 CHECK (refunded >= 0),
  version         INTEGER NOT NULL,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  provider_ref    TEXT,
  metadata        TEXT,
  CONSTRAINT payments_refund_within_amount CHECK (refunded <= amount)
);
CREATE TABLE IF NOT EXISTS payment_ledger (
  payment_id TEXT NOT NULL,
  seq        INTEGER NOT NULL,
  at         INTEGER NOT NULL,
  type       TEXT NOT NULL,
  data       TEXT NOT NULL,
  PRIMARY KEY (payment_id, seq)
);
CREATE TRIGGER IF NOT EXISTS payment_ledger_no_update
BEFORE UPDATE ON payment_ledger
BEGIN
  SELECT RAISE(ABORT, 'payment_ledger is append-only');
END;
CREATE TRIGGER IF NOT EXISTS payment_ledger_no_delete
BEFORE DELETE ON payment_ledger
BEGIN
  SELECT RAISE(ABORT, 'payment_ledger is append-only');
END;
`;

interface Row {
  id: string;
  status: string;
  amount: number;
  currency: string;
  refunded: number;
  version: number;
  created_at: number;
  updated_at: number;
  idempotency_key: string;
  provider_ref: string | null;
  metadata: string | null;
}

const COLUMNS = `id, status, amount, currency, refunded, version, created_at, updated_at, idempotency_key, provider_ref, metadata`;

function toPayment(row: Row): Payment {
  return {
    id: row.id,
    status: row.status as PaymentStatus,
    amount: { amount: row.amount, currency: row.currency },
    refunded: { amount: row.refunded, currency: row.currency },
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    idempotencyKey: row.idempotency_key,
    ...(row.provider_ref === null ? {} : { providerRef: row.provider_ref }),
    ...(row.metadata === null ? {} : { metadata: JSON.parse(row.metadata) as Record<string, string> }),
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Which constraint failed, by name. The message is the only place SQLite names it. */
function constraintOf(error: unknown): string {
  const match = /(?:UNIQUE|CHECK) constraint failed: ([^:\n]+)/i.exec(messageOf(error));
  return match ? match[1].trim() : '';
}

export function createD1Store(db: D1Database): PaymentStore {
  const get = async (id: string): Promise<Payment | null> => {
    const row = await db.prepare(`SELECT ${COLUMNS} FROM payments WHERE id = ?`).bind(id).first<Row>();
    return row ? toPayment(row) : null;
  };

  return {
    async insert(payment) {
      try {
        await db
          .prepare(
            `INSERT INTO payments (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            payment.id,
            payment.status,
            payment.amount.amount,
            payment.amount.currency,
            payment.refunded.amount,
            payment.version,
            payment.createdAt,
            payment.updatedAt,
            payment.idempotencyKey,
            payment.providerRef ?? null,
            payment.metadata ? JSON.stringify(payment.metadata) : null,
          )
          .run();
      } catch (error) {
        // `payments.id` and `payments.idempotency_key` are both UNIQUE, and a
        // caller that retries on the wrong one retries forever: a taken id is
        // its own mistake, not a replayed key.
        const constraint = constraintOf(error);
        if (constraint.endsWith('idempotency_key')) throw new DuplicateIdempotencyKeyError(payment.idempotencyKey);
        if (constraint === 'payments.id') throw new DuplicatePaymentIdError(payment.id);
        if (constraint === 'payments_refund_within_amount') {
          throw new RefundExceedsAmountError(payment.id, payment.refunded.amount, payment.amount.amount);
        }
        throw error;
      }
    },

    get,

    async findByIdempotencyKey(key) {
      const row = await db
        .prepare(`SELECT ${COLUMNS} FROM payments WHERE idempotency_key = ?`)
        .bind(key)
        .first<Row>();
      return row ? toPayment(row) : null;
    },

    async update(payment, expectedVersion) {
      // RETURNING, not a read-back by id: the version is assigned by SQLite, so
      // the row must come from the statement that assigned it. A second SELECT
      // can see a later writer's row and report a version this caller never
      // wrote.
      const row = await db
        .prepare(
          `UPDATE payments
              SET status = ?, amount = ?, currency = ?, refunded = ?, version = version + 1,
                  updated_at = ?, provider_ref = ?, metadata = ?
            WHERE id = ? AND version = ?
          RETURNING ${COLUMNS}`,
        )
        .bind(
          payment.status,
          payment.amount.amount,
          payment.amount.currency,
          payment.refunded.amount,
          payment.updatedAt,
          payment.providerRef ?? null,
          payment.metadata ? JSON.stringify(payment.metadata) : null,
          payment.id,
          expectedVersion,
        )
        .first<Row>()
        .catch((error: unknown) => {
          if (constraintOf(error) === 'payments_refund_within_amount') {
            throw new RefundExceedsAmountError(payment.id, payment.refunded.amount, payment.amount.amount);
          }
          throw error;
        });

      if (!row) {
        const current = await get(payment.id);
        if (!current) throw new PaymentNotFoundError(payment.id);
        throw new VersionConflictError(payment.id, expectedVersion, current.version);
      }
      return toPayment(row);
    },

    async append(entry) {
      // One statement, and it returns the row it wrote. Assigning the seq
      // atomically and then asking for "the latest row" is two statements, and
      // between them another append lands: every caller then reports the last
      // seq, which is a number belonging to someone else's event.
      const row = await db
        .prepare(
          `INSERT INTO payment_ledger (payment_id, seq, at, type, data)
           SELECT ?, COALESCE(MAX(seq), 0) + 1, ?, ?, ? FROM payment_ledger WHERE payment_id = ?
           RETURNING payment_id, seq, at, type, data`,
        )
        .bind(entry.paymentId, entry.at, entry.type, JSON.stringify(entry.data ?? null), entry.paymentId)
        .first<{ payment_id: string; seq: number; at: number; type: string; data: string }>();
      if (!row) throw new PaymentNotFoundError(entry.paymentId);
      return { seq: row.seq, paymentId: row.payment_id, at: row.at, type: row.type, data: JSON.parse(row.data) };
    },

    async ledger(paymentId) {
      const { results = [] } = await db
        .prepare(
          `SELECT payment_id, seq, at, type, data FROM payment_ledger
            WHERE payment_id = ? ORDER BY seq ASC`,
        )
        .bind(paymentId)
        .all<{ payment_id: string; seq: number; at: number; type: string; data: string }>();
      return results.map<LedgerEntry>((row) => ({
        seq: row.seq,
        paymentId: row.payment_id,
        at: row.at,
        type: row.type,
        data: JSON.parse(row.data),
      }));
    },
  };
}
