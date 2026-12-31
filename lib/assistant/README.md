# @creadev.org/assistant

> The frame an assistant runs in: a guide, an inbox, a toolbelt, memory, and one turn.

[Creadev](https://creadev.org) · [appstruct](https://appstruct.creadev.org) · [docs](https://docs.creadev.org/appstruct/assistant/) · [npm](https://www.npmjs.com/package/@creadev.org/assistant) · [source](https://github.com/dhaupin/appstruct/tree/main/lib/assistant)

[![npm](https://img.shields.io/npm/v/@creadev.org/assistant)](https://www.npmjs.com/package/@creadev.org/assistant)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Creadev](https://img.shields.io/badge/Creadev-creadev.org-6f42c1)](https://creadev.org)

`bridgestruct` is the wire, `pipestruct` is the gate, `vant` is the org. Each is a
product on its own, and none of them says what the assistant is. This package is
that part, and it runs with none of them installed.

## Install

```sh
npm install @creadev.org/assistant
```

```ts
import {
  createInbox,
  createMemory,
  createRunner,
  createToolbelt,
  loadGuide,
  memoryTools,
} from '@creadev.org/assistant'

const guide = loadGuide('buffy', { persona, scope, style, rules })
const memory = createMemory()
const toolbelt = createToolbelt(memoryTools(memory))
const runner = createRunner({ guide, model, toolbelt, memory })

const inbox = createInbox({ sources: [chatFinished, nightly] })
for (const wake of await inbox.drain()) {
  const result = await runner.run({ thread: wake.thread ?? 'main', wake })
  if (result.stopped === 'question') console.log('waiting on a decision:', result.question)
}
```

`model` is a function you supply: `(request) => ({ text, toolCalls?, question? })`.
This package holds no provider, no key and no prompt format.

## The five parts

| Part | Export | What it does |
| --- | --- | --- |
| Guide | `loadGuide`, `renderGuide` | four plain files, validated, rendered as the text a model is given |
| Inbox | `createInbox` | sources as plain functions, and one dedupe rule so an event wakes it once |
| Toolbelt | `createToolbelt`, `defineTool` | each tool has a dry-run `plan` and a `commit` |
| Memory | `createMemory`, `createScratchpad` | key-value with word search, plus a pad per thread |
| Runner | `createRunner` | receive, think, act, answer, stop on a question |

## A guide is four files

```text
buffy/
  persona.md    who is speaking
  scope.md      what it may touch
  style.md      how it talks
  rules.md      what it always does, one bullet per rule
```

`loadGuide(name, { persona, scope, style, rules })` refuses an empty part by
name. A `- allow: memory.*` bullet in `scope.md` also narrows the toolbelt
through the policy, so scope is not only advice.

## The inbox wakes it once

A source is `() => Wake | Wake[] | null`. An event's identity is `kind:id`, and
the inbox remembers what it drained, so two sources reporting one event wake the
assistant once. A wake with no id is refused, because minting one would make
every poll a new event.

```ts
import { bridgeSource } from '@creadev.org/assistant'

createInbox({ sources: [chatFinished, nightly, bridgeSource(bridge, 'c1')] })
```

## A tool plans before it acts

```ts
await belt.plan('bridge.openhands.send', { id: 'c1', message: 'hello' })
// { ok: true, dryRun: true, plan: { summary: 'send 5 character(s) to conversation c1 on openhands' } }
await belt.call('bridge.openhands.send', { id: 'c1', message: 'hello' })
```

A refusal is a result, not a throw: `{ ok: false, reason }`. A runner has to log
a refusal and carry on.

## One turn

Receive, think, act, answer. One turn is one model call; the frame does not loop
the model back over the tool results, because how many rounds to allow is a
policy every adopter wants to set themselves.

A turn stops at the first tool that refuses, because an answer built on a step
that did not happen is a claim. A turn that ends in a question moves the row to
`blocked`, so a row never reads as in progress while nobody is on it.

Work comes from `@creadev.org/tasks` through a board, and what "claimable" means
is that package's rule rather than a second copy here.

```ts
import { createFileBoard } from '@creadev.org/assistant'

const board = createFileBoard('labs/tasks')
const runner = createRunner({ guide, model, toolbelt, board })
await runner.next()   // claim the first claimable row and run one turn
```

`next()` needs a `@creadev.org/tasks` that exports `nextTasks`; the registry copy
at 0.4.0 predates that export, so on it `next()` refuses by name and
`run({ task })` still works.

## Peers are optional

`bridgestruct`, `pipestruct` and `vant` are probed at runtime and never declared
as dependencies.

```ts
const report = await probePeers()
// bridgestruct: absent; pipestruct: absent; vant: absent
const policy = peerPolicy(report, { traveller, allow: guide.allows })
```

A tool that needs an absent peer refuses by name instead of failing at call time.
With no peers and no traveller the frame runs local-only: the memory tools work
and nothing else does.

There are no npm `peerDependencies` on purpose. `vant` on the public registry is
a Vue component library, not the org and travellers package, so declaring it
would pull a UI framework into a server-side assistant. A declared peer that is
missing also prints an install warning and still resolves nothing, so presence
has to be decided at runtime either way.

A traveller caps the belt through one method, `can(toolName)` or
`allows(toolName)`. A traveller that answers neither is refused at construction,
because reading it as "allow" would be the quiet widening.

## What it refuses to do

- Hold a provider, a key or a prompt format. The model is a function you pass.
- Loop the model on its own. One turn is one call.
- Import appstruct. The dependency arrow points up.
- Keep memory durable by itself. `snapshot()` and `restore()` are how you persist.
- Treat the guide as a security boundary. The policy is the boundary.

## Tests

```sh
npx vitest run lib/assistant
```

The suite includes an end-to-end turn: a fake guide, a fake model reply, the real
toolbelt and a real task board, asserting the four side effects (the fact in
memory, the thread's scratchpad, the claimed row, the dated log entry).
