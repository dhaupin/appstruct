import { afterEach, describe, expect, it } from 'vitest';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JournalCorruptError, Queue, createJournal } from './index';

const dirs: string[] = [];

function journalPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'creadev-journal-'));
  dirs.push(dir);
  return join(dir, 'events.jsonl');
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the journal', () => {
  it('writes one JSON line per event and reads them back in order', () => {
    const path = journalPath();
    const journal = createJournal({ path, now: () => 1_000 });

    journal.append('order.placed', { id: 'a' });
    journal.append('order.paid', { id: 'a' });
    journal.close();

    const lines = readFileSync(path, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0])).toEqual({ seq: 1, at: 1_000, type: 'order.placed', data: { id: 'a' } });

    const { events, torn, skipped } = createJournal({ path }).read();
    expect(events.map((event) => event.type)).toEqual(['order.placed', 'order.paid']);
    expect(events.map((event) => event.seq)).toEqual([1, 2]);
    expect(torn).toBe(false);
    expect(skipped).toBe(0);
  });

  it('continues the sequence across instances', () => {
    const path = journalPath();
    const first = createJournal({ path });
    first.append('a', 1);
    first.append('b', 2);
    first.close();

    const second = createJournal({ path });
    expect(second.lastSeq()).toBe(2);
    expect(second.append('c', 3).seq).toBe(3);
    second.close();
  });

  it('resumes from a sequence number', () => {
    const path = journalPath();
    const journal = createJournal({ path });
    journal.append('a', 1);
    journal.append('b', 2);
    journal.append('c', 3);

    expect(journal.read({ from: 3 }).events.map((event) => event.seq)).toEqual([3]);
    expect(journal.read({ from: 4 }).events).toEqual([]);
    journal.close();
  });

  it('reports an interrupted append as torn and ignores it', () => {
    const path = journalPath();
    const journal = createJournal({ path });
    journal.append('a', 1);
    journal.append('b', 2);
    journal.close();

    // A process killed mid-write: a partial line, no trailing newline.
    appendFileSync(path, '{"seq":3,"at":99,"ty');

    const read = createJournal({ path }).read();
    expect(read.events.map((event) => event.seq)).toEqual([1, 2]);
    expect(read.torn).toBe(true);
    expect(read.skipped).toBe(0);
  });

  // The torn tail is the crash artifact the format tolerates. Appending onto it
  // would weld the next event to the partial line and turn a tolerated tail into
  // the corrupt line the format refuses, so the boundary is repaired first.
  it('drops a killed write instead of welding the next event to it', () => {
    const path = journalPath();
    const journal = createJournal({ path });
    journal.append('a', 1);
    journal.append('b', 2);
    journal.close();
    appendFileSync(path, '{"seq":3,"at":99,"ty');

    const next = createJournal({ path });
    const event = next.append('c', 3);
    next.close();

    expect(event.seq).toBe(3);
    const read = createJournal({ path }).read();
    expect(read.events.map((e) => e.type)).toEqual(['a', 'b', 'c']);
    expect(read.events.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(read.torn).toBe(false);
    expect(read.skipped).toBe(0);
  });

  // A write that completed but lost its newline is a whole event, and dropping
  // it would leave a hole in the sequence a reader had already been promised.
  it('keeps a whole event whose newline was lost', () => {
    const path = journalPath();
    writeFileSync(path, '{"seq":1,"at":5,"type":"a","data":1}\n{"seq":2,"at":6,"type":"b","data":2}');

    const journal = createJournal({ path });
    const event = journal.append('c', 3);
    journal.close();

    expect(event.seq).toBe(3);
    const read = createJournal({ path }).read();
    expect(read.events.map((e) => e.type)).toEqual(['a', 'b', 'c']);
    expect(read.torn).toBe(false);
  });

  it('throws on a corrupt line in the middle', () => {
    const path = journalPath();
    const journal = createJournal({ path });
    journal.append('a', 1);
    journal.close();
    appendFileSync(path, 'not an event\n');
    appendFileSync(path, '{"seq":3,"at":1,"type":"c","data":3}\n');

    expect(() => createJournal({ path }).read()).toThrow(JournalCorruptError);
    const lenient = createJournal({ path }).read({ strict: false });
    expect(lenient.events.map((event) => event.seq)).toEqual([1, 3]);
    expect(lenient.skipped).toBe(1);
  });

  it('refuses data it cannot serialise, without writing a partial line', () => {
    const path = journalPath();
    const journal = createJournal({ path });
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;

    expect(() => journal.append('bad', cyclic)).toThrow();
    expect(readFileSync(path, 'utf8')).toBe('');
    expect(journal.lastSeq()).toBe(0);

    expect(journal.append('good', { ok: true }).seq).toBe(1);
    journal.close();
  });

  it('refuses an empty type and a write after close', () => {
    const path = journalPath();
    const journal = createJournal({ path });
    expect(() => journal.append('', 1)).toThrow(/type is required/);
    journal.close();
    expect(() => journal.append('a', 1)).toThrow(/closed/);
    journal.close();
  });

  it('reads an empty file as empty', () => {
    const path = journalPath();
    writeFileSync(path, '');
    expect(createJournal({ path }).read()).toEqual({ events: [], torn: false, skipped: 0 });
  });

  it('refuses a configuration it cannot honour', () => {
    expect(() => createJournal({ path: '' })).toThrow(/path is required/);
  });
});

describe('Queue ids', () => {
  it('are unguessable and do not collide', () => {
    const queue = new Queue();
    const ids = new Set<string>();
    for (let i = 0; i < 1_000; i += 1) {
      const id = queue.enqueue('job', i);
      expect(id).toMatch(/^[A-Za-z0-9_-]{16}$/);
      ids.add(id);
    }
    expect(ids.size).toBe(1_000);
  });
});
