import { describe, expect, it } from 'vitest'
import { parseIdConfig } from './key.js'
import { parseLane } from './store.js'

const row = (id: string) => `| ${id} | a task | todo | - | 2027-01-01 | - |`
const laneFile = (id: string) =>
  `# LANE\n\n| id | title | status | owner | updated | links |\n| --- | --- | --- | --- | --- | --- |\n${row(id)}`
const codes = (lane: string, id: string, tags: string[]) =>
  parseLane(lane, laneFile(id), `labs/tasks/${lane}.md`, tags).problems.map((problem) => problem.code)

describe('lane tags', () => {
  it('lets a declared tag sit in its root lane file', () => {
    expect(codes('SYN', 'T0G2MM-SYN-SCALE-TVBTF', ['SCALE'])).not.toContain('wrong-lane')
  })

  it('refuses the same row when the store declares no tags', () => {
    expect(codes('SYN', 'T0G2MM-SYN-SCALE-TVBTF', [])).toContain('wrong-lane')
  })

  it('refuses a tag nobody declared, so a truncated nonce still fails', () => {
    // `T052-PAY-EJ2D` reads as a key in lane PAY-EJ2D. That is a typo, not a
    // tag, and it stays refused however many tags the store declares.
    expect(codes('PAY', 'T052-PAY-EJ2D', ['SCALE', 'ART'])).toContain('wrong-lane')
  })

  it('refuses a tag under another lane root', () => {
    expect(codes('PAY', 'T0G2MM-SYN-SCALE-TVBTF', ['SCALE'])).toContain('wrong-lane')
  })

  it('refuses a two-segment tag unless the store declares it whole', () => {
    expect(codes('SYN', 'T0G2MM-SYN-SCALE-EXTRA-TVBTF', ['SCALE'])).toContain('wrong-lane')
    expect(codes('SYN', 'T0G2MM-SYN-SCALE-EXTRA-TVBTF', ['SCALE-EXTRA'])).not.toContain('wrong-lane')
  })

  it('keeps a plain key in its own lane legal', () => {
    expect(codes('SYN', 'T0G2MM-SYN-TVBTF', ['SCALE'])).not.toContain('wrong-lane')
  })
})

describe('tasks.config.json id.tags', () => {
  it('reads a declared vocabulary', () => {
    expect(parseIdConfig({ id: { family: 'slot', tags: ['SCALE', 'ART'] } }).tags).toEqual(['SCALE', 'ART'])
  })

  it('defaults to none, so a store that declares nothing reads exactly as before', () => {
    expect(parseIdConfig({ id: { family: 'slot' } }).tags).toEqual([])
    expect(parseIdConfig({}).tags).toEqual([])
  })

  it('refuses a tag that is not an upper-case word', () => {
    expect(() => parseIdConfig({ id: { tags: ['scale'] } })).toThrow(/id\.tags/)
    expect(() => parseIdConfig({ id: { tags: ['SCA LE'] } })).toThrow(/id\.tags/)
    expect(() => parseIdConfig({ id: { tags: 'SCALE' } })).toThrow(/must be an array/)
  })

  it('refuses the same tag twice', () => {
    expect(() => parseIdConfig({ id: { tags: ['ART', 'ART'] } })).toThrow(/twice/)
  })
})
