/**
 * Task keys, in two families that share a shape: `T<token>-<LANE>-<nonce>`.
 *
 * **serial** - `T<number>`, the token is a global counter. It orders the work
 * across every lane, and it costs coordination: two agents minting from
 * disjoint clones compute the same `highest + 1`, and the collision surfaces
 * only at merge, where the cure is renumbering, which breaks every report that
 * cited the old key.
 *
 * **diff** - `T<slot>`, the token is a base32 minute slot since an epoch. Two
 * agents minting in the same minute get different keys without talking to each
 * other, so there is nothing to renumber. The slot is an *allocation bucket*,
 * not a claim about when the work happened: a sandbox clock is not a fact, and
 * a key sorted by one is a timestamp wearing an id's clothes. Ordering stays
 * logical (slot, then nonce); the record's own clock is where time is recorded.
 */

import { randomBytes } from 'node:crypto'

export const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const NONCE_LEN = 5
export const SLOT_LEN = 5
/** Minutes a 5-character slot can address: 32^5 = 33,554,432, about 64 years. */
export const SLOT_MINUTES = Math.pow(ALPHABET.length, SLOT_LEN)
export const DEFAULT_EPOCH = '2026-01-01'
export const LANE_RE = /^[A-Z][A-Z0-9]{1,11}$/
const TOKEN_ALPHABET = '[0-9A-HJKMNP-TV-Z]'
const SERIAL_BODY = 'T(\\d{3,})-([A-Z][A-Z0-9]{1,11})-([0-9A-HJKMNP-TV-Z]{5})'
// A slot is five characters and must carry a letter: an all-digit slot in the
// first minutes after an epoch would read as a serial number. `mintDiffKeys`
// refuses to emit one rather than a parse rule carrying the whole weight.
const DIFF_BODY = `T((?=[0-9A-HJKMNP-TV-Z]*[A-Z])${TOKEN_ALPHABET}{${SLOT_LEN}})-([A-Z][A-Z0-9]{1,11})-([0-9A-HJKMNP-TV-Z]{5})`
const BOTH_BODY = `(?:${DIFF_BODY}|${SERIAL_BODY})`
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

export const scanKeys = (text: string): string[] => [...text.matchAll(KEY_SCAN_RE)].map((match) => match[0])

// `T12-CORE-ABCDE` is what a hurried hand writes; the number must be padded.
export const SHORT_KEY_RE = /\bT\d{1,2}-[A-Z][A-Z0-9]{1,11}-[0-9A-HJKMNP-TV-Z]{5}\b/

export type IdFamily = 'serial' | 'diff'

export interface TaskKey {
  family: IdFamily
  /** Zero-padded serial number, e.g. `052`. Serial family only. */
  number?: string
  /** Base32 minute slot since the epoch, e.g. `0Q7X2`. Diff family only. */
  slot?: string
  lane: string
  nonce: string
  /** The canonical key, reconstructed. */
  id: string
}

export function formatKey(number: string | number, lane: string, nonce: string): string {
  const n = typeof number === 'number' ? String(number).padStart(3, '0') : number.padStart(3, '0')
  return `T${n}-${lane}-${nonce}`
}

const EPOCH_RE = /^\d{4}-\d{2}-\d{2}$/

const encode = (value: number, length: number): string => {
  let out = ''
  for (let i = length - 1; i >= 0; i--) out += ALPHABET[Math.floor(value / Math.pow(ALPHABET.length, i)) % ALPHABET.length]
  return out
}

/** The slot a clock reading falls in, refused by name when it cannot be one. */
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
  // The first minutes after an epoch encode as digits only, which would read as
  // a serial number. Refusing here keeps the parse rule truthful.
  if (!/[A-Z]/.test(slot)) throw new Error(`tasks: slot ${slot} is all digits; the epoch must be at least 10 minutes before the clock`)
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
  return null
}

/**
 * Order by family then token: serial keys first (they predate the switch, so
 * they read as history), diff keys by slot. Within a slot the nonce decides,
 * and that order is arbitrary on purpose - two keys minted in one minute are
 * peers, and inventing a tiebreak would be inventing a fact.
 */
export function keyOrder(a: string, b: string): number {
  const left = parseKey(a)
  const right = parseKey(b)
  if (!left || !right) return a.localeCompare(b)
  if (left.family !== right.family) return left.family === 'serial' ? -1 : 1
  if (left.family === 'serial') {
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
 */
export function parseIdConfig(raw: unknown, where = 'tasks.config.json'): { mode: IdFamily; epoch: string } {
  const config = { mode: 'serial' as IdFamily, epoch: DEFAULT_EPOCH }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`tasks: ${where}: expected an object`)
  const id = (raw as { id?: unknown }).id
  if (id === undefined) return config
  if (id === null || typeof id !== 'object' || Array.isArray(id)) throw new Error(`tasks: ${where}: "id" must be an object`)
  const { mode, epoch } = id as { mode?: unknown; epoch?: unknown }
  const unknown = Object.keys(id).filter((key) => key !== 'mode' && key !== 'epoch')
  if (unknown.length) throw new Error(`tasks: ${where}: unknown id key(s) ${unknown.join(', ')}; expected mode, epoch`)
  if (mode !== undefined) {
    if (mode !== 'serial' && mode !== 'diff') throw new Error(`tasks: ${where}: id.mode must be "serial" or "diff", got ${JSON.stringify(mode)}`)
    config.mode = mode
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
 * requests, anything written down - because the number is the global counter.
 * A nonce collision is not checked against a finite set; 32^5 at one allocation
 * per number is not a birthday problem worth complicating the API for, and
 * `validate` reports a duplicate that does occur.
 */
export function mintKeys(
  lane: string,
  existing: Iterable<string>,
  options: { count?: number; nonce?: () => string } = {},
): string[] {
  if (!isLane(lane)) throw new Error(`tasks: lane must match ${LANE_RE}, got "${lane}"`)
  const count = options.count ?? 1
  if (!Number.isInteger(count) || count < 1) throw new Error(`tasks: count must be a positive integer, got ${count}`)

  let highest = 0
  for (const value of existing) {
    const key = parseKey(value)
    if (key) highest = Math.max(highest, Number(key.number))
  }

  const nonce = options.nonce ?? randomNonce
  const out: string[] = []
  for (let i = 1; i <= count; i++) out.push(formatKey(highest + i, lane, nonce()))
  return out
}

/**
 * Mint `count` diff keys for a lane: the slot comes from the clock, the nonce
 * from randomness, and nothing is read from `existing` except to refuse a
 * repeat. Two agents minting at the same moment in different clones therefore
 * cannot collide, and neither one has to renumber anything after a merge.
 */
export function mintDiffKeys(
  lane: string,
  existing: Iterable<string> = [],
  options: { count?: number; now?: Date; epoch?: string; nonce?: () => string } = {},
): string[] {
  if (!isLane(lane)) throw new Error(`tasks: lane must match ${LANE_RE}, got "${lane}"`)
  const count = options.count ?? 1
  if (!Number.isInteger(count) || count < 1) throw new Error(`tasks: count must be a positive integer, got ${count}`)

  const slot = slotFor(options.now ?? new Date(), options.epoch ?? DEFAULT_EPOCH)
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
