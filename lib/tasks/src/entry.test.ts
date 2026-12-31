import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { isEntryPoint } from './cli.js'

const dirs: string[] = []
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'tasks-entry-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

describe('the entry guard', () => {
  it('treats a shim symlink as the entry it points at', () => {
    // npm installs a `bin` as a symlink named after the bin, and `npx` runs that
    // shim from its own cache: `process.argv[1]` is `.../creadev-tasks`, not
    // `cli.js`. Matching the typed path made every documented invocation exit 0
    // having done nothing.
    const dir = scratch()
    mkdirSync(join(dir, 'dist'), { recursive: true })
    writeFileSync(join(dir, 'dist', 'cli.js'), '// the entry\n')
    mkdirSync(join(dir, 'bin'), { recursive: true })
    const shim = join(dir, 'bin', 'creadev-tasks')
    symlinkSync(join(dir, 'dist', 'cli.js'), shim)
    expect(isEntryPoint(shim)).toBe(true)
    expect(isEntryPoint(join(dir, 'dist', 'cli.js'))).toBe(true)
    expect(isEntryPoint(join(dir, 'dist', 'cli.ts'))).toBe(true)
  })

  it('says no to anything else', () => {
    const dir = scratch()
    writeFileSync(join(dir, 'index.js'), '// a library\n')
    expect(isEntryPoint(join(dir, 'index.js'))).toBe(false)
    expect(isEntryPoint(join(dir, 'cli.mjs'))).toBe(false)
    expect(isEntryPoint(undefined)).toBe(false)
    expect(isEntryPoint('')).toBe(false)
  })

  it('matches a path it cannot resolve as it was typed', () => {
    expect(isEntryPoint('/nonexistent/dist/cli.js')).toBe(true)
    expect(isEntryPoint('/nonexistent/dist/other.js')).toBe(false)
  })
})
