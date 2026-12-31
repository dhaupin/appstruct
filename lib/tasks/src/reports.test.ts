import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { isArchived, parseReportsConfig } from './reports.js'
import { readStore } from './read.js'
import { main as cliMain } from './cli.js'

/** Run the CLI without its output landing in the suite's log. */
const run = (argv: string[]): { code: number; out: string; err: string } => {
  const log = console.log
  const error = console.error
  const out: string[] = []
  const err: string[] = []
  console.log = (...args: unknown[]) => void out.push(args.join(' '))
  console.error = (...args: unknown[]) => void err.push(args.join(' '))
  try {
    return { code: cliMain(argv), out: out.join('\n'), err: err.join('\n') }
  } finally {
    console.log = log
    console.error = error
  }
}

const dirs: string[] = []
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'tasks-reports-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const ROW = 'T002-CORE-8Y0TP'
const LANE = ['# CORE', '', '| id | title | status | owner | updated | links |', '| --- | --- | --- | --- | --- | --- |', `| ${ROW} | a row | todo | - | - | - |`, ''].join('\n')

/**
 * A store beside a receipts directory, the shape `check` defaults to: the
 * receipts are `dirname(store)/reports`.
 */
const store = (options: { config?: unknown; receipts: Record<string, string> }): string => {
  const root = scratch()
  const dir = join(root, 'tasks')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'CORE.md'), LANE)
  if (options.config !== undefined) writeFileSync(join(dir, 'tasks.config.json'), JSON.stringify(options.config, null, 2))
  for (const [name, text] of Object.entries(options.receipts)) {
    const path = join(root, 'reports', name)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, text)
  }
  // The generated index, so `--strict` grades the receipts and not a stale README.
  run(['index', dir])
  return dir
}

describe('parseReportsConfig', () => {
  it('reads no block as no archive', () => {
    expect(parseReportsConfig({})).toEqual({ archive: [] })
    expect(parseReportsConfig({ id: { mode: 'diff', epoch: '2026-12-20' } })).toEqual({ archive: [] })
    expect(parseReportsConfig({ reports: {} })).toEqual({ archive: [] })
  })

  it('reads a declared archive', () => {
    expect(parseReportsConfig({ reports: { archive: ['../reports/archive'] } })).toEqual({ archive: ['../reports/archive'] })
    expect(parseReportsConfig({ reports: { archive: ['./a', './a', './b'] } })).toEqual({ archive: ['./a', './b'] })
  })

  it('refuses a misspelling instead of grading everything', () => {
    // `archives` would otherwise mean "no archive", which is the 600 errors the
    // declaration exists to stop.
    expect(() => parseReportsConfig({ reports: { archives: ['./a'] } })).toThrow(/unknown reports key/)
    expect(() => parseReportsConfig({ reports: { archive: [] } })).toThrow(/non-empty array/)
    expect(() => parseReportsConfig({ reports: { archive: [''] } })).toThrow(/directory path/)
    expect(() => parseReportsConfig({ reports: { archive: [3] } })).toThrow(/directory path/)
    expect(() => parseReportsConfig({ reports: 'archive' })).toThrow(/"reports" must be an object/)
  })
})

describe('isArchived', () => {
  it('answers for the place a path names, not the string', () => {
    const archive = ['/repo/labs/reports/archive']
    expect(isArchived('/repo/labs/reports/archive/T001.md', archive)).toBe(true)
    expect(isArchived('/repo/labs/reports/archive', archive)).toBe(true)
    expect(isArchived('/repo/labs/reports/T162.md', archive)).toBe(false)
    // A sibling whose name starts with the archive's is not inside it.
    expect(isArchived('/repo/labs/reports/archive-old/T1.md', archive)).toBe(false)
    expect(isArchived('/repo/labs/reports/T1.md', [])).toBe(false)
  })
})

describe('a notebook migration and the receipts that predate the store', () => {
  const receipt = (key: string): string => `# ${key} -- a receipt\n\nTask key: ${key}\n`

  it('grades every receipt when nothing is declared', () => {
    const dir = store({ receipts: { 'T001_CORE_4CY3K_ADOPTION.md': receipt('T001-CORE-4CY3K') } })
    const { code, err } = run(['check', dir, '--strict'])
    expect(code).toBe(1)
    expect(err).toContain('unknown-report-key')
  })

  it('counts a declared archive as history and grades the rest', () => {
    const dir = store({
      config: { reports: { archive: ['../reports/archive'] } },
      receipts: {
        'archive/T001_CORE_4CY3K_ADOPTION.md': receipt('T001-CORE-4CY3K'),
        'archive/T003_CORE_AAAAA_RECEIPT.md': receipt('T003-CORE-AAAAA'),
        [`T002_CORE_CURRENT.md`]: receipt(ROW),
      },
    })
    const { code, out } = run(['check', dir, '--strict'])
    expect(code).toBe(0)
    expect(out).toContain('2 receipt(s) archived')
    expect(out).toContain('PASS')
  })

  it('still grades a receipt that is not in the archive', () => {
    const dir = store({
      config: { reports: { archive: ['../reports/archive'] } },
      receipts: {
        'archive/T001_CORE_4CY3K_ADOPTION.md': receipt('T001-CORE-4CY3K'),
        'T900_CORE_ZZZZZ_TYPO.md': receipt('T900-CORE-ZZZZZ'),
      },
    })
    const { code, err } = run(['check', dir, '--strict'])
    expect(code).toBe(1)
    expect(err).toContain('T900-CORE-ZZZZZ')
    expect(err).not.toContain('T001-CORE-4CY3K')
  })

  it('refuses an archive that is not there', () => {
    // The declaration is what keeps the receipts out of the gate; a typo in it
    // must not read as "archive everything".
    const dir = store({ config: { reports: { archive: ['../reports/archve'] } }, receipts: { 'T1.md': receipt('T001-CORE-4CY3K') } })
    const { code, err } = run(['check', dir, '--strict'])
    expect(code).toBe(1)
    expect(err).toContain('archive-missing')
    expect(readStore({ dir }).reports.archive).toEqual(['../reports/archve'])
  })

  it('reads the declaration from the store, not the process', () => {
    // `check <dir>` from anywhere resolves the archive against the store.
    const dir = store({ config: { reports: { archive: ['./receipts-archive'] } }, receipts: {} })
    mkdirSync(join(dir, 'receipts-archive'), { recursive: true })
    expect(readStore({ dir }).reports.archive).toEqual(['./receipts-archive'])
    expect(run(['check', dir, '--strict']).code).toBe(0)
  })
})
