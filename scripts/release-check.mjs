#!/usr/bin/env node
// Rehearse the publish: for every declared package, check the receipt matches
// the version, the build output is there, and the tarball carries dist without
// source or tests. Run after `npm run build:lib`.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// The registry is the other half of the receipt. A version already on npm
// cannot be published again, and a copy older than what npm serves is drift
// between this tree and the repo that owns the package - both are refused.
// --offline skips the query, for a machine that cannot reach the registry.
// --published-ok is for a tree whose cut has already landed: a version the
// registry serves is reported rather than refused, because there is nothing
// left to rehearse. Drift behind the registry is still refused, and every
// structural check still runs, so the flag cannot hide an empty tarball.
const offline = process.argv.includes('--offline')
const publishedOk = process.argv.includes('--published-ok')

function registryVersions(name) {
  try {
    const out = execFileSync('npm', ['view', name, 'versions', '--json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const parsed = JSON.parse(out)
    return Array.isArray(parsed) ? parsed : [parsed]
  } catch (error) {
    if (error.code === 'ENOENT') throw error
    return null
  }
}

function compareVersions(a, b) {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0)
  }
  return 0
}

// The root package ships a CLI and schemas, not a build output, so it is
// declared the same way but checked by its own rules below.
const declared = [...readFileSync(resolve('site.config.js'), 'utf8').matchAll(/dir: '([^']+)'/g)]
  .map((m) => m[1])
  .sort()

const rows = []

for (const dirName of declared) {
  const isRoot = dirName === '.'
  const name = isRoot ? 'appstruct' : dirName.replace(/^lib\//, '')
  const dir = resolve(dirName)
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const problems = []

  const changelog = join(dir, 'CHANGELOG.md')
  const receipt = existsSync(changelog)
    ? new RegExp(`^## \\[${pkg.version.replace(/\./g, '\\.')}\\] - \\d{4}-\\d{2}-\\d{2}`, 'm').test(
        readFileSync(changelog, 'utf8'),
      )
    : false
  if (!receipt) problems.push(`no dated [${pkg.version}] heading in CHANGELOG.md`)

  if (!isRoot && !existsSync(join(dir, 'dist'))) problems.push('dist/ missing - run build:lib')

  // A tag checkout is clean. A package that imports a sibling's dist must build
  // the workspace in its own prepublish gate, or `npm publish` dies in the lane
  // after the tag already exists.
  const workspaceDeps = Object.keys(pkg.dependencies ?? {}).filter((n) => n.startsWith('@creadev.org/'))
  if (!isRoot && workspaceDeps.length) {
    const prepublish = String(pkg.scripts?.prepublishOnly ?? '')
    if (!prepublish.includes('--prefix ../.. run build:lib')) {
      problems.push('prepublishOnly must run build:lib at the workspace root before publishing')
    }
  }

  let files = []
  if (isRoot || existsSync(join(dir, 'dist'))) {
    const out = execFileSync('npm', ['pack', '--dry-run', '--json'], { cwd: dir, encoding: 'utf8' })
    const parsed = JSON.parse(out)
    files = (Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0]).files.map((f) => f.path)
    const leak = files.filter((f) => f.startsWith('src/') || /\.test\.[cm]?[jt]s/.test(f))
    if (leak.length) problems.push(`tarball carries ${leak.join(', ')}`)
    if (isRoot) {
      if (!files.some((f) => f.startsWith('bin/'))) problems.push('tarball has no bin/')
      if (files.some((f) => f.startsWith('lib/') || f.startsWith('web/'))) {
        problems.push('tarball carries the components or the site - appstruct ships the manager')
      }
    } else if (!files.some((f) => f.startsWith('dist/'))) problems.push('tarball has no dist/')
    for (const needed of ['package.json', 'README.md', 'CHANGELOG.md']) {
      if (!files.includes(needed)) problems.push(`tarball is missing ${needed}`)
    }
  }

  rows.push({ name, npmName: pkg.name ?? (isRoot ? 'appstruct' : `@creadev.org/${name}`), version: pkg.version, files: files.length, problems })
}

for (const r of rows) {
  if (offline) {
    r.registry = 'skipped'
    continue
  }
  const published = registryVersions(r.npmName)
  if (published === null) {
    r.registry = 'unknown'
    continue
  }
  if (published.includes(r.version)) {
    r.registry = 'already published'
    if (!publishedOk) {
      r.problems.push(`${r.version} is already on npm - bump the version or drop the tag`)
    }
    continue
  }
  const newest = published.sort(compareVersions).at(-1)
  if (newest && compareVersions(r.version, newest) < 0) {
    r.registry = 'behind'
    r.problems.push(`npm serves ${newest} - this copy is behind the repo that owns the package`)
    continue
  }
  r.registry = 'free'
}

for (const r of rows) {
  const mark = r.problems.length ? 'FAIL' : 'ok  '
  const registry = r.registry && r.registry !== 'free' ? `  [registry: ${r.registry}]` : ''
  console.log(
    `${mark} ${r.name.padEnd(10)} ${r.version.padEnd(7)} ${String(r.files).padStart(3)} files${registry}`,
  )
  for (const p of r.problems) console.log(`     - ${p}`)
}

const failed = rows.filter((r) => r.problems.length).length
console.log(`\nrelease check: ${rows.length - failed}/${rows.length} package(s) ready to tag`)
process.exit(failed ? 1 : 0)
