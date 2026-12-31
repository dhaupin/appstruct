import { describe, expect, it } from 'vitest'

import { BREAKER_DEFAULTS, breakerThresholds, detectLoop, thresholdsFrom, type TurnRecord } from './breaker.js'

const turn = (text: string, tools: string[] = []): TurnRecord => ({ thread: 'main', text, tools })

const SAME = 'I have opened the pull request and it is waiting on review'

describe('detectLoop', () => {
  it('trips on the same answer three turns running', () => {
    const verdict = detectLoop([turn(SAME), turn(SAME), turn(SAME)])
    expect(verdict.looping).toBe(true)
    expect(verdict.pattern).toBe('same-answer')
    expect(verdict.detail).toMatch(/last 3 turns answered the same/)
  })

  it('does not trip on two turns, or on a stream that keeps moving', () => {
    expect(detectLoop([turn(SAME), turn(SAME)]).looping).toBe(false)
    expect(detectLoop([turn(SAME), turn(SAME), turn(`${SAME}, and now the tests pass`)]).looping).toBe(false)
  })

  it('does not read a terse assistant as a loop', () => {
    const verdict = detectLoop([turn('ok'), turn('ok'), turn('ok')])
    expect(verdict.looping).toBe(false)
    expect(BREAKER_DEFAULTS.minChars).toBeGreaterThan(2)
  })

  it('trips when the same tools are called three turns running, even if the words differ', () => {
    const verdict = detectLoop([
      turn('reading the row again', ['board.read', 'memory.set']),
      turn('still reading the row', ['memory.set', 'board.read']),
      turn('the row says the same thing', ['board.read', 'memory.set']),
    ])
    expect(verdict.looping).toBe(true)
    expect(verdict.pattern).toBe('same-tools')
    expect(verdict.detail).toMatch(/board\.read,memory\.set/)
  })

  it('only reads the tail of the stream: the window is the recent turns', () => {
    const stream = [turn(SAME), turn(SAME), turn(SAME), turn('a different answer entirely, after the loop')]
    expect(detectLoop(stream, { thresholds: { window: 3 } }).looping).toBe(false)
    expect(detectLoop(stream, { thresholds: { window: 4, repeats: 3 } }).looping).toBe(false)
  })

  it('takes its thresholds from a policy object when one is present', () => {
    const policy = { loop: { repeats: 2, window: 4, minChars: 4 } }
    expect(thresholdsFrom(policy)).toEqual({ repeats: 2, window: 4, minChars: 4 })
    expect(detectLoop([turn('a long enough answer'), turn('a long enough answer')], { policy }).looping).toBe(true)
    expect(thresholdsFrom({ thresholds: { loop: { repeats: 5 } } })).toEqual({ repeats: 5 })
    expect(thresholdsFrom({ timeout: 30 })).toEqual({})
  })

  it('ignores a policy that sets nonsense, rather than tripping on everything', () => {
    expect(breakerThresholds({ policy: { loop: { repeats: 1, window: 0 } } })).toMatchObject({
      repeats: BREAKER_DEFAULTS.repeats,
      window: BREAKER_DEFAULTS.window,
    })
  })

  it('is pure: the same stream and thresholds give the same verdict, window included', () => {
    const stream = [turn(SAME), turn(SAME), turn(SAME), turn(SAME)]
    const a = detectLoop(stream)
    const b = detectLoop(stream)
    expect(a).toEqual(b)
    expect(a.window).toHaveLength(4)
    expect(stream).toHaveLength(4)
  })
})
