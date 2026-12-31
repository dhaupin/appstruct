/**
 * `@creadev.org/assistant` - what an assistant is, as a library.
 *
 * `bridgestruct` is the wire, `pipestruct` is the gate, `vant` is the org and
 * travellers. Each one is a product on its own, and none of them says what the
 * thing in the middle is. This package is that missing piece, small enough to
 * read: a guide, an inbox, a toolbelt, memory, and a runner that does one turn.
 *
 * ```typescript
 * import { createInbox, createMemory, createToolbelt, createRunner, loadGuide, memoryTools } from '@creadev.org/assistant'
 *
 * const guide = loadGuide('buffy', files)            // persona, scope, style, rules
 * const memory = createMemory()
 * const toolbelt = createToolbelt(memoryTools(memory))
 * const runner = createRunner({ guide, model, toolbelt, memory })
 *
 * const inbox = createInbox({ sources: [chatFinished, nightly] })
 * for (const wake of await inbox.drain()) await runner.run({ thread: wake.thread ?? 'main', wake })
 * ```
 *
 * Three rules hold the package together:
 *
 * 1. **It runs with nothing installed.** No peer is required, no provider is
 *    built in, and no key is read. `probePeers()` says what is present in one
 *    line, and a tool that needs an absent peer refuses by name.
 * 2. **It never imports appstruct.** The dependency arrow points up. `tasks`
 *    and `timestruct` are declared siblings; `bridgestruct`, `pipestruct` and
 *    `vant` are probed at runtime and never declared.
 * 3. **A refusal is a result, not a crash.** A tool that cannot run returns
 *    `ok: false` with a reason, a turn that stops on one says `stopped:
 *    'refused'`, and a wake without an id is refused instead of minted.
 */

export {
  GUIDE_FILES,
  GuideError,
  loadGuide,
  parseGuide,
  renderGuide,
  validateGuide,
  type Guide,
  type GuideInput,
  type GuidePart,
} from './guide.js'

export {
  createInbox,
  createMemorySeen,
  wakeKey,
  type Inbox,
  type InboxOptions,
  type SeenStore,
  type Source,
  type Wake,
  type WakeKind,
} from './inbox.js'

export {
  allowAllPolicy,
  allowToolsPolicy,
  combinePolicies,
  grantPolicy,
  localOnlyPolicy,
  type Grant,
  type OutwardKind,
  type Policy,
  type PolicyContext,
  type PolicyTool,
  type PolicyVerdict,
} from './policy.js'

export {
  PEERS,
  localOnly,
  peerPolicy,
  probePeers,
  type Peer,
  type PeerName,
  type PeerPolicyOptions,
  type PeerReport,
  type ProbeOptions,
} from './peers.js'

export {
  bridgeSource,
  bridgeTools,
  isBridge,
  type BridgeCapabilities,
  type BridgeLike,
  type BridgeMessageLike,
  type BridgeSourceOptions,
  type ConversationReadLike,
} from './bridges.js'

export {
  createToolbelt,
  defineTool,
  type Tool,
  type ToolCall,
  type ToolContext,
  type ToolDescriptor,
  type ToolPlan,
  type ToolResult,
  type Toolbelt,
  type ToolbeltOptions,
} from './toolbelt.js'

export { memoryTools } from './tools.js'

export {
  createMemory,
  createScratchpad,
  scratchpadKey,
  words,
  type Memory,
  type MemoryEntry,
  type MemoryHit,
  type MemoryOptions,
  type Scratchpad,
} from './memory.js'

export {
  createFileBoard,
  createMemoryBoard,
  type FileBoardOptions,
  type LaneShape,
  type LogEntry,
  type MemoryBoard,
  type Task,
  type TaskBoard,
} from './board.js'

export {
  createRunner,
  dayOf,
  type ModelFn,
  type ModelReply,
  type ModelRequest,
  type Runner,
  type RunnerOptions,
  type StopReason,
  type TurnInput,
  type TurnResult,
} from './runner.js'

export {
  REFUSALS,
  refusal,
  refusalCode,
  type Refusal,
  type RefusalCode,
} from './refusals.js'

export {
  createMemoryReceipts,
  stopwatch,
  type Receipt,
  type ReceiptFilter,
  type ReceiptKind,
  type Receipts,
  type ReceiptsOptions,
} from './receipts.js'

export {
  TravellerShapeError,
  readTraveller,
  travellerPolicy,
  travellerRefusal,
  type Traveller,
  type TravellerAsk,
  type TravellerBudget,
  type TravellerIdentity,
  type TravellerKind,
  type TravellerLease,
  type TravellerPolicyOptions,
  type TravellerVerdict,
} from './traveller.js'


export {
  BREAKER_DEFAULTS,
  breakerThresholds,
  detectLoop,
  thresholdsFrom,
  type BreakerMode,
  type BreakerOptions,
  type BreakerThresholds,
  type LoopPattern,
  type LoopVerdict,
  type TurnRecord,
} from './breaker.js'

export {
  appWake,
  chatTurnWake,
  prUpdateWake,
  scheduleWake,
  type AppEventInput,
  type ChatTurnInput,
  type PrUpdateInput,
  type ScheduleInput,
} from './sources.js'

export { scratchpadTools } from './tools.js'

export type { ScratchpadOptions } from './memory.js'

export type { RunnerStatus, SendOptions } from './runner.js'
