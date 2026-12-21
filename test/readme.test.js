import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

// The README's table is rendered from the packages, so the fixture is a small
// tree of them: the CLI resolves ROOT from its own location, which means the
// fixture carries a copy of bin/ and services/.

const ROOT = resolve(import.meta.dirname, '..')
const roots = []

function fixture(dirs) {
  const root = mkdtempSync(join(tmpdir(), 'appstruct-readme-'))
  roots.push(root)
  cpSync(join(ROOT, 'bin'), join(root, 'bin'), { recursive: true })
  cpSync(join(ROOT, 'services'), join(root, 'services'), { recursive: true })
  const declared = dirs.map((dir) => `{ dir: '${dir}', docker: false }`).join(', ')
  // The trailing `routes` array carries its own `dir:`, which is not a package.
  writeFileSync(
    join(root, 'site.config.js'),
    `export default {\n  release: { publishers: ['npm'], packages: [${declared}], },\n  routes: [{ path: '/', dir: 'web/pages' }],\n}\n`,
  )
  for (const dir of dirs) {
    const at = dir === '.' ? root : join(root, dir)
    mkdirSync(at, { recursive: true })
    writeFileSync(
      join(at, 'package.json'),
      JSON.stringify({
        name: dir === '.' ? 'root' : `@fixture/${dir.split('/').pop()}`,
        version: '0.2.0',
        type: 'module',
      }),
    )
    writeFileSync(join(at, 'README.md'), `# ${dir}\n\n> The one sentence this package is.\n`)
  }
  writeFileSync(
    join(root, 'README.md'),
    [
      'intro',
      '',
      '<!-- packages:start -->',
      'stale',
      '<!-- packages:end -->',
      '',
      '<!-- versions:start -->',
      'stale',
      '<!-- versions:end -->',
      '',
    ].join('\n'),
  )
  return root
}

const run = (root, ...args) =>
  execFileSync('node', ['bin/appstruct.js', 'readme', ...args], { cwd: root, encoding: 'utf8' })

const failure = (root, ...args) => {
  try {
    run(root, ...args)
  } catch (error) {
    return { status: error.status, out: `${error.stdout}${error.stderr}` }
  }
  throw new Error('readme --check passed on a stale README')
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('appstruct readme', () => {
  it('renders one row per declared component, and the root only in the versions', () => {
    const root = fixture(['.', 'lib/cache', 'lib/db'])
    run(root)
    const readme = readFileSync(join(root, 'README.md'), 'utf8')

    expect(readme).toContain('**The components** are 2 standalone packages')
    expect(readme).toContain('| [`@fixture/cache`](https://www.npmjs.com/package/@fixture/cache) | The one sentence this package is. | [src](lib/cache) |')
    expect(readme).toMatch(/^# lib\/cache\s+0\.2\.0\s+@fixture\/cache@0\.2\.0$/m)
    expect(readme).toMatch(/^# \.\s+0\.2\.0\s+v0\.2\.0$/m)
    expect(readme).not.toContain('| [`root`]')
    expect(readme).not.toContain('web/pages')
    expect(readme).not.toContain('stale')
    expect(run(root, '--check')).toContain('PASS')
  })

  it('refuses a stale table instead of passing it', () => {
    const root = fixture(['.', 'lib/cache'])
    run(root)
    const path = join(root, 'README.md')
    writeFileSync(path, readFileSync(path, 'utf8').replace(/\| \[`@fixture\/cache`\].*\n/, ''))

    const { status, out } = failure(root, '--check')
    expect(status).toBe(1)
    expect(out).toContain('appstruct readme: FAIL')
  })

  it('links docs only where the package ships a page', () => {
    const root = fixture(['.', 'lib/cache'])
    run(root)
    expect(readFileSync(join(root, 'README.md'), 'utf8')).not.toContain('/cache/)')

    mkdirSync(join(root, 'lib', 'cache', 'docs'), { recursive: true })
    writeFileSync(join(root, 'lib', 'cache', 'docs', 'index.md'), '---\n---\n')
    run(root)
    expect(readFileSync(join(root, 'README.md'), 'utf8')).toContain(
      '[docs](https://docs.creadev.org/appstruct/cache/)',
    )
  })
})
