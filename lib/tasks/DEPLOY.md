# DEPLOY — @creadev.org/tasks

Ships on its own. `npm install @creadev.org/tasks` pulls this package and nothing
else — there are no dependencies to pull.

## How it ships

1. A version bump with a dated receipt in `CHANGELOG.md` (`## [0.1.0] - YYYY-MM-DD`).
2. A tag `tasks@<version>`.
3. The `publish.yml` workflow builds every declared package in dependency order,
   then publishes with npm trusted publishing (OIDC).
4. Part of [Creadev](https://creadev.org).

## What a release means for adopters

A change to the lane file format, the four statuses, or the key format is
breaking: other repos hold stores in this shape. Add a migration to
`src/migrate.ts` in the same release, or do not ship it.
