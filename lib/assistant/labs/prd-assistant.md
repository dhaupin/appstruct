# PRD — @creadev.org/assistant

Status: 0.1.1 · 2026-12-21 · lane `ASSIST`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [ASSIST.md](../../labs/tasks/ASSIST.md)

## What it is for

The frame an assistant runs in: a guide in four plain files, an inbox that wakes it once per event, a toolbelt where every tool has a dry-run `plan` and a `commit`, memory with a word search, and a one-turn runner over a task store. It runs with `bridgestruct`, `pipestruct` and `vant` absent, and a tool whose peer is missing refuses by name instead of failing at call time.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`GUIDE_FILES`, `GuideError`, `PEERS`, `allowAllPolicy`, `allowToolsPolicy`, `bridgeSource`, `bridgeTools`, `combinePolicies`, `createFileBoard`, `createInbox`, `createMemory`, `createMemoryBoard`, `createMemorySeen`, `createRunner`, `createScratchpad`, `createToolbelt`, `dayOf`, `defineTool`, `isBridge`, `loadGuide`, `localOnly`, `localOnlyPolicy`, `memoryTools`, `parseGuide`, `peerPolicy`, `probePeers`, `renderGuide`, `scratchpadKey`, `travellerPolicy`, `type BridgeCapabilities`, `type BridgeLike`, `type BridgeMessageLike`, `type BridgeSourceOptions`, `type ConversationReadLike`, `type FileBoardOptions`, `type Guide`, `type GuideInput`, `type GuidePart`, `type Inbox`, `type InboxOptions`, `type LaneShape`, `type LogEntry`, `type Memory`, `type MemoryBoard`, `type MemoryEntry`, `type MemoryHit`, `type MemoryOptions`, `type ModelFn`, `type ModelReply`, `type ModelRequest`, `type Peer`, `type PeerName`, `type PeerPolicyOptions`, `type PeerReport`, `type Policy`, `type PolicyVerdict`, `type ProbeOptions`, `type Runner`, `type RunnerOptions`, `type Scratchpad`, `type SeenStore`, `type Source`, `type StopReason`, `type Task`, `type TaskBoard`, `type Tool`, `type ToolCall`, `type ToolContext`, `type ToolDescriptor`, `type ToolPlan`, `type ToolResult`, `type Toolbelt`, `type ToolbeltOptions`, `type TurnInput`, `type TurnResult`, `type Wake`, `type WakeKind`, `validateGuide`, `wakeKey`, `words`

71 test(s).

## Depends on

- `@creadev.org/tasks`
- `timestruct`

## What it refuses to do

- Holding a provider, a key or a prompt format. The model is a function the caller passes, and one turn is one call to it.
- Looping the model on its own. How many rounds to allow is a policy every adopter sets differently, so a second round is the caller's call.
- Importing appstruct, or re-exporting a peer. The dependency arrow points up, and a peer is probed at runtime, never declared.
- Keeping memory durable: `snapshot()` and `restore()` are the seam, and a database is the caller's.
- Treating the guide as a security boundary. A scope line that says "may not write files" stops nothing; the policy is the boundary.
- A second copy of what "claimable" means: `nextTasks` from `@creadev.org/tasks` decides, through the board port.

## Open work

- **decide whether a turn should see its own tool results** — The frame returns them beside the answer and does not feed them back, so a model that needs a result has to be asked again. A second model call is the caller's today; whether it should be the frame's is open.
- **prove the traveller contract against a real vant traveller** — `travellerPolicy` takes `can(name)` or `allows(name)` and refuses anything else. No vant traveller has been pointed at it, so the contract is a guess about a shape - named plainly rather than read as "allow".
- **decide whether memory needs a ceiling** — It grows without bound and `snapshot()` copies all of it. `cache`'s `maxBytes` is the pattern if a ceiling is wanted.
- **decide whether the runner should retry a refused tool** — A turn stops at the first refusal. A transient 503 from a bridge would end a turn that a second attempt would have finished.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
