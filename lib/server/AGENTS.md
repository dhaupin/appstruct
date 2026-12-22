# AGENTS.md — @creadev.org/server

> Canonical guide for agents working in this package. Part of
> [appstruct](https://appstruct.creadev.org); the root [AGENTS.md](../../AGENTS.md) still applies.

## TL;DR

1. This is a standalone npm package. It must work with appstruct absent, and it
   must never import appstruct. The dependency arrow points up, never down.
2. Build and test from the repo root: `npm run build:lib` builds every declared
   package in dependency order, `npx vitest run lib/server` runs this one.
3. A sibling `@creadev.org/*` is imported through its published entry point,
   never through its `src/`. Sibling dependencies here: `@creadev.org/security`.
4. Public surface: `src/index.ts` and `src/fetch.ts` (the `./fetch` entry point).
   Adding an export is additive; changing a return type is a release note item.
5. Every new behaviour gets a test that can fail. `sandbox` shipped
   `expect(true).toBe(true)` for months and nobody noticed.

## Layout

```
src/index.ts         the router, middleware and helpers
src/fetch.ts         the Web Fetch transport, the `./fetch` entry point
src/index.test.ts    vitest, collected from the repo root
dist/                build output (never edited, never committed)
labs/prd-server.md   what this is for and what it refuses to do
DEPLOY.md            how it ships
```

## Tasks

Rows are in the `SERVER` lane of the repo store, [`labs/tasks/SERVER.md`](../../labs/tasks/SERVER.md).
Do not add a task file to this package: one lane lives in one file, or two
branches edit one table and a duplicate key hides where nothing reads it. Add a
row with the tool rather than by hand —

```bash
npm run tasks -- add --lane SERVER --title "..." --link #25
npm run tasks -- close <KEY> --link #26
npm run tasks -- list --status todo
```

A hand-written row is how the `QOS` lane got two `T001`s. What shipped belongs in
`labs/tasks/log/<date>.md`, and a row's title says what is left, not what is done.

## Conventions

- 32 test(s) today. A thin suite is a known gap: add the row for it
  before working around it.
- Errors are thrown, not returned, unless the surface already returns a result
  object. Do not mix the two in one function.
- No `self`, `window` or `document`: this runs in Node. `globalThis` is the
  portable spelling, and `escrow` learned that the hard way.

## Docs

`README.md` (users) · `labs/prd-server.md` (why) · `labs/tasks/SERVER.md` (what
is next) · `DEPLOY.md` (how it ships). Keep all four true in the same change.
