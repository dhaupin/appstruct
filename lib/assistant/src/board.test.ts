import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createFileBoard, createMemoryBoard, type Task } from './board.js'

let dir = ''

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'assistant-board-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const row = (over: Partial<Task> = {}): Task => ({
  id: 'T001-ASSIST-ABCDE',
  lane: 'ASSIST',
  title: 'wire the frame',
  status: 'todo',
  owner: '',
  created: '2026-12-30',
  updated: '2026-12-30',
  links: [],
  blockedBy: [],
  ...over,
})

describe('memory board', () => {
  it('reads back what it wrote and keeps the log entries it was given', () => {
    const board = createMemoryBoard([row()])
    board.write([row({ status: 'done' })])
    expect(board.read()[0].status).toBe('done')
    board.log('2026-12-31', { heading: 'assistant: T001', body: 'shipped' })
    expect(board.logs()[0].entry.body).toBe('shipped')
  })
})

describe('file board', () => {
  it('writes a lane file that parses back to the same rows', () => {
    const board = createFileBoard(dir)
    board.write([row()])
    expect(readFileSync(join(dir, 'ASSIST.md'), 'utf8')).toContain('| T001-ASSIST-ABCDE | wire the frame | todo |')
    expect(createFileBoard(dir).read()).toEqual([row()])
  })

  it('keeps the column set a lane already uses', () => {
    const v1: Task = { id: 'T001-ASSIST-ABCDE', lane: 'ASSIST', title: 'wire the frame', status: 'todo', owner: '', updated: '2026-12-30', links: [] }
    createFileBoard(dir, { shape: 'v1' }).write([v1])
    const text = readFileSync(join(dir, 'ASSIST.md'), 'utf8')
    expect(text).not.toContain('created')
    expect(createFileBoard(dir).read()[0]).toMatchObject({ id: 'T001-ASSIST-ABCDE', title: 'wire the frame' })
  })

  it('appends to a dated log, and a second entry keeps the first', () => {
    const board = createFileBoard(dir)
    board.write([row()])
    board.log('2026-12-31', { heading: 'assistant: T001', body: 'first' })
    board.log('2026-12-31', { body: 'second' })
    const text = readFileSync(join(dir, 'log', '2026-12-31.md'), 'utf8')
    expect(text).toContain('## assistant: T001')
    expect(text.indexOf('first')).toBeLessThan(text.indexOf('second'))
  })

  it('refuses to read over a lane it cannot parse, rather than dropping the row', () => {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'ASSIST.md'), '# ASSIST\n\n| id | title |\n| --- | --- |\n| T001-ASSIST-ABCDE | x |\n')
    expect(() => createFileBoard(dir).read()).toThrow(/ASSIST\.md/)
  })

  it('reads an empty directory as no rows', () => {
    expect(createFileBoard(join(dir, 'missing')).read()).toEqual([])
  })
})
