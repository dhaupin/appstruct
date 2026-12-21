# AGENTS.md — @creadev.org/runtime

> Canonical guide for agents working in this package. Part of
> [appstruct](https://appstruct.creadev.org); the root [AGENTS.md](../../AGENTS.md) still applies.

## TL;DR

1. This is a standalone npm package. It must work with appstruct absent, and it
   must never import appstruct. The dependency arrow points up, never down.
2. Build and test from the repo root: `npm run build:lib` builds every declared
   package in dependency order, `npx vitest run lib/runtime` runs this one.
3. A sibling `@creadev.org/*` is imported through its published entry point,
   never through its `src/`. Sibling dependencies here: `@creadev.org/sandbox`.
4. Public surface is `src/index.ts` only. Adding an export is additive; changing
   a return type is a release note item.
5. Every new behaviour gets a test that can fail. `sandbox` shipped
   `expect(true).toBe(true)` for months and nobody noticed.

## Layout

```
src/index.ts         the whole package
src/index.test.ts    vitest, collected from the repo root
dist/                build output (never edited, never committed)
labs/prd-runtime.md   what this is for and what it refuses to do
DEPLOY.md            how it ships
```

## Conventions

- 4 test(s) today. A thin suite is a known gap, listed in the
  `RUNTIME` lane of the repo task store (`labs/tasks/RUNTIME.md`) — add to it
  rather than working around it.
- Errors are thrown, not returned, unless the surface already returns a result
  object. Do not mix the two in one function.
- No `self`, `window` or `document`: this runs in Node. `globalThis` is the
  portable spelling, and `escrow` learned that the hard way.

## Docs

`README.md` (users) · `labs/prd-runtime.md` (why) · `labs/tasks/RUNTIME.md` (what
is next) · `DEPLOY.md` (how it ships). Keep all four true in the same change.
