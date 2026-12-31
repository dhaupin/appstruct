/**
 * The loop breaker: a pure read of the recent turn stream, and what it says.
 *
 * A frame that keeps sending turns to a model can loop: the same answer, or the
 * same tool call, coming back because nothing in the last turn changed the
 * situation. `bridgestruct` owns the conversation and `pipestruct` owns the
 * thresholds, but the frame cannot depend on either at runtime - both are
 * optional peers - so the breaker lives here as one function over a turn stream:
 *
 *     detectLoop(turns, { thresholds }) -> { looping, pattern, window }
 *
 * It is pure. The same stream and the same thresholds give the same verdict, and
 * the verdict carries the window it read, so a trip can be explained without
 * re-running anything. The runner keeps the rolling window and the state; this
 * file only decides.
 *
 * **Warn first.** `mode: 'warn'` marks the lane and writes a receipt but keeps
 * answering; `mode: 'stop'` refuses the next continuation until a person clears
 * it. The default is warn, because a breaker that stops a working lane on its
 * first guess is a breaker an operator turns off.
 *
 * The thresholds can come from a policy object when a pipestruct one is present:
 * `{ loop: { repeats, window, ... } }` or `{ thresholds: { loop: {...} } }` are
 * both read, and anything missing falls back to `BREAKER_DEFAULTS`. A policy that
 * sets nonsense (a window of zero, repeats of one) is ignored in favour of the
 * default rather than trusted into a breaker that trips on everything.
 */

export interface TurnRecord {
  thread: string
  /** What the assistant answered. */
  text: string
  /** The tools the turn called, in order. */
  tools?: readonly string[]
  at?: string
}

export interface BreakerThresholds {
  /** How many recent turns are read. */
  window: number
  /** How many equal answers, in a row, trip the breaker. */
  repeats: number
  /** How many equal tool signatures, in a row, trip the breaker. */
  sameTools: number
  /** An answer shorter than this many characters is not evidence of anything. */
  minChars: number
}

export const BREAKER_DEFAULTS: BreakerThresholds = { window: 6, repeats: 3, sameTools: 3, minChars: 12 }

export type LoopPattern = 'same-answer' | 'same-tools'

export interface LoopVerdict {
  looping: boolean
  pattern?: LoopPattern
  /** One sentence a person can read in a receipt. */
  detail?: string
  /** The rolling window the verdict read, oldest first. */
  window: TurnRecord[]
}

export type BreakerMode = 'warn' | 'stop'

export interface BreakerOptions {
  /** `warn` marks the lane; `stop` refuses continuations until a person clears it. */
  mode?: BreakerMode
  thresholds?: Partial<BreakerThresholds>
  /** A pipestruct policy object, when one is present. Its loop thresholds win. */
  policy?: unknown
}

const positive = (value: unknown, fallback: number, least = 1): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= least ? Math.floor(value) : fallback

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined

/**
 * The loop thresholds a policy object carries, when it carries any.
 *
 * Read from `policy.loop` or `policy.thresholds.loop`. Nothing else is guessed:
 * a policy with a `timeout` and no loop block says nothing about looping.
 */
export function thresholdsFrom(policy: unknown): Partial<BreakerThresholds> {
  const source = record(policy)
  if (!source) return {}
  const block = record(source.loop) ?? record(record(source.thresholds)?.loop)
  if (!block) return {}
  const out: Partial<BreakerThresholds> = {}
  // A window of one turn, or a breaker that trips on one turn, is not a breaker:
  // it is a lane that stops working, so anything below two falls back.
  if (typeof block.window === 'number') out.window = positive(block.window, BREAKER_DEFAULTS.window, 2)
  if (typeof block.repeats === 'number') out.repeats = positive(block.repeats, BREAKER_DEFAULTS.repeats, 2)
  if (typeof block.sameTools === 'number') out.sameTools = positive(block.sameTools, BREAKER_DEFAULTS.sameTools, 2)
  if (typeof block.minChars === 'number') out.minChars = positive(block.minChars, BREAKER_DEFAULTS.minChars)
  return out
}

/** The thresholds in force: the defaults, then the policy's, then the caller's. */
export function breakerThresholds(options: BreakerOptions = {}): BreakerThresholds {
  const fromPolicy = thresholdsFrom(options.policy)
  const fromCaller = options.thresholds ?? {}
  return {
    window: positive(fromCaller.window ?? fromPolicy.window, BREAKER_DEFAULTS.window, 2),
    repeats: positive(fromCaller.repeats ?? fromPolicy.repeats, BREAKER_DEFAULTS.repeats, 2),
    sameTools: positive(fromCaller.sameTools ?? fromPolicy.sameTools, BREAKER_DEFAULTS.sameTools, 2),
    minChars: positive(fromCaller.minChars ?? fromPolicy.minChars, BREAKER_DEFAULTS.minChars),
  }
}

const normal = (text: string): string => String(text ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

const signature = (tools: readonly string[] | undefined): string =>
  [...(tools ?? [])].map((tool) => String(tool)).sort().join(',')

/**
 * Is this stream looping?
 *
 * Two patterns, both about repetition rather than about content:
 *
 * - `same-answer` - the last `repeats` answers are the same text, and long
 *   enough that the sameness means something. Three "ok"s in a row are a terse
 *   assistant, not a loop.
 * - `same-tools` - the last `sameTools` turns called the same set of tools. A
 *   lane that keeps reading the same row and writing the same file is not making
 *   progress even when its answers differ.
 *
 * The window is the tail of the stream, so a long session only ever reads what
 * it needs.
 */
export function detectLoop(turns: readonly TurnRecord[], options: BreakerOptions = {}): LoopVerdict {
  const thresholds = breakerThresholds(options)
  const window = [...(turns ?? [])].slice(-thresholds.window)
  const verdict = (looping: boolean, extra: Partial<LoopVerdict> = {}): LoopVerdict => ({
    looping,
    window,
    ...extra,
  })

  if (window.length < Math.min(thresholds.repeats, thresholds.sameTools)) return verdict(false)

  const answers = window.slice(-thresholds.repeats).map((turn) => normal(turn.text))
  if (answers.length === thresholds.repeats && answers[0].length >= thresholds.minChars) {
    if (answers.every((answer) => answer === answers[0])) {
      return verdict(true, {
        pattern: 'same-answer',
        detail: `the last ${thresholds.repeats} turns answered the same ${answers[0].length} characters`,
      })
    }
  }

  const calls = window.slice(-thresholds.sameTools).map((turn) => signature(turn.tools))
  if (calls.length === thresholds.sameTools && calls[0]) {
    if (calls.every((call) => call === calls[0])) {
      return verdict(true, {
        pattern: 'same-tools',
        detail: `the last ${thresholds.sameTools} turns called the same tools: ${calls[0]}`,
      })
    }
  }

  return verdict(false)
}
