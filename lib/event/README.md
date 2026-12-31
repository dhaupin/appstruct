# @creadev.org/event

> An emitter, a queue and pub/sub.

[Creadev](https://creadev.org) · [appstruct](https://appstruct.creadev.org) · [docs](https://docs.creadev.org/appstruct/event/) · [npm](https://www.npmjs.com/package/@creadev.org/event) · [source](https://github.com/dhaupin/appstruct/tree/main/lib/event)

[![npm](https://img.shields.io/npm/v/@creadev.org/event)](https://www.npmjs.com/package/@creadev.org/event)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Install

```bash
npm install @creadev.org/event
```

## Usage

```typescript
import { EventEmitter, Queue, PubSub, createEvent } from '@creadev.org/event';

const emitter = createEvent();
emitter.on('event', (data) => console.log(data));
emitter.emit('event', { data: 'value' });

const queue = new Queue();
await queue.enqueue('job', { data: 'job' });
```

## API

| Class | Description |
|-------|-------------|
| `EventEmitter<T>` | Event emitter |
| `Queue` | Job queue |
| `PubSub` | Publish-subscribe |
| `createJournal({ path })` | Append-only JSONL sink with sequence numbers and replay |
| `JournalCorruptError` | A line that is not an event, in the middle of the file |

## The journal

`EventEmitter` delivers to whoever is listening at that instant. If a handler
throws, the event is gone; if the process dies, everything queued is gone.
Neither matters for a UI event and both matter for an outbox, an audit trail or
a job log.

```typescript
import { createJournal } from '@creadev.org/event';

const journal = createJournal({ path: '/var/lib/app/events.jsonl' });

journal.append('order.placed', { id: 'a1' });   // { seq: 1, at: ..., type, data }
const { events, torn } = journal.read({ from: resumeAfter });

for (const event of events) await project(event);
```

| Member | Description |
|---|---|
| `append(type, data)` | One `writeSync` per event; throws before writing if `data` cannot be serialised |
| `read({ from?, strict? })` | `{ events, torn, skipped }`, starting at `seq >= from` |
| `lastSeq()` | Last sequence written, or `0` |
| `close()` | Close the descriptor; `append` after this throws |

**Sequence numbers** are per file and continue across instances: a restart picks
up from the last event rather than restarting at 1, so a consumer's checkpoint
stays meaningful.

**A torn last line is expected, not corruption.** A process killed mid-write
leaves a partial final line; `read()` reports `torn: true` and skips it. A bad
line anywhere else is corruption and throws `JournalCorruptError` — pass
`{ strict: false }` to get what it can and a `skipped` count instead.

**The next append repairs the boundary.** Left alone, a new event would land on
the end of the partial line and weld the two into the corrupt line the format
refuses. So before its first write a journal completes the tail if it is a whole
event that only lost its newline, and drops it if the write never finished. The
sequence stays continuous either way: a dropped write is an event nobody could
have read.

**One writer per file.** `lastSeq()` is read once, at open, so two journals on
one path both start at the same number and collide. Serialise writers yourself
(`@creadev.org/lock` does this for the task store).

**Durable against a process, not a power cut.** Each event is one `writeSync`:
it survives the process dying, and it sits in the page cache until the kernel
flushes. That is the right trade for a job log; a ledger that must survive the
machine needs `fsync` per event, which this does not do.

**Serialise before writing.** A cyclic value throws in `JSON.stringify` before
the descriptor is touched, so a rejected event cannot leave half a line behind
for the next replay to choke on.

## License

MIT
