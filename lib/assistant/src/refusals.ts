/**
 * The refusal registry: every way this frame says no, in one closed list.
 *
 * A refusal is a result, not a crash, and a caller has to branch on it without
 * reading prose. So a refusal is `{ ok: false, code, reason }`, where `code` is
 * one of the names below and `reason` is the name's sentence plus the detail of
 * this particular call. The list is closed on purpose: `refusal()` accepts a
 * `RefusalCode`, so a new way to say no is a new line here rather than a string
 * invented at a call site, and a test can prove that every code is reachable and
 * that no refusal is assembled from parts.
 *
 * Two rules make the codes worth having:
 *
 * 1. **The code is stable; the reason is for a person.** A caller compares
 *    `code`; a log prints `reason`. Changing a sentence is not a breaking
 *    change, changing a code is.
 * 2. **The frame refuses in its own words.** When a refusal is the frame's - a
 *    missing grant, a traveller it cannot place - the provider is never reached
 *    and never quoted. A provider's own error is carried in the detail, not
 *    passed off as the frame's verdict.
 */

export const REFUSALS = {
  // The guide.
  'guide/empty': 'a guide part is empty',
  'guide/invalid': 'the guide is not usable',
  'guide/changed': 'the guide changed between turns',

  // The inbox.
  'inbox/no-id': 'a wake has no id, so it cannot be deduped',
  'inbox/source-failed': 'an inbox source failed',

  // The board.
  'board/no-board': 'no board is attached, so no row can be claimed',
  'board/claim-refused': 'the task store refused the claim',
  'board/not-claimable': 'the row is not claimable',

  // The toolbelt.
  'tool/unknown': 'no tool has that name',
  'tool/plan-failed': 'the plan failed',
  'tool/failed': 'the tool failed',
  'tool/timeout': 'the tool did not finish in time',
  'tool/too-many': 'the reply asked for more tool calls than one turn may make',

  // Who it may speak for.
  'grant/missing': 'no grant is held for this outward action',
  'grant/revoked': 'the grant for this outward action is revoked',
  'grant/refused': 'the grant does not cover this outward action',

  // A traveller, and the three questions it answers.
  'traveller/unrecognised': 'the traveller is not a shape this frame can place',
  'traveller/no-identity': 'the traveller names no one, so it cannot say who it speaks for',
  'traveller/no-permission': 'the traveller says nothing about this tool',
  'traveller/not-permitted': 'the traveller does not permit this tool',
  'traveller/unknown-object': 'the traveller does not cover this object',
  'traveller/org-mismatch': 'the traveller speaks for another org',
  'traveller/role-mismatch': 'the traveller holds another role',
  'traveller/lease-expired': 'the traveller lease has expired',
  'traveller/budget-exhausted': 'the traveller budget is spent',
  'traveller/threw': 'the traveller threw instead of answering',

  // The runner.
  'runner/no-turn': 'a turn needs a thread',
  'runner/no-next-tasks': 'this task store does not export nextTasks',
  'runner/capped': 'the provider capped the reply',
  'runner/continue-limit': 'the continuation limit is reached',
  'runner/depth-limit': 'the continuation depth is reached',
  'runner/looping': 'the lane is looping',
} as const

export type RefusalCode = keyof typeof REFUSALS

export interface Refusal {
  ok: false
  code: RefusalCode
  /** The code's sentence, plus this call's detail. */
  reason: string
}

/**
 * A refusal, in the registry's own words.
 *
 * `detail` is appended, never substituted: a refusal that reads only as detail
 * is a refusal whose code cannot be checked by eye.
 */
export function refusal(code: RefusalCode, detail?: string): Refusal {
  const sentence = REFUSALS[code]
  const extra = String(detail ?? '').trim()
  return { ok: false, code, reason: extra ? `${sentence}: ${extra}` : sentence }
}

/** The code a refusal carries, or `undefined` for anything that is not one. */
export function refusalCode(value: unknown): RefusalCode | undefined {
  const code = (value as { code?: unknown } | null | undefined)?.code
  return typeof code === 'string' && code in REFUSALS ? (code as RefusalCode) : undefined
}
