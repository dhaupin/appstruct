import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// Resolved from this file, not the cwd: a package's prepublish battery runs
// `npx vitest run` inside lib/<name>, and a cwd-relative scan then looks for
// lib/<name>/lib and dies before the first test.
const ROOT = import.meta.dirname

// One runner for the whole workspace. The components import each other by their
// published names (`@creadev.org/qos/retry`), and those exports point at `dist/`
// - so tests resolve the names to `src/` instead of demanding a build first.
// Publishing still builds each package on its own.
const alias = readdirSync(resolve(ROOT, 'lib')).flatMap((name) => [
  { find: new RegExp(`^@creadev\\.org/${name}/(.*)$`), replacement: resolve(ROOT, `lib/${name}/src/$1.ts`) },
  { find: new RegExp(`^@creadev\\.org/${name}$`), replacement: resolve(ROOT, `lib/${name}/src/index.ts`) },
])

export default defineConfig({
  resolve: { alias },
  test: { root: ROOT, include: ['lib/*/src/**/*.test.ts', 'lib/*/probes/**/*.test.ts', 'services/**/*.test.js', 'test/**/*.test.js'] },
})
