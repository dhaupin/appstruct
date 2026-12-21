---
permalink: /
layout: default
title: creadev-event docs
description: An emitter, a queue, pub/sub, and an append-only JSONL journal with sequence numbers and replay - the one that survives a crash.
nav_order: 1
---

# creadev-event docs

`@creadev.org/event` holds three in-memory primitives - `EventEmitter`, `Queue`,
`PubSub` - and one that outlives the process: `createJournal`.

```bash
npm install @creadev.org/event
```

The [README](https://github.com/dhaupin/appstruct/tree/main/lib/event#readme)
carries the API tables. This page carries the reason there is a fourth thing.

## When the emitter is the wrong shape

`EventEmitter` delivers to whoever is listening at that instant. If a handler
throws, the event is gone; if the process dies, everything queued is gone.
Neither matters for a UI event. Both matter for an outbox, an audit trail or a
job log, which is what the journal is for.

## The journal

```typescript
const journal = createJournal({ path: '/var/lib/app/events.jsonl' });

journal.append('order.placed', { id: 'a1' });    // { seq: 1, at, type, data }
const { events, torn } = journal.read({ from: resumeAfter });

for (const event of events) await project(event);
```

| Rule | Why |
| --- | --- |
| One `writeSync` per event | a `write` that returns before the bytes land is a gap a replay cannot see |
| Serialised **before** the descriptor is touched | a rejected event cannot leave half a line for the next replay to choke on |
| Sequence numbers are per file and continue across instances | a restart picks up from the last event, so a consumer's checkpoint stays meaningful |
| A torn **last** line is reported, not thrown | a process killed mid-write leaves a partial final line; `read()` says `torn: true` and skips it |
| A bad line anywhere else throws `JournalCorruptError` | corruption in the middle is not a torn write, and guessing past it invents history |
| `{ strict: false }` | returns what it can plus a `skipped` count, for a salvage run |

`lastSeq()` gives the checkpoint to resume from, and `close()` closes the
descriptor - `append` after that throws rather than silently writing to a closed
fd.

The journal is a file, not a queue: it does not deliver, retry, or acknowledge.
A consumer that projects events keeps its own `from` cursor, and replays from it
after a restart. That is the whole contract, and it is why it is safe to run the
projection twice.
