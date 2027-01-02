/**
 * Task keys, in three families that share a shape: `T<token>-<LANE>-<nonce>`.
 *
 * **slot** - `T<slot>`, the token is a base32 minute slot since an epoch. Two
 * agents minting in the same minute get different keys without talking to each
 * other, so there is nothing to renumber. The slot is an *allocation bucket*,
 * not a claim about when the work happened: a sandbox clock is not a fact, and
 * a key sorted by one is a timestamp wearing an id's clothes. Ordering stays
 * logical (slot, then nonce); the record's own clock is where time is recorded.
 *
 * **serial** - `T<number>`, the token is a counter. Under the default `global`
 * numbers policy it orders the work across every lane, and it costs
 * coordination: two agents minting from disjoint clones compute the same
 * `highest + 1`, and the collision surfaces only at merge, where the cure is
 * renumbering, which breaks every report that cited the old key. A store that
 * has decided numbers are per-lane says so in `tasks.config.json`
 * (`{"id":{"numbers":"lane"}}`), and then two lanes may both hold a `T259`.
 *
 * **human** - `T<number>-<LANE>` with no nonce. Readable out loud and in a
 * ticket title, which is why people want it, and it costs the thing the nonce
 * bought: two branches minting at once will choose the same number. That is a
 * promise about allocation, not a shape, so a merge that produces two `T052`
 * rows is refused rather than repaired.
 *
 * `diff` and `legacy` were the names these two families carried before v2:
 * `diff` is `slot`, and a nonce-less key is `human`. The ids did not change, so
 * a store that has both keeps reading both.
 *
 * A lane is a path (`PAY-STRIPE-CHARGE`), because retrofitting a hierarchy onto
 * a flat namespace is the change nobody schedules. One consequence is
 * structural and is refused rather than guessed: a lane whose last segment is
 * five base32 characters (`PAY-ZMZJX`) is indistinguishable from lane `PAY` plus
 * the nonce `ZMZJX`, so a key in it would be read as a different key. A
 * trailing five-character base32 segment is always a nonce.
 */

import { randomBytes } from 'node:crypto'

export const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const NONCE_LEN = 5
export const SLOT_LEN = 5
/** Minutes a 5-character slot can address: 32^5 = 33,554,432, about 64 years. */
export const SLOT_MINUTES = Math.pow(ALPHABET.length, SLOT_LEN)
export const DEFAULT_EPOCH = '2026-01-01'
const SEGMENT_SRC = '[A-Z][A-Z0-9]{1,11}'
export const LANE_RE = new RegExp(`^${SEGMENT_SRC}$`)
/** A lane is a path of one or more segments: `PAY`, `PAY-STRIPE`. */
export const LANE_PATH_RE = new RegExp(`^${SEGMENT_SRC}(?:-${SEGMENT_SRC})*$`)
/** The nonce shape, which a lane's last segment must never imitate. */
export const NONCE_RE = /^[0-9A-HJKMNP-TV-Z]{5}$/
/**
 * An issue or pull request reference: `#25`, `vant#809`,
 * `dhaupin/appstruct#26`. The repo part is optional because most rows cite the
 * repo they live in.
 */
export const LINK_RE = /^[A-Za-z0-9_./-]*#\d+$/
export type NumbersPolicy = 'global' | 'lane' | 'path'
/**
 * A bundle of id knobs, so a store can say how it works instead of which knobs
 * it sets. `solo` is one person and readable keys; `team` is several people and
 * a counter with a nonce; `fleet` is agents that must not coordinate. A knob set
 * beside the profile wins - the profile is a default, not a lock.
 */
export type IdProfile = 'solo' | 'team' | 'fleet'
const PROFILES: Record<IdProfile, { family: IdFamily; numbers: NumbersPolicy }> = {
  solo: { family: 'human', numbers: 'lane' },
  team: { family: 'serial', numbers: 'global' },
  fleet: { family: 'slot', numbers: 'global' },
}
export interface IdConfig {
  /** What this store mints. */
  family: IdFamily
  /** What it reads. Widened by the families its own rows are in. */
  accepts: IdFamily[]
  epoch: string
  numbers: NumbersPolicy
  /**
   * Lane TAGS this store declares: `SYN-SCALE` is the lane `SYN` plus the work
   * `SCALE`, and a row keyed `T0G2MM-SYN-SCALE-TVBTF` belongs in `SYN.md`.
   *
   * A declared word, not a shape. The last segment of a lane path is where a
   * truncated nonce lands (`T052-PAY-EJ2D` reads as lane `PAY-EJ2D`), and that
   * typo is caught as `wrong-lane`; a shape rule would have to let any
   * nonce-shaped word through, which reopens exactly that hole.
   */
  tags: string[]
}
const TOKEN_ALPHABET = '[0-9A-HJKMNP-TV-Z]'
const LANE_PATH_SRC = `${SEGMENT_SRC}(?:-${SEGMENT_SRC})*`
const SERIAL_BODY = `T(\\d{3,})-(${LANE_PATH_SRC})-(${TOKEN_ALPHABET}{5})`
// A slot is five characters and must carry a letter: an all-digit slot in the
// first minutes after an epoch would read as a serial number. `mintDiffKeys`
// refuses to emit one rather than a parse rule carrying the whole weight.
const SLOT_BODY = `T((?=[0-9A-HJKMNP-TV-Z]*[A-Z])${TOKEN_ALPHABET}{${SLOT_LEN}})-(${LANE_PATH_SRC})-(${TOKEN_ALPHABET}{5})`
// No nonce: what every adopter minted before the nonce existed. Last in the
// alternation, so `T052-PAY-EJ2DK` is read as the serial key it is and not as
// the legacy prefix `T052-PAY` followed by four junk characters.
// No nonce: the human family, and what every adopter minted before the nonce
// existed. Last in the alternation, so `T052-PAY-EJ2DK` is read as the serial key
// it is and not as the human prefix `T052-PAY` followed by four junk characters.
const HUMAN_BODY = `T(\\d{3,})-(${LANE_PATH_SRC})`
const BOTH_BODY = `(?:${SLOT_BODY}|${SERIAL_BODY}|${HUMAN_BODY})`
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
const EXACT_SLOT_RE = new RegExp(`^${SLOT_BODY}$`)
const EXACT_HUMAN_RE = new RegExp(`^${HUMAN_BODY}$`)

export const scanKeys = (text: string): string[] => [...text.matchAll(KEY_SCAN_RE)].map((match) => match[0])

// `T12-CORE-ABCDE` is what a hurried hand writes; the number must be padded.
export const SHORT_KEY_RE = /\bT\d{1,2}-[A-Z][A-Z0-9]{1,11}-[0-9A-HJKMNP-TV-Z]{5}\b/

export type IdFamily = 'slot' | 'serial' | 'human'

export interface TaskKey {
  family: IdFamily
  /** Zero-padded serial number, e.g. `052`. Serial and legacy families. */
  number?: string
  /** Base32 minute slot since the epoch, e.g. `0Q7X2`. Slot family only. */
  slot?: string
  /** A lane path, e.g. `PAY-STRIPE`. */
  lane: string
  /** Absent on a human key: no nonce is what makes it readable out loud. */
  nonce?: string
  /** The canonical key, reconstructed. */
  id: string
}

export function formatKey(number: string | number, lane: string, nonce: string): string {
  const n = typeof number === 'number' ? String(number).padStart(3, '0') : number.padStart(3, '0')
  return `T${n}-${lane}-${nonce}`
}

/** A key with no nonce: readable out loud, and allocated in one place. */
export function formatHumanKey(number: string | number, lane: string): string {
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
  // `Date.parse` rolls `2026-02-30` over to March 2, so a real epoch is the one
  // that survives the round trip - the same rule `parseIdConfig` applies.
  if (Number.isNaN(start) || new Date(start).toISOString().slice(0, 10) !== epoch) {
    throw new Error(`tasks: epoch "${epoch}" is not a real date`)
  }
  // An invalid clock reached `encode` as NaN and produced `undefined` five
  // times, so the failure arrived as "slot undefinedundefined… is all digits".
  if (Number.isNaN(now.getTime())) throw new Error('tasks: slotFor needs a real instant, got an invalid Date')
  const minutes = Math.floor((now.getTime() - start) / 60_000)
  if (minutes < 0) throw new Error(`tasks: ${now.toISOString()} is before the epoch ${epoch}; the slot would not decode`)
  if (minutes >= SLOT_MINUTES) {
    throw new Error(`tasks: ${now.toISOString()} is past the slot horizon (${SLOT_MINUTES} minutes after ${epoch}); choose a newer epoch`)
  }
  const slot = encode(minutes, SLOT_LEN)
  if (!/[A-Z]/.test(slot)) throw new Error(`tasks: slot ${slot} (${minutes} minutes after ${epoch}) is all digits; a slot must carry a letter`)
  return slot
}

export function formatSlotKey(slot: string, lane: string, nonce: string): string {
  return `T${slot}-${lane}-${nonce}`
}

export function parseKey(id: string): TaskKey | null {
  const value = id.trim()
  const slot = EXACT_SLOT_RE.exec(value)
  if (slot) return { family: 'slot', slot: slot[1], lane: slot[2], nonce: slot[3], id: formatSlotKey(slot[1], slot[2], slot[3]) }
  const serial = EXACT_SERIAL_RE.exec(value)
  if (serial) {
    return { family: 'serial', number: serial[1], lane: serial[2], nonce: serial[3], id: formatKey(serial[1], serial[2], serial[3]) }
  }
  // BACKSTRUCT: nonce-less-keys
  const human = EXACT_HUMAN_RE.exec(value)
  if (human) return { family: 'human', number: human[1], lane: human[2], id: formatHumanKey(human[1], human[2]) }
  return null
}

/**
 * Order by family then token: numbered keys first (serial and the human keys
 * they grow out of, which read as history), slot keys by slot. Within a slot the
 * nonce decides, and that order is arbitrary on purpose - two keys minted in one
 * minute are peers, and inventing a tiebreak would be inventing a fact.
 */
export function keyOrder(a: string, b: string): number {
  const left = parseKey(a)
  const right = parseKey(b)
  if (!left || !right) return a.localeCompare(b)
  const rank = (key: TaskKey): number => (key.family === 'slot' ? 1 : 0)
  if (rank(left) !== rank(right)) return rank(left) - rank(right)
  if (left.family !== 'slot') {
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
 * task in the store, `lane` says it belongs to one task under one root lane, and
 * `path` says one task in one leaf lane. A store that
 * has always been lane-scoped (mycelium: 29 numbers held by two lanes) cannot
 * adopt `global` without renumbering keys that are already in branch names.
 */
export function parseIdConfig(raw: unknown, where = 'tasks.config.json'): IdConfig {
  const config: IdConfig = { family: 'serial', accepts: ['serial'], epoch: DEFAULT_EPOCH, numbers: 'global', tags: [] }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`tasks: ${where}: expected an object`)
  const id = (raw as { id?: unknown }).id
  if (id === undefined) return config
  if (id === null || typeof id !== 'object' || Array.isArray(id)) throw new Error(`tasks: ${where}: "id" must be an object`)
  const { profile, family, mode, accepts, epoch, numbers, tags } = id as {
    profile?: unknown
    family?: unknown
    mode?: unknown
    accepts?: unknown
    epoch?: unknown
    numbers?: unknown
    tags?: unknown
  }
  const known = ['profile', 'family', 'mode', 'accepts', 'epoch', 'numbers', 'tags']
  const unknown = Object.keys(id).filter((key) => !known.includes(key))
  if (unknown.length) {
    throw new Error(`tasks: ${where}: unknown id key(s) ${unknown.join(', ')}; expected ${known.join(', ')}`)
  }
  if (family !== undefined && mode !== undefined) {
    throw new Error(
      `tasks: ${where}: id.family and id.mode are both set; mode is the old name for family, and two answers is one too many`,
    )
  }
  if (profile !== undefined) {
    if (profile !== 'solo' && profile !== 'team' && profile !== 'fleet') {
      throw new Error(`tasks: ${where}: id.profile must be "solo", "team" or "fleet", got ${JSON.stringify(profile)}`)
    }
    config.family = PROFILES[profile].family
    config.numbers = PROFILES[profile].numbers
  }
  if (family !== undefined) {
    if (family !== 'slot' && family !== 'serial' && family !== 'human') {
      throw new Error(`tasks: ${where}: id.family must be "slot", "serial" or "human", got ${JSON.stringify(family)}`)
    }
    config.family = family
  }
  // BACKSTRUCT: id-mode-alias
  if (mode !== undefined) {
    if (mode !== 'serial' && mode !== 'diff') {
      throw new Error(`tasks: ${where}: id.mode must be "serial" or "diff", got ${JSON.stringify(mode)}`)
    }
    config.family = mode === 'diff' ? 'slot' : 'serial'
  }
  if (tags !== undefined) {
    if (!Array.isArray(tags)) throw new Error(`tasks: ${where}: "id.tags" must be an array of lane tags (SCALE, ART)`)
    const seen = new Set<string>()
    for (const tag of tags) {
      // A tag is a LANE SEGMENT: a word a person typed, never a hex chunk and
      // never a path (the path is what the tag extends).
      if (typeof tag !== 'string' || !/^[A-Z][A-Z0-9]{1,11}$/.test(tag)) {
        throw new Error(`tasks: ${where}: "id.tags" holds ${JSON.stringify(tag)}; a tag is 2-12 characters of A-Z0-9, starting with a letter (SCALE)`)
      }
      if (seen.has(tag)) throw new Error(`tasks: ${where}: "id.tags" declares ${tag} twice`)
      seen.add(tag)
    }
    config.tags = [...tags]
  }
  if (accepts !== undefined) {
    if (!Array.isArray(accepts) || accepts.length === 0) {
      throw new Error(`tasks: ${where}: id.accepts must be a non-empty array of families, got ${JSON.stringify(accepts)}`)
    }
    for (const value of accepts) {
      if (value !== 'slot' && value !== 'serial' && value !== 'human') {
        throw new Error(`tasks: ${where}: id.accepts contains ${JSON.stringify(value)}; families are slot, serial, human`)
      }
    }
    config.accepts = [...new Set(accepts as IdFamily[])]
  }
  if (accepts === undefined) config.accepts = [config.family]
  if (numbers !== undefined) {
    if (numbers !== 'global' && numbers !== 'lane' && numbers !== 'path') {
      throw new Error(`tasks: ${where}: id.numbers must be "global", "lane" or "path", got ${JSON.stringify(numbers)}`)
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
    if (config.family !== 'slot') {
      throw new Error(
        `tasks: ${where}: id.epoch only means something to the slot family, and this store mints ${config.family}; ` +
          `a counter does not need an origin`,
      )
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
  return LANE_PATH_RE.test(value)
}

/** The first segment of a lane path: what `numbers: "lane"` counts per. */
export function rootLane(lane: string): string {
  return lane.split('-')[0]
}

/**
 * A lane whose last segment looks like a nonce. Every key in it would parse as a
 * key in its parent lane with that nonce, so the lane cannot be declared and a
 * file that uses it is refused rather than silently read as something else.
 */
export function isAmbiguousLane(lane: string): boolean {
  const segments = lane.split('-')
  return segments.length > 1 && NONCE_RE.test(segments[segments.length - 1])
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
  options: { count?: number; nonce?: () => string; numbers?: NumbersPolicy; family?: IdFamily } = {},
): string[] {
  if (!isLane(lane)) throw new Error(`tasks: lane must match ${LANE_PATH_RE}, got "${lane}"`)
  if (isAmbiguousLane(lane)) {
    throw new Error(`tasks: lane "${lane}" ends in a nonce-shaped segment; every key in it would read as a key in its parent`)
  }
  const count = options.count ?? 1
  if (!Number.isInteger(count) || count < 1) throw new Error(`tasks: count must be a positive integer, got ${count}`)
  const numbers = options.numbers ?? 'global'
  if (numbers !== 'global' && numbers !== 'lane' && numbers !== 'path') {
    throw new Error(`tasks: numbers must be "global", "lane" or "path", got "${numbers}"`)
  }
  const family = options.family ?? 'serial'
  if (family === 'slot') throw new Error('tasks: the slot family mints from a clock, not a counter; use mintSlotKeys')

  let highest = 0
  for (const value of existing) {
    const key = parseKey(value)
    if (!key || key.family === 'slot' || !key.number) continue
    if (numbers === 'lane' && rootLane(key.lane) !== rootLane(lane)) continue
    if (numbers === 'path' && key.lane !== lane) continue
    highest = Math.max(highest, Number(key.number))
  }

  const nonce = options.nonce ?? randomNonce
  const out: string[] = []
  for (let i = 1; i <= count; i++) {
    out.push(family === 'human' ? formatHumanKey(highest + i, lane) : formatKey(highest + i, lane, nonce()))
  }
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
export function mintSlotKeys(
  lane: string,
  existing: Iterable<string> = [],
  options: { count?: number; now?: Date; epoch?: string; nonce?: () => string } = {},
): string[] {
  if (!isLane(lane)) throw new Error(`tasks: lane must match ${LANE_PATH_RE}, got "${lane}"`)
  if (isAmbiguousLane(lane)) {
    throw new Error(`tasks: lane "${lane}" ends in a nonce-shaped segment; every key in it would read as a key in its parent`)
  }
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
      const candidate = formatSlotKey(slot, lane, nonce())
      if (!taken.has(candidate)) key = candidate
    }
    if (!key) throw new Error(`tasks: no free nonce for ${lane} in slot ${slot} after 64 attempts`)
    taken.add(key)
    out.push(key)
  }
  // `mintKeys` refuses a key it cannot read back; this one has to as well, or a
  // slot the epoch check missed would become a row the store cannot parse.
  for (const key of out) {
    if (!parseKey(key)) throw new Error(`tasks: minted "${key}", which does not parse back`)
  }
  return out
}
