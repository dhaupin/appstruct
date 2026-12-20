# TASKS

Last updated: 2026-12-20

New task keys use `T<id>-<LANE>-<nonce>`. The lane is part of the key and is
either an area (`CORE`, `SITE`) or a component name (`CACHE`, `SANDBOX`). The
five-character nonce is minted at allocation, so two people cannot pick the same
key in parallel. Allocate with `python scripts/task_ids.py next --lane <LANE>`,
validate with `python scripts/task_ids.py check`. Do not choose your own ID and
do not write a future key into this file.

Each component carries its own table at `lib/<name>/labs/TASKS.md`, in the same
format, with its own lane. A component task belongs there, not here.

## Session 2026-12-20

The release set is sixteen packages, all building, all packing clean, 139 tests
green, `release:check` 16/16. Getting there closed four real defects: the
library could not be built in one command (alphabetical workspace order), the
twelve dormant tarballs shipped compiled tests, `framework` could not compile
(five colliding export names) and `runtime` held a dead `Framework` it never
read, and `escrow.requestApproval` threw `ReferenceError: self is not defined`
in Node — 0.3.2 carries that fix.

Two things are blocked on coreforge 1.10.0, not on us: the lockfile (the pin
cannot resolve until it publishes) and CI install. **coreforge #333 must be in
that release**, or `TEST REACH` fails on this tree's own sixteen files.

This session also settles the shape: components stay a-la-carte, appstruct
becomes the manager, and the extension layers follow the pipestruct law. See
[prd-appstruct.md](./prd-appstruct.md).

| T013-SITE-3QPW6 | docs pages for all sixteen components | in progress | coreforge #325 renders the site from the repo; this lane supplies each component's page and the crosslinks that point at it. |
| T014-SITE-4EHKG | crosslink audit | in progress | Every component README links creadev.org, appstruct.creadev.org, the docs page and npm. A check will refuse a README missing one. |

## Lanes

| Lane | Branch | Owner | Current scope | Merge |
| --- | --- | --- | --- | --- |
| `CORE` | `staging` | main thread | appstruct itself: layout, registry, CLI, sidecar | PR base `main`; squash |
| `LIB` | `staging` | main thread | the sixteen components | PR base `main`; squash |
| `SITE` | `staging` | main thread | docs, landing, crosslinks | PR base `main`; squash |
| `<NAME>` | `staging` | whoever owns that component | one component, from its `labs/TASKS.md` | PR base `main`; squash |

## Tasks

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| T001-CORE-YWFYC | appstruct layout: `adapters/`, `connectors/`, `services/`, `srv/`, `sidecar/` | todo | Each with a README stating its layer law, and a gate that enforces it. `lib/` stays the components. |
| T002-CORE-EN7NJ | `appstruct.json` registry and resolver | todo | Local path, npm spec, git url, pack. One shape out: a directory with `package.json` and `dist/`. |
| T003-CORE-Z7YG8 | CLI: `bin/appstruct` | todo | `init`, `add`, `list`, `check`, `lock`, `run`, `pack`, `publish`, `doctor`. `check` is the gate; the rest is convenience. |
| T004-CORE-EVYWS | sidecar process boundary | todo | Untrusted components run here, never in process. Protocol decision (stdio JSON-RPC vs local HTTP) is open; PRD leans stdio. |
| T005-CORE-A805A | `appstruct check --components` | todo | Enforce the component contract: name, tarball contents, receipt, crosslinked README, `AGENTS.md`, `DEPLOY.md`, `labs/`, declared sibling deps. |
| T006-CORE-70CZM | component repo rendering | in progress | `README.md` crosslinks, `AGENTS.md`, `DEPLOY.md`, `labs/prd-<name>.md`, `labs/TASKS.md` for all sixteen. |
| T007-CORE-XN52A | publish wave and version plan | todo | `qos`/`security` 0.3.4, `escrow` 0.3.2, the rest 0.3.1. One wave at a common version, or each on its own clock. |
| T008-CORE-E03BM | decide `framework`'s fate | todo | Namespace umbrella duplicating what a schema does, unpublished at 0.3.1. Retire it, or keep it as the zero-config entry. |
| T009-LIB-3EVHT | build the library in one command, stop shipping compiled tests | done | PR #3. Topological build from the manifests; 14/14 and idempotent. Test files excluded from `tsc`, so no tarball carries `dist/index.test.js` any more. |
| T010-LIB-Y99Z8 | cut the framework/runtime cycle | done | PR #4. `framework` could not compile — five colliding export names — and `runtime` held a `Framework` it never read. Namespaced umbrella, fifteen deps declared, release set 14 → 16. |
| T011-LIB-ZJN6H | replace sandbox's placeholder test | done | PR #5. Seven tests over quotas, counters, `maxConcurrent` and `reset`. |
| T012-LIB-N27GP | READMEs describe the code, fix escrow's Node crash | done | PR #6. `self.crypto` threw in Node; escrow 0.3.2. Eight READMEs documented exports that did not exist; zero mismatches now. |

## Backlog

- **Component version wave.** One release where every package shares a version,
  versus each on its own clock. See T007.
- **`appstruct add` from a URL.** A component fetched from a git ref, pinned by
  commit, verified by receipt.
- **Registry signing.** The registry is a static JSON; the part worth designing
  is the signature and who holds the key.
- **Retire the legacy `creadev-*` repos.** They are stale by your own account.
  Each becomes a tombstone pointing at its component here.
