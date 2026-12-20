#!/usr/bin/env node
/**
 * appstruct — the manager.
 *
 * `check` is the gate: the layer law for the extension folders and the
 * component contract for everything under lib/. The other verbs land with
 * their tasks (T002 registry, T003 the rest of the CLI).
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { join, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const LAYER_LAW = {
  adapters: ['node:fs', 'node:net', 'node:timers', 'node:child_process', 'fs', 'net', 'timers', 'child_process'],
  connectors: ['node:fs', 'node:timers', 'node:child_process', 'node:net', 'fs', 'timers', 'child_process', 'net'],
  services: ['node:fs', 'node:child_process', 'fs', 'child_process'],
  srv: ['node:child_process', 'child_process'],
  sidecar: [],
}

const CROSSLINKS = [
  'creadev.org',
  'appstruct.creadev.org',
  'docs.creadev.org/appstruct',
  'npmjs.com/package/',
]

const read = (p) => readFileSync(p, 'utf8')
const readJson = (p) => JSON.parse(read(p))
const isDir = (p) => existsSync(p) && statSync(p).isDirectory()

function walk(dir, out = []) {
  if (!isDir(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (/\.(m?js|cjs|ts)$/.test(entry.name)) out.push(full)
  }
  return out
}

function importsOf(file) {
  // Comments carry usage examples, and an example is not an import.
  const src = read(file)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n')
  const specs = []
  const patterns = [
    /from\s+['"]([^'"]+)['"]/g,
    /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ]
  for (const re of patterns) for (const m of src.matchAll(re)) specs.push(m[1])
  return specs
}

/** The tag a package is published under: v<version> for the root, name@version otherwise. */
function tagFor(pkg, isRoot) {
  return isRoot ? `v${pkg.version}` : `${pkg.name}@${pkg.version}`
}

/** The package dirs release.packages declares, read from site.config.js. */
function declaredPackages() {
  const text = read(join(ROOT, 'site.config.js'))
  const block = text.match(/packages:\s*\[([\s\S]*?)\],\s*\n/)
  if (!block) return []
  return [...block[1].matchAll(/dir:\s*'([^']+)'/g)].map((m) => m[1])
}

function checkLayers(problems) {
  let files = 0
  for (const [layer, forbidden] of Object.entries(LAYER_LAW)) {
    for (const file of walk(join(ROOT, layer))) {
      files++
      for (const spec of importsOf(file)) {
        if (!forbidden.includes(spec)) continue
        const why =
          layer === 'adapters'
            ? 'an adapter translates and holds nothing'
            : layer === 'connectors'
              ? 'a connector takes its transport injected'
              : layer === 'services'
                ? 'a service reaches the world through a connector'
                : 'spawning belongs to sidecar'
        problems.push(`${relative(ROOT, file)}: ${layer} may not import ${spec} — ${why}`)
      }
    }
  }
  return files
}

function checkComponents(problems) {
  const libDir = join(ROOT, 'lib')
  if (!isDir(libDir)) return 0
  const declared = declaredPackages()
  const names = readdirSync(libDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)

  for (const name of names) {
    const dir = join(libDir, name)
    const pkgPath = join(dir, 'package.json')
    const at = `lib/${name}`
    if (!existsSync(pkgPath)) {
      problems.push(`${at}: no package.json`)
      continue
    }
    const pkg = readJson(pkgPath)

    if (pkg.name !== `@creadev.org/${name}`) {
      problems.push(`${at}: name is ${pkg.name}, expected @creadev.org/${name}`)
    }
    if (!declared.includes(at)) problems.push(`${at}: not declared in release.packages, so it never ships`)

    const changelog = join(dir, 'CHANGELOG.md')
    if (!existsSync(changelog)) problems.push(`${at}: no CHANGELOG.md`)
    else if (!read(changelog).includes(`## [${pkg.version}]`)) {
      problems.push(`${at}: CHANGELOG has no receipt for ${pkg.version}`)
    }

    const readme = join(dir, 'README.md')
    if (!existsSync(readme)) problems.push(`${at}: no README.md`)
    else {
      const text = read(readme)
      for (const link of CROSSLINKS) {
        if (!text.includes(link)) problems.push(`${at}: README missing crosslink ${link}`)
      }
    }

    for (const doc of ['AGENTS.md', 'DEPLOY.md', `labs/prd-${name}.md`, 'labs/TASKS.md']) {
      if (!existsSync(join(dir, doc))) problems.push(`${at}: no ${doc}`)
    }

    const files = pkg.files || []
    if (!files.includes('dist')) problems.push(`${at}: files does not ship dist`)
    if (files.some((f) => f.includes('src') || f.includes('test'))) {
      problems.push(`${at}: files ships source or tests — the tarball is dist and docs only`)
    }

    const declaredDeps = Object.keys(pkg.dependencies || {}).filter((d) => d.startsWith('@creadev.org/'))
    const imported = new Set()
    for (const file of walk(join(dir, 'src'))) {
      for (const spec of importsOf(file)) {
        if (spec === 'appstruct' || spec.startsWith('appstruct/')) {
          problems.push(`${at}: imports ${spec} — the arrow points up, never down`)
        }
        const sibling = spec.match(/^@creadev\.org\/([^/]+)/)
        if (sibling && sibling[1] !== name) imported.add(`@creadev.org/${sibling[1]}`)
        if (/^\.\.\/(?!\.\.\/)[^/]+\/src\//.test(spec)) {
          problems.push(`${at}: reaches into a sibling's src (${spec}) — the published surface is the contract`)
        }
      }
    }
    for (const dep of imported) {
      if (!declaredDeps.includes(dep)) problems.push(`${at}: imports ${dep} but does not declare it`)
    }
    for (const dep of declaredDeps) {
      if (!imported.has(dep)) problems.push(`${at}: declares ${dep} but never imports it`)
    }
  }
  return names.length
}

function checkSchemas(problems) {
  const dir = join(ROOT, 'schemas')
  if (!isDir(dir)) return 0
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'))
  for (const file of files) {
    const doc = readJson(join(dir, file))
    const seen = new Map()
    for (const c of doc.components || []) {
      if (!c.as) problems.push(`schemas/${file}: ${c.use} has no "as" — namespaces are mandatory`)
      if (seen.has(c.as)) problems.push(`schemas/${file}: "${c.as}" binds both ${seen.get(c.as)} and ${c.use}`)
      seen.set(c.as, c.use)
    }
  }
  return files.length
}

function list() {
  const rows = []
  for (const dir of declaredPackages()) {
    const pkg = readJson(join(ROOT, dir, 'package.json'))
    rows.push({ dir, name: pkg.name, version: pkg.version, tag: tagFor(pkg, dir === '.') })
  }
  const width = Math.max(...rows.map((r) => r.dir.length), 8)
  for (const r of rows) console.log(`${r.dir.padEnd(width)}  ${r.version.padEnd(8)}  ${r.tag}`)
  console.log(`\n${rows.length} package(s) declared; each ships on its own tag.`)
  return 0
}

function check() {
  const problems = []
  const layers = checkLayers(problems)
  const components = checkComponents(problems)
  const schemas = checkSchemas(problems)

  if (problems.length) {
    for (const p of problems) console.log(`appstruct check: ${p}`)
    console.log(`\nappstruct check: FAIL (${problems.length} problem(s))`)
    return 1
  }
  console.log(
    `appstruct check: PASS (${components} component(s), ${layers} layer file(s), ${schemas} schema(s))`,
  )
  return 0
}

const [verb] = process.argv.slice(2)
if (verb === 'check') process.exit(check())
else if (verb === 'list') process.exit(list())
else {
  console.log(`appstruct — the manager

Usage:
  appstruct check   the layer law, the component contract, the schema bindings
  appstruct list    every declared package, its version and its tag

Planned, each with its task in labs/TASKS.md:
  init, add, lock, run, pack, publish, doctor   (T002, T003, T004)
`)
  process.exit(verb && verb !== 'help' ? 2 : 0)
}
