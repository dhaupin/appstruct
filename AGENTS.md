# AGENTS.md - appstruct

## Identity
- Name: appstruct
- Site: https://appstruct.creadev.org
- Docs: https://docs.creadev.org/appstruct
- Repo: https://github.com/dhaupin/appstruct

This is a site built on the struct-family shell. `site.config.js` is the one identity file.

## The components
This repo is the home of the Creadev runtime components. Each one is an
`@creadev.org/*` npm package under `lib/`, published on its own tag
(`<name>@<version>`) by the lane this tree's `release.packages` renders.

- **A component never imports this repo.** `npm i @creadev.org/cache` works with
  no appstruct involved; the root package is the umbrella, not a dependency.
- **Each package carries its own receipt**: `lib/<name>/CHANGELOG.md` with a
  dated heading for its `package.json` version, and `CHANGELOG.md` in its
  `files` list. `check-changelog` grades the file the lane's notes job reads.
- **One runner, one lock.** `npm test` at the root runs the gates then every
  package's vitest suite (`vitest.config.ts` collects `lib/*/src/**/*.test.ts`);
  there is one lockfile and no per-package CI. Components import each other by
  published name (`@creadev.org/qos/retry`), and those exports point at `dist/`,
  so the config aliases every `@creadev.org/<name>` to `lib/<name>/src`. Tests
  run against source; publishing still builds each package with its own `tsc`.
- **Building** is per package and unchanged by the move:
  `npm run build --workspace lib/security` writes `dist/` (ESM) and `dist/cjs`.
- **Releasing** is a tag per package, not a version bump for the tree:
  `dashboard@1.4.0`. `v*` resolves to nothing here because the root is not a
  declared package.

## Layout
    site.config.js   the identity (name, url, repo, docs, nav, theme, robots, apps)
    lib/<name>/      one @creadev.org component: src, tests, package.json, CHANGELOG.md
    web/             the landing (React + prestruct); `npm run build` prerenders to web/dist
    docs/            the Jekyll docs (the freestruct layer rides the deploy lane)
    packs/           the pack slot (one packstruct manifest per pack)
    .github/         the test/docs/staging/publish lanes
    .coreforge/      the stamp receipt (`stamp.json`); `updates/` is the conflict drop

## Commands
    npm test             the gates (`coreforge check`)
    npm run check        the gates directly
    npm run sync         regenerate the derived surfaces
    npm run sync:check   refuse drift
    npm run build        prerender the landing
    npm run build:lib    build every declared package, in dependency order
    npm run release:check rehearse the tag: receipt, dist, and tarball contents
    npm run docs         build the docs
    npm run update       move the shell to the installed coreforge
    npm run update:check report what an update would do (exit 1 when behind)
    npx coreforge doctor the truth battery

## Ownership and updates
Shell-owned files (the web components, the docs layout, the workflows, the packs shell files) may be replaced by `coreforge update` only when this site has not modified them. A modified shell file is never clobbered; the new version lands in `.coreforge/updates/` and the report names it. Site-owned files (`site.config.js`, the pages, the docs, the art, the repo docs, `package.json`) are never overwritten; the JSON manifests get a managed-key merge. The receipt `.coreforge/stamp.json` is committed. `coreforge update --check` is the fleet/CI probe; the doctor prints a one-line notice when the installed coreforge is newer than the receipt.

## The log
Every session appends to `labs/TASKS.md`. This repo is a site, not a package: the release surface is `CHANGELOG.md` and the deploy lanes.
