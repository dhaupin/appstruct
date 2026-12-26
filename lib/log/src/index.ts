/**
 * @creadev.org/log
 *
 * Structured logging that redacts before it writes.
 *
 * The family rule is "never log secrets, tokens or usernames" (`AGENTS.md`), and
 * the security guidance says the same thing from the other side: never expose
 * sensitive values in errors, log security events instead. Neither is enforceable
 * by asking people to remember. This package makes redaction the default path: an
 * entry is redacted on the way out, so the only way to log a secret is to
 * deliberately allow it.
 *
 * ```typescript
 * import { createLogger } from '@creadev.org/log';
 *
 * const log = createLogger({ level: 'info' });
 * log.info('checkout', { userId, password: form.password });
 * // {"level":"info","time":...,"msg":"checkout","data":{"userId":"u_1","password":"[redacted]"}}
 *
 * const requestLog = log.child({ requestId });
 * requestLog.error('payment failed', { error: err });
 * ```
 *
 * Three rules the implementation keeps:
 *
 * 1. **A log call never throws.** Not on a hostile object, not on a getter that
 *    throws, not on a sink that throws. A logger that can take down the request it
 *    was describing is worse than no logger.
 * 2. **The level is checked before the work.** A disabled `debug` costs a
 *    comparison, not a walk of the object graph.
 * 3. **The sink receives a redacted entry.** Not a promise to redact later: the
 *    value a sink sees has already been through `redact`, so a sink cannot leak
 *    what it was never given.
 */

import { redact, redactString, serialiseError, type RedactOptions, type SerialisedError } from './redact.js';
import { type LogSink } from './sink.js';

export { REDACTED, isSecretKey, redact, redactString, serialiseError } from './redact.js';
export type { RedactOptions, SerialisedError } from './redact.js';
export { createConsoleSink, createMemorySink } from './sink.js';
export type { ConsoleSinkOptions, LogSink, MemorySink } from './sink.js';

/** Thresholds, in the order a reader cares about them. */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

/** A level that can be emitted. `silent` is a threshold, never an entry. */
export type EmittedLevel = Exclude<LogLevel, 'silent'>;

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

/**
 * One log line.
 *
 * Flat on purpose: a collector that has to understand nested `fields` objects is
 * a collector that has to understand this package.
 */
export interface LogEntry {
  level: EmittedLevel;
  /** Epoch milliseconds. */
  time: number;
  msg: string;
  /** From `child()`: the context that belongs to every line in a scope. */
  bindings?: Record<string, unknown>;
  /** From the call: the fields this line is about. */
  data?: Record<string, unknown>;
  /** An `Error`, serialised: name, message, stack and code, all redacted. */
  err?: SerialisedError;
}

export interface LoggerOptions {
  /** Threshold. Default `info`. */
  level?: LogLevel;
  /** Where entries go. Default: one JSON line to the console. */
  sink?: LogSink;
  /** Context bound to every entry this logger emits. */
  bindings?: Record<string, unknown>;
  /** Redaction tuning, passed to every entry. */
  redact?: RedactOptions;
  /** Clock, for a test that wants a fixed `time`. Default `Date.now`. */
  now?: () => number;
}

export interface Logger {
  /** The threshold this logger writes at. */
  readonly level: LogLevel;
  /** Whether a call at this level would reach the sink. */
  isEnabled(level: LogLevel): boolean;
  debug(msg: string, data?: unknown): void;
  info(msg: string, data?: unknown): void;
  warn(msg: string, data?: unknown): void;
  error(msg: string, data?: unknown): void;
  /** A logger with more context and the same sink, level and redaction. */
  child(bindings: Record<string, unknown>): Logger;
}

/** Would an entry at `level` be written at `threshold`? */
export function isLevelEnabled(level: LogLevel, threshold: LogLevel): boolean {
  if (level === 'silent') return false;
  return LEVELS[level] >= LEVELS[threshold];
}

function splitData(
  data: unknown,
  options: RedactOptions,
): { data?: Record<string, unknown>; err?: SerialisedError } {
  if (data === undefined) return {};

  if (data instanceof Error) return { err: serialiseError(data, options) };

  if (data !== null && typeof data === 'object') {
    const record = data as Record<string, unknown>;
    const error = record.err instanceof Error ? record.err : record.error instanceof Error ? record.error : undefined;

    if (error) {
      const rest: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(record)) {
        if (value === error) continue;
        rest[key] = value;
      }
      const redacted = redact(rest, options);
      return {
        data: redacted as Record<string, unknown>,
        err: serialiseError(error, options),
      };
    }
  }

  const redacted = redact(data, options);
  if (redacted !== null && typeof redacted === 'object' && !Array.isArray(redacted)) {
    return { data: redacted as Record<string, unknown> };
  }
  // A scalar or an array has no field names to key it by, so it gets one.
  return { data: { value: redacted } };
}

/**
 * Build a logger.
 *
 * Throws only for a level that is not a level: a typo in a threshold should fail
 * at construction, not silently turn logging off.
 */
export function createLogger(options: LoggerOptions = {}): Logger {
  const level = options.level ?? 'info';
  if (!Object.prototype.hasOwnProperty.call(LEVELS, level)) {
    throw new RangeError(`log: "${String(level)}" is not a level (${Object.keys(LEVELS).join(', ')})`);
  }

  const sink = options.sink ?? defaultSink;
  const redactOptions = options.redact ?? {};
  const now = options.now ?? (() => Date.now());
  const bindings = options.bindings ?? {};

  const emit = (entryLevel: EmittedLevel, msg: string, data: unknown): void => {
    if (!isLevelEnabled(entryLevel, level)) return;

    try {
      const entry: LogEntry = {
        level: entryLevel,
        time: now(),
        msg: redactString(String(msg ?? ''), redactOptions),
      };

      if (Object.keys(bindings).length > 0) {
        entry.bindings = redact(bindings, redactOptions) as Record<string, unknown>;
      }

      const { data: fields, err } = splitData(data, redactOptions);
      if (fields && Object.keys(fields).length > 0) entry.data = fields;
      if (err) entry.err = err;

      sink(entry);
    } catch {
      // The one rule that outranks logging: never fail the caller.
    }
  };

  const logger: Logger = {
    level,
    isEnabled: (candidate: LogLevel) => isLevelEnabled(candidate, level),
    debug: (msg, data) => emit('debug', msg, data),
    info: (msg, data) => emit('info', msg, data),
    warn: (msg, data) => emit('warn', msg, data),
    error: (msg, data) => emit('error', msg, data),
    child: (more: Record<string, unknown>) =>
      createLogger({ level, sink, bindings: { ...bindings, ...more }, redact: redactOptions, now }),
  };

  return logger;
}

/**
 * The default sink, resolved lazily so importing this module does not touch the
 * console and a test that supplies its own sink never sees a line.
 */
const defaultSink: LogSink = (entry) => {
  const line = JSON.stringify(entry);
  if (entry.level === 'error') console.error(line);
  else if (entry.level === 'warn') console.warn(line);
  else console.log(line);
};
