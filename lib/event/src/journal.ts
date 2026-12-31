/**
 * A durable sink for events.
 *
 * The emitter delivers to whoever is listening right now. If a handler throws,
 * the event is gone; if the process dies, everything queued is gone. Neither is
 * a problem for a UI event and both are for anything that has to be replayed -
 * an outbox, an audit trail, a job log.
 *
 * This is an append-only JSONL file: one event per line, one `writeSync` per
 * event, with a sequence number so a consumer can resume where it stopped.
 *
 * The crash artifact is understood rather than feared: a process killed
 * mid-write leaves a partial last line, which `read()` reports as `torn` and
 * skips. A partial line anywhere else is real corruption and throws.
 */

import { appendFileSync, closeSync, existsSync, openSync, readFileSync, truncateSync, writeSync } from 'node:fs';

export interface DurableEvent {
  /** Monotonic per file, starting at 1. Written by the journal, never by callers. */
  seq: number;
  /** Wall-clock ms at append time. */
  at: number;
  type: string;
  data: unknown;
}

export interface JournalOptions {
  /** The JSONL file. Its parent directory must exist. */
  path: string;
  /** Clock, injectable for tests. Defaults to `Date.now`. */
  now?: () => number;
}

export interface JournalRead {
  events: DurableEvent[];
  /** A partial final line: an interrupted append, ignored by design. */
  torn: boolean;
  /** Lines that were not valid events. Only reachable with `strict: false`. */
  skipped: number;
}

export class JournalCorruptError extends Error {
  readonly code = 'JOURNAL_CORRUPT';
  constructor(readonly path: string, readonly line: number) {
    super(`journal corrupt: ${path} line ${line} is not an event`);
    this.name = 'JournalCorruptError';
  }
}

export interface Journal {
  readonly path: string;
  /** Append one event. Throws before writing if `data` cannot be serialised. */
  append(type: string, data: unknown): DurableEvent;
  /** Everything in the file, from `from` (inclusive) onwards. */
  read(options?: { from?: number; strict?: boolean }): JournalRead;
  /** The last sequence number written, or 0 for an empty file. */
  lastSeq(): number;
  close(): void;
}

function parseLine(line: string): DurableEvent | null {
  try {
    const parsed = JSON.parse(line) as Partial<DurableEvent>;
    if (typeof parsed.seq !== 'number' || typeof parsed.type !== 'string' || typeof parsed.at !== 'number') {
      return null;
    }
    return { seq: parsed.seq, at: parsed.at, type: parsed.type, data: parsed.data };
  } catch {
    return null;
  }
}

export function createJournal(options: JournalOptions): Journal {
  const path = options.path;
  const now = options.now ?? Date.now;
  if (typeof path !== 'string' || path.length === 0) throw new Error('event: journal path is required');

  let last = 0;
  if (existsSync(path)) {
    const existing = readFileSync(path, 'utf8');
    for (const line of existing.split('\n')) {
      if (!line.trim()) continue;
      const event = parseLine(line);
      if (event && event.seq > last) last = event.seq;
    }
  }

  let fd: number | null = openSync(path, 'a');
  let closed = false;
  let repaired = false;

  /**
   * A killed process leaves a last line with no newline. Reading is taught to
   * skip it, but appending is not: the next event would land on the end of the
   * partial line and turn one torn tail into a corrupt line in the middle, which
   * is the one thing the format refuses to tolerate. So the boundary is repaired
   * before the first write - completed if the tail is a whole event that only
   * lost its newline, dropped if the write never finished.
   */
  const repairTail = (): void => {
    if (!existsSync(path)) return;
    const bytes = readFileSync(path);
    if (bytes.length === 0 || bytes[bytes.length - 1] === 0x0a) return;
    const cut = bytes.lastIndexOf(0x0a) + 1;
    const tail = bytes.subarray(cut).toString('utf8');
    if (parseLine(tail)) appendFileSync(path, '\n');
    else truncateSync(path, cut);
  };

  return {
    path,

    append(type: string, data: unknown): DurableEvent {
      if (closed) throw new Error('event: journal is closed');
      if (typeof type !== 'string' || type.length === 0) throw new Error('event: type is required');
      if (!repaired) {
        repaired = true;
        repairTail();
      }

      const event: DurableEvent = { seq: last + 1, at: now(), type, data };
      // Serialise first: a cyclic value throws here, before anything is written,
      // so a failure cannot leave a partial line in the file.
      const line = `${JSON.stringify(event)}\n`;
      writeSync(fd!, line);
      last = event.seq;
      return event;
    },

    read(readOptions: { from?: number; strict?: boolean } = {}): JournalRead {
      const from = readOptions.from ?? 1;
      const strict = readOptions.strict ?? true;
      if (!existsSync(path)) return { events: [], torn: false, skipped: 0 };

      const raw = readFileSync(path, 'utf8');
      const lines = raw.split('\n');
      const endsClean = raw.length === 0 || raw.endsWith('\n');
      // The final element after the split is '' when the file ends with a
      // newline; when it does not, it is the partial line of an interrupted write.
      const tail = lines.pop() ?? '';
      const complete = endsClean ? lines : [...lines, tail];
      let torn = false;
      if (!endsClean) {
        complete.pop();
        torn = tail.trim().length > 0;
      }

      const events: DurableEvent[] = [];
      let skipped = 0;
      complete.forEach((line, index) => {
        if (!line.trim()) return;
        const event = parseLine(line);
        if (!event) {
          if (strict) throw new JournalCorruptError(path, index + 1);
          skipped += 1;
          return;
        }
        if (event.seq >= from) events.push(event);
      });

      return { events, torn, skipped };
    },

    lastSeq: () => last,

    close(): void {
      if (closed) return;
      closed = true;
      if (fd !== null) {
        closeSync(fd);
        fd = null;
      }
    },
  };
}
