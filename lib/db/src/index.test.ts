import { describe, it, expect } from 'vitest';
import { createPool, PoolTimeoutError, type Connection, type Driver } from './index';

interface Failure {
  sql?: string;
}

/**
 * A driver that implements the port. It is not a mock of the pool's
 * collaborators: it is the second implementation the port exists to allow, and
 * it records what the pool actually asked of it.
 */
function probeDriver(options: { delayMs?: number; failures?: Failure[] } = {}) {
  const log: string[] = [];
  const closed: number[] = [];
  let connects = 0;
  let inFlight = 0;
  let peak = 0;

  const driver: Driver = {
    connect: async () => {
      const id = ++connects;
      const connection: Connection = {
        query: async (sql, params) => {
          log.push(`${sql}|${JSON.stringify(params ?? null)}`);
          inFlight += 1;
          peak = Math.max(peak, inFlight);
          try {
            if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
            const failure = options.failures?.find((candidate) => candidate.sql === sql);
            if (failure) throw new Error(`driver failed: ${sql}`);
            return { rows: [{ connection: id }], rowCount: 1 };
          } finally {
            inFlight -= 1;
          }
        },
        close: async () => {
          closed.push(id);
        },
      };
      return connection;
    },
  };

  return { driver, log, closed, connects: () => connects, peak: () => peak };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the pool', () => {
  it('runs a query through the driver and returns its rows', async () => {
    const probe = probeDriver();
    const pool = createPool({ driver: probe.driver });

    const result = await pool.query<{ connection: number }>('SELECT 1', [7]);
    expect(result.rows).toEqual([{ connection: 1 }]);
    expect(probe.log).toEqual(['SELECT 1|[7]']);
  });

  it('reuses an idle connection instead of dialling twice', async () => {
    const probe = probeDriver();
    const pool = createPool({ driver: probe.driver });

    await pool.query('SELECT 1');
    await pool.query('SELECT 2');

    expect(probe.connects()).toBe(1);
    expect(pool.stats()).toMatchObject({ size: 1, idle: 1, borrowed: 0, opened: 1 });
  });

  it('opens no more than max and queues the rest', async () => {
    const probe = probeDriver({ delayMs: 5 });
    const pool = createPool({ driver: probe.driver, max: 2 });

    const running = Array.from({ length: 6 }, (_, i) => pool.query(`SELECT ${i}`));
    const results = await Promise.all(running);

    expect(results).toHaveLength(6);
    expect(probe.connects()).toBe(2);
    expect(probe.peak()).toBe(2);
  });

  it('times out a waiter instead of queueing it forever', async () => {
    const probe = probeDriver();
    const pool = createPool({ driver: probe.driver, max: 1, acquireTimeoutMs: 20 });

    let release: () => void = () => {};
    const holding = pool.withConnection(() => new Promise<void>((resolve) => { release = resolve; }));
    await tick();

    const blocked = pool.query('SELECT 1');
    await expect(blocked).rejects.toBeInstanceOf(PoolTimeoutError);
    await expect(blocked).rejects.toMatchObject({ code: 'POOL_TIMEOUT' });
    expect(pool.stats().waiting).toBe(0);

    release();
    await holding;
  });

  it('refuses a configuration it cannot honour', () => {
    const probe = probeDriver();
    expect(() => createPool({ driver: probe.driver, max: 0 })).toThrow(/positive integer/);
    expect(() => createPool({ driver: probe.driver, acquireTimeoutMs: -1 })).toThrow(/non-negative/);
    expect(() => createPool({ driver: {} as Driver })).toThrow(/needs a driver/);
  });
});

describe('transactions', () => {
  it('commits what the callback returned', async () => {
    const probe = probeDriver();
    const pool = createPool({ driver: probe.driver });

    const value = await pool.transaction(async (connection) => {
      await connection.query('INSERT INTO t VALUES ($1)', ['a']);
      return 'done';
    });

    expect(value).toBe('done');
    expect(probe.log).toEqual(['BEGIN|null', 'INSERT INTO t VALUES ($1)|["a"]', 'COMMIT|null']);
    expect(pool.stats().borrowed).toBe(0);
  });

  it('rolls back and rethrows the caller error, then keeps the connection', async () => {
    const probe = probeDriver();
    const pool = createPool({ driver: probe.driver });

    await expect(
      pool.transaction(async (connection) => {
        await connection.query('INSERT INTO t VALUES ($1)', ['a']);
        throw new Error('application said no');
      }),
    ).rejects.toThrow('application said no');

    expect(probe.log).toEqual(['BEGIN|null', 'INSERT INTO t VALUES ($1)|["a"]', 'ROLLBACK|null']);
    expect(probe.closed).toEqual([]);

    await pool.query('SELECT 1');
    expect(probe.connects()).toBe(1);
  });

  it('closes a connection whose rollback failed rather than pooling it', async () => {
    const probe = probeDriver({ failures: [{ sql: 'ROLLBACK' }] });
    const pool = createPool({ driver: probe.driver });

    await expect(
      pool.transaction(async (connection) => {
        await connection.query('INSERT INTO t VALUES ($1)', ['a']);
        throw new Error('application said no');
      }),
    ).rejects.toThrow('application said no');

    expect(probe.closed).toEqual([1]);
    await pool.query('SELECT 1');
    expect(probe.connects()).toBe(2);
  });

  it('closes a connection that the transaction could not even open', async () => {
    const probe = probeDriver({ failures: [{ sql: 'BEGIN' }] });
    const pool = createPool({ driver: probe.driver });

    await expect(pool.transaction(async () => 'never')).rejects.toThrow(/BEGIN/);
    expect(probe.closed).toEqual([1]);
  });
});

describe('connection hygiene', () => {
  it('closes a connection that threw instead of handing it to the next caller', async () => {
    const probe = probeDriver({ failures: [{ sql: 'SELECT broken' }] });
    const pool = createPool({ driver: probe.driver });

    await expect(pool.query('SELECT broken')).rejects.toThrow(/SELECT broken/);
    expect(probe.closed).toEqual([1]);

    await pool.query('SELECT 1');
    expect(probe.connects()).toBe(2);
  });

  it('drains: refuses new work, closes idle, waits for borrowed', async () => {
    const probe = probeDriver();
    const pool = createPool({ driver: probe.driver, max: 2 });

    await pool.query('SELECT 1');

    let release: () => void = () => {};
    const holding = pool.withConnection(() => new Promise<void>((resolve) => { release = resolve; }));
    await tick();

    const draining = pool.drain();
    await tick();
    expect(pool.stats().borrowed).toBe(1);

    release();
    await holding;
    await draining;

    // One physical connection served both calls, so one close.
    expect(probe.closed).toEqual([1]);
    expect(pool.stats()).toMatchObject({ size: 0, idle: 0, borrowed: 0, waiting: 0 });
    await expect(pool.query('SELECT 1')).rejects.toThrow(/drained/);
  });

  it('rejects a waiter when the pool drains under it', async () => {
    const probe = probeDriver();
    const pool = createPool({ driver: probe.driver, max: 1 });

    let release: () => void = () => {};
    const holding = pool.withConnection(() => new Promise<void>((resolve) => { release = resolve; }));
    await tick();

    const waiting = pool.query('SELECT 1');
    const draining = pool.drain();

    await expect(waiting).rejects.toThrow(/drained/);
    release();
    await holding;
    await draining;
  });
});
