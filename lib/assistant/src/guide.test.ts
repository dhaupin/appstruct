import { describe, expect, it } from 'vitest'

import { GUIDE_FILES, GuideError, loadGuide, parseGuide, renderGuide, validateGuide } from './guide.js'

const FILES = {
  persona: 'Buffy. I run the other lanes and answer for what they did.',
  scope: 'dhaupin/appstruct. I may read any file and open a pull request.\n- allow: memory.*',
  style: 'Short messages. Lowercase is fine. No preamble.',
  rules: '- Say what shipped, with the PR number.\n- Never bump a version without asking.\n- Stop and ask when a decision is dhaupin\'s.',
}

describe('guide', () => {
  it('loads the four parts and parses the rules as bullets', () => {
    const guide = loadGuide('buffy', FILES)
    expect(guide.name).toBe('buffy')
    expect(guide.rules).toHaveLength(3)
    expect(guide.rules[2]).toBe("Stop and ask when a decision is dhaupin's.")
    expect(renderGuide(guide)).toContain('## Standing rules')
  })

  it('names the file that is missing rather than reading it as empty', () => {
    expect(() => loadGuide('buffy', { ...FILES, rules: '  ' })).toThrow(GuideError)
    expect(() => loadGuide('buffy', { ...FILES, rules: '' })).toThrow(/missing rules\.md/)
  })

  it('reads allow: lines out of scope, and an empty list means no narrowing', () => {
    expect(loadGuide('buffy', FILES).allows).toEqual(['memory.*'])
    const wide = loadGuide('buffy', { ...FILES, scope: 'anything in the repo' })
    expect(wide.allows).toEqual([])
  })

  it('refuses a guide with no rules, because nothing says what it always does', () => {
    expect(() => parseGuide({ name: 'x', persona: 'p', scope: 's', style: 'st', rules: 'no bullets here' })).toThrow(
      /rules is empty/,
    )
  })

  it('reports every problem at once instead of the first', () => {
    const problems = validateGuide({ name: '', persona: '', scope: '', style: '', rules: [], allows: [] })
    expect(problems).toHaveLength(5)
  })

  it('keeps the guide files as data, so a caller reads them by name', () => {
    expect(Object.values(GUIDE_FILES)).toEqual(['persona.md', 'scope.md', 'style.md', 'rules.md'])
  })
})
