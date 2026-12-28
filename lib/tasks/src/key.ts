/**
 * Task keys, in three families that share a shape: `T<token>-<LANE>-<nonce>`.
 *
 * **serial** - `T<number>`, the token is a counter. Under the default `global`
 * numbers policy it orders the work across every lane, and it costs
 * coordination: two agents minting from disjoint clones compute the same
 * `highest + 1`, and the collision surfaces only at merge, where the cure is
 * renumbering, which breaks every report that cited the old key. A store that
 * has decided numbers are per-lane says so in `tasks.config.json`
 * (`{"id":{"numbers":"lane"}}`), and then two lanes may both hold a `T259`.
 *
 * **diff** - `T<slot>`, the token is a base32 minute slot since an epoch. Two
 * agents minting in the same minute get different keys without talking to each
 * other, so there is nothing to renumber. The slot is an *allocation bucket*,
 * not a claim about when the work happened: a sandbox clock is not a fact, and
 * a key sorted by one is a timestamp wearing an id's clothes. Ordering stays
 * logical (slot, then nonce); the record's own clock is where time is recorded.
 *
 * **legacy** - `T<number>-<LANE>` with no nonce. Every adopter minted some of
 * these before the nonce existed, they are cited by branch names and report
 * filenames, and a migration that drops them loses the work they name. They
 * parse, they list, they close; they are never minted, and `check` counts them
 * as a warning so a store knows how much history is still un-numbered.
 */

import { randomBytes } from 'node:crypto'

export const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const NONCE_LEN = 5
export const SLOT_LEN = 5
/** Minutes a 5-character slot can address: 32^5 = 33,554,432, about 64 years. */
export const SLOT_MINUTES = Math.pow(ALPHABET.length, SLOT_LEN)
export const DEFAULT_EPOCH = '2026-01-01'
export const LANE_RE = /^[A-Z][A-Z0-9]{1,11}$/
/**
 * An issue or pull request reference: `#25`, `vant#809`,
 * `dhaupin/appstruct#26`. The repo part is optional because most rows cite the
 * repo they live in.
 */
export const LINK_RE = /^[A-Za-z0-9_./-]*#\d+$/
export type NumbersPolicy = 'global' | 'lane'
export interface IdConfig {
  mode: IdFamily
  epoch: string
  numbers: NumbersPolicy
}
const TOKEN_ALPHABET = '[0-9A-HJKMNP-TV-Z]'
const SERIAL_BODY = 'T(\\d{3,})-([A-Z][A-Z0-9]{1,11})-([0-9A-HJKMNP-TV-Z]{5})'
// A slot is five characters and must carry a letter: an all-digit slot in the
// first minutes after an epoch would read as a serial number. `mintDiffKeys`
// refuses to emit one rather than a parse rule carrying the whole weight.
const DIFF_BODY = `T((?=[0-9A-HJKMNP-TV-Z]*[A-Z])${TOKEN_ALPHABET}{${SLOT_LEN}})-([A-Z][A-Z0-9]{1,11})-([0-9A-HJKMNP-TV-Z]{5})`
// No nonce: what every adopter minted before the nonce existed. Last in the
// alternation, so `T052-PAY-EJ2DK` is read as the serial key it is and not as
// the legacy prefix `T052-PAY` followed by four junk characters.
const LEGACY_BODY = 'T(\\d{3,})-([A-Z][A-Z0-9]{1,11})'
const BOTH_BODY = `(?:${DIFF_BODY}|${SERIAL_BODY}|${LEGACY_BODY})`
export const KEY_RE = new RegExp(`\\b${BOTH_BODY}\\b`)
/**
 * Every key in a body of text. Scanning needs its own pattern: a non-global
 * regex matches once, so a store checked with `KEY_RE` would only ever see the
 * first key in each file and a duplicate could sit in row three unnoticed.
 *
 * Read with `matchAll`, which clones the pattern, so no `lastIndex` survives
 * from one document to the next.
 */
export const KEY_SCAN_RE = new RegExp(BOTH_BODY, 'g')
const EXACT_SERIAL_RE = new RegExp(`^${SERIAL_BODY}$`)
const EXACT_DIFF_RE = new RegExp(`^${DIFF_BODY}$`)
const EXACT_LEGACY_RE = new RegExp(`^${LEGACY_BODY}$`)

export const scanKeys = (text: string): string[] => [...text.matchAll(KEY_SCAN_RE)].map((match) => match[0])

// `T12-CORE-ABCDE` is what a hurried hand writes; the number must be padded.
export const SHORT_KEY_RE = /\bT\d{1,2}-[A-Z][A-Z0-9]{1,11}-[0-9A-HJKMNP-TV-Z]{5}\b/

export type IdFamily = 'serial' | 'diff' | 'legacy'

export interface TaskKey {
  family: IdFamily
  /** Zero-padded serial number, e.g. `052`. Serial and legacy families. */
  number?: string
  /** Base32 minute slot since the epoch, e.g. `0Q7X2`. Diff family only. */
  slot?: string
  lane: string
  /** Absent on a legacy key: the nonce arrived after the first adopters did. */
  nonce?: string
  /** The canonical key, reconstructed. */
  id: string
}

export function formatKey(number: string | number, lane: string, nonce: string): string {
  const n = typeof number === 'number' ? String(number).padStart(3, '0') : number.padStart(3, '0')
  return `T${n}-${lane}-${nonce}`
}

/** A key with no nonce: the shape the first adopters minted, and never one we mint. */
export function formatLegacyKey(number: string | number, lane: string): string {
  const n = typeof number === 'number' ? String(number).padStart(3, '0') : number.padStart(3, '0')
  return `T${n}-${lane}`
}

const EPOCH_RE = /^\d{4}-\d{2}-\d{2}$/

const encode = (value: number, length: number): string => {
  let out = ''
  for (let i = length - 1; i >= 0; i--) out += ALPHABET[Math.floor(value / Math.pow(ALPHABET.length, i)) % ALPHABET.length]
  return out
}

/**
 * The slot a clock reading falls in.
 *
 * One minute in 335 encodes as digits only - the first ten minutes after an
 * epoch, and then every value whose five base-32 digits all land under 10
 * (`00010` is minute 32, `00034` is minute 100). Such a slot reads as a serial
 * number, so it is refused; `mintDiffKeys` then steps to the next minute rather
 * than failing an allocation that had nothing wrong with it.
 */
export function slotFor(now: Date, epoch: string = DEFAULT_EPOCH): string {
  if (!EPOCH_RE.test(epoch)) throw new Error(`tasks: epoch must be YYYY-MM-DD, got "${epoch}"`)
  const start = Date.parse(`${epoch}T00:00:00Z`)
  if (Number.isNaN(start)) throw new Error(`tasks: epoch "${epoch}" is not a date`)
  const minutes = Math.floor((now.getTime() - start) / 60_000)
  if (minutes < 0) throw new Error(`tasks: ${now.toISOString()} is before the epoch ${epoch}; the slot would not decode`)
  if (minutes >= SLOT_MINUTES) {
    throw new Error(`tasks: ${now.toISOString()} is past the slot horizon (${SLOT_MINUTES} minutes after ${epoch}); choose a newer epoch`)
  }
  const slot = encode(minutes, SLOT_LEN)
  if (!/[A-Z]/.test(slot)) throw new Error(`tasks: slot ${slot} (${minutes} minutes after ${epoch}) is all digits; a slot must carry a letter`)
  return slot
}

export function formatDiffKey(slot: string, lane: string, nonce: string): string {
  return `T${slot}-${lane}-${nonce}`
}

export function parseKey(id: string): TaskKey | null {
  const value = id.trim()
  const diff = EXACT_DIFF_RE.exec(value)
  if (diff) return { family: 'diff', slot: diff[1], lane: diff[2], nonce: diff[3], id: formatDiffKey(diff[1], diff[2], diff[3]) }
  const serial = EXACT_SERIAL_RE.exec(value)
  if (serial) {
    return { family: 'serial', number: serial[1], lane: serial[2], nonce: serial[3], id: formatKey(serial[1], serial[2], serial[3]) }
  }
  // BACKSTRUCT: legacy-task-keys
  const legacy = EXACT_LEGACY_RE.exec(value)
  if (legacy) return { family: 'legacy', number: legacy[1], lane: legacy[2], id: formatLegacyKey(legacy[1], legacy[2]) }
  return null
}

/**
 * Order by family then token: numbered keys first (serial and the legacy keys
 * they grew out of, which read as history), diff keys by slot. Within a slot the
 * nonce decides, and that order is arbitrary on purpose - two keys minted in one
 * minute are peers, and inventing a tiebreak would be inventing a fact.
 */
export function keyOrder(a: string, b: string): number {
  const left = parseKey(a)
  const right = parseKey(b)
  if (!left || !right) return a.localeCompare(b)
  const rank = (key: TaskKey): number => (key.family === 'diff' ? 1 : 0)
  if (rank(left) !== rank(right)) return rank(left) - rank(right)
  if (left.family !== 'diff') {
    const delta = Number(left.number) - Number(right.number)
    if (delta !== 0) return delta
  } else if (left.slot !== right.slot) {
    return (left.slot ?? '').localeCompare(right.slot ?? '')
  }
  return left.id.localeCompare(right.id)
}

/**
 * The shape of `tasks.config.json`, validated into values. Pure so the rules can
 * be tested without a filesystem, and strict so a typo is refused by name: a
 * misspelled `mode` that silently means serial is how a repo keeps colliding
 * while its config says it should not.
 *
 * `numbers` is the invariant, not a style: `global` says a number belongs to one
 * task in the store, `lane` says it belongs to one task in its lane. A store that
 * has always been lane-scoped (mycelium: 29 numbers held by two lanes) cannot
 * adopt `global` without renumbering keys that are already in branch names.
 */
export function parseIdConfig(raw: unknown, where = 'tasks.config.json'): IdConfig {
  const config: IdConfig = { mode: 'serial', epoch: DEFAULT_EPOCH, numbers: 'global' }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`tasks: ${where}: expected an object`)
  const id = (raw as { id?: unknown }).id
  if (id === undefined) return config
  if (id === null || typeof id !== 'object' || Array.isArray(id)) throw new Error(`tasks: ${where}: "id" must be an object`)
  const { mode, epoch, numbers } = id as { mode?: unknown; epoch?: unknown; numbers?: unknown }
  const unknown = Object.keys(id).filter((key) => key !== 'mode' && key !== 'epoch' && key !== 'numbers')
  if (unknown.length) throw new Error(`tasks: ${where}: unknown id key(s) ${unknown.join(', ')}; expected mode, epoch, numbers`)
  if (mode !== undefined) {
    if (mode !== 'serial' && mode !== 'diff') throw new Error(`tasks: ${where}: id.mode must be "serial" or "diff", got ${JSON.stringify(mode)}`)
    config.mode = mode
  }
  if (numbers !== undefined) {
    if (numbers !== 'global' && numbers !== 'lane') {
      throw new Error(`tasks: ${where}: id.numbers must be "global" or "lane", got ${JSON.stringify(numbers)}`)
    }
    config.numbers = numbers
  }
  if (epoch !== undefined) {
    const parsed = typeof epoch === 'string' ? new Date(`${epoch}T00:00:00Z`) : null
    // `Date.parse` rolls an impossible day over (2026-02-30 becomes March 2), so
    // a real date is the one that survives a round trip.
    const real = parsed !== null && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === epoch
    if (typeof epoch !== 'string' || !EPOCH_RE.test(epoch) || !real) {
      throw new Error(`tasks: ${where}: id.epoch must be a real YYYY-MM-DD date, got ${JSON.stringify(epoch)}`)
    }
    config.epoch = epoch
  }
  return config
}

export function isKey(value: string): boolean {
  return parseKey(value) !== null
}

/**
 * A `links` cell is a reference, not a claim: an issue or pull request
 * (`#25`, `vant#809`, `dhaupin/appstruct#26`), a key in this store
 * (`T052-PAY-EJ2DK`), or a key in a sibling's (`vant:T052-PAY-EJ2DK`). A key is
 * the only way to write "blocked by that task" into a row, so refusing one left
 * every dependency as prose in a log nobody greps.
 */
export function isLink(value: string): boolean {
  if (LINK_RE.test(value)) return true
  if (isKey(value)) return true
  const qualified = /^(?:[A-Za-z0-9_.-]+\/)?[A-Za-z0-9_.-]+:(.+)$/.exec(value)
  return qualified !== null && isKey(qualified[1])
}

export function isLane(value: string): boolean {
  return LANE_RE.test(value)
}

export function randomNonce(): string {
  const bytes = randomBytes(NONCE_LEN)
  let out = ''
  for (let i = 0; i < NONCE_LEN; i++) out += ALPHABET[bytes[i] % ALPHABET.length]
  return out
}

/**
 * Mint `count` keys for a lane, numbered after the highest number in `existing`.
 *
 * `existing` must include every key already visible - the store, the open pull
 * requests, anything written down - because the number is the counter. Only
 * *numbered* keys contribute: a diff key carries a slot and a legacy key carries
 * a number, and `Number(undefined)` is `NaN`, so a store that has both families
 * used to mint `TNaN-CORE-XXXXX` - a key its own validator refuses. A key that
 * does not parse back is a bug in this function, not a row for the store.
 *
 * Under `numbers: 'lane'` the counter is per lane, so two lanes may both hold a
 * `T259`; that is the policy mycelium has always run, and it is the one that
 * survives four agents minting in four lanes at once.
 *
 * A nonce collision is not checked against a finite set; 32^5 at one allocation
 * per number is not a birthday problem worth complicating the API for, and
 * `validate` reports a duplicate that does occur.
 */
export function mintKeys(
  lane: string,
  existing: Iterable<string>,
  options: { count?: number; nonce?: () => string; numbers?: NumbersPolicy } = {},
): string[] {
  if (!isLane(lane)) throw new Error(`tasks: lane must match ${LANE_RE}, got "${lane}"`)
  const count = options.count ?? 1
  if (!Number.isInteger(count) || count < 1) throw new Error(`tasks: count must be a positive integer, got ${count}`)
  const numbers = options.numbers ?? 'global'
  if (numbers !== 'global' && numbers !== 'lane') {
    throw new Error(`tasks: numbers must be "global" or "lane", got "${numbers}"`)
  }

  let highest = 0
  for (const value of existing) {
    const key = parseKey(value)
    if (!key || key.family === 'diff' || !key.number) continue
    if (numbers === 'lane' && key.lane !== lane) continue
    highest = Math.max(highest, Number(key.number))
  }

  const nonce = options.nonce ?? randomNonce
  const out: string[] = []
  for (let i = 1; i <= count; i++) out.push(formatKey(highest + i, lane, nonce()))
  for (const key of out) {
    if (!parseKey(key)) throw new Error(`tasks: minted "${key}", which does not parse back; the counter overflowed`)
  }
  return out
}

/**
 * Mint `count` diff keys for a lane: the slot comes from the clock, the nonce
 * from randomness, and nothing is read from `existing` except to refuse a
 * repeat. Two agents minting at the same moment in different clones therefore
 * cannot collide, and neither one has to renumber anything after a merge.
 *
 * The slot steps forward when the clock lands on an all-digit one. That is an
 * allocation bucket moving by a minute, not a timestamp: no row is filed under
 * the slot, and the alternative is failing one allocation in 335 for a reason
 * the caller cannot act on.
 */
export function mintDiffKeys(
  lane: string,
  existing: Iterable<string> = [],
  options: { count?: number; now?: Date; epoch?: string; nonce?: () => string } = {},
): string[] {
  if (!isLane(lane)) throw new Error(`tasks: lane must match ${LANE_RE}, got "${lane}"`)
  const count = options.count ?? 1
  if (!Number.isInteger(count) || count < 1) throw new Error(`tasks: count must be a positive integer, got ${count}`)

  const now = options.now ?? new Date()
  const epoch = options.epoch ?? DEFAULT_EPOCH
  let slot = ''
  for (let step = 0; step < 16 && !slot; step++) {
    try {
      slot = slotFor(new Date(now.getTime() + step * 60_000), epoch)
    } catch (error) {
      if (!/is all digits/.test((error as Error).message)) throw error
    }
  }
  if (!slot) throw new Error(`tasks: no slot with a letter within 16 minutes of ${now.toISOString()}`)

  const taken = new Set(existing)
  const nonce = options.nonce ?? randomNonce
  const out: string[] = []
  for (let i = 0; i < count; i++) {
    let key = ''
    for (let attempt = 0; attempt < 64 && !key; attempt++) {
      const candidate = formatDiffKey(slot, lane, nonce())
      if (!taken.has(candidate)) key = candidate
    }
    if (!key) throw new Error(`tasks: no free nonce for ${lane} in slot ${slot} after 64 attempts`)
    taken.add(key)
    out.push(key)
  }
  return out
}
