# PRD: tasks v2 - ids, relations, and a format worth migrating to

Status: draft for ratification, 2026-12-20.
Owner: @dhaupin. Written by an OpenHands agent on their behalf.

This supersedes `prd-task-relations.md` (kept for the argument, folded in here).

## 1. What is being decided

Three things that cannot be decided separately, because each one constrains the
next: **what an id is**, **what an edge is**, **what a row is**. Everything else
in this document follows from those three.

The reason to do it now: adopters are not migrating yet, so the format can still
change once, properly. The reason not to do it later: `T001` is not legacy. A
numbered succession is what a ticket, a job and a person read, and it has to be a
first-class family in the new system rather than a shape the reader tolerates.

## 2. Ids: three families, one allocation law

| family | shape | ordered | parallel-safe | for |
| --- | --- | --- | --- | --- |
| `slot` | `T0FX1J-CORE-ZMZJX` | no | yes | high-rate agent work; the day and slot are in the key |
| `serial` | `T052-CORE-EJ2DK` | yes | yes | ordered work, several branches minting at once |
| `human` | `T052-CORE` | yes | **no** | tickets, jobs, anything a person cites out loud |

The law, and it is the whole point: **readability and offline allocation are the
same trade.** A nonce is what lets two branches mint without talking; drop it and
two branches will mint `T052` for different work, and nothing can tell which one
was right. So `human` is not a relaxation of `serial` - it is a promise that
allocation happens in one place, and the store enforces the promise by refusing a
`number-collision` as an error instead of warning about it.

What that means in practice, per family:

- `slot` and `serial` mint from `max(number) + 1` plus a fresh nonce. A merge of
  two branches yields two distinct keys, and `duplicate-seq` in `reserved.json`
  stays a warning because it is a merge signal.
- `human` mints from `max(number) + 1` with no nonce, so **a merge is the only
  place a collision can appear, and it is refused**. Renumbering is the repair,
  and it is a person's job because only a person knows which of the two rows the
  number was meant for. A store that wants concurrency and readable numbers
  reserves the number in `reserved.json` before minting, which serialises the
  allocation through git.
- `legacy` stops being a family of its own: a key with no nonce is `human`. The
  reader does not care where it came from; the store cares whether it declared
  the family (section 5).

### Config

```jsonc
{ "id": { "family": "human", "numbers": "lane", "epoch": "2026-01-01" } }
```

- `family`: `slot` | `serial` | `human` - what the store **mints**. `mode` is
  accepted as an alias for one release (`serial`/`diff` -> `serial`/`slot`),
  registered in `back.json`, and **refused when both are set** (`id-conflict`)
  rather than resolved by precedence.
- `accepts`: what the store **reads**, defaulting to every family present in its
  own rows, plus `family`. A store promoted from `solo` to `team` keeps reading
  its `T001` rows without a migration, and from 2027-06-01 the tolerance becomes
  this declaration instead of a blanket one (section 5).
- `numbers`: `global` (one succession for the store) | `lane` (one per root
  lane) | `path` (one per leaf). `human` reads better per lane (`T001-PAY`,
  `T001-CORE`) and that is the recommendation for ticket-shaped lanes; `global`
  is what a single sequence of work wants. The cost is stated, not hidden:
  `lane` numbers repeat across lanes, so `T001-PAY` in one repo and `T001-PAY` in
  another are different rows. A bare `T001` is not a key at all - `parseKey`
  requires a lane - so there is nothing to warn about; cross-repo opacity covers
  the rest.
- `epoch`: only meaningful for `slot`; refused for the other two rather than
  silently ignored.

`id` is strict about unknown keys today; the **top level is not** - a typo like
`"proflie": "solo"` is read as an absent key and silently ignored, which is the
one failure this document refuses everywhere else. So v2 makes the top level
strict too, naming exactly four new keys: `profile`, `this`, `enforcement` and
`id.accepts`. A store written before v2 keeps working unchanged, because every
new key is optional and its absence is a declared default (section 2.6).

### Lane paths: two or more segments

A lane is a path, not a name: `T052-PAY-STRIPE-CHARGE` is a task in the charge
work of the stripe team of pay. Someone will want it, and retrofitting a
hierarchy onto a flat namespace is the change nobody schedules.

```
key     = "T" number "-" segment ( "-" segment )* [ nonce ]
segment = [A-Z][A-Z0-9]{1,11}          // LANE_RE, as the code has it
nonce   = [0-9A-HJKMNP-TV-Z]{5}        // base32: no I, L, O, U
```

**The ambiguity, stated plainly.** `T052-PAY-ZMZJX` is both "lane `PAY-ZMZJX`"
and "lane `PAY`, nonce `ZMZJX`", and no shape rule can separate them: a segment
and a nonce draws from a subset of the segment alphabet - a lane may contain
digits, so `ZMZJX` is a legal segment. Three
ways out, and the third is the one this design takes:

1. A separator before the nonce (`PAY-STRIPE~ZMZJX`). Unambiguous, and it changes
   what every key looks like in every branch name and commit message. Refused.
2. A declared depth (`id.depth: 2`). Syntactic, but a store that grows a third
   level needs a config change and every mixed-depth store is wrong.
3. **Resolve by declaration, longest match first** - the same posture as every
   other edge in this family:

   - a lane path is declared by its lane file (`PAY.md`, `PAY-STRIPE.md`);
   - the longest declared path that prefixes the key's segments wins;
   - what remains is a nonce only if it is exactly one 5-char base32 segment
     *and* the store's family mints nonces; in `human` it is refused, because a
     human key has none;
   - anything else is refused, naming the path it did not find.

   So `PAY-STRIPE` declared makes `T052-PAY-STRIPE-ZMZJX` a nonce key, and with
   `PAY` alone the same string is refused as an undeclared path rather than
   silently read as `PAY` plus a nonce. A store that mints nonces and declares a
   5-char base32 leaf is refused by a new check (`ambiguous-lane`), because that
   is the one case the rule cannot resolve.

**What that costs.** A key's parse depends on the store that holds it. That is
already true of every sibling reference (`vant:T009-PAY-11111` is opaque), and a
bare `parseKey` refuses what it cannot resolve instead of guessing.

**Files stay flat.** Lane `PAY-STRIPE` is `PAY-STRIPE.md`, not `PAY/STRIPE.md`.
Flat keeps every existing rule - `lane-case`, `lane-symlink`, the index, the
merge story - and a directory tree buys nothing until a lane has hundreds of
children. `list --lane PAY` matches `PAY` and `PAY-*`, so a parent is still a
usable view.

**Numbers with a hierarchy.** `numbers: lane` counts per **root** lane, so
`PAY` and all of `PAY-*` share one succession - a team's queue, subdivided. A
store that wants per-leaf counters says `numbers: path`. Root is the default
because two leaves that both mint `T001` is the ambiguity this section exists to
remove.

### Profiles: solo, team, fleet

The same tool has to be one line for a hobbyist and a rulebook for a fleet, and
the difference has to be **declared, not implied** - a repo that is strict
without saying so is a repo whose CI nobody can explain.

```jsonc
{ "profile": "team" }
```

A profile is a named bundle of the knobs in this document; any knob can be set
after it and wins. **Absent config resolves to `team`** - today's behaviour, no
silent change for existing adopters - and `init` writes `profile: solo` into a
new store. A profile is never inferred from the size of the board. `check` prints the profile in effect and every knob that
deviates from it, so the answer to "why did this fail" is one line of output.

| | `solo` | `team` | `fleet` |
| --- | --- | --- | --- |
| `id.family` | `human` | `serial` | `slot` |
| `id.numbers` | `global` | `global` | n/a (slot is derived, not counted) |
| `enforcement` | advisory | structural | strict |
| `reserved.json` | not used | used | required |
| `blocked_by` | optional | optional | required for `in progress` |
| `dangling-link` | warn | error for `blocked_by` | error |
| lane paths | allowed | allowed | allowed |

`solo` is the shape that reads well to one person: `T001`, no nonce, one
succession. It is also the only profile where the allocation promise (section 2)
is trivially true, because there is one writer. `fleet` is the shape that reads
well to a machine: an opaque slot in the key, and strictness everywhere, because
nobody is reading the diff.

**Enforcement is per repo, and per code.** `advisory` makes only lies errors (a
`blocked` with no blocker, a duplicate key); `structural` makes structure errors
(headers, columns, order, unknown lanes) and leaves references warnings;
`strict` makes both errors. `enforcement:` sets the default; `enforcement.codes: { "dangling-link": "warn" }`
overrides one code, which is the escape hatch that stops a repo from having to
choose between a rule it cannot satisfy and a rulebook it cannot explain.
`check --strict` and `--no-strict` preview either side of the declared default
without changing it, and CI always runs the declared one.

**Promotion needs no migration.** A store may hold rows from more than one
family - the reader already does - so a `solo` repo that becomes a `team` changes
one line, keeps its `T001` rows, and mints nonces from the next number on.
`check` reports the mix (`families: human 40, serial 3`) so the drift is visible,
and `mint` only ever produces the declared one. The alternative - a store that
must be rewritten to change tier - is the thing that makes people never change
tier.

**The principle that keeps it from being intimidating:** a rule is on by default
only if its absence would let the store say something false. A missing
`blocked_by` is not a lie, so it is optional in every profile but `fleet`; a row
that claims `blocked` with no blocker *is* a lie, so that one is always an error.
Everything else is a knob.

### Tickets and jobs

A ticket is a lane (`TICKET`), a job is a lane (`JOB`), and the external id lives
in `links` (`dhaupin/appstruct#26`). That keeps one succession for work the store
owns and leaves the external system's numbering where it belongs. A ticket that
*is* the work gets a `human` key and cites the ticket; it never inherits the
ticket's number, because two numbering systems in one cell is the ambiguity this
section exists to remove.

## 3. Relations: direction, and a `blocked` that can be checked

`links` stays the bag it is (task keys, `#119`, `vant#809`, `vant:T009-PAY-11111`).
An eighth column, `blocked_by`, carries the one relation the store acts on:

- every declared edge resolves or is refused (today's `dangling-link`, promoted
  from warning to error for `blocked_by`); a sibling repo's key
  (`vant:T009-PAY-11111`) is a reference, not a claim, and cannot be resolved
  here, so it is exempt from the refusal and reported as `external-blocker`;
- `blocked` requires at least one `blocked_by` entry;
- a `blocked_by` entry that is `done` is a warning - the row is stale, not wrong;
- a cycle in `blocked_by` is an error, because a cycle is not a stale row, it is
  work that can never start.

The grammar is tresridge's, not a copy of it: the store declares its families and
edges, tresridge lints the tree through a reader module. That reader lands with
this phase, not with interop - a phase that needs a reader cannot wait for the
phase that ships it, and writing a second one here is the drift the plan exists
to prevent.

## 4. Format v2

One row, eight columns:

```
| id | title | status | owner | created | updated | links | blocked_by |
```

`created` is new, and it is not there for the interchange - it is there because a
board that cannot say when work was created cannot answer "how long has this been
open", which is most of what a board is for. Rows written before v2 may leave it
blank, and a blank is declared, never guessed: it exports as `createdAt =
updatedAt` with `provenance.createdApproximate: true`.

Appended, so a diff reads as an addition. The header check, the separator check
and `row-order` are unchanged; `blocked_by` gets the same cell rules as `links`
(no pipe, one line, no control or bidi character) and the same reference
vocabulary.

**One status is added: `cancelled`.** Deletion is not a way out of a board - it
frees the number, leaves no trace, and `check` cannot tell a deleted row from one
that never existed. A cancelled row stays, consumes its number, and is not
counted as open. `done` keeps meaning what it says; `cancelled` is what `done`
used to be used for.

**v1 files keep reading.** A six-column file is v1; an eight-column file is v2; a
file with any other count is refused with the count, not with a guess. A store may
hold **both** during the window - `upgrade --to v2` converts one file at a time
and `check` reports `formats: v1 3, v2 1` - because an all-or-nothing migration
is not a migration. v1 reads neither v2 nor a v2 row.

## 5. Compatibility, with dates

Three entries, all in `back.json`, all with a proof that runs:

| id | kind | what dies | when |
| --- | --- | --- | --- |
| `nonce-less-keys` | shim | a nonce-less key is read whether or not the store declares it in `id.accepts` | 2027-06-01: read only when `accepts` names `human` |
| `id-mode-alias` | key | `id.mode` accepted for `id.family` | 2027-06-01: refused with the new name |
| `six-column-rows` | data | a six-column lane file is read as v1 | 2027-06-01: refused, `upgrade --to v2` named |

The dates are the same on purpose: one migration window, one decision, one day to
argue about. A store that has not migrated by then is told exactly what to run.

`migrate` keeps its one meaning - a legacy `TASKS.md` into a store. The format
change is `upgrade --to v2`, because a verb that means two things is how a CLI
becomes unreadable.

### Codes

Every new code is documented in one table (`docs/check-codes.md`) with what it
means, which enforcement level it sits at, and the command that fixes it - the
table `check` already prints one line of, and the one `AGENTS.md` requires to stay
in sync. This phase adds `ambiguous-lane`, `number-collision`, `cycle`,
`blocked-unsatisfied`, `wrong-lane` and `external-blocker`; the table is written
before the checks are, so the codes are named once.

## 6. Interop, now that both repos are open

- **tresridge** gains a lane-file reader: a family whose records are rows in
  `LANE.md`, an id that is a key, edges that are cells. It is the seam `--reader`
  was added for, and it belongs there, not here - this package keeps its one
  runtime dependency (`timestruct`, for stamps) and takes no other.
- **backstruct** gains a `store` kind: an entry that names a whole store shape
  (`v1` rows, `v2` rows) with a proof that reads both and a date, which is what
  `six-column-rows` needs and what any adopter's own registry can reuse.

Two things v2 must not lose: `reserved.json` is the *only* concurrency safety a
`human` store has, so its keys accept lane paths and its reservation is what a
`human` mint checks first; and `mint` never reuses a number that a `cancelled`
row or a tombstone has consumed, because a resurrected key is worse than a gap.
- Neither is a dependency of `@creadev.org/tasks`. Both are CI-time gates, so a
  consumer that installs this package gets none of it.

## 6b. Records: `.this` holds the memory, the rows hold the state

`dhaupin/.this` is a project-context container and record store: four states
(`public/`, `private/`, `local/`, `staging/`), content-addressed records with
required provenance, immutable snapshots, and a doctor that reports refusals
instead of opinions. Its rule 3 is the reason it fits here rather than replacing
anything: **"Never the payload. A record names an artifact and proves it with a
hash; the bytes stay where they were made."**

So the seam is already drawn by the spec:

- **rows stay markdown**, in place, diff-friendly - the current state, fast to
  read, mergeable;
- **records say what happened**, content-addressed, append-only, offline
  verifiable - the history this store has never had beyond `git log`.

A record is `{ id: "sha256:<hash>:<kind>", kind, subject, producer, at, payload }`
with `subject` the task key. That is a git-native database of facts, which is
what "store meta like a DB, from the repo" means without a service.

Four gaps it closes, each one a rule `.this` already states:

| gap today | `.this` rule | record |
| --- | --- | --- |
| `reserved.json` says a key is held by a free-text name, with nothing behind it | 4, provenance is required | `task-claim`, `producer` + `at` |
| a deleted row leaves no trace; `check` cannot tell it from a row that never existed | 6, deletion is recorded | `tombstone` |
| the board at a release is only reconstructable by replaying diffs | 5, a capture is immutable | `snapshot` |
| nothing stops a second tool writing task facts | 8, one writer per fact | `writers.task` in the manifest |

**Kinds, reused or declared.** `receipt` (a state change), `tombstone` (a
deletion) and `snapshot` (a capture) mean what this store means by them and are
reused. `task` (a row's facts at a moment) and `task-claim` (work taken by a
producer) are declared as dialect kinds with schemas, because `.this`'s `claim`
is *a name claimed for an identity* - a handle, not a job. Reusing that name
would be exactly the drift this document keeps refusing.

**Optional, and required by one profile.** No `.this/` means the features are
off and `check` reports `records: none` - a hobbyist never sees this. `fleet`
requires it, because a fleet's whole problem is that nobody reads the diff.

**Costs, named.** It is `3.0.0-rc1` with no compatibility shims, so it is a
dev-only, pinned, CI-gated tool like backstruct - absent means off, never a hard
dependency. It is a large spec (states, namespaces, taxonomy, sharding) of which
this uses a slice: `private/board/`, records, snapshots, tombstones. And two
manifests exist, so they must point at each other - `tasks.config.json` gains
`this: ".this"` and the `.this` manifest declares `writers.task`, which makes
rule 8 a check rather than a promise.

**A snapshot names, it does not hold.** A capture is the store's files with their
hashes - `CORE.md`, `LIB.md`, `reserved.json` - so it is reproducible from the
repository alone and stays small. Embedding the bytes would make every capture a
copy of the board and a second place for it to be wrong.

**The one thing not to do:** content-address the row state. A status flip has to
stay an in-place edit or `git diff` stops being readable, and a record per flip
is a log, not a board. Rows are state; records are history.

## 6c. Packs: the board is the arming ceremony

`packstruct`'s `armedByKey` is an optional string with **presence semantics
only** - the spec says a host MAY run its arming-key ceremony before activation,
and an empty value is "present, not yet armed". It deliberately assigns the
string no meaning. That silence is the opening: the board can be the ceremony
without changing one line of the manifest grammar.

Three moves, each of which only activates when the other side is present:

1. **The ceremony.** `armedByKey: "T052-PAY-EJ2DK"` names a row. The pack is live
   while that row is `in progress`, dormant while it is `todo`, `blocked` or
   `cancelled`, and **refused when the key does not resolve**
   (`armed-key-dangling`). Empty stays valid and means "declared, not armed" -
   the spec's reading, not ours to tighten.
2. **The census.** `packstruct lint --against labs/tasks` resolves every
   `armedByKey` the way its existing `--against lib/` censuses ids. The reverse:
   `tasks check` reads `packs/public/*/pack.json` and refuses a row that claims to
   arm a pack that is not there (`armed-pack-missing`). A repo with neither is
   silent - no cycle, and no dependency in either direction.
3. **The coverage row.** `armedCoverage` already names the end-to-end row that
   runs the pack armed. The board is where that row lives, so `done` can mean
   "the coverage row ran" - and only in `fleet`, where nobody reads the diff.

**Why this is adoption by construction, not by force.** The tasks ecosystem's
optional integrations ship *as packs* (`packs/public/tasks-this/`,
`packs/public/tasks-tresridge/`), and `tasks init --packs` scaffolds a conforming
one with its `armedCoverage` row already written. A repo that wants the
integration gets a `packs/` directory, and packstruct's lint is already waiting
for it. Nobody is told to adopt packstruct; they receive it as the container for
the thing they asked for. That is the only kind of forcing that ages well -
the alternative, making the non-adopting path *broken*, is how a spec becomes
something people route around.

**The thing to refuse:** the board must never depend on packs. A store works with
an empty `packs/` and with none at all, or the hobbyist tier dies. Packs arm the
board's claims; they never gate its rows.

## 6d. memstruct: the board is a memory store with a different body

`memstruct` is the family's interchange for memory: one JSON document
(`{ memstruct: 1, records: [...] }`), a four-field envelope (`id`, `createdAt`,
`updatedAt`, `deletedAt`), a host-owned body, and a normative merge - last write
wins over a total order of `(clock, contentHash)` where `clock =
max(updatedAt, deletedAt)`, with four observable properties: convergence,
determinism, tombstone semantics, monotonicity.

A task row is a memory record with a body that happens to be a table row. That is
the bridge to vant, which holds memstruct and not `.this`, and it costs no
dependency: memstruct's interop surface is a command (`lint`, `merge`,
`audit-merge`), not an import - the same "formats are data" rule as section 7d.

| memstruct | task row |
| --- | --- |
| `id` | the key (`T052-PAY-EJ2DK`) - any non-empty string, so a key fits |
| `createdAt` | `created` |
| `updatedAt` | `updated`, at day resolution |
| `deletedAt` | set when `status` is `cancelled`, null otherwise |
| `kind` | `task` |
| `scope` | the lane path (`PAY-STRIPE`) |
| `body` | the title |
| `links` | the row's `links` |
| `meta` | `{ status, owner, blockedBy }` |
| `provenance` | `{ producer: "@creadev.org/tasks", store, lane }` |

**The fit that is better than a mapping.** `cancelled` is a tombstone: a
cancelled row hides in the memstruct view, and reopening it clears `deletedAt`,
which is exactly memstruct's rule - "a delete hides a record unless it was updated
after the deletion, in which case the update resurrects it". We did not design
that; we designed `cancelled` because deletion leaves no trace, and it landed on
their semantics.

**Two honest costs.** The board's clock is a day and memstruct's is a
millisecond, so two edits on one day tie, and the content hash breaks the tie -
deterministic, arbitrary, and stated rather than hidden. And `createdAt` is
required by their schema while a pre-v2 row has no creation date, so a blank
exports as `createdAt = updatedAt` with `provenance.createdApproximate: true`:
declared lossy, never silent.

**One writer, still.** The markdown row is canonical; `tasks export --memstruct`
is a projection, and `tasks import --memstruct` is an ordinary write under the
lock that refuses a record whose clock is not newer than the row's (`stale-import`)
and two records that disagree at the same clock (`clock-collision`). A merge
happens in memstruct-land; the result enters the board through one gate.

**Reviving a stale spec with a demanding adopter.** memstruct's `audit-merge`
cases are where its contract is tested, and this store brings five they do not
have: a cancellation that hides, a reopen that resurrects, a same-day pair
resolved by content hash, an `id` carrying a lane path with hyphens, and a blank
`createdAt` that must refuse rather than guess. Those cases are the requirements,
and a spec that has them is no longer stale.

## 6e. The square: tasks, memstruct, `.this`, packstruct

Four specs, one composition, and each pair has exactly one job. Drawn, because
the arrows are the design:

```
tasks ──rows as records──> memstruct ──a store ships as a pack──> packstruct
  \                          |                                     /
   \                         v                                    /
    +─────────────────── .this ──────────────────────────────────+
        facts, provenance, snapshots          (names, never holds)
```

- **tasks to memstruct**: the row is the record (section 6d). Interchange, not
  storage.
- **memstruct to packstruct**: a memory store travels as a `memory` pack - a
  `pack.json` whose entry exports `{ records }`. packstruct already declares that
  profile and links here for the grammar; what is missing is the other
  direction - memstruct naming the pack, and shipping its own conformance as a
  pack any host can run.
- **memstruct to `.this`**: a store is an artifact, so `.this` names it with a
  hash and a producer. memstruct's `provenance` is a free-form object; `.this`
  has a normative rule for what provenance must contain. So a memstruct record's
  provenance carries a `.this` record id rather than reinventing fields:
  `provenance: { "this": "sha256:<hash>:memory-store" }`.
- **`.this` to packstruct**: a pack's receipts are facts, so they can be `.this`
  records, and `.this`'s own doctor can run as a `check` pack.

**Two collisions, both resolved by keeping the words apart.**

- *Tombstone.* memstruct's `deletedAt` is a **state**: deletion that an update
  can resurrect. `.this`'s tombstone is a **fact**: a record retracted, which no
  later write can un-retract. They are not the same operation and must not share
  a name. Rule: memstruct never models retraction (re-snapshot the store and
  tombstone the snapshot); `.this` never models resurrection.
- *Scope.* memstruct's `scope` is host-owned vocabulary inside a store; `.this`'s
  states (`public`, `private`, `local`, `staging`) are disclosure, and belong to
  the directory a store lives in. A host MUST NOT read `.this` state semantics
  into `scope`, or the same word will mean two things in two specs.

**What this buys, concretely.** vant holds memstruct and not `.this`: it can
exchange board memory today, and gains provenance the day it adds `.this`, with
no schema change - the `provenance` field is already there and already the right
shape. That is the difference between a standard and a rewrite.

## 7. Rollout

Four phases, each shippable, each with a proof. Order matters: ids first because
every check keys on them, relations next because they need the format, the
migration after that because it rewrites what the first two defined, interop last
because it should describe a system that already works.

1. **ids** - `family`, `human` minting, `number-collision` refused for `human`,
   lane paths with longest-match resolution, `ambiguous-lane`, `numbers: path`,
   `id.mode` alias registered. *Landed in 0.4.0*: `family`/`accepts`,
   `numbers: path`, lane paths, `ambiguous-lane`, `wrong-lane`, and the
   `id-mode-alias` shim with its proof. Still open here: `number-collision` as a
   refusal (today it is a `duplicate-seq` warning) and the profile parser. The profile parser lands here with the knobs that
   exist (ids and enforcement); the relation and migration knobs join the bundles
   in phases 2 and 3, because a profile cannot demand a column that is not there
   yet. No format change.
2. **relations** - `blocked_by` column, `cancelled` status, cycle refusal,
   `blocked` needs a blocker, `external-blocker`, and the tresridge reader that
   phase 4 then wires into CI.
3. **migration** - `upgrade --to v2`, both-format reading in one store, the three
   `back.json` entries with proofs.
4. **interop** - the reader in tresridge, the `store` kind in backstruct, both
   gated from here.
5. **records** - `.this` optional, `task`/`task-claim` kinds, tombstones on
   cancel, snapshots on tag, `writers.task` declared, `fleet` requires it.
6. **packs** - `armedByKey` resolved against the board, `armed-pack-missing`,
   `packstruct lint --against`, `tasks init --packs` with a coverage row.
7. **memstruct** - `export --memstruct`, `import --memstruct`, the stale and
   clock-collision refusals, and five `audit-merge` cases contributed upstream.
8. **ports** - `Store`/`Clock`/`Lock`/`Refs`/`Records`/`Packs` extracted, the
   filesystem adapter as the default, an in-memory adapter for tests, and the
   layer law enforced on this package the way `appstruct check` enforces it on
   the rest.

## 7b. Architecture: ports, so people can build on it

The family already has a layer law (`labs/prd-appstruct.md` section 3), and
`appstruct check` enforces it. Tasks is a component, so the law applies to it
exactly as written - and applying it honestly is what turns a CLI into something
other people can build on:

| layer | in tasks | may not |
| --- | --- | --- |
| model | keys, rows, relations, checks - pure functions | read a file, spawn, know a path |
| ports | `Store`, `Clock`, `Lock`, `Refs`, `Records`, `Packs` | have an implementation |
| adapters | markdown to model, the filesystem store, the index renderer | dial, spawn, schedule |
| connectors | the family CLIs (packstruct, backstruct, `.this`), tresridge's reader | open a socket, read a credential, hold state |
| services | mint, claim, close, the profile and enforcement resolver | dial directly, translate |
| srv | the CLI today, a `serve` surface later | hold a domain rule |

**The honest state today:** the core reads files directly. `readStore(dir)` calls
`readFileSync`, so "build your own on tasks" currently means forking. The change
is small to state and large to do: `readStore(store: Store)` where `fsStore(dir)`
is the default adapter. Then a SQL store, an HTTP store or an in-memory store is
a *user's* choice, and the in-memory one makes this repo's own suite faster and
the probes hermetic.

**Scope is the unit of address, and every port takes one** - a store, a lane path,
a key - never a filesystem path. That is what lets the same model serve a
single-repo board and a fleet's mirror without a second code path.

**Order:** ports come last, after v2's shape has stopped moving. Extracting
interfaces from a model that is still changing produces interfaces for the old
model, and every phase after that pays for them.

## 7c. Where this lives

`@creadev.org/tasks` is already published on its own, so an adopter never
installs appstruct to get a board. That is the fact that decides the repo
question: a separate `dhaupin/taskstruct` would move the code, not the package,
and would cost three things it currently gets for free - `appstruct check`
enforcing the layer law above, one CI and release train, and appstruct's own
board as the worked example.

**Stay in appstruct through v2**, and extract when one of these is true:

1. a product needs the board as a runtime dependency and cannot take appstruct's
   publish train;
2. the release cadences conflict - the board wants a cut, appstruct does not;
3. someone needs commit rights scoped to the board alone;
4. the board's CI time dominates the repo's.

Extraction stays mechanical as long as the boundary is clean: no import from
appstruct, its own `package.json`, docs and tests (all true today), and the ports
above (which is the work, not the move). A rename to `@creadev.org/taskstruct`
would be a separate, breaking decision - the repo name does not have to become
the package name, and this one should not.

## 7d. Dependencies: formats are data, verifiers are processes

| tool | what we consume | who verifies it | where it lives |
| --- | --- | --- | --- |
| `backstruct` | `back.json` - our own file | its CLI | devDependency, exact pin, CI gate |
| `tresridge` | nothing: it consumes *us* (a reader for lane files) | its lint | its repo; our CI calls it |
| `.this` | the record format and the state model | its doctor | CI gate; our writer implements the spec |
| `packstruct` | `packs/public/*/pack.json` - plain JSON | its lint, `--against` | already a devDependency |

**The rule:** a dependency is justified when you must execute their code *inside
our process*. None of these four needs that. We read their formats as data and CI
runs their verifiers, so the published package keeps exactly one runtime
dependency (`timestruct`, for stamps) and takes no other. A board works with none
of the four installed; each one is an easy win when present.

Two consequences worth naming, because both are silent when they go wrong:

- **A hash we compute can drift from their canonicalization.** `.this` record ids
  are `sha256:<hash>:<kind>`, computed here. Drift is caught by their doctor and
  by validating our records against the JSON schemas they ship - not by
  optimism - and the spec version we target is pinned in our config so a mismatch
  is a refusal, not a surprise.
- **A verifier pinned before the field you rely on cannot see it.** `packstruct`
  is pinned at `1.1.5` in this tree: its CLI knows `--against`, and knows nothing
  of `armedCoverage` or `armedByKey`. Phase 6 therefore starts with a bump to a
  version that knows the fields - otherwise the gate passes by not looking, which
  is the failure this document exists to name.

**For adopters**, all four are *optional companions*: documented in one table,
never declared as dependencies, so `npm i @creadev.org/tasks` installs one
package and a hobbyist never meets a spec they did not ask for.

## 8. Non-goals

No dependency graph queries, no transitive closure, no cross-repo resolution, no
renumbering tool (a collision is a person's decision), no second numbering scheme
for external ids, no nested lane directories, no per-environment state (a key is
the same key in every environment; deployment state belongs to the deployer and
is cited in `links`), no web UI.

## 9. Decisions taken as defaults, for veto

- `family` is the config name; `mode` is the alias.
- `human` is refused for `numbers: lane` only if a bare number is cited outside
  its lane - i.e. not refused, warned.
- `blocked_by` is one column, not three; `links` keeps PRs and issue refs.
- v2 is **eight** columns: `created` is added, because a board that cannot say
  when work was created cannot answer how long it has been open, and memstruct's
  envelope requires it. Blank on rows that predate it, exported as approximate
  with `provenance.createdApproximate: true`.
- Lane files stay flat (`PAY-STRIPE.md`); a nested directory is a later option,
  not a v2 feature.
- A lane path is resolved by longest declared match, and `numbers: lane` counts
  per root lane, so `PAY` and `PAY-*` share one succession.
- Three profiles (`solo`, `team`, `fleet`), each a bundle that any knob can
  override, and `check` names the profile and the deviations.
- Enforcement is declared per repo (`advisory | structural | strict`) with a
  per-code override map; `--strict`/`--no-strict` preview without changing it.
- Records live in `.this/` inside the store (`labs/tasks/.this/`), state
  `private/`, namespace `board`; absent means off, and `fleet` requires it.
- The migration window closes 2027-06-01 for all three entries at once.
- v1 files keep reading through the window; v1 *writers* stop at v2.
