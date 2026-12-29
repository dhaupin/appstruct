/**
 * Both sides of the `nonce-less-keys` entry in back.json.
 *
 * The old shape has to keep reading while the entry is live, and nothing this
 * package mints may ever produce it again - a proof that only checked the read
 * half would let `mint` start writing nonce-less keys unnoticed.
 */
import { formatKey, isKey, mintKeys, parseKey } from '../dist/key.js'

const failures = []
const legacy = parseKey('T052-PAY')
if (!legacy || legacy.family !== 'legacy') failures.push(`the old shape does not read: ${JSON.stringify(legacy)}`)
if (!isKey('T052-PAY')) failures.push('isKey refuses the old shape')
if (formatKey(52, 'PAY') === 'T052-PAY') failures.push('formatKey now writes the old shape')

const minted = mintKeys('PAY', [], { now: new Date('2026-12-20T12:00:00Z') })
for (const key of minted) {
  const parsed = parseKey(key)
  if (!parsed) failures.push(`mint produced "${key}", which does not parse`)
  else if (parsed.family === 'legacy') failures.push(`mint produced the old shape: ${key}`)
}

if (failures.length) {
  for (const failure of failures) console.error(`nonce-less-keys: ${failure}`)
  process.exit(1)
}
console.log('nonce-less-keys: a nonce-less key reads, and mint produces one only when the store declares the human family')
