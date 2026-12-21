import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

// The tarball ships bin/ and services/ but not site.config.js or lib/, so the
// repo verbs have to refuse cleanly from an installed copy. The fixture is the
// tarball's shape: the two directories and a package.json, nothing else.

const ROOT = resolve(import.meta.dirname, '..')
const roots = []

function installedCopy() {
  const root = mkdtempSync(join(tmpdir(), 'appstruct-cli-'))
  roots.push(root)
  cpSync(join(ROOT, 'bin'), join(root, 'bin'), { recursive: true })
  cpSync(join(ROOT, 'services'), join(root, 'services'), { recursive: true })
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'appstruct', version: '9.9.9', type: 'module', bin: { appstruct: 'bin/appstruct.js' } }),
  )
  return root
}

function run(root, args) {
  try {
    return { code: 0, out: execFileSync('node', [join(root, 'bin', 'appstruct.js'), ...args], { encoding: 'utf8' }) }
  } catch (error) {
    return { code: error.status, out: `${error.stdout ?? ''}${error.stderr ?? ''}` }
  }
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop(), { recursive: true, force: true })
})

describe('the installed CLI', () => {
  it('answers --version from its own package.json', () => {
    const { code, out } = run(installedCopy(), ['--version'])
    expect(code).toBe(0)
    expect(out.trim()).toBe('9.9.9')
  })

  it.each(['check', 'list', 'readme'])('refuses %s without a stack trace', (verb) => {
    const { code, out } = run(installedCopy(), [verb])
    expect(code).toBe(1)
    expect(out).toMatch(/no site\.config\.js/)
    expect(out).toMatch(/runs in a checkout/)
    expect(out).not.toMatch(/at .*node:fs/)
  })

  it('still resolves a schema, naming each component it cannot find', () => {
    const root = installedCopy()
    cpSync(join(ROOT, 'schemas'), join(root, 'schemas'), { recursive: true })
    const { out } = run(root, ['resolve'])
    expect(out).toMatch(/is not installed/)
    expect(out).toMatch(/npm install @creadev\.org\//)
  })
})

describe('the repo CLI', () => {
  it('prints the version the repo carries', () => {
    const { code, out } = run(ROOT, ['--version'])
    expect(code).toBe(0)
    expect(out.trim()).toBe(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version)
  })
})
