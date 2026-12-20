# DEPLOY — @creadev.org/framework

Ships on its own. The monorepo is where it is developed, not how it is
delivered: `npm install @creadev.org/framework` pulls this package and its declared
siblings, nothing else.

## How it ships

1. A version bump with a dated receipt in `CHANGELOG.md` (`## [0.3.1] - YYYY-MM-DD`).
2. A tag `framework@<version>`, or the wave tag when the components ship together.
3. `.github/workflows/publish.yml` builds every declared package in dependency
   order, then publishes with npm trusted publishing (OIDC). There is no
   `NPM_TOKEN` and it must not come back.
4. The workflow publishes from the tag's tree. A dirty working copy ships
   nothing.

## Before a tag

```bash
npm run release:check        # receipt matches version, dist exists, tarball clean
npm run test:units           # the whole suite, not just this package
npx vitest run lib/framework    # this package's tests
```

`release:check` is the gate that matters: it refuses a tarball carrying `src/`
or a test file, and refuses a version whose receipt does not exist.

## Verify after

```bash
npm view @creadev.org/framework@<version> version
npm pack @creadev.org/framework@<version> --dry-run
```

## Current state

Blocked on coreforge 1.10.0 for the repo lockfile and CI install — not on this
package. Publishing itself is unblocked: the 0.x lane is manual until OIDC
publishing lands in `dhaupin/coreforge`.
