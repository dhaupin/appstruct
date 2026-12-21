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

## Session 2026-12-21

The 0.4.0 wave: cache, qos, lock, event hardened and `payments` started. 296
tests, 17 components, `release check` 18/18.

- **cache 0.4.0**: `maxBytes` budget; eviction by access (it was insertion order,
  so `LRU` was a FIFO); an oversized value is refused rather than admitted by
  emptying the cache.
- **qos 0.4.0**: `createClock()` on `performance.now()`, clamped against
  backwards movement, with `skew()` reported. A wall-clock step no longer holds a
  circuit open or locks a rate limiter out.
- **lock 0.4.0**: `acquireFileLock`, an O_EXCL lock file with a nonce-checked
  release. `vant`'s `lib/lock.js` is *ahead* of this one - it has the stale+grace
  takeover window - so the next movement there is `vant` -> here, not the reverse.
- **event 0.4.0**: `createJournal`, an append-only JSONL sink with a per-file
  sequence that survives a restart, a torn final line reported and skipped, and
  mid-file corruption thrown.
- **payments 0.1.0**: money in integer minor units, a closed state machine, the
  store port with a nine-case conformance suite, the provider port, and DDL as
  data. Consumers - railyard, weisync, synmergia, Gistory and the dogfood app -
  adapt to this model; the Stripe adapter is next.

Branch note: PRs #18-#23 were squashed, which put commits on `staging` that
`main` lacked, broke `staging-ff-sync` on every push, and made each following PR
conflict on this file's status cell. Repaired in #24 by promoting with a merge
commit, restoring `staging` as an ancestor of `main`; the six red runs are gone.
`AGENTS.md` now says: promotions use a merge commit, never a squash.

Follow-ups filed: appstruct#25 (Stripe adapter), #26 (db-backed store), #27
(consumer lanes), #28 (lock grace window), #29 (clock trust); vant#809 (cache
FIFO), #810 (qos wall-clock durations).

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
| T001-CORE-YWFYC | appstruct layout: `adapters/`, `connectors/`, `services/`, `srv/`, `sidecar/` | done | Each carries its law; `bin/appstruct.js check` enforces it and was negative-tested (an adapter importing `node:fs` fails). |
| T002-CORE-EN7NJ | `appstruct.json` registry and resolver | todo | Local path, npm spec, git url, pack. One shape out: a directory with `package.json` and `dist/`. |
| T003-CORE-Z7YG8 | CLI: `bin/appstruct` | todo | `init`, `add`, `list`, `check`, `lock`, `run`, `pack`, `publish`, `doctor`. `check` is the gate; the rest is convenience. |
| T004-CORE-EVYWS | sidecar process boundary | in progress | Decision made: one JSON-RPC protocol, stdio by default, loopback HTTP opt-in. `sidecar/README.md` states it; the transport code is still to write. |
| T005-CORE-A805A | `appstruct check --components` | done | Shipped in 0.1.0 as `appstruct check`. Refuses a missing receipt, a tarball shipping `src`/tests, a README missing a crosslink, an undeclared import, a declared-but-unused dep. |
| T006-CORE-70CZM | component repo rendering | done | `README.md` crosslinks, `AGENTS.md`, `DEPLOY.md`, `labs/prd-<name>.md`, `labs/TASKS.md` for all sixteen. |
| T007-CORE-XN52A | version plan: per component plus a master | done | Each component on its own clock, appstruct on `v<version>`. `{ dir: '.' }` added to `release.packages`; coreforge 1.10 already resolves one tag to one package. `appstruct list` prints the mapping. |
| T008-CORE-E03BM | decide `framework`'s fate | done | Retired. Nothing depended on it. The namespace map is `schemas/everything.json`; the collision list is PRD §5. |
| T009-LIB-3EVHT | build the library in one command, stop shipping compiled tests | done | PR #3. Topological build from the manifests; 14/14 and idempotent. Test files excluded from `tsc`, so no tarball carries `dist/index.test.js` any more. |
| T010-LIB-Y99Z8 | cut the framework/runtime cycle | done | PR #4. `framework` could not compile — five colliding export names — and `runtime` held a `Framework` it never read. Namespaced umbrella, fifteen deps declared, release set 14 → 16. |
| T011-LIB-ZJN6H | replace sandbox's placeholder test | done | PR #5. Seven tests over quotas, counters, `maxConcurrent` and `reset`. |
| T012-LIB-N27GP | READMEs describe the code, fix escrow's Node crash | done | PR #6. `self.crypto` threw in Node; escrow 0.3.2. Eight READMEs documented exports that did not exist; zero mismatches now. |

| T043-CORE-82HG8 | sidecar transport: stdio | done | `sidecar/stdio.js` serves JSON-RPC 2.0 over injected streams, serially, draining before it closes; `sidecar/client.js` spawns the child and kills it on host exit. The frame ceiling is 1 MiB, because a peer that never sends a newline is a memory leak. Tested through a real spawned process. |
| T044-CORE-2HFME | sidecar transport: loopback HTTP | done | `sidecar/http.js`: same protocol, `POST /` plus `GET /health`, ephemeral port, loopback enforced (it throws for any other host), optional bearer token compared with `timingSafeEqual`. Notifications answer `204`. |
| T045-CORE-79CZB | schema resolver | done | `services/resolver.js` is pure and `appstruct resolve` is the verb. Refuses a missing `as`, a namespace bound twice, a component composed twice, a non-identifier or reserved `as`, an unknown key, an uninstalled component, an unbuilt one (when artifacts are demanded), and a `bind` naming an undeclared namespace. `check` runs the structural half, so CI refuses a broken schema. 18 tests. Fetching from npm specs, git urls and packs stays T047. |
| T050-CORE-Y23MM | typed config and `bind` members | todo | Config is carried as data today. Validate it against the component's own declarations, and check that `bind` members exist, not only their namespace. Needs the artifact read, so it lands with `appstruct lock`. |
| T046-CORE-AGBWN | trust tiers | done | first-party in process, verified in process with a capability check, untrusted in the sidecar only. `createHandler` takes method descriptors `{ capabilities, handler }` and `{ granted, limits: { maxConcurrent, timeoutMs } }`: an ungranted capability is `-32001` before the handler runs, exhaustion is `-32002`, a missed deadline is `-32003` with `context.signal` aborted. A capability typo is refused at construction. Memory and CPU ceilings stay the spawner's job (`execArgv`). |
| T047-CORE-SMYJC | `appstruct init` / `add` / `lock` | todo | The registry half of the CLI. `appstruct.json`, resolve once, lock the graph. |

| T053-MAIL-FYCYM | `@creadev.org/mail`: transactional email | todo | Provider port (SMTP, SES, Postmark, Resend) injected, so no credential lives here. Templates with escaped interpolation - a name with `<` is a name, not markup. Retries through `qos`, an idempotency key so a retry cannot send twice, a suppression list for hard bounces, and a dry-run mode tests can assert against. Never logs a message body: bodies carry reset tokens. Multi-registry name: `creadev-mail`. |
| T054-FILES-KHWY4 | `@creadev.org/files`: a durable object store | todo | `storage` is in-memory by design; this is the one that survives a restart. Port: put, get, head, delete, list, presign. An S3-compatible adapter and a local-disk adapter for dev and tests. Sniff the content type, never trust the extension; a size ceiling; a checksum on put; path-traversal refusal in the disk adapter; presigned URLs that expire. Multi-registry name: `creadev-files`. |
| T055-JOBS-38FAE | `@creadev.org/jobs`: scheduled and recurring work | todo | A cron parser (5 and 6 field), a due-queue on top of `event`, and one `lock` per job so two workers cannot run the same window. At-most-once vs at-least-once is a declared choice, not an accident. Catch-up policy for missed windows (skip, or run each) is explicit. Scheduling is drift-free: computed from the clock, not accumulated `setInterval`. Multi-registry name: `creadev-jobs`. |
| T056-I18N-3DJT3 | `@creadev.org/i18n`: messages and locales | todo | Catalogues per locale, plural and select rules, locale negotiation from `Accept-Language`, and number/date/currency through `Intl` (never hand-rolled). A missing key throws in development and falls back in production - a silent `undefined` in a UI is worse. No concatenation of translated fragments: word order is not universal. Multi-registry name: `creadev-i18n`. |
| T057-CORE-8Y0TP | port the hardening `vant` has since built | in progress | `dhaupin/vant` (vant-os 0.8.6, pushed today) still carries the `lib/` these components came from. Its files are coupled to vant internals (`_getSandbox`, `_emit`, brain config, relay contracts), so what ports is the pattern, never the code. Done: `auth` compares tokens with `timingSafeEqual` and mints ids from `randomBytes`; `network` refuses loopback, private, link-local and metadata addresses, including IPv4-mapped IPv6 (`::ffff:7f00:1`), with `allowPrivateHosts` as the documented opt-in; `encrypt` 0.4.0 has `seal`/`open` - a `enc.v2.` envelope whose header is GCM AAD, carrying key id, IV and KDF work factor, with a per-key nonce budget. Remaining, in value order: (1) `cache` a byte budget and gzip for large values; (3) `qos` a clock-skew guard, refusing a backwards jump rather than trusting it; (4) `lock` a file lock with owner pid and an exit hook, for more than one process; (5) `event` a durable sink (append and tail); (6) `server` a session store, a body-parser ceiling and a response-header assertion. Not worth porting: `api` (relay transport), `config` (brain config), `sandbox` and `escrow` (vant composition and ledger) - all vant-specific. `security` (2103 lines here vs 519 there) and `qos` are already ahead. |
| T051-DB-E43VP | `@creadev.org/db`: connections and a common query API | done | Nothing in the family talks to a database. `storage` is named in-memory stores, `api` is a fetch client. Shape: a driver-agnostic surface (connect, query, one prepared statement, transaction, stream) with the driver injected, so no driver is a hard dependency and the component stays a-la-carte. Pooling, timeouts and a query log that never prints parameters. Postgres first; sqlite for tests and edge. Knows nothing about payments (PRD 10.5). Multi-registry name: `creadev-db`. |
| T052-PAY-EJ2DK | `@creadev.org/payments`: a provider-agnostic payment rail | in progress | Gistory and railyard piggyback this. Shape: charge, refund, payout, webhook verify, idempotency key on every mutating call, integer minor units (never floats), and a ledger the caller owns. Providers injected as adapters (Stripe first), so the component holds no credentials and no network policy of its own. Webhook verification is the security-critical part: timing-safe compare, timestamp tolerance, replay refusal. Per PRD 10.5: core holds a store port and ships the DDL as data; `payments/store` is the only entry point that may import `db`; a conformance suite is what carries the invariants. Multi-registry name: `creadev-payments`. |

| T048-CORE-E7091 | first manual publish of the 15 components | todo | `npm publish --access public` per package after `build:lib`; a package must exist before npm will attach a trusted publisher. |
| T049-CORE-0BJY6 | cut appstruct 0.9.0 | todo | The first manual npm publish of the manager itself. Gated on T045 (resolver) and T043/T044 (sidecar): the number should describe what ships. |

## Backlog

- **Component version wave.** One release where every package shares a version,
  versus each on its own clock. See T007.
- **`appstruct add` from a URL.** A component fetched from a git ref, pinned by
  commit, verified by receipt.
- **Candidate components for a full app.** Each is a gap a real deployment
  hits, none is requested yet: `mail` (transactional email, provider injected,
  templates, retries), `files` (S3-compatible object store; `storage` is
  in-memory by design), `jobs` (scheduled and recurring work on top of `event`),
  `i18n` (message catalogues and plural rules). Say which to build and they get
  a lane and a key; `db` is T051 (shipped) and `payments` is T052.
- **Registry signing.** The registry is a static JSON; the part worth designing
  is the signature and who holds the key.
- **Retire the legacy `creadev-*` repos.** They are stale by your own account.
  Each becomes a tombstone pointing at its component here.
