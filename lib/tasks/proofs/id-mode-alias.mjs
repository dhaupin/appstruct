/**
 * Both sides of the `id-mode-alias` entry in back.json.
 *
 * While the entry is live, a config that says `mode` reads as `family` - and the
 * moment both are set, it refuses rather than picking one. The second half is the
 * half worth proving: an alias that silently wins over the new name is how a
 * store keeps minting one family while its config says another.
 */
import { parseIdConfig } from '../dist/key.js'

const failures = []

const diff = parseIdConfig({ id: { mode: 'diff' } })
if (diff.family !== 'slot') failures.push(`mode: diff read as ${diff.family}, not slot`)
const serial = parseIdConfig({ id: { mode: 'serial' } })
if (serial.family !== 'serial') failures.push(`mode: serial read as ${serial.family}`)
const both = (() => {
  try {
    parseIdConfig({ id: { family: 'slot', mode: 'diff' } })
    return null
  } catch (error) {
    return error.message
  }
})()
if (!both || !/two answers/.test(both)) failures.push(`family plus mode was not refused: ${both}`)

if (failures.length) {
  for (const failure of failures) console.error(`id-mode-alias: ${failure}`)
  process.exit(1)
}
console.log('id-mode-alias: mode reads as family, and a config holding both is refused')
