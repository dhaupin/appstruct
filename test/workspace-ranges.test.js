import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// A range the workspace version does not satisfy makes npm nest a registry copy
// in the consumer's node_modules, and that copy shadows the workspace. The
// build then compiles against a published tarball: it passes until the published
// one lacks something the source has, and fails with "cannot find module" in a
// package nobody edited. ^0.3.1 does not reach 0.4.0, which is how qos 0.4.0
// left escrow, lock, network and sandbox compiling against 0.3.2.

const ROOT = resolve(import.meta.dirname, '..')

function manifests() {
  const out = []
  for (const entry of readdirSync(join(ROOT, 'lib'), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const path = join(ROOT, 'lib', entry.name, 'package.json')
    if (existsSync(path)) out.push(JSON.parse(readFileSync(path, 'utf8')))
  }
  return out
}

function parse(version) {
  const [major, minor, patch] = version.split('.').map(Number)
  return { major, minor, patch }
}

/** Caret semantics for the 0.x ranges this tree uses; null means "not a caret range". */
function satisfies(range, version) {
  const match = /^\^(\d+)\.(\d+)\.(\d+)$/.exec(range.trim())
  if (!match) return null
  const floor = parse(match.slice(1).join('.'))
  const at = parse(version)
  if (floor.major > 0) return at.major === floor.major && at.minor >= floor.minor
  return at.major === 0 && at.minor === floor.minor && at.patch >= floor.patch
}

describe('the workspace ranges', () => {
  it('reach the version the workspace carries', () => {
    const local = Object.fromEntries(manifests().map((pkg) => [pkg.name, pkg.version]))
    const problems = []
    for (const pkg of manifests()) {
      for (const [name, range] of Object.entries({ ...pkg.dependencies, ...pkg.peerDependencies })) {
        if (!(name in local)) continue
        if (satisfies(range, local[name]) === false) {
          problems.push(`${pkg.name} asks for ${name} ${range}, the workspace carries ${local[name]}`)
        }
      }
    }
    expect(problems).toEqual([])
  })

  it('refuses the range that caused it, so the check has teeth', () => {
    expect(satisfies('^0.3.1', '0.4.0')).toBe(false)
    expect(satisfies('^0.4.0', '0.4.0')).toBe(true)
  })
})
