import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// One runner for the whole workspace. The components import each other by their
// published names (`@creadev.org/qos/retry`), and those exports point at `dist/`
// - so tests resolve the names to `src/` instead of demanding a build first.
// Publishing still builds each package on its own.
const alias = readdirSync(resolve('lib')).flatMap((name) => [
  { find: new RegExp(`^@creadev\\.org/${name}/(.*)$`), replacement: resolve(`lib/${name}/src/$1.ts`) },
  { find: new RegExp(`^@creadev\\.org/${name}$`), replacement: resolve(`lib/${name}/src/index.ts`) },
])

export default defineConfig({
  resolve: { alias },
  test: { include: ['lib/*/src/**/*.test.ts', 'services/**/*.test.js', 'test/**/*.test.js'] },
})
