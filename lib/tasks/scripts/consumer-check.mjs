/**
 * Prove a consumer can claim through the published surface.
 *
 * `nextTasks` is exported for one caller: an orchestrator that asks the store
 * what can start and then takes it - `@creadev.org/assistant`'s `runner.next()`
 * is the first one. The unit suite proves the rule against `src/`; this proves
 * the *export* is reachable the way a consumer reaches it, both loaders, and
 * that a row claimed through it still passes the store's own gate.
 *
 *   node lib/tasks/scripts/consumer-check.mjs
 *
 * Runs after `build:lib`, because a package with no `dist/` is not published and
 * has no export map to load. Exit 0 when a consumer could do the job, 1 when it
 * could not.
 */

import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const cli = join(root, 'dist', 'cli.js')
const DATE = '2026-12-31'
const dir = mkdtempSync(join(tmpdir(), 'creadev-tasks-consumer-'))

const failures = []
const check = (ok, message) => {
  if (!ok) failures.push(message)
}

const run = (args, entry = cli) =>
  new Promise((resolve) => {
    execFile(process.execPath, [entry, ...args], (error, stdout, stderr) => {
      resolve({ code: error === null ? 0 : (error.code ?? 1), stdout: stdout.trim(), stderr: stderr.trim() })
    })
  })

try {
  // The export map, both ways. A package that ships one loader and not the other
  // reds its own cut with ERR_PACKAGE_PATH_NOT_EXPORTED, and the consumer that
  // needed `nextTasks` is the one that finds out.
  const esm = await import(pathToFileURL(join(root, 'dist', 'index.js')).href)
  const cjs = createRequire(import.meta.url)(join(root, 'dist', 'cjs', 'index.js'))

  check(typeof esm.nextTasks === 'function', 'the ESM build does not export nextTasks')
  check(typeof cjs.nextTasks === 'function', 'the CJS build does not export nextTasks')

  const esmNames = Object.keys(esm).filter((name) => name !== 'default').sort()
  const cjsNames = Object.keys(cjs).filter((name) => name !== 'default' && name !== '__esModule').sort()
  const onlyEsm = esmNames.filter((name) => !cjsNames.includes(name))
  const onlyCjs = cjsNames.filter((name) => !esmNames.includes(name))
  check(onlyEsm.length === 0 && onlyCjs.length === 0,
    `the two loaders disagree: ESM only ${onlyEsm.join(', ') || 'none'}; CJS only ${onlyCjs.join(', ') || 'none'}`)

  // A store with one row that can start and one that waits on it, seeded through
  // the CLI so the consumer meets a real lane file rather than a fixture.
  const seeded = await run(['add', '--dir', dir, '--lane', 'CORE', '--title', 'the row a consumer claims', '--date', DATE])
  check(seeded.code === 0, `seed add failed: ${seeded.stderr}`)
  const blocked = await run(['add', '--dir', dir, '--lane', 'CORE', '--title', 'the row behind it', '--date', DATE])
  check(blocked.code === 0, `seed add failed: ${blocked.stderr}`)
  // A v1 lane has no `blocked_by` column, so the write must refuse rather than
  // print a row carrying a blocker the file never keeps.
  const dropped = await run(['set', '--dir', dir, '--blocked-by', seeded.stdout, blocked.stdout])
  check(dropped.code !== 0 && /upgrade --to v2/.test(dropped.stderr + dropped.stdout),
    `set --blocked-by on a v1 lane did not refuse with the fix: ${dropped.code} ${dropped.stderr}${dropped.stdout}`)
  const upgraded = await run(['upgrade', '--dir', dir, '--to', 'v2'])
  check(upgraded.code === 0, `seed upgrade --to v2 failed: ${upgraded.stderr}`)
  const wired = await run(['set', '--dir', dir, '--blocked-by', seeded.stdout, blocked.stdout])
  check(wired.code === 0, `seed set --blocked-by failed: ${wired.stderr}`)

  // The consumer's whole job, in four calls: read, ask, claim, write.
  const store = esm.readStore({ dir })
  const queue = esm.nextTasks(store.report.tasks)
  check(queue.claimable.length === 1, `the queue offered ${queue.claimable.length} row(s), expected 1`)
  check(queue.claimable[0]?.id === seeded.stdout, `the queue offered ${queue.claimable[0]?.id}, expected ${seeded.stdout}`)
  check(queue.waiting.length === 1 && queue.waiting[0].waitingOn.includes(seeded.stdout),
    `the waiting list does not name the blocker: ${JSON.stringify(queue.waiting)}`)

  const claimed = cjs.claimTask(store.report.tasks, queue.claimable[0].id, 'runner-1', { updated: DATE })
  const file = join(dir, `${claimed.task.lane}.md`)
  const shape = esm.parseLane(claimed.task.lane, readFileSync(file, 'utf8')).shape
  writeFileSync(file, cjs.formatLane(claimed.task.lane, claimed.tasks, shape))
  check(claimed.task.owner === 'runner-1' && claimed.task.status === 'in progress',
    `the claim did not take: ${JSON.stringify(claimed.task)}`)

  // What the consumer wrote is still the store's file: the gate agrees, the row
  // is no longer offered, and the row behind it is still waiting.
  const gate = await run(['check', '--dir', dir])
  check(gate.code === 0, `check failed on the store the consumer wrote:\n${gate.stderr || gate.stdout}`)

  const after = esm.nextTasks(esm.readStore({ dir }).report.tasks)
  check(after.claimable.length === 0, `the queue still offers ${after.claimable.length} row(s) after the claim`)
  check(after.waiting.length === 1, `the blocked row stopped waiting after the claim: ${JSON.stringify(after.waiting)}`)

  // The JSON a caller parses, from the built CLI: the two shapes this package
  // promises a program.
  const nextJson = await run(['next', '--dir', dir, '--json'])
  check(nextJson.code === 0, `next --json failed: ${nextJson.stderr}`)
  const parsed = JSON.parse(nextJson.stdout || '{}')
  check(JSON.stringify(Object.keys(parsed)) === '["claimable","waiting"]',
    `next --json keys are ${Object.keys(parsed).join(',')}, expected claimable,waiting`)
  check(JSON.stringify(Object.keys(parsed.waiting[0] ?? {})) === '["id","waitingOn"]',
    `a waiting row's keys are ${Object.keys(parsed.waiting[0] ?? {}).join(',')}, expected id,waitingOn`)

  const listJson = await run(['list', '--dir', dir, '--json'])
  check(listJson.code === 0, `list --json failed: ${listJson.stderr}`)
  const rows = JSON.parse(listJson.stdout || '[]')
  check(rows.length === 2, `list --json returned ${rows.length} row(s), expected 2`)
  const rowKeys = Object.keys(rows[0] ?? {}).join(',')
  check(rowKeys === 'id,lane,title,status,owner,updated,created,blockedBy,links',
    `a row's keys are ${rowKeys}, expected id,lane,title,status,owner,updated,created,blockedBy,links`)

  // And the same row through `--json` on the write that changed it, because that
  // is what a caller records rather than re-reads.
  const claimJson = await run(['claim', '--dir', dir, '--json', '--owner', 'runner-2', blocked.stdout])
  check(claimJson.code === 0, `claim --json failed: ${claimJson.stderr}`)
  check(JSON.parse(claimJson.stdout || '{}').owner === 'runner-2', `claim --json did not print the row it wrote: ${claimJson.stdout}`)

  check(readFileSync(join(dir, 'CORE.md'), 'utf8').includes('runner-2'), 'the claim --json wrote nothing to the lane')

  // The shim, which is the spelling every document uses. npm installs a `bin` as
  // a symlink named after the bin and `npx` runs that shim, so `argv[1]` is not
  // `cli.js` - the guard matched the typed path, the module loaded, exported
  // `main` and exited 0 having done nothing. `npx ... check --strict` was green
  // on a store with a duplicate key, and `add`/`close` wrote nothing.
  const shimDir = mkdtempSync(join(tmpdir(), 'creadev-tasks-bin-'))
  try {
    mkdirSync(join(shimDir, 'bin'), { recursive: true })
    const shim = join(shimDir, 'bin', 'creadev-tasks')
    symlinkSync(cli, shim)
    const version = await run(['--version'], shim)
    check(version.code === 0 && /\d+\.\d+\.\d+/.test(version.stdout + version.stderr),
      `the shim does not answer --version: ${version.code} ${version.stdout}${version.stderr}`)
    const throughShim = await run(['check', '--dir', dir], shim)
    check(throughShim.code === 0 && /PASS/.test(throughShim.stdout + throughShim.stderr),
      `the shim ran nothing: ${throughShim.code} ${throughShim.stdout}${throughShim.stderr}`)
    // And it is the real gate, not a happy path: a store with no generated index
    // fails `--strict` through the same shim.
    const broken = join(shimDir, 'broken')
    mkdirSync(broken, { recursive: true })
    writeFileSync(join(broken, 'CORE.md'), readFileSync(join(dir, 'CORE.md'), 'utf8'))
    const refused = await run(['check', '--dir', broken, '--strict'], shim)
    check(refused.code !== 0, `the shim passed a store with no index: ${refused.code} ${refused.stdout}${refused.stderr}`)
  } finally {
    rmSync(shimDir, { recursive: true, force: true })
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}

if (failures.length) {
  for (const failure of failures) console.error(`consumer: ${failure}`)
  process.exitCode = 1
} else {
  console.log('consumer: ok (nextTasks on both loaders, a claim through it, the JSON shapes a program parses, the bin shim runs)')
}
