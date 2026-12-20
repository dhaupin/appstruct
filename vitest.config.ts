import { defineConfig } from 'vitest/config'

// One runner for the whole workspace: every component's tests are collected
// from its own src/, so `npm test` at the root is the same suite CI runs.
export default defineConfig({
  test: { include: ['lib/*/src/**/*.test.ts'] },
})
