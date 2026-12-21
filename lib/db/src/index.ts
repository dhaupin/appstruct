/**
 * @creadev.org/db
 *
 * Connections, pooling and transactions. This package owns mechanism and
 * nothing else: it does not know what a table means, and it must not - a
 * payment store is a shape on top of this, not a thing inside it.
 *
 * A driver is injected, never bundled. Postgres, SQLite and a test double are
 * all "something with connect()", so the pool has no dialect and no dependency.
 */

// ============================================================================
// THE PORT
// ============================================================================

export interface QueryResult<Row = Record<string, unknown>> {
  rows: Row[];
  rowCount: number;
}

/**
 * One physical connection. SQL text and parameters, because that is the one
 * shape every driver already has; a driver that is not SQL does not belong
 * behind this port.
 */
export interface Connection {
  query<Row = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<QueryResult<Row>>;
  close(): Promise<void>;
}

/** The only thing a pool needs from a database. */
export interface Driver {
  connect(): Promise<Connection>;
}

// ============================================================================
// TYPES
// ============================================================================

export interface PoolOptions {
  driver: Driver;
  /** Ceiling on physical connections. Default 10. */
  max?: number;
  /** How long a caller waits for a free connection. Default 5000 ms. */
  acquireTimeoutMs?: number;
  /** How long an unused connection is kept. Default 30000 ms; 0 keeps it forever. */
  idleTimeoutMs?: number;
}

export interface PoolStats {
  /** Connections open right now: borrowed plus idle. */
  size: number;
  idle: number;
  borrowed: number;
  /** Callers queued for a connection. */
  waiting: number;
  /** Connections opened since construction. */
  opened: number;
}

export interface Pool {
  query<Row = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<QueryResult<Row>>;
  /** Borrow, run, give back. A connection that throws is closed, not pooled. */
  withConnection<Result>(fn: (connection: Connection) => Promise<Result>): Promise<Result>;
  /** BEGIN, fn, COMMIT; ROLLBACK and rethrow on failure. Do not nest without savepoints. */
  transaction<Result>(fn: (connection: Connection) => Promise<Result>): Promise<Result>;
  stats(): PoolStats;
  /** Refuse new work, close what is idle, wait for what is borrowed. */
  drain(): Promise<void>;
}

/** The pool had no free connection within its acquire timeout. */
export class PoolTimeoutError extends Error {
  readonly code = 'POOL_TIMEOUT';
  constructor(readonly waitedMs: number) {
    super(`db: no connection available after ${waitedMs} ms`);
    this.name = 'PoolTimeoutError';
  }
}

// ============================================================================
// POOL
// ============================================================================

interface Waiter {
  resolve: (connection: Connection) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export function createPool(options: PoolOptions): Pool {
  const { driver } = options;
  const max = options.max ?? 10;
  const acquireTimeoutMs = options.acquireTimeoutMs ?? 5000;
  const idleTimeoutMs = options.idleTimeoutMs ?? 30000;

  if (!driver || typeof driver.connect !== 'function') {
    throw new Error('db: a pool needs a driver with connect()');
  }
  if (!Number.isInteger(max) || max < 1) throw new Error('db: max must be a positive integer');
  if (!Number.isInteger(acquireTimeoutMs) || acquireTimeoutMs < 0) {
    throw new Error('db: acquireTimeoutMs must be a non-negative integer');
  }
  if (!Number.isInteger(idleTimeoutMs) || idleTimeoutMs < 0) {
    throw new Error('db: idleTimeoutMs must be a non-negative integer');
  }

  const idle: Connection[] = [];
  const borrowed = new Set<Connection>();
  const idleTimers = new Map<Connection, ReturnType<typeof setTimeout>>();
  const waiters: Waiter[] = [];
  let opening = 0;
  let opened = 0;
  let closed = false;
  let drained: (() => void) | null = null;

  const forget = (connection: Connection): void => {
    const timer = idleTimers.get(connection);
    if (timer) clearTimeout(timer);
    idleTimers.delete(connection);
  };

  const closeQuietly = async (connection: Connection): Promise<void> => {
    forget(connection);
    try {
      await connection.close();
    } catch {
      // Closing a connection that already failed is not itself a failure.
    }
  };

  const park = (connection: Connection): void => {
    if (closed) {
      void closeQuietly(connection);
      return;
    }
    const waiter = waiters.shift();
    if (waiter) {
      clearTimeout(waiter.timer);
      borrowed.add(connection);
      waiter.resolve(connection);
      return;
    }
    idle.push(connection);
    if (idleTimeoutMs > 0) {
      idleTimers.set(
        connection,
        setTimeout(() => {
          const at = idle.indexOf(connection);
          if (at === -1) return;
          idle.splice(at, 1);
          void closeQuietly(connection);
        }, idleTimeoutMs),
      );
    }
  };

  const discard = async (connection: Connection): Promise<void> => {
    borrowed.delete(connection);
    await closeQuietly(connection);
    if (closed && borrowed.size === 0 && drained) drained();
  };

  const waitForSlot = (): Promise<Connection> =>
    new Promise<Connection>((resolve, reject) => {
      if (closed) {
        reject(new Error('db: pool is drained'));
        return;
      }
      const waiter: Waiter = {
        resolve,
        reject,
        timer: setTimeout(() => {
          const at = waiters.indexOf(waiter);
          if (at !== -1) waiters.splice(at, 1);
          reject(new PoolTimeoutError(acquireTimeoutMs));
        }, acquireTimeoutMs),
      };
      waiters.push(waiter);
    });

  const borrow = async (): Promise<Connection> => {
    if (closed) throw new Error('db: pool is drained');

    const free = idle.shift();
    if (free) {
      forget(free);
      borrowed.add(free);
      return free;
    }

    if (borrowed.size + opening < max) {
      opening += 1;
      try {
        const connection = await driver.connect();
        opened += 1;
        borrowed.add(connection);
        return connection;
      } finally {
        opening -= 1;
      }
    }

    return waitForSlot();
  };

  const release = (connection: Connection): void => {
    borrowed.delete(connection);
    park(connection);
    if (closed && borrowed.size === 0 && drained) drained();
  };

  /** Runs `fn` with a borrowed connection and gives the slot back however it ends. */
  const withConnection = async <Result>(fn: (connection: Connection) => Promise<Result>): Promise<Result> => {
    const connection = await borrow();
    let healthy = true;
    try {
      return await fn(connection);
    } catch (error) {
      // A connection that threw may be mid-protocol. Closing it costs a dial;
      // reusing it costs whatever half-read state it is holding.
      healthy = false;
      throw error;
    } finally {
      if (healthy) release(connection);
      else await discard(connection);
    }
  };

  return {
    query: async (sql, params) => withConnection((connection) => connection.query(sql, params)),

    withConnection,

    transaction: async (fn) => {
      const connection = await borrow();
      let begin = false;
      let settled = false;
      try {
        await connection.query('BEGIN');
        begin = true;
        const result = await fn(connection);
        await connection.query('COMMIT');
        settled = true;
        return result;
      } catch (error) {
        if (begin) {
          try {
            await connection.query('ROLLBACK');
            settled = true;
          } catch {
            // An unrecoverable transaction: closed below, never pooled.
          }
        }
        throw error;
      } finally {
        if (settled) release(connection);
        else await discard(connection);
      }
    },

    stats: () => ({
      size: borrowed.size + idle.length,
      idle: idle.length,
      borrowed: borrowed.size,
      waiting: waiters.length,
      opened,
    }),

    drain: async () => {
      if (closed) return;
      closed = true;
      for (const waiter of waiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.reject(new Error('db: pool is drained'));
      }
      const park = idle.splice(0);
      await Promise.all(park.map(closeQuietly));
      if (borrowed.size > 0) {
        await new Promise<void>((resolve) => {
          drained = resolve;
        });
      }
    },
  };
}
