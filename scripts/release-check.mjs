#!/usr/bin/env node
// Rehearse the publish: for every declared package, check the receipt matches
// the version, the build output is there, and the tarball carries dist without
// source or tests. Run after `npm run build:lib`.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// The root package ships a CLI and schemas, not a build output, so it is
// declared the same way but checked by its own rules below.
const declared = [...readFileSync(resolve('site.config.js'), 'utf8').matchAll(/dir: '([^']+)'/g)]
  .map((m) => m[1])
  .sort()

let failed = 0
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

  rows.push({ name, version: pkg.version, files: files.length, problems })
  if (problems.length) failed++
}

for (const r of rows) {
  const mark = r.problems.length ? 'FAIL' : 'ok  '
  console.log(`${mark} ${r.name.padEnd(10)} ${r.version.padEnd(7)} ${String(r.files).padStart(3)} files`)
  for (const p of r.problems) console.log(`     - ${p}`)
}

console.log(`\nrelease check: ${rows.length - failed}/${rows.length} package(s) ready to tag`)
process.exit(failed ? 1 : 0)
