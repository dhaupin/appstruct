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
  `cache@0.3.1`. `v*` resolves to nothing here because the root is not a
  declared package.
- **Each component renders as a repo.** `lib/<name>/` carries `README.md` with
  crosslinks, `AGENTS.md`, `DEPLOY.md`, `CHANGELOG.md`, and `labs/prd-<name>.md`
  + `labs/TASKS.md`. `python scripts/gen_component_docs.py` writes them from
  `lib/<name>/src` and one data table; `--check` reports drift. Do not hand-edit
  the generated ones — change the table.

## Two products
The components ship on their own; appstruct is the manager that assembles them.
The design is `labs/prd-appstruct.md`. The rule: a component is a product, a
schema is a decision, appstruct is the thing that reads decisions. No component
may import appstruct, and appstruct must not re-export components.

The extension layers follow the pipestruct law, and it is enforced rather than
documented:

    adapters/    translate only; no dial, no fs, no timers, no child_process
    connectors/  the only layer that dials, with the transport injected
    services/    the only layer that holds state across events
    srv/         assembles services into a process; contains no domain logic
    sidecar/     runs code we did not write, out of process, untrusted

`lib/` is exempt on purpose: `network` dials and `server` serves because that is
their job.

## Versions and tags
Each component moves on its own clock; appstruct carries its own. A tag names
exactly one package:

    @creadev.org/cache@0.3.1   a component
    v0.1.0                     appstruct itself ({ dir: '.' } in release.packages)

`appstruct list` prints the mapping. Bumping a component triggers nothing else.

**The publish lane is rendered by `coreforge publish declare`, not by `sync`.**
Changing `release.packages` and running `sync` leaves `.github/workflows/publish.yml`
stale; `publish declare --check` is what catches it.

## Tasks
Work is tracked in `labs/TASKS.md` and, per component, in
`lib/<name>/labs/TASKS.md`. Keys are `T<id>-<LANE>-<nonce>`, the lane is an area
(`CORE`, `SITE`, `LIB`) or a component name (`CACHE`), and the nonce is minted
at allocation:

    python scripts/task_ids.py next --lane CORE      # mint; do not choose your own
    python scripts/task_ids.py check                 # duplicates, lane clashes, orphan reports

This is the mycelium/synmergia system. A component task goes in that component's
table, not the root one.

## Layout
    site.config.js   the identity (name, url, repo, docs, nav, theme, robots, apps)
    bin/appstruct.js the CLI; `check` is the gate
    lib/<name>/      one @creadev.org component, rendered as a repo (see above)
    adapters/        translation only - no dial, no fs, no timers, no spawn
    connectors/      the only layer that dials, transport injected
    services/        the only layer that holds state across events; `resolver.js`
                     turns a schema into namespaces and reads nothing itself
    test/            integration tests that need the disk (the layers cannot)
    srv/             assembles services into a process
    sidecar/         runs code we did not write, out of process (stdio default, HTTP opt-in)
    schemas/         composition as data; `everything.json` is the retired framework
    labs/            prd-appstruct.md, TASKS.md, reports/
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
    python scripts/gen_component_docs.py         render each component's docs
    python scripts/gen_component_docs.py --check refuse drift
    python scripts/task_ids.py next --lane X     mint a task key
    python scripts/task_ids.py check             validate every key
    node bin/appstruct.js check                  the layer law + the component contract
    node bin/appstruct.js list                   every declared package and its tag
    node bin/appstruct.js resolve [schema]       a schema into namespaces (--imports, --allow-unbuilt)
    npx coreforge publish declare --check        the publish lane is not stale
    npm run docs         build the docs
    npm run update       move the shell to the installed coreforge
    npm run update:check report what an update would do (exit 1 when behind)
    npx coreforge doctor the truth battery

## tsconfig rules (learned the hard way)

- `exclude` is a top-level key. Inside `compilerOptions` it is not a setting,
  it is `TS5023: Unknown compiler option`, and `tsc` exits non-zero while still
  emitting `dist/`. That combination is why it survived: the release check reads
  `dist/` and passes, so nothing ever failed loudly.
- `moduleResolution: "bundler"` is for ESM only. A `tsconfig.cjs.json` that
  inherits it and sets `module: "CommonJS"` is `TS5095`; the CJS config needs
  `moduleResolution: "node"`.

## The staging loop

`staging` is the working lane; `main` is the release. PRs squash.

Squash-merging rewrites the PR's commits, so `staging` ends up holding commits
`main` does not have. `staging-ff-sync.yml` fast-forwards `staging` to `main` on
every push to main, and a merge-back puts a commit on staging that main cannot be
fast-forwarded past - so the sync job fails, and every later PR shows conflicts
that are not real. Do not merge `main` into `staging`. Reset it:

    git fetch origin
    git reset --hard origin/main
    git push --force-with-lease origin staging

That is the whole repair: staging mirrors the integration state, and a mirror is
reset, never merged. Content converges either way; only the reset keeps the
history a mirror too.

The sync workflow self-heals the common case - staging's tree equal to main's,
only history differing - with a lease. When staging carries content main lacks it
fails loudly rather than discarding work.

`labs/TASKS.md` is where this bites twice: the status cell is a single line, so
the second branch to edit it always conflicts. Update it in the PR that ships the
work, reset before editing it again, and put "what shipped" notes in the dated
session section rather than in the cell.

## Ownership and updates
Shell-owned files (the web components, the docs layout, the workflows, the packs shell files) may be replaced by `coreforge update` only when this site has not modified them. A modified shell file is never clobbered; the new version lands in `.coreforge/updates/` and the report names it. Site-owned files (`site.config.js`, the pages, the docs, the art, the repo docs, `package.json`) are never overwritten; the JSON manifests get a managed-key merge. The receipt `.coreforge/stamp.json` is committed. `coreforge update --check` is the fleet/CI probe; the doctor prints a one-line notice when the installed coreforge is newer than the receipt.

## The log
Every session appends to `labs/TASKS.md`. This repo is a site, not a package: the release surface is `CHANGELOG.md` and the deploy lanes.

## Recent component work (0.4.0 wave)

- **cache 0.4.0**: `maxBytes` budget; eviction by *access* (was insertion order,
  i.e. a FIFO named LRU); a value larger than the budget is refused, not admitted
  by emptying the cache; unmeasurable values refused (`measure` to override).
- **qos 0.4.0**: `createClock()` - `performance.now()` by default, clamped
  against backwards movement, `skew()` reported. `CircuitBreaker.clockSkew`,
  `ThrottlerStats.skewMs`. A wall-clock step no longer stretches an open circuit.
- **lock 0.4.0**: `acquireFileLock` - O_EXCL lock file with `{pid, host, created,
  nonce}`; nonce-checked release; a foreign-host pid never breaks a lock; one
  shared exit hook. In-memory `Lock` token moved off `Math.random` to CSPRNG.
- **event 0.4.0**: `createJournal` - append-only JSONL, per-file `seq` that
  continues across instances, torn final line reported and skipped, mid-file
  corruption throws. `Queue` ids moved off `Math.random` to CSPRNG.
- **payments 0.1.0**: money (integer minor units), closed state machine, store
  port + `storeConformance` (9 cases, framework-free), `memoryStore` (reference,
  not durable), provider port, `schema.sql` as data. Core imports no `db`.

Patterns worth keeping: CSPRNG for anything that names or guards data; monotonic
clocks for durations; refusal over silent degradation; conformance suites that
ship with the port rather than living in one implementation's tests.

