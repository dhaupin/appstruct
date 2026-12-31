import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { migrateLegacy, migrationFiles, rebaseLinks } from './migrate.js'
import { main as cliMain } from './cli.js'

const run = (argv: string[]): number => {
  const log = console.log
  const error = console.error
  console.log = () => {}
  console.error = () => {}
  try {
    return cliMain(argv)
  } finally {
    console.log = log
    console.error = error
  }
}

const dirs: string[] = []
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'tasks-migrate-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

describe('rebaseLinks', () => {
  const from = '/repo/labs'
  const to = '/repo/labs/tasks/log'

  it('moves a link that pointed into the notebook directory', () => {
    // What synmergia shipped: `labs/TASKS.md` linking `./reports/...`, written
    // into `labs/tasks/log/`, where it resolved to `log/reports/...`.
    expect(rebaseLinks('[report](./reports/T161-SYN-EK3E2_WORLD_RIVALS.md)', from, to)).toBe(
      '[report](../../reports/T161-SYN-EK3E2_WORLD_RIVALS.md)',
    )
    expect(rebaseLinks('[archive](./TASKS_ARCHIVE.md)', from, to)).toBe('[archive](../../TASKS_ARCHIVE.md)')
  })

  it('moves a link that already climbs, and a bare relative one', () => {
    expect(rebaseLinks('[docs](../docs/x.md)', from, to)).toBe('[docs](../../../docs/x.md)')
    expect(rebaseLinks('[x](notes/a.md)', from, to)).toBe('[x](../../notes/a.md)')
  })

  it('leaves what names somewhere else alone', () => {
    for (const link of ['/abs/x.md', 'https://example.com/x', 'mailto:a@b', '//cdn.example.com/x', '#anchor', '']) {
      expect(rebaseLinks(`[x](${link})`, from, to)).toBe(`[x](${link})`)
    }
  })

  it('keeps the title, the anchor and the angle brackets', () => {
    expect(rebaseLinks('[x](./a.md "the title")', from, to)).toBe('[x](../../a.md "the title")')
    expect(rebaseLinks('[x](./a.md#section)', from, to)).toBe('[x](../../a.md#section)')
    expect(rebaseLinks('[x](./a.md?raw=1#s)', from, to)).toBe('[x](../../a.md?raw=1#s)')
    expect(rebaseLinks('[x](<./a b.md>)', from, to)).toBe('[x](<../../a b.md>)')
    expect(rebaseLinks('![alt](./img/p.png)', from, to)).toBe('![alt](../../img/p.png)')
  })

  it('rewrites a reference definition, which is a link nobody sees', () => {
    expect(rebaseLinks('[r]: ./a.md\n', from, to)).toBe('[r]: ../../a.md\n')
  })

  it('is a no-op when the directory does not change', () => {
    const text = '[x](./a.md) and [y](../b.md)'
    expect(rebaseLinks(text, from, from)).toBe(text)
  })

  it('leaves a plain sentence with no link untouched', () => {
    const text = 'The store holds (one) row, see README.md for the rest.'
    expect(rebaseLinks(text, from, to)).toBe(text)
  })
})

describe('migrationFiles', () => {
  const notebook = [
    '# TASKS',
    '',
    'The board, and where the receipts live.',
    '',
    '## 2026-12-14',
    '',
    'Shipped [the report](./reports/T161-SYN-EK3E2_WORLD_RIVALS.md) and archived',
    'the old board in [TASKS_ARCHIVE.md](./TASKS_ARCHIVE.md). Upstream:',
    '[the docs](https://example.com/docs).',
    '',
  ].join('\n')

  it('writes the prose into log/ with links that still resolve', () => {
    const migration = migrateLegacy(notebook, '2026-12-31')
    const files = migrationFiles(migration, { source: '/repo/labs/TASKS.md', out: '/repo/labs/tasks' })
    const log = files.find((file) => file.path === 'log/2026-12-14.md')
    expect(log?.text).toContain('[the report](../../reports/T161-SYN-EK3E2_WORLD_RIVALS.md)')
    expect(log?.text).toContain('[TASKS_ARCHIVE.md](../../TASKS_ARCHIVE.md)')
    expect(log?.text).toContain('[the docs](https://example.com/docs)')
  })

  it('leaves the prose alone when it does not know where it came from', () => {
    // The pure reader answers questions about strings; only the caller knows the
    // two paths, so a library call without them must not guess.
    const migration = migrateLegacy(notebook, '2026-12-31')
    const files = migrationFiles(migration)
    expect(files.find((file) => file.path === 'log/2026-12-14.md')?.text).toContain('[the report](./reports/T161-SYN-EK3E2_WORLD_RIVALS.md)')
  })

  it('does it through the command, and says so', () => {
    const root = scratch()
    mkdirSync(join(root, 'labs', 'reports'), { recursive: true })
    writeFileSync(join(root, 'labs', 'reports', 'T161-SYN-EK3E2_WORLD_RIVALS.md'), '# a receipt\n')
    writeFileSync(join(root, 'labs', 'TASKS.md'), notebook)
    const code = run(['migrate', join(root, 'labs', 'TASKS.md'), '--out', join(root, 'labs', 'tasks'), '--date', '2026-12-31', '--lane', 'SYN'])
    expect(code).toBe(0)
    const log = readFileSync(join(root, 'labs', 'tasks', 'log', '2026-12-14.md'), 'utf8')
    expect(log).toContain('(../../reports/T161-SYN-EK3E2_WORLD_RIVALS.md)')
    // And the result is a store the gate reads: the receipt resolves where it now sits.
    expect(run(['check', join(root, 'labs', 'tasks'), '--strict'])).toBe(0)
  })
})
