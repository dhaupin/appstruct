# PRD — @creadev.org/assistant

Status: 0.1.2 · 2026-12-21 · lane `ASSIST`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [ASSIST.md](../../labs/tasks/ASSIST.md)

## What it is for

The frame an assistant runs in: a guide in four plain files, an inbox that wakes it once per event, a toolbelt where every tool has a dry-run `plan` and a `commit` that leaves a receipt, memory with a word search and a bounded scratchpad page, a closed refusal registry, and a one-turn runner over a task store. A traveller - vant's `tr/1` envelope, a pipestruct permission set, a bridgestruct org/role policy, or a bare `can(tool)` - answers who it may speak for, what object it may touch and what it may spend, and a grant gates everything that leaves the frame. It runs with `bridgestruct`, `pipestruct` and `vant` absent, and a tool whose peer is missing refuses by name instead of failing at call time.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`BREAKER_DEFAULTS`, `GUIDE_FILES`, `GuideError`, `PEERS`, `REFUSALS`, `TravellerShapeError`, `allowAllPolicy`, `allowToolsPolicy`, `appWake`, `breakerThresholds`, `bridgeSource`, `bridgeTools`, `chatTurnWake`, `combinePolicies`, `createFileBoard`, `createInbox`, `createMemory`, `createMemoryBoard`, `createMemoryReceipts`, `createMemorySeen`, `createRunner`, `createScratchpad`, `createToolbelt`, `dayOf`, `defineTool`, `detectLoop`, `grantPolicy`, `isBridge`, `loadGuide`, `localOnly`, `localOnlyPolicy`, `memoryTools`, `parseGuide`, `peerPolicy`, `prUpdateWake`, `probePeers`, `readTraveller`, `refusal`, `refusalCode`, `renderGuide`, `scheduleWake`, `scratchpadKey`, `scratchpadTools`, `stopwatch`, `thresholdsFrom`, `travellerPolicy`, `travellerRefusal`, `type AppEventInput`, `type BreakerMode`, `type BreakerOptions`, `type BreakerThresholds`, `type BridgeCapabilities`, `type BridgeLike`, `type BridgeMessageLike`, `type BridgeSourceOptions`, `type ChatTurnInput`, `type ConversationReadLike`, `type FileBoardOptions`, `type Grant`, `type Guide`, `type GuideInput`, `type GuidePart`, `type Inbox`, `type InboxOptions`, `type LaneShape`, `type LogEntry`, `type LoopPattern`, `type LoopVerdict`, `type Memory`, `type MemoryBoard`, `type MemoryEntry`, `type MemoryHit`, `type MemoryOptions`, `type ModelFn`, `type ModelReply`, `type ModelRequest`, `type OutwardKind`, `type Peer`, `type PeerName`, `type PeerPolicyOptions`, `type PeerReport`, `type Policy`, `type PolicyContext`, `type PolicyTool`, `type PolicyVerdict`, `type PrUpdateInput`, `type ProbeOptions`, `type Receipt`, `type ReceiptFilter`, `type ReceiptKind`, `type Receipts`, `type ReceiptsOptions`, `type Refusal`, `type RefusalCode`, `type Runner`, `type RunnerOptions`, `type ScheduleInput`, `type Scratchpad`, `type SeenStore`, `type Source`, `type StopReason`, `type Task`, `type TaskBoard`, `type Tool`, `type ToolCall`, `type ToolContext`, `type ToolDescriptor`, `type ToolPlan`, `type ToolResult`, `type Toolbelt`, `type ToolbeltOptions`, `type Traveller`, `type TravellerAsk`, `type TravellerBudget`, `type TravellerIdentity`, `type TravellerKind`, `type TravellerLease`, `type TravellerPolicyOptions`, `type TravellerVerdict`, `type TurnInput`, `type TurnRecord`, `type TurnResult`, `type Wake`, `type WakeKind`, `validateGuide`, `wakeKey`, `words`

150 test(s).

## Depends on

- `@creadev.org/tasks`
- `timestruct`

## Caps and continuation

`status()` reports the turns used, the cap the provider exposed and whether the
last reply was capped. A provider that says nothing reports no cap; one that says
`finishReason: length` reports `capped: true`.

`continue()` is a `send` with a continuation flag, not a second code path. The
same policy runs, the same dry run applies, and the model sees
`continuation: true` and the depth of the chain.

Both limits are **bounded and opt-in**: `maxContinues` and `maxDepth` default to
0, which means the frame will not continue on its own, because how many rounds an
assistant may take is a policy every adopter sets differently. Every continuation
that was allowed or refused leaves a receipt. Hitting either limit stops the chain,
asks a person, and a fresh `run()` starts a new one.

## Loop breakers

The breaker is a pure function over the recent turn stream,
`detectLoop(turns, { thresholds })`, and not a method on a conversation. The
reason is the dependency arrow: `bridgestruct` owns the conversation and is an
optional peer, so the frame cannot call it at runtime, and a breaker that needed
it would be a breaker an adopter without bridgestruct never gets.

It reads a rolling window and trips on two patterns: the same answer `repeats`
times (ignoring answers shorter than `minChars`, because three "ok"s are a terse
assistant and not a loop), and the same tool set `sameTools` times, because a lane
that keeps reading the same row is not making progress even when its words differ.

The runner keeps the window. On a trip the lane is marked `looping`, a receipt is
written with the pattern and the window, and in `stop` mode `continue` is refused
until a person calls `clearLoop(thread, by)`. The default is `warn`: it marks and
leaves a receipt but keeps answering, because a breaker that stops a working lane
on its first guess is a breaker an operator turns off.

Thresholds come from a pipestruct policy when one is present (`{ loop: {...} }` or
`{ thresholds: { loop: {...} } }`); anything missing falls back to the defaults,
and a policy that sets nonsense - a window of one turn - is ignored rather than
trusted into a breaker that trips on everything.

## What it refuses to do

- Holding a provider, a key or a prompt format. The model is a function the caller passes, and one turn is one call to it.
- Looping the model on its own. `continue` exists, but `maxContinues` and `maxDepth` default to 0, so a chain is opt-in and bounded, and a limit stops it and asks a person.
- Importing appstruct, or re-exporting a peer. The dependency arrow points up, and a peer is probed at runtime, never declared.
- Keeping memory durable: `snapshot()` and `restore()` are the seam, and a database is the caller's.
- Treating the guide as a security boundary. A scope line that says "may not write files" stops nothing; the policy is the boundary.
- A second copy of what "claimable" means: `nextTasks` from `@creadev.org/tasks` decides, through the board port.
- Trusting a traveller it cannot place. An unreadable shape, a missing identity or a lease stamp that will not parse is a refusal with a code, never a quiet allow.
- Deciding what a loop means. The breaker is a pure function over a turn stream and the frame only marks and stops; the thresholds are pipestruct's when it is present, and the defaults otherwise.

## Open work

- **decide whether a turn should see its own tool results** — The frame returns them beside the answer and does not feed them back, so a model that needs a result has to be asked again. A second model call is `continue()` today; whether it should be the frame's is open.
- **prove the traveller contract against a real vant traveller** — The frame now reads a vant `tr/1` envelope, a pipestruct permission set and a bridgestruct policy by name, and a vant-shaped fixture goes through `traveller.test.ts`. No traveller from the real package has been pointed at it, because the package is not on the registry this repo publishes to; the contract is still a guess about a shape - named plainly, and refused when it does not fit, rather than read as allow.
- **decide whether memory needs a ceiling** — The scratchpad page is bounded (`maxChars`, 4000) and `memory.forget` removes a note completely, but the kv store itself still grows without bound and `snapshot()` copies all of it. `cache`'s `maxBytes` is the pattern if a ceiling is wanted.
- **decide whether the runner should retry a refused tool** — A turn stops at the first refusal. A transient 503 from a bridge would end a turn that a second attempt would have finished.
- **decide whether the breaker should read tool arguments, not just names** — It trips on the same tool *set*, so a lane that alternates two sets - read, write, read, write - is invisible to it. Reading arguments would catch it and would make the breaker know what each tool means.
- **decide whether a continuation receipt should carry usage** — The receipt has the turn, the depth and the outcome, not the provider's token counts. Cost accounting would want them, and a provider that exposes nothing would make the field optional anyway.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
