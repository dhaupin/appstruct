import { describe, it, expect, vi } from 'vitest';
import { createLogger, isLevelEnabled } from '../src/index';
import { createConsoleSink, createMemorySink } from '../src/sink';
import { REDACTED } from '../src/redact';
import type { LogEntry } from '../src/index';

const fixed = () => 1_766_000_000_000;

describe('isLevelEnabled', () => {
  it('orders the levels and never emits silent', () => {
    expect(isLevelEnabled('debug', 'info')).toBe(false);
    expect(isLevelEnabled('info', 'info')).toBe(true);
    expect(isLevelEnabled('error', 'warn')).toBe(true);
    expect(isLevelEnabled('error', 'silent')).toBe(false);
    expect(isLevelEnabled('silent', 'debug')).toBe(false);
  });
});

describe('createLogger', () => {
  it('writes an entry with a fixed shape', () => {
    const memory = createMemorySink();
    const log = createLogger({ level: 'debug', sink: memory.sink, now: fixed });

    log.info('hello', { a: 1 });

    expect(memory.last()).toEqual({ level: 'info', time: fixed(), msg: 'hello', data: { a: 1 } });
  });

  it('drops a call below the threshold without touching the data', () => {
    const sink = vi.fn();
    const hostile = new Proxy({}, { ownKeys: () => { throw new Error('walked'); } });
    const log = createLogger({ level: 'warn', sink });

    log.debug('quiet', hostile);

    expect(sink).not.toHaveBeenCalled();
  });

  it('writes nothing at all when silent', () => {
    const sink = vi.fn();
    const log = createLogger({ level: 'silent', sink });

    log.error('still nothing');

    expect(sink).not.toHaveBeenCalled();
    expect(log.isEnabled('error')).toBe(false);
  });

  it('refuses a level that is not a level', () => {
    // @ts-expect-error a typo must fail at construction, not silence the logger
    expect(() => createLogger({ level: 'verbose' })).toThrow(RangeError);
  });

  it('refuses inherited object keys as levels', () => {
    for (const level of ['toString', 'constructor', '__proto__']) {
      // @ts-expect-error a prototype key is not a logging level
      expect(() => createLogger({ level })).toThrow(RangeError);
    }
  });

  it('redacts the message as well as the fields', () => {
    const memory = createMemorySink();
    const log = createLogger({ sink: memory.sink, now: fixed });

    log.warn('retrying with ghp_0123456789abcdefghijABCDEFGHIJ');

    expect(memory.last()?.msg).toBe(`retrying with ${REDACTED}`);
  });

  it('redacts a password field and keeps the rest', () => {
    const memory = createMemorySink();
    const log = createLogger({ sink: memory.sink, now: fixed });

    log.info('signup', { email: 'a@b.test', password: 'hunter2', nested: { authorization: 'Bearer x' } });

    expect(memory.last()?.data).toEqual({
      email: 'a@b.test',
      password: REDACTED,
      nested: { authorization: REDACTED },
    });
  });

  it('lifts an Error out of the fields and serialises it', () => {
    const memory = createMemorySink();
    const log = createLogger({ sink: memory.sink, now: fixed });
    const error = new Error('db down at postgres://app:hunter2@db/app');

    log.error('payment failed', { orderId: 'o_1', error });

    const entry = memory.last();
    expect(entry?.data).toEqual({ orderId: 'o_1' });
    expect(entry?.err?.message).toBe(`db down at postgres://${REDACTED}@db/app`);
    expect(entry?.err?.name).toBe('Error');
  });

  it('takes an Error as the whole payload', () => {
    const memory = createMemorySink();
    const log = createLogger({ sink: memory.sink, now: fixed });

    log.error('boom', new TypeError('bad'));

    expect(memory.last()?.err?.name).toBe('TypeError');
    expect(memory.last()?.data).toBeUndefined();
  });

  it('gives a scalar or an array a field name instead of pretending it is a record', () => {
    const memory = createMemorySink();
    const log = createLogger({ sink: memory.sink, now: fixed });

    log.info('count', 3);
    expect(memory.last()?.data).toEqual({ value: 3 });

    log.info('ids', [1, 2]);
    expect(memory.last()?.data).toEqual({ value: [1, 2] });
  });

  it('carries child bindings on every line, merged in order', () => {
    const memory = createMemorySink();
    const log = createLogger({ sink: memory.sink, now: fixed, bindings: { service: 'api' } });
    const child = log.child({ requestId: 'r_1' });
    const grandchild = child.child({ requestId: 'r_2' });

    child.info('one');
    grandchild.info('two');

    expect(memory.entries[0].bindings).toEqual({ service: 'api', requestId: 'r_1' });
    expect(memory.entries[1].bindings).toEqual({ service: 'api', requestId: 'r_2' });
  });

  it('redacts a secret in a child binding', () => {
    const memory = createMemorySink();
    const log = createLogger({ sink: memory.sink, now: fixed });

    log.child({ apiKey: 'k_123' }).info('call');

    expect(memory.last()?.bindings).toEqual({ apiKey: REDACTED });
  });

  it('keeps the sink, level and clock when it makes a child', () => {
    const memory = createMemorySink();
    const log = createLogger({ level: 'error', sink: memory.sink, now: fixed });
    const child = log.child({ a: 1 });

    expect(child.level).toBe('error');
    child.warn('dropped');
    expect(memory.entries).toHaveLength(0);
    child.error('kept');
    expect(memory.last()?.time).toBe(fixed());
  });

  it('does not fail the caller when the sink throws', () => {
    const log = createLogger({
      sink: () => {
        throw new Error('collector down');
      },
      now: fixed,
    });

    expect(() => log.error('still answers')).not.toThrow();
  });

  it('does not fail the caller on an object it cannot walk', () => {
    const memory = createMemorySink();
    const log = createLogger({ sink: memory.sink, now: fixed });
    const hostile = new Proxy({}, { ownKeys: () => { throw new Error('nope'); } });

    expect(() => log.info('hostile', hostile)).not.toThrow();
    expect(memory.last()?.data).toEqual({ value: '[unserialisable]' });
  });

  it('passes redaction options through to the walk', () => {
    const memory = createMemorySink();
    const log = createLogger({
      sink: memory.sink,
      now: fixed,
      redact: { keys: ['reddit_username'] },
    });

    log.info('user', { reddit_username: 'someone', id: 1 });

    expect(memory.last()?.data).toEqual({ reddit_username: REDACTED, id: 1 });
  });
});

describe('createMemorySink', () => {
  it('keeps the last entries and no more', () => {
    const memory = createMemorySink(2);
    const log = createLogger({ level: 'debug', sink: memory.sink, now: fixed });

    log.info('one');
    log.info('two');
    log.info('three');

    expect(memory.entries.map((e: LogEntry) => e.msg)).toEqual(['two', 'three']);
    expect(memory.last()?.msg).toBe('three');
    memory.clear();
    expect(memory.entries).toHaveLength(0);
  });

  it('refuses a limit that would leak', () => {
    expect(() => createMemorySink(0)).toThrow(RangeError);
  });
});

describe('createConsoleSink', () => {
  it('writes one JSON line per entry, through the given writer', () => {
    const lines: Array<{ line: string; level: string }> = [];
    const sink = createConsoleSink({ write: (line, entry) => lines.push({ line, level: entry.level }) });

    sink({ level: 'warn', time: 1, msg: 'careful', data: { a: 1 } });

    expect(lines).toHaveLength(1);
    expect(lines[0].level).toBe('warn');
    expect(JSON.parse(lines[0].line)).toEqual({ level: 'warn', time: 1, msg: 'careful', data: { a: 1 } });
  });

  it('routes warn and error to stderr by default', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const log = createLogger({ level: 'debug', now: fixed });

    log.info('to stdout');
    log.warn('to stderr');
    log.error('to stderr');

    expect(warn).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
    warn.mockRestore();
  });
});
