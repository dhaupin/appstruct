import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// The lane fires on tags, so the tag patterns are the only thing between a
// pushed tag and a published package. GitHub reads them with its own filter
// syntax, where `*` stops at `/` - which every scoped name has. A pattern that
// looks right and matches nothing fails silently: the tag pushes, no run
// appears. So the patterns are matched here against the tags this tree cuts.

const ROOT = resolve(import.meta.dirname, '..')

function globToRegExp(glob) {
  let out = ''
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i]
    if (char === '*' && glob[i + 1] === '*') {
      out += '.*'
      i++
    } else if (char === '*') out += '[^/]*'
    else out += char.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${out}$`)
}

function tagPatterns() {
  const lane = readFileSync(join(ROOT, '.github', 'workflows', 'publish.yml'), 'utf8')
  const match = lane.match(/tags:\s*\[([^\]]+)\]/)
  if (!match) return []
  return match[1].split(',').map((part) => part.trim().replace(/^['"]|['"]$/g, ''))
}

function cutTags() {
  const root = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  const tags = [`v${root.version}`]
  for (const entry of readdirSync(join(ROOT, 'lib'), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const manifest = join(ROOT, 'lib', entry.name, 'package.json')
    if (!existsSync(manifest)) continue
    const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
    tags.push(`${pkg.name}@${pkg.version}`)
  }
  return tags
}

describe('the lane trigger', () => {
  it('matches every tag this tree cuts', () => {
    const patterns = tagPatterns().map(globToRegExp)
    expect(patterns.length).toBeGreaterThan(0)
    for (const tag of cutTags()) {
      expect(patterns.some((pattern) => pattern.test(tag)), `no pattern matches ${tag}`).toBe(true)
    }
  })

  it('needs `**` for a scoped name, which is what a `*` cannot reach', () => {
    expect(globToRegExp('*@*').test('@creadev.org/api@0.3.3')).toBe(false)
    expect(globToRegExp('**@*').test('@creadev.org/api@0.3.3')).toBe(true)
  })
})
