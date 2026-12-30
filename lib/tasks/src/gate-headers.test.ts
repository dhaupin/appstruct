import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { shapeColumns } from './store.js'

// `bin/appstruct.js check` runs before anything is built, so it cannot import the
// columns; it spells them. It spelled only v1 while the store had moved to v2, and
// a board correct by the store's own rule failed the shell gate 25 times. The gate
// reads as text here because importing it runs the CLI: this is the seam that keeps
// two copies of one rule from drifting apart in silence.
const gate = readFileSync(fileURLToPath(new URL('../../../bin/appstruct.js', import.meta.url)), 'utf8')

const header = (shape: 'v1' | 'v2') => `| ${shapeColumns(shape).join(' | ')} |`

const declared = (): string[] => {
  const block = gate.match(/const TASK_HEADERS = \[([\s\S]*?)\]/)?.[1]
  if (!block) return []
  return [...block.matchAll(/'([^']+)'/g)].map((m) => m[1])
}

describe('the shell gate knows the lane shapes the store ships', () => {
  it('declares exactly the two headers, spelled as store.ts spells them', () => {
    expect(declared()).toEqual([header('v1'), header('v2')])
  })

  it('refuses a lane whose header is neither shape', () => {
    expect(gate).toContain('TASK_HEADERS.some((header) => read(join(dir, entry.name)).includes(header))')
  })
})
