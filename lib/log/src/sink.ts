/**
 * Where a log entry goes.
 *
 * A sink is the boundary: the last function a value passes through before it is
 * outside the process. Two ship, and neither is a framework:
 *
 * - `createConsoleSink` writes one JSON line per entry, so a log drain can read
 *   it and a human can `jq` it. `error` and `warn` go to stderr, everything else
 *   to stdout, so `2>` still separates the things worth reading first.
 * - `createMemorySink` keeps the last N entries in an array. It is for tests and
 *   for a `/debug` route that is already behind auth, not for production.
 *
 * A sink that throws must not take the caller with it. The logger catches that,
 * which is why a sink can be a `fetch` call to a collector and the request being
 * logged still answers.
 */

import type { LogEntry } from './index.js';

/** Where an entry goes. Called only when the level is enabled, already redacted. */
export type LogSink = (entry: LogEntry) => void;

export interface ConsoleSinkOptions {
  /** Override where a line goes. Default: stderr for warn/error, stdout otherwise. */
  write?: (line: string, entry: LogEntry) => void;
}

/** One JSON line per entry. */
export function createConsoleSink(options: ConsoleSinkOptions = {}): LogSink {
  const write =
    options.write ??
    ((line: string, entry: LogEntry) => {
      if (entry.level === 'error') console.error(line);
      else if (entry.level === 'warn') console.warn(line);
      else console.log(line);
    });

  return (entry: LogEntry) => {
    write(JSON.stringify(entry), entry);
  };
}

export interface MemorySink {
  sink: LogSink;
  /** The entries kept, oldest first. */
  entries: LogEntry[];
  /** The most recent entry, or `undefined`. */
  last(): LogEntry | undefined;
  clear(): void;
}

/**
 * Keep the last `limit` entries.
 *
 * `limit` bounds the array because a memory sink in a long-lived process is a
 * leak with a friendly name: a busy route fills it and nothing frees it.
 */
export function createMemorySink(limit = 1000): MemorySink {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError('log: a memory sink needs a positive integer limit');
  }

  const entries: LogEntry[] = [];
  const sink: LogSink = (entry) => {
    entries.push(entry);
    if (entries.length > limit) entries.splice(0, entries.length - limit);
  };

  return {
    sink,
    entries,
    last: () => entries[entries.length - 1],
    clear: () => {
      entries.length = 0;
    },
  };
}
