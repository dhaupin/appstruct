/**
 * Task keys: `T<number>-<LANE>-<nonce>`.
 *
 * The number orders the work across every lane, the lane names the area, and the
 * nonce is minted at allocation so two people (or two agents) cannot pick the
 * same key in parallel. Numbers are global and lanes are a namespace, so the
 * check that matters is that one number is not claimed by two lanes.
 */

import { randomBytes } from 'node:crypto'

export const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const NONCE_LEN = 5
export const LANE_RE = /^[A-Z][A-Z0-9]{1,11}$/
const KEY_BODY = 'T(\\d{3,})-([A-Z][A-Z0-9]{1,11})-([0-9A-HJKMNP-TV-Z]{5})'
export const KEY_RE = new RegExp(`\\b${KEY_BODY}\\b`)
/**
 * Every key in a body of text. Scanning needs its own pattern: a non-global
 * regex matches once, so a store checked with `KEY_RE` would only ever see the
 * first key in each file and a duplicate could sit in row three unnoticed.
 *
 * Read with `matchAll`, which clones the pattern, so no `lastIndex` survives
 * from one document to the next.
 */
export const KEY_SCAN_RE = new RegExp(KEY_BODY, 'g')
const EXACT_KEY_RE = new RegExp(`^${KEY_BODY}$`)

export const scanKeys = (text: string): string[] => [...text.matchAll(KEY_SCAN_RE)].map((match) => match[0])

// `T12-CORE-ABCDE` is what a hurried hand writes; the number must be padded.
export const SHORT_KEY_RE = /\bT\d{1,2}-[A-Z][A-Z0-9]{1,11}-[0-9A-HJKMNP-TV-Z]{5}\b/

export interface TaskKey {
  /** Zero-padded number, e.g. `052`. */
  number: string
  lane: string
  nonce: string
  /** The canonical key, reconstructed. */
  id: string
}

export function formatKey(number: string | number, lane: string, nonce: string): string {
  const n = typeof number === 'number' ? String(number).padStart(3, '0') : number.padStart(3, '0')
  return `T${n}-${lane}-${nonce}`
}

export function parseKey(id: string): TaskKey | null {
  const match = EXACT_KEY_RE.exec(id.trim())
  if (!match) return null
  return { number: match[1], lane: match[2], nonce: match[3], id: formatKey(match[1], match[2], match[3]) }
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
