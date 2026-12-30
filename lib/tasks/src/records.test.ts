import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { renderRecords } from './records.js'
import { type Task } from './store.js'

const require = createRequire(import.meta.url)
const CLI = join(dirname(require.resolve('memstruct/package.json')), 'bin', 'cli.mjs')

const task = (patch: Partial<Task> = {}): Task => ({
  id: 'T001-CORE-ABCDE',
  lane: 'CORE',
  title: 'a task',
  status: 'todo',
  owner: '',
  updated: '2026-12-20',
  links: [],
  blockedBy: [],
  ...patch,
})

const record = (patch: Partial<Task> = {}) => renderRecords([task(patch)]).records[0]

describe('the memory view', () => {
  it('takes createdAt from the column when the row has one', () => {
    const entry = record({ created: '2026-12-01', updated: '2026-12-20' })
    expect(entry.createdAt).toBe(Date.parse('2026-12-01T00:00:00Z'))
    expect(entry.updatedAt).toBe(Date.parse('2026-12-20T00:00:00Z'))
    expect(entry.meta.createdAtApproximate).toBeUndefined()
  })

  it('declares the approximation instead of guessing silently', () => {
    const entry = record({ updated: '2026-12-20' })
    expect(entry.createdAt).toBe(Date.parse('2026-12-20T00:00:00Z'))
    expect(entry.meta.createdAtApproximate).toBe(true)
    expect(entry.meta.createdAtFrom).toBe('updated')
    expect(String(entry.meta.reason)).toMatch(/before the created column/)
  })

  it('turns cancelled into a tombstone, because that is what it is', () => {
    const entry = record({ status: 'cancelled', updated: '2026-12-20' })
    expect(entry.deletedAt).toBe(Date.parse('2026-12-20T00:00:00Z'))
    expect(record({ status: 'done', updated: '2026-12-20' }).deletedAt).toBeUndefined()
  })

  it('links only the blockers it can name, and keeps the rest in meta', () => {
    const entry = record({ blockedBy: ['T002-CORE-ABCDE', 'vant:T009-PAY-11111'] })
    expect(entry.links).toEqual(['T002-CORE-ABCDE'])
    expect(entry.meta.externalBlockedBy).toEqual(['vant:T009-PAY-11111'])
  })

  it('puts the row itself in the body, so a stranger can read the task', () => {
    const entry = record({ created: '2026-12-01', links: ['appstruct#25'], blockedBy: ['T002-CORE-ABCDE'] })
    expect(entry.body).toBe('| T001-CORE-ABCDE | a task | todo | - | 2026-12-01 | 2026-12-20 | appstruct#25 | T002-CORE-ABCDE |')
  })

  it('is deterministic, so two exports compare byte for byte', () => {
    const tasks = [task({ id: 'T002-CORE-ABCDE' }), task({ id: 'T001-CORE-ABCDE' })]
    expect(renderRecords(tasks)).toEqual(renderRecords([...tasks].reverse()))
  })
})

describe('memstruct lints the exported store', () => {
  it('passes the conformance gate', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tasks-mem-'))
    try {
      const path = join(dir, 'board.json')
      writeFileSync(
        path,
        JSON.stringify(
          renderRecords([
            task({ created: '2026-12-01', blockedBy: ['T002-CORE-ABCDE'] }),
            task({ id: 'T002-CORE-ABCDE', status: 'cancelled' }),
          ]),
        ),
      )
      const out = execFileSync(process.execPath, [CLI, 'lint', path], { encoding: 'utf8', stdio: 'pipe' })
      expect(out).toContain('2 record(s) checked')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
