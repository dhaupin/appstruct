# AGENTS.md — @creadev.org/framework

> Canonical guide for agents working in this package. Part of
> [appstruct](https://appstruct.creadev.org); the root [AGENTS.md](../../AGENTS.md) still applies.

## TL;DR

1. This is a standalone npm package. It must work with appstruct absent, and it
   must never import appstruct. The dependency arrow points up, never down.
2. Build and test from the repo root: `npm run build:lib` builds every declared
   package in dependency order, `npx vitest run lib/framework` runs this one.
3. A sibling `@creadev.org/*` is imported through its published entry point,
   never through its `src/`. Sibling dependencies here: `@creadev.org/api`, `@creadev.org/auth`, `@creadev.org/cache`, `@creadev.org/config`, `@creadev.org/encrypt`, `@creadev.org/escrow`, `@creadev.org/event`, `@creadev.org/lock`, `@creadev.org/network`, `@creadev.org/qos`, `@creadev.org/runtime`, `@creadev.org/sandbox`, `@creadev.org/security`, `@creadev.org/server`, `@creadev.org/storage`.
4. Public surface is `src/index.ts` only. Adding an export is additive; changing
   a return type is a release note item.
5. Every new behaviour gets a test that can fail. `sandbox` shipped
   `expect(true).toBe(true)` for months and nobody noticed.

## Layout

```
src/index.ts         the whole package
src/index.test.ts    vitest, collected from the repo root
dist/                build output (never edited, never committed)
labs/prd-framework.md   what this is for and what it refuses to do
labs/TASKS.md        this component's task table
DEPLOY.md            how it ships
```

## Conventions

- 3 test(s) today. A thin suite is a known gap, listed in
  `labs/TASKS.md` — add to it rather than working around it.
- Errors are thrown, not returned, unless the surface already returns a result
  object. Do not mix the two in one function.
- No `self`, `window` or `document`: this runs in Node. `globalThis` is the
  portable spelling, and `escrow` learned that the hard way.

## Docs

`README.md` (users) · `labs/prd-framework.md` (why) · `labs/TASKS.md` (what is
next) · `DEPLOY.md` (how it ships). Keep all four true in the same change.
