import { describe, expect, it } from 'vitest'
import { nextTasks } from './next.js'
import type { Task } from './store.js'

const task = (id: string, over: Partial<Task> = {}): Task => ({
  id,
  lane: id.split('-')[1],
  title: `task ${id}`,
  status: 'todo',
  owner: '',
  updated: '2026-12-20',
  created: '2026-12-20',
  links: [],
  blockedBy: [],
  ...over,
})

const ids = (tasks: Task[]): string[] => tasks.map((t) => t.id)

describe('the queue view', () => {
  it('offers todo, unowned, unblocked rows in key order', () => {
    const result = nextTasks([
      task('T003-LIB-33333'),
      task('T001-LIB-11111'),
      task('T002-LIB-22222'),
    ])
    expect(ids(result.claimable)).toEqual(['T001-LIB-11111', 'T002-LIB-22222', 'T003-LIB-33333'])
    expect(result.waiting).toEqual([])
  })

  it('withholds a row whose blocker is not done, and names the blocker', () => {
    const result = nextTasks([
      task('T001-LIB-11111', { status: 'in progress', owner: 'someone' }),
      task('T002-LIB-22222', { blockedBy: ['T001-LIB-11111'] }),
    ])
    expect(ids(result.claimable)).toEqual([])
    expect(result.waiting).toEqual([{ id: 'T002-LIB-22222', waitingOn: ['T001-LIB-11111'] }])
  })

  it('offers a row once its blocker is done', () => {
    const result = nextTasks([
      task('T001-LIB-11111', { status: 'done' }),
      task('T002-LIB-22222', { blockedBy: ['T001-LIB-11111'] }),
    ])
    expect(ids(result.claimable)).toEqual(['T002-LIB-22222'])
    expect(result.waiting).toEqual([])
  })

  it('withholds a row held by someone, and one a person stopped', () => {
    const result = nextTasks([
      task('T001-LIB-11111', { owner: 'runner-1' }),
      task('T002-LIB-22222', { status: 'blocked' }),
      task('T003-LIB-33333', { status: 'done' }),
      task('T004-LIB-44444', { status: 'cancelled' }),
    ])
    expect(result.claimable).toEqual([])
    expect(result.waiting).toEqual([])
  })

  it('withholds a row blocked by a sibling store it cannot walk', () => {
    const result = nextTasks([task('T001-LIB-11111', { blockedBy: ['vant:T009-PAY-11111'] })])
    expect(result.claimable).toEqual([])
    expect(result.waiting).toEqual([{ id: 'T001-LIB-11111', waitingOn: ['vant:T009-PAY-11111'] }])
  })

  it('withholds a row blocked by a key no row declares', () => {
    const result = nextTasks([task('T001-LIB-11111', { blockedBy: ['T099-LIB-99999'] })])
    expect(result.waiting).toEqual([{ id: 'T001-LIB-11111', waitingOn: ['T099-LIB-99999'] }])
  })

  // v1 had no `blocked_by`, so a key in `links` was the only way to say it. A
  // queue that ignored that would start work the old rows say to wait for.
  it('counts a key in links as a blocker', () => {
    const result = nextTasks([
      task('T001-LIB-11111', { status: 'done' }),
      task('T002-LIB-22222', { links: ['T001-LIB-11111', '#25'] }),
      task('T003-LIB-33333', { links: ['#26'] }),
    ])
    expect(ids(result.claimable)).toEqual(['T002-LIB-22222', 'T003-LIB-33333'])
  })

  it('takes a lane and a limit, and applies the limit after sorting', () => {
    const tasks = [task('T001-LIB-11111'), task('T002-LIB-22222'), task('T001-PAY-33333')]
    expect(ids(nextTasks(tasks, { lane: 'lib' }).claimable)).toEqual(['T001-LIB-11111', 'T002-LIB-22222'])
    expect(ids(nextTasks(tasks, { limit: 1 }).claimable)).toEqual(['T001-LIB-11111'])
    expect(ids(nextTasks(tasks, { limit: 0 }).claimable)).toEqual([])
  })
})
