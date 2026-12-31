/**
 * Prove the writers do not lose work when four agents run at once.
 *
 * The suite this belongs to cannot spawn the CLI: `npm test` runs before the
 * build, so `dist/` does not exist yet. CI runs this after `build:lib`, and a
 * local `npm run build && node scripts/concurrency-check.mjs` runs it by hand.
 *
 *   node lib/tasks/scripts/concurrency-check.mjs
 *
 * Exit 0 when every allocation is accounted for, 1 when one vanished.
 */

import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const cli = join(here, '..', 'dist', 'cli.js')
const dir = mkdtempSync(join(tmpdir(), 'creadev-tasks-race-'))
const DATE = '2026-12-28'
const N = 8

const run = (args) =>
  new Promise((resolve) => {
    execFile(process.execPath, [cli, ...args], (error, stdout, stderr) => {
      resolve({ code: error === null ? 0 : (error.code ?? 1), stdout: stdout.trim(), stderr: stderr.trim() })
    })
  })

const raceRoots = []
const failures = []
const check = (ok, message) => {
  if (!ok) failures.push(message)
}

const rowsIn = (path) => [...readFileSync(path, 'utf8').matchAll(/^\| (T\S+)/gm)].map((match) => match[1])

try {
  // Seed one lane so every worker writes into an existing file.
  const seed = await run(['add', '--dir', dir, '--lane', 'CORE', '--title', 'seed', '--date', DATE])
  check(seed.code === 0, `seed add failed: ${seed.stderr}`)

  // Eight adds in parallel, all into one lane: the case that lost four rows.
  const adds = await Promise.all(
    Array.from({ length: N }, (_, i) => run(['add', '--dir', dir, '--lane', 'CORE', '--title', `parallel ${i}`, '--date', DATE])),
  )
  const rows = rowsIn(join(dir, 'CORE.md'))
  const printed = adds.map((result) => result.stdout).filter(Boolean)
  const missing = printed.filter((key) => !rows.includes(key))
  check(adds.every((result) => result.code === 0), `an add exited non-zero: ${adds.map((r) => r.code).join(',')}`)
  check(rows.length === N + 1, `lane holds ${rows.length} row(s), expected ${N + 1}`)
  check(missing.length === 0, `add printed key(s) that never landed: ${missing.join(', ')}`)
  check(new Set(rows).size === rows.length, 'the lane holds a duplicate key')

  // Eight log appends in parallel: the case that lost one entry.
  const logs = await Promise.all(
    Array.from({ length: N }, (_, i) => run(['log', '--dir', dir, '--title', `session ${i}`, '--body', `entry ${i}`, '--date', DATE])),
  )
  const logText = readFileSync(join(dir, 'log', `${DATE}.md`), 'utf8')
  const headings = [...logText.matchAll(/^## session \d+$/gm)].length
  check(logs.every((result) => result.code === 0), `a log exited non-zero: ${logs.map((r) => r.code).join(',')}`)
  check(headings === N, `log holds ${headings} entr(ies), expected ${N}`)

  // Four mints in parallel must reserve four different numbers: a mint that
  // prints a key and records nothing is how four agents got one number.
  const mints = await Promise.all(
    Array.from({ length: 4 }, () => run(['mint', '--dir', dir, '--lane', 'CORE', '--date', DATE])),
  )
  const minted = mints.map((result) => result.stdout).filter(Boolean)
  const numbers = minted.map((key) => key.split('-')[0])
  check(mints.every((result) => result.code === 0), `a mint exited non-zero: ${mints.map((r) => r.stderr).join(' | ')}`)
  check(new Set(minted).size === minted.length, `mint repeated a key: ${minted.join(', ')}`)
  check(new Set(numbers).size === numbers.length, `mint repeated a number: ${numbers.join(', ')}`)

  // The store the race produced must pass its own gate. `fmt` first: the index
  // is derived, and refreshing it is the documented step after any write.
  const fmtRun = await run(['fmt', '--dir', dir])
  check(fmtRun.code === 0, `fmt failed after the race: ${fmtRun.stderr}`)
  const checkRun = await run(['check', '--dir', dir, '--strict'])
  check(checkRun.code === 0, `check --strict failed after the race:\n${checkRun.stderr}`)

  // Four runners poll one store that holds exactly one claimable row, so all
  // four are offered the same row and all four try to take it. Exactly one may
  // win: the claim under the lock is the decision, and a second owner on one row
  // is two agents doing the same work twice.
  const raceDir = mkdtempSync(join(tmpdir(), 'creadev-tasks-claim-'))
  raceRoots.push(raceDir)
  const seeded = await run(['add', '--dir', raceDir, '--lane', 'CORE', '--title', 'one row, four runners', '--date', DATE])
  check(seeded.code === 0, `seed add for the claim race failed: ${seeded.stderr}`)
  const racers = await Promise.all(
    Array.from({ length: 4 }, (_, i) => run(['next', '--dir', raceDir, '--lane', 'CORE', '--claim', `racer-${i}`, '--date', DATE])),
  )
  const won = racers.filter((result) => result.code === 0)
  check(won.length === 1, `${won.length} of 4 racing claims won, expected exactly 1 (exit codes ${racers.map((r) => r.code).join(',')})`)
  const claimedText = readFileSync(join(raceDir, 'CORE.md'), 'utf8')
  const owners = [...claimedText.matchAll(/\| (racer-\d+) \|/g)].map((match) => match[1])
  check(owners.length === 1, `the row has ${owners.length} owner(s) after the race: ${owners.join(', ')}`)
  check(racers.filter((r) => r.code !== 0).every((r) => /claimable|held by/.test(r.stderr + r.stdout)),
    `a losing racer failed for an unexpected reason: ${racers.filter((r) => r.code !== 0).map((r) => r.stderr).join(' | ')}`)
} finally {
  for (const root of [dir, ...raceRoots]) rmSync(root, { recursive: true, force: true })
}

if (failures.length) {
  for (const failure of failures) console.error(`concurrency: ${failure}`)
  process.exitCode = 1
} else {
  console.log(`concurrency: ok (${N} parallel adds, ${N} parallel logs, 4 parallel mints, 4 racing claims, nothing lost)`)
}
