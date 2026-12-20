import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveSchema } from '../services/resolver.js'

// Integration only: this file needs the disk, so it lives outside the layers.
// The layer law keeps `services/` free of `node:fs`, which is why the unit
// tests pass their components in and these read the real tree.

const ROOT = resolve(import.meta.dirname, '..')

const available = () => {
  const out = {}
  for (const entry of readdirSync(join(ROOT, 'lib'), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = join(ROOT, 'lib', entry.name)
    const manifest = join(dir, 'package.json')
    if (!existsSync(manifest)) continue
    const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
    out[pkg.name] = { dir: `lib/${entry.name}`, version: pkg.version, built: existsSync(join(dir, 'dist')) }
  }
  return out
}

const schemas = () =>
  readdirSync(join(ROOT, 'schemas'))
    .filter((f) => f.endsWith('.json'))
    .map((file) => ({ file, doc: JSON.parse(readFileSync(join(ROOT, 'schemas', file), 'utf8')) }))

describe('the schemas in this repo', () => {
  it('all resolve', () => {
    const installed = available()
    const broken = schemas()
      .map(({ file, doc }) => ({ file, result: resolveSchema(doc, { available: installed }) }))
      .filter(({ result }) => !result.ok)

    expect(broken.map(({ file, result }) => `${file}: ${JSON.stringify(result.problems)}`)).toEqual([])
  })

  it('everything.json binds every installed component exactly once', () => {
    const installed = available()
    const everything = schemas().find(({ file }) => file === 'everything.json')
    expect(everything).toBeDefined()

    const result = resolveSchema(everything.doc, { available: installed })
    expect(result.ok).toBe(true)
    expect(result.graph.map((g) => g.use).sort()).toEqual(Object.keys(installed).sort())
  })

  it('resolves against artifacts once the components are built', () => {
    const installed = available()
    if (Object.values(installed).some((c) => !c.built)) return // a fresh clone has no dist yet

    for (const { doc } of schemas()) {
      expect(resolveSchema(doc, { available: installed, requireBuilt: true }).ok).toBe(true)
    }
  })
})
