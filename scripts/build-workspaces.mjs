#!/usr/bin/env node
// npm runs `--workspaces` scripts alphabetically, so escrow builds before the
// qos it imports. Build in dependency order instead, reading the graph from the
// manifests: any `@creadev.org/<name>` dependency on a sibling in lib/.
//
// Only the packages `release.packages` declares are built by default: the
// undeclared ones are not shipped, and framework <-> runtime import each other,
// so a build of the whole directory cannot succeed until that cycle is cut.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

const LIB = resolve('lib')
const all = process.argv.includes('--all')
const declared = new Set(
  [...readFileSync(resolve('site.config.js'), 'utf8').matchAll(/dir: 'lib\/([a-z]+)'/g)].map((m) => m[1]),
)
const pkgs = new Map()

for (const name of readdirSync(LIB)) {
  const dir = join(LIB, name)
  const manifest = join(dir, 'package.json')
  if (!existsSync(manifest)) continue
  const json = JSON.parse(readFileSync(manifest, 'utf8'))
  const deps = { ...json.dependencies, ...json.peerDependencies }
  const siblings = Object.keys(deps)
    .filter((d) => d.startsWith('@creadev.org/'))
    .map((d) => d.slice('@creadev.org/'.length))
    .filter((d) => existsSync(join(LIB, d, 'package.json')))
  pkgs.set(name, {
    dir,
    siblings,
    build: Boolean(json.scripts?.build),
    ship: all || declared.has(name),
  })
}

const order = []
const state = new Map()

function visit(name, trail) {
  if (state.get(name) === 'done') return
  if (state.get(name) === 'visiting') {
    throw new Error(`dependency cycle: ${[...trail, name].join(' -> ')}`)
  }
  state.set(name, 'visiting')
  for (const dep of pkgs.get(name).siblings) visit(dep, [...trail, name])
  state.set(name, 'done')
  order.push(name)
}

for (const name of [...pkgs.keys()].sort()) visit(name, [])

let failed = 0
for (const name of order) {
  const pkg = pkgs.get(name)
  if (!pkg.ship) {
    console.log(`skip       ${name} (not in release.packages)`)
    continue
  }
  if (!pkg.build) continue
  try {
    execFileSync('npm', ['run', 'build', '--workspace', pkg.dir], { stdio: 'inherit' })
    console.log(`build ok   ${name}`)
  } catch {
    console.error(`build FAIL ${name}`)
    failed++
  }
}

if (failed) {
  console.error(`\n${failed} package(s) failed to build`)
  process.exit(1)
}
const built = order.filter((n) => pkgs.get(n).build && pkgs.get(n).ship)
console.log(`\nbuilt ${built.length} package(s) in dependency order`)
