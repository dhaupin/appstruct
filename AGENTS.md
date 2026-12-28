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
  declared package. `npm run release:check` rehearses it and reads the registry
  too: a version already on npm cannot be published again, and a copy older
  than what npm serves is drift against the repo that owns the package (both
  refuse; `--offline` skips the query).
- **Each component renders as a repo.** `lib/<name>/` carries `README.md` with
  crosslinks, `AGENTS.md`, `DEPLOY.md`, `CHANGELOG.md`, and `labs/prd-<name>.md`.
  Tasks are not rendered per component: they live in the one store at
  `labs/tasks/<LANE>.md`. `python scripts/gen_component_docs.py` writes the docs
  from `lib/<name>/src` and one data table; `--check` reports drift. Do not
  hand-edit the generated ones — change the table.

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

**Push tags one at a time.** A single `git push --tags` carrying nineteen tags
created no workflow runs; the same tags pushed individually each started one.
The lane's trigger is `tags: ['v*', '**@*']` and it is not the pattern that
fails - the bulk push is. Deleting a tag also deletes its GitHub release, so a
re-cut means re-pushing the tag and letting the lane re-mint the object.

**A package with a `bin` must answer `--version`.** The verify leg installs the
published tarball and runs the bin with `--version`; a CLI that treats the flag
as a command name prints usage, the probe reads an empty string, and the cut
publishes and then reds its own ladder (`tasks 0.1.3`). `--no-bin-probe` exists
for a CLI with no version output.

**`release:check` refuses a version the registry already serves**, which is the
state every released tree is in. CI runs it with `--published-ok` (reported, not
refused); a pre-cut run without the flag still refuses, and drift behind the
registry is refused either way. It also refuses a package that imports a
sibling's dist but only builds itself in `prepublishOnly`: the tag checkout is
clean, so that package dies in the lane after the tag already exists.

**Every package, the root included, cuts over OIDC.** `v1.0.0` reded with
`ENEEDAUTH` until the root's trusted publisher was registered against this repo;
nothing in the tree needed to change, only the tag had to be re-pushed.

**A release title reads " 1.0.0", not "appstruct 1.0.0".** coreforge 1.10.3
renders `--title "${{ needs.publish.outputs.name }} $VERSION"`, but
`{{resolve_outputs}}` exports only `dir` and `docker`, so the name is always
empty. The fix is one line in coreforge's `render.cjs`, not here - a hand edit
to `publish.yml` is lost on the next `publish declare`.

## Tasks
Work is tracked in `labs/tasks/`, one file per lane: `CORE.md`, `PAY.md`,
`CACHE.md`. Every task in the repo lives there, components included - a lane is
the area (`CORE`, `SITE`) or the component (`CACHE`), and one lane lives in
exactly one file so a duplicate key cannot hide in a store the check never reads.
What shipped goes in `labs/tasks/log/<date>.md`, which is the only append point.

Keys are `T<token>-<LANE>-<nonce>`. The token comes from one of two families,
chosen once per repo in `labs/tasks/tasks.config.json` (which also carries
`numbers`: `global`, the default, or `lane` for a store that has always scoped a
number per lane):

| family | token | what orders two keys |
| --- | --- | --- |
| `serial` (no config, or `"mode": "serial"`) | a number: a global counter | allocation order |
| `diff` (`"mode": "diff"`, an `epoch`) | 5 Crockford-base32 chars: the minute since `epoch`, 64 years of them | the allocation *slot*, then the nonce |

The diff family exists because two agents minting in the same second is the
normal case now, and a counter that two hosts share is a counter that collides.
Two keys minted in the same minute are peers: the nonce separates them and
nothing in the key claims one came first.

**Never renumber.** A key is a citation - it lives in commit messages, PR
bodies, and other lanes' links. Serial keys stay as history when a repo switches
family, both families are legal in one store forever, and `check` reports
`number-collision` only among serial keys because only serial keys carry numbers.

    npm run tasks -- mint --lane CORE --owner me     # allocate, and record it in reserved.json
    npm run tasks -- add --key T061-CORE-ER97T --title "..."   # adopt that allocation
    npm run tasks -- add --lane CORE --title "..."  # or mint and append in one step
    npm run tasks -- claim T061-CORE-ER97T --owner me  # take it; refuses another owner
    npm run tasks -- show T019                      # a row by key, or by prefix
    npm run tasks -- close T061-CORE-ER97T          # status done, links unioned
    npm run tasks -- list --status todo --owner me  # what is open, and whose
    npm run tasks -- check [--strict]               # duplicates, lane clashes, bad rows
    npm run tasks -- fmt                            # canonical rows and index

Add rows with the command, not by hand. A hand-written row is how the `QOS`
adopter minted `T001` twice in one lane while `check` reported clean: the format
cannot see a duplicate you type, and the command cannot mint one.

`mint` writes the allocation to `labs/tasks/reserved.json` and `add --key` marks
it released. A mint that only printed is how four agents took one number before
their rows existed. Every writer takes `labs/tasks/.lock` and writes through a
temp file and `rename`; `lib/tasks/scripts/concurrency-check.mjs` proves it in CI
after `build:lib`, because the unit suite runs before the build.

`check` distinguishes an **error** (fails) from a **warning** (passes unless
`--strict`): a stale generated index, a nonce-less key, an allocation that never
became a row. CI runs `--strict` where it wants the index exact.

`labs/tasks/components.json` maps every component to its lane (`payments` → `PAY`,
`tasks` → `CORE`) and names the lanes that are areas rather than components.
`node bin/appstruct.js check` enforces both directions: a component with no lane,
a doc naming a lane file that is not there, and a lane file nothing owns all fail
the build.

The format and the rules are `@creadev.org/tasks` (`lib/tasks/`), so every repo
in the family can adopt the same store instead of re-inventing the table.

This is the mycelium/synmergia system. A component task goes in that component's
lane - the one `labs/tasks/components.json` names - not in `CORE`.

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
    labs/            prd-appstruct.md, tasks/ (the store), reports/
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
    npm run tasks -- mint --lane X --count 1      mint a task key
    npm run tasks -- check                        validate every key and row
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

## Clock: wall for display, monotonic for deadlines

A duration measured on `Date.now()` inherits every NTP step, container resync
and resume-from-suspend, so a session can outlive its expiry and a lockout can
outlast its window. `qos` solves this for durations (`createClock`) and for
freshness (`createClockGuard`), and `auth` solves it locally with
`src/clock.ts`.

The decision, so it is not relitigated per package:

- **A deadline is a duration, so it is monotonic.** `performance.now` in Node and
  Workers; `Date.now` only where no monotonic source exists, and then
  `monotonicSource` says so out loud.
- **A wall stamp is for display and for another host to compare.** It is never
  the thing a local freshness decision reads.
- **`tasks` depends on `timestruct`, through `parseStamp(wall).date`.** A task
  row's `updated` cell is a day, and the only day a bare clock can offer is the
  UTC one: at 01:30Z a row filed in New York is dated tomorrow. `timestruct` owns
  the stamp - the instant, the zone it was read in, and the day that zone makes
  of it - so `tasks` reads the day from there instead of re-deriving `Intl` per
  caller. The dependency is why `tasks` declares `engines.node >= 20.19`: its CJS
  lane `require()`s an ES module, which Node allows from that version on.

- **`auth` depends on `qos`, through `@creadev.org/qos/clock`.** The dependency
  edge is deliberate: `qos` owns the monotonic source (`createClock` clamps a
  source that steps back) and the freshness guard (`createClockGuard`), and a
  second copy of either in a security package would be a second thing to get
  right. `auth` uses the clock for every deadline and the guard for the one
  wall comparison it has: a session restored from a stored `expiresAt`.
  `escrow`, `lock`, `network` and `sandbox` already depend on `qos` the same way.
- **A package that does compare an external wall stamp imports
  `createClockGuard`** and refuses with `ClockUntrustedError`; do not answer
  `false` quietly.

## Packaging: every component answers both loaders

- Every `lib/*` package ships an ESM and a CommonJS leg. The post-publish
  consumer probe loads the served tarball with `require()`, so a package with
  only an `import` condition reds its own cut with
  `ERR_PACKAGE_PATH_NOT_EXPORTED`.
- Copy `lib/qos/tsconfig.cjs.json` and `lib/qos/scripts/write-cjs-package.mjs`
  for a new package; mirror every `exports` subpath with a `require` leg
  (`dist/cjs/...`), and let the build script write the nested
  `{"type":"commonjs"}` marker.
- A package that imports `@creadev.org/qos/<subpath>` needs that subpath named
  in its CJS config's `paths` (`../qos/dist/*`): node10 resolution, the only
  one `module: CommonJS` allows, does not read a sibling's `exports` map.
- Relative imports in `src/` carry `.js`, because the ESM output is loaded by
  Node as-is (`./envelope` was a broken `import` while `require` worked).

## The staging loop

`staging` is the working lane; `main` is the release. PRs squash.

Promote `staging` -> `main` with a **merge commit**, never a squash (PRs #3-#10
did this; the `Merge pull request #N from dhaupin/staging` commits are the model).
A squash rewrites the PR's commits, so `staging` keeps commits `main` lacks,
`staging-ff-sync` cannot fast-forward it, and every later PR conflicts on
`labs/tasks/<LANE>.md` because the status cell is one line edited twice.

`staging` carries a non-fast-forward rule, so the mirror cannot be repaired with
a force-push - deliberately: a mirror that can be rewritten is a mirror that can
lose work. The repair for a squash is another promotion with a merge commit,
which puts staging's commits back into main's history and lets the FF resume.

The sync workflow states the diagnosis in the failure, because the correct
failure is invisible: six red runs looked like a workflow bug, not a flow bug.

Tasks no longer share a file, which is the structural half of the same fix: a
lane file is edited by one line of work at a time, and `log/<date>.md` takes the
"what shipped" notes that used to make every branch edit the same cell.

## Ownership and updates
Shell-owned files (the web components, the docs layout, the workflows, the packs shell files) may be replaced by `coreforge update` only when this site has not modified them. A modified shell file is never clobbered; the new version lands in `.coreforge/updates/` and the report names it. Site-owned files (`site.config.js`, the pages, the docs, the art, the repo docs, `package.json`) are never overwritten; the JSON manifests get a managed-key merge. The receipt `.coreforge/stamp.json` is committed. `coreforge update --check` is the fleet/CI probe; the doctor prints a one-line notice when the installed coreforge is newer than the receipt.

## The log
Every session appends to `labs/tasks/log/<date>.md`. This repo is a site, not a package: the release surface is `CHANGELOG.md` and the deploy lanes.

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

