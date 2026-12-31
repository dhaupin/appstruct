---
permalink: /
layout: default
title: creadev-assistant docs
description: The frame an assistant runs in - a guide in plain files, an inbox that wakes it once, a toolbelt with a dry run per tool, memory, and a one-turn runner over a task store.
nav_order: 1
---

# creadev-assistant docs

`@creadev.org/assistant` is the missing piece between three products that each
work alone. `bridgestruct` is the wire: one call shape over agent services.
`pipestruct` is the gate: privileged operations brokered, never held. `vant` is
the org and the travellers. None of them says what the assistant *is*, so every
adopter writes a persona prompt inside a call site and nothing can be reviewed.

This package is that part, and it is small enough to read in one sitting.

```bash
npm install @creadev.org/assistant
```

## The five parts

| Part | What it holds | The question it answers |
| --- | --- | --- |
| Guide | four plain files, loaded and validated | who is speaking, what it may touch, how it talks, what it always does |
| Inbox | sources and one dedupe rule | which events wake it, and why only once |
| Toolbelt | tools with a plan and a commit step | what it can do, and what it would do before it does it |
| Memory | a key-value store with word search | what it remembers, and how it finds it again |
| Runner | one turn over a task store | receive, think, act, answer, and stop on a question |

## A guide is four files

`persona.md`, `scope.md`, `style.md`, `rules.md`. The caller reads them and
hands over the text, because a library that opens paths is a library that cannot
run in a sandbox with none.

```ts
import { loadGuide, renderGuide } from '@creadev.org/assistant'

const guide = loadGuide('buffy', { persona, scope, style, rules })
const prompt = renderGuide(guide)
```

A guide with an empty part is refused by name, not read as empty. The four parts
become four headings in the text the model is given.

The guide is not a security boundary. A scope line that says "may not write
files" does not stop a write tool. What the guide does is make the instruction
one reviewable artifact instead of a string built per call site, and a scope that
lists `allow: memory.*` narrows the belt through the policy as well.

## The inbox wakes it once

A source is a plain function: `() => Wake | Wake[] | null`. A schedule is a
function that reads a clock, an app event is a function over a queue, and a
bridgestruct conversation is `bridgeSource(bridge, id)`.

```ts
const inbox = createInbox({ sources: [chatFinished, nightly, bridgeSource(bridge, 'c1')] })
for (const wake of await inbox.drain()) await runner.run({ thread: wake.thread ?? 'main', wake })
```

The dedupe rule is one line: an event's identity is `kind:id`, and the inbox
remembers every identity it has drained. Two sources reporting the same event
wake the assistant once, and a source polled twice wakes it once.

A wake with no id cannot be deduped, so it is refused. Minting one would make
every poll a new event, which is the bug the rule exists to prevent.

## A tool plans before it acts

Every tool answers two questions in two calls. `plan(args)` says what would
happen and touches nothing. `commit(args, context)` does it. A belt that only had
`commit` would make a dry run a second implementation that drifts from the real
one; here the dry run is the same object's own description.

```ts
const belt = createToolbelt([...memoryTools(memory), ...bridgeTools(bridge)], { policy })
await belt.plan('bridge.openhands.send', { id: 'c1', message: 'hello' })
// { ok: true, dryRun: true, plan: { summary: 'send 5 character(s) to conversation c1 on openhands', ... } }
await belt.call('bridge.openhands.send', { id: 'c1', message: 'hello' })
```

A refusal is a result, not an exception: `ok: false` with a reason. A runner has
to log a refusal and carry on, so the belt returns what happened instead of
throwing it.

## One turn

```ts
const runner = createRunner({ guide, model, toolbelt, memory, board })
const result = await runner.next()   // claim the first claimable row, run one turn
```

One turn is one model call. The frame does not loop the model back over the tool
results, because a loop is a policy (how many rounds, what counts as progress,
when to give up) and every adopter wants a different one. A caller that wants a
second round calls `run` again.

A turn stops at the first tool that refuses, because an answer built on a step
that did not happen is a claim rather than an answer. `stopped` says which of the
three endings it was: `answer`, `question`, `refused`.

A question stops the turn and parks the row. `blocked` is a real status in the
task store, so a row whose turn ended in a question moves there rather than
reading as in progress while nobody is on it.

Work comes from `@creadev.org/tasks` through a board, and what "claimable" means
is that package's rule, not a second copy here.

```ts
import { createFileBoard } from '@creadev.org/assistant'

const board = createFileBoard('labs/tasks')   // reads and writes lane files, appends to log/<date>.md
```

`next()` needs a `@creadev.org/tasks` that exports `nextTasks`. The copy on the
registry at 0.4.0 does not, because the export arrived in this tree after that
version was cut. On that copy `next()` refuses and names it, and `run({ task })`
still works, because claiming and logging are served.

A board whose lane will not parse is refused rather than written over: the store
returns rows and problems together, and a board that took the rows and dropped
the problems would rewrite the file without the row it could not read.

## Peers are optional

`bridgestruct`, `pipestruct` and `vant` are probed at runtime, never declared as
dependencies.

```ts
const report = await probePeers()
// bridgestruct: absent; pipestruct: absent; vant: absent
const policy = peerPolicy(report, { traveller, allow: guide.allows })
```

A tool that needs an absent peer refuses by name instead of failing at call time
with a module error. With no peers and no traveller, the frame runs local-only:
the memory tools work and nothing else does.

There are no npm `peerDependencies`, and that is deliberate. `vant` on the public
registry is a Vue component library, not the org and travellers package, so
declaring it would pull a UI framework into a server-side assistant. A declared
peer that is missing also prints an install warning and still resolves nothing,
so presence has to be decided at runtime either way.

A traveller caps the belt through one method, `can(toolName)` or
`allows(toolName)`. A traveller that answers neither is refused at construction,
because a permission object that cannot answer the one question is not a
permission, and reading it as "allow" would be the quiet widening.
