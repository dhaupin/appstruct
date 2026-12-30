#!/usr/bin/env node
/**
 * appstruct — the manager.
 *
 * `check` is the gate: the layer law for the extension folders and the
 * component contract for everything under lib/. The other verbs land with
 * their tasks (T002 registry, T003 the rest of the CLI).
 */

import { readFileSync, readdirSync, existsSync, statSync, writeFileSync } from 'node:fs'
import { join, dirname, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { formatProblems, resolveSchema } from '../services/resolver.js'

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
  const open = text.indexOf('[', text.search(/packages:\s*\[/))
  if (open === -1) return []
  // Bracket-match the array: a non-greedy regex runs past the closing `]` to
  // the next one it finds, which would read a later block's `dir:` as a package.
  let depth = 0
  let close = -1
  for (let i = open; i < text.length; i++) {
    if (text[i] === '[') depth++
    else if (text[i] === ']' && --depth === 0) {
      close = i
      break
    }
  }
  if (close === -1) return []
  return [...text.slice(open, close).matchAll(/dir:\s*'([^']+)'/g)].map((m) => m[1])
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

    for (const doc of ['AGENTS.md', 'DEPLOY.md', `labs/prd-${name}.md`]) {
      if (!existsSync(join(dir, doc))) problems.push(`${at}: no ${doc}`)
    }

    // The task store: a component names its lane, and the lane exists. A doc
    // pointing at a file that is not there is worse than no pointer: it reads as
    // "your work is recorded somewhere", and it is not.
    const lane = laneOf(name)
    if (!lane) problems.push(`${at}: no lane in labs/tasks/components.json, so its work has no home`)
    else {
      const ref = `labs/tasks/${lane}.md`
      const agentsPath = join(dir, 'AGENTS.md')
      if (existsSync(agentsPath) && !read(agentsPath).includes(ref)) {
        problems.push(`${at}: AGENTS.md never points at ${ref}`)
      }
      if (!existsSync(join(ROOT, ref))) problems.push(`${at}: ${ref} does not exist`)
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
  problems.push(...taskStoreProblems())
  return names.length
}

/** `labs/tasks/components.json`: the component lanes and the area lanes. */
function laneRegistry() {
  const path = join(ROOT, 'labs/tasks/components.json')
  if (!existsSync(path)) return { components: {}, areas: {} }
  return JSON.parse(read(path))
}

const laneOf = (name) => laneRegistry().components[name]

/**
 * Store-level coverage: every lane file is owned, and the retired single file
 * has not come back. This is the rule no single component's docs can see.
 */
function taskStoreProblems() {
  const problems = []
  if (existsSync(join(ROOT, 'labs/TASKS.md'))) {
    problems.push('labs/TASKS.md is back: the store replaced it, and two tables is how keys diverge')
  }
  const { components, areas } = laneRegistry()
  const owned = new Set([...Object.values(components), ...Object.keys(areas)])
  const storeDir = join(ROOT, 'labs/tasks')
  if (!isDir(storeDir)) return [...problems, 'labs/tasks: no store']
  for (const entry of readdirSync(storeDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue
    const lane = entry.name.replace(/\.md$/, '')
    if (lane === 'README') continue
    if (!owned.has(lane)) {
      problems.push(`labs/tasks/${entry.name}: no component and no area owns this lane; add it to components.json or fold the rows in`)
    }
  }
  return problems
}

// What the caller knows about each component: where it lives, what version it
// claims, and whether it has been built. The resolver reads none of this
// itself, which is what keeps `services/` free of `node:fs`.
function available() {
  const out = {}
  const dir = join(ROOT, 'lib')
  if (!isDir(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const at = join(dir, entry.name)
    if (!existsSync(join(at, 'package.json'))) continue
    const pkg = readJson(join(at, 'package.json'))
    out[pkg.name] = { dir: relative(ROOT, at), version: pkg.version, built: isDir(join(at, 'dist')) }
  }
  return out
}

// Structure only: `check` must pass on a fresh clone, before anything is built.
/**
 * The task store: `labs/tasks/<LANE>.md` plus `log/<date>.md`.
 *
 * The rules live in `@creadev.org/tasks`, so the gate reads them from the built
 * package when it is there. Before a build (`npm test` checks first) the store is
 * still checked structurally - a missing store, a missing table, a lane file
 * that is not a lane. The deep pass (keys, statuses, collisions across lanes)
 * runs the moment `lib/tasks/dist` exists, which CI guarantees.
 */
// The two shapes a lane can be in, v1 and v2, spelled as the store spells them
// (`COLUMNS_V1`/`COLUMNS_V2` in lib/tasks/src/store.ts). The deep pass reads the
// columns from the built package; this pass has to hold on a fresh clone, before
// anything is built, so the literals live here - and `gate-headers.test.ts` in
// lib/tasks reds the moment the store's columns and these disagree. They did
// disagree: v2 landed in the store and this file kept asking for v1, so a board
// that was correct by the store's own rule failed the shell gate 25 times.
const TASK_HEADERS = [
  '| id | title | status | owner | updated | links |',
  '| id | title | status | owner | created | updated | links | blocked_by |',
]

function checkTasks(problems) {
  const dir = join(ROOT, 'labs', 'tasks')
  if (!isDir(dir)) {
    problems.push('labs/tasks: no task store; see lib/tasks/README.md for the migration')
    return 0
  }
  const files = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith('.md') && e.name !== 'README.md')
  if (!files.length) problems.push('labs/tasks: no lane files')

  for (const entry of files) {
    const lane = entry.name.replace(/\.md$/, '')
    if (!/^[A-Z][A-Z0-9]{1,11}$/.test(lane)) problems.push(`labs/tasks/${entry.name}: the file name is the lane (CORE, PAY, SANDWICH)`)
    else if (!TASK_HEADERS.some((header) => read(join(dir, entry.name)).includes(header))) {
      problems.push(`labs/tasks/${entry.name}: no task table with the fixed columns`)
    }
  }
  return files.length
}

async function checkTaskRules(problems) {
  const module = join(ROOT, 'lib', 'tasks', 'dist', 'index.js')
  if (!existsSync(module)) return
  const { readStore } = await import(pathToFileURL(module).href)
  const store = readStore({ dir: join(ROOT, 'labs', 'tasks'), label: 'labs/tasks' })
  for (const problem of store.problems) problems.push(`${problem.where}: ${problem.message}`)
}

function checkSchemas(problems) {
  const dir = join(ROOT, 'schemas')
  if (!isDir(dir)) return 0
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'))
  const installed = available()
  for (const file of files) {
    const result = resolveSchema(readJson(join(dir, file)), { available: installed })
    for (const p of result.problems) problems.push(`schemas/${file}: ${p.where}: ${p.problem} (fix: ${p.fix})`)
  }
  return files.length
}

function resolveVerb(target, { requireBuilt, imports }) {
  const file = target ?? join(ROOT, 'schemas', 'everything.json')
  if (!existsSync(file)) {
    console.log(`appstruct resolve: no such schema: ${relative(ROOT, file)}`)
    return 1
  }
  const result = resolveSchema(readJson(file), { available: available(), requireBuilt })
  if (!result.ok) {
    console.log(formatProblems(result.problems))
    console.log(`\nappstruct resolve: FAIL (${result.problems.length} problem(s))`)
    return 1
  }
  const width = Math.max(...result.graph.map((g) => g.as.length), 8)
  for (const g of result.graph) {
    console.log(`${g.as.padEnd(width)}  ${String(g.version ?? '-').padEnd(8)}  ${g.use}`)
  }
  console.log(`\nappstruct resolve: ${result.name} - ${result.graph.length} namespace(s), nothing fetched`)
  if (imports) for (const g of result.graph) console.log(`  ${g.import}`)
  return 0
}

/**
 * The README's two generated blocks. The table and the version sample are
 * facts about the packages, so they are rendered from the packages: a
 * component added to `release.packages` appears here or the gate fails.
 */
const PACKAGES_BLOCK = { start: '<!-- packages:start', end: '<!-- packages:end -->' }
const VERSIONS_BLOCK = { start: '<!-- versions:start', end: '<!-- versions:end -->' }
const DOCS_URL = 'https://docs.creadev.org/appstruct'

/** What the README says about each declared package, read from the package itself. */
function readmeRows() {
  return declaredPackages().map((dir) => {
    const pkg = readJson(join(ROOT, dir, 'package.json'))
    const readmePath = join(ROOT, dir, 'README.md')
    const quote = existsSync(readmePath)
      ? read(readmePath)
          .split('\n')
          .find((line) => line.startsWith('> '))
      : ''
    return {
      dir,
      name: pkg.name,
      version: pkg.version,
      tag: tagFor(pkg, dir === '.'),
      blurb: quote ? quote.slice(2).trim() : pkg.description,
      // A docs link is a promise that a page is served there. The page exists
      // when the package ships `docs/index.md` and sync projects it.
      docs: dir !== '.' && existsSync(join(ROOT, dir, 'docs', 'index.md')),
    }
  })
}

function packagesBlock(rows) {
  const components = rows.filter((row) => row.dir !== '.')
  const linkCells = (row) =>
    [
      row.docs ? `[docs](${DOCS_URL}/${row.dir.split('/').pop()}/)` : '',
      `[src](${row.dir})`,
    ]
      .filter(Boolean)
      .join(' · ')
  return [
    `${PACKAGES_BLOCK.start} - generated by \`npm run readme\` from each package's README; edit the package, not this block -->`,
    '',
    `**The components** are ${components.length} standalone packages under \`@creadev.org/*\`. Each`,
    'is a-la-carte: `npm install @creadev.org/cache` and you have a cache, with no',
    'appstruct anywhere in the dependency tree. A component may depend on another',
    'component, and that is the whole of the coupling. They compose into schemas;',
    'they never compose into appstruct.',
    '',
    '| Component | What it is | Links |',
    '| --- | --- | --- |',
    ...components.map(
      (row) =>
        `| [\`${row.name}\`](https://www.npmjs.com/package/${row.name}) | ${row.blurb} | ${linkCells(row)} |`,
    ),
    PACKAGES_BLOCK.end,
  ].join('\n')
}

function versionsBlock(rows) {
  const width = Math.max(...rows.map((row) => row.dir.length), 8)
  return [
    `${VERSIONS_BLOCK.start} - generated by \`npm run readme\` -->`,
    '',
    '```bash',
    'npx appstruct list',
    ...rows.map((row) => `# ${row.dir.padEnd(width)}  ${row.version.padEnd(8)}  ${row.tag}`),
    '```',
    VERSIONS_BLOCK.end,
  ].join('\n')
}

function spliceBlock(text, block, body) {
  const start = text.indexOf(block.start)
  const end = text.indexOf(block.end, start)
  if (start === -1 || end === -1) {
    throw new Error(`README.md has no ${block.start} ... ${block.end} block`)
  }
  return text.slice(0, start) + body + text.slice(end + block.end.length)
}

function renderReadme(text, rows) {
  return spliceBlock(spliceBlock(text, PACKAGES_BLOCK, packagesBlock(rows)), VERSIONS_BLOCK, versionsBlock(rows))
}

/** 0 when README.md already says what the packages declare, 1 when it has drifted. */
function readme({ check = false } = {}) {
  const path = join(ROOT, 'README.md')
  const before = read(path)
  const rows = readmeRows()
  const after = renderReadme(before, rows)
  if (after === before) {
    console.log('appstruct readme: PASS (the table and the versions are what the packages declare)')
    return 0
  }
  if (check) {
    console.log('appstruct readme: FAIL (README.md is stale - run `npm run readme`)')
    return 1
  }
  writeFileSync(path, after)
  console.log(`appstruct readme: wrote ${rows.length} package(s) into README.md`)
  return 0
}

/** The README is a surface like any other: a stale table is a problem, not a typo. */
function checkReadme(problems) {
  const path = join(ROOT, 'README.md')
  if (!existsSync(path)) return
  const text = read(path)
  if (renderReadme(text, readmeRows()) !== text) {
    problems.push('README.md: the package table or the version sample is stale - run `npm run readme`')
  }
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

async function check() {
  const problems = []
  const layers = checkLayers(problems)
  const components = checkComponents(problems)
  const schemas = checkSchemas(problems)
  checkTasks(problems)
  await checkTaskRules(problems)
  checkReadme(problems)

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

const [verb, ...args] = process.argv.slice(2)
const positional = args.filter((a) => !a.startsWith('--'))

// These three read the repo layout - the declared packages in site.config.js,
// their READMEs, the layer law - none of which ships in the tarball. Installed,
// they used to die on a raw ENOENT; say what is missing instead.
const REPO_VERBS = new Set(['check', 'list', 'readme'])

if (verb === '--version' || verb === '-v') {
  console.log(readJson(join(ROOT, 'package.json')).version)
  process.exit(0)
} else if (REPO_VERBS.has(verb) && !existsSync(join(ROOT, 'site.config.js'))) {
  console.error(`appstruct ${verb}: no site.config.js beside ${join(ROOT, 'bin')}
  this verb reads the repo layout - the declared packages, their READMEs and the
  layer law - so it runs in a checkout of appstruct, not from an installed copy.
  fix: run it in the repo, or use \`appstruct resolve\` for a schema`)
  process.exit(1)
} else if (verb === 'check') process.exit(await check())
else if (verb === 'list') process.exit(list())
else if (verb === 'readme') process.exit(readme({ check: args.includes('--check') }))
else if (verb === 'resolve') {
  process.exit(
    resolveVerb(positional[0], { requireBuilt: !args.includes('--allow-unbuilt'), imports: args.includes('--imports') }),
  )
} else {
  console.log(`appstruct — the manager

Usage:
  appstruct check     the layer law, the component contract, the schema bindings,
                      the task store
  appstruct list      every declared package, its version and its tag
  appstruct readme    rewrite the README's package table and version sample
                      --check           refuse a stale README instead of writing it
  appstruct resolve   a schema into namespaces (default schemas/everything.json)
                      --imports         print the import line per namespace
                      --allow-unbuilt   resolve before 'npm run build:lib'

Planned, each with its task in labs/tasks/<LANE>.md:
  init, add, lock, run, pack, publish, doctor   (T002, T003, T004)
`)
  process.exit(verb && verb !== 'help' ? 2 : 0)
}
