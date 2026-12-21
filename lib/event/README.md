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

**Serialise before writing.** A cyclic value throws in `JSON.stringify` before
the descriptor is touched, so a rejected event cannot leave half a line behind
for the next replay to choke on.

## License

MIT
