import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { renderTres, staleTres, tresId } from './export.js'
import { formatLane, type Task } from './store.js'
import { validateStore } from './validate.js'

const require = createRequire(import.meta.url)
const CLI = join(dirname(require.resolve('tresridge/package.json')), 'bin', 'cli.mjs')

const task = (patch: Partial<Task> = {}): Task => ({
  id: 'T001-CORE-ABCDE',
  lane: 'CORE',
  title: 'a task',
  status: 'todo',
  owner: '',
  updated: '2026-12-20',
  created: '2026-12-20',
  links: [],
  blockedBy: [],
  ...patch,
})

const roots: string[] = []
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'tasks-tres-'))
  roots.push(dir)
  return dir
}

const lint = (tree: string): { code: number; out: string } => {
  try {
    const out = execFileSync(process.execPath, [CLI, 'lint', tree], { encoding: 'utf8', stdio: 'pipe' })
    return { code: 0, out }
  } catch (error) {
    const failure = error as { status?: number; stdout?: string; stderr?: string }
    return { code: failure.status ?? 1, out: `${failure.stdout ?? ''}${failure.stderr ?? ''}` }
  }
}

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('the tresridge view', () => {
  it('maps a key to a tresridge id and keeps the key', () => {
    expect(tresId('T001-CORE-ABCDE')).toBe('t001-core-abcde')
    const tree = renderTres([task({ blockedBy: ['T002-CORE-ABCDE'] }), task({ id: 'T002-CORE-ABCDE' })])
    const record = tree.get('tasks/t001-core-abcde.tres')!
    expect(record).toContain('key = "T001-CORE-ABCDE"')
    expect(record).toContain('blocked_by = ["t002-core-abcde"]')
    expect(tree.get('relations.json')).toContain('"kind": "refs"')
  })

  it('keeps a sibling repo key out of the declared edge', () => {
    const tree = renderTres([task({ blockedBy: ['vant:T009-PAY-11111'] })])
    const record = tree.get('tasks/t001-core-abcde.tres')!
    expect(record).toContain('blocked_by = []')
    expect(record).toContain('external_blocked_by = ["vant:T009-PAY-11111"]')
  })
})

describe('tresridge lints the exported rows', () => {
  it('passes a store whose blockers resolve', () => {
    const dir = scratch()
    const tree = renderTres([task({ status: 'blocked', blockedBy: ['T002-CORE-ABCDE'] }), task({ id: 'T002-CORE-ABCDE' })])
    for (const [relative, text] of tree) {
      mkdirSync(dirname(join(dir, relative)), { recursive: true })
      writeFileSync(join(dir, relative), text)
    }
    const result = lint(dir)
    expect(result.out).toContain('1 edges')
    expect(result.code).toBe(0)
  })

  it('refuses a blocker no record declares, and so does check', () => {
    const tasks = [task({ status: 'blocked', blockedBy: ['T009-CORE-ZZZZZ'] })]
    const dir = scratch()
    for (const [relative, text] of renderTres(tasks)) {
      mkdirSync(dirname(join(dir, relative)), { recursive: true })
      writeFileSync(join(dir, relative), text)
    }
    const result = lint(dir)
    expect(result.code).toBe(1)
    expect(result.out).toContain('dangling-ref')

    // The same store, read by our own check: two implementations, one verdict.
    const lane = formatLane('CORE', tasks, 'v2')
    const codes = validateStore([{ lane: 'CORE', text: lane }], { relations: true }).problems.map((p) => p.code)
    expect(codes).toContain('dangling-blocker')
  })
})

describe('the export cannot drift', () => {
  it('reports a stale tree instead of trusting it', () => {
    const dir = scratch()
    const write = (tree: Map<string, string>): void => {
      for (const [relative, text] of tree) {
        mkdirSync(dirname(join(dir, relative)), { recursive: true })
        writeFileSync(join(dir, relative), text)
      }
    }
    const read = (relative: string): string | null => {
      const path = join(dir, relative)
      try {
        return readFileSync(path, 'utf8')
      } catch {
        return null
      }
    }

    write(renderTres([task()]))
    expect(staleTres(renderTres([task()]), read)).toEqual([])

    const renamed = renderTres([task({ title: 'renamed' })])
    expect(staleTres(renamed, read)).toEqual(['tasks/t001-core-abcde.tres'])

    const added = renderTres([task(), task({ id: 'T002-CORE-ABCDE' })])
    expect(staleTres(added, read)).toEqual(['tasks/t002-core-abcde.tres'])
  })
})
