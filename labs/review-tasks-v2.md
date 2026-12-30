# Review: tasks v2, read cold

Date: 2026-12-20. Reviewer: an OpenHands agent, on @dhaupin's behalf, reading
`labs/prd-tasks-v2.md` against the code in `lib/tasks/src/` rather than against
memory of writing it.

Four kinds of finding: **blocking** (the design ships broken), **accuracy** (the
document disagrees with the parser it describes), **gap** (uncovered), **clarity**
(ambiguous as written). Disposition is either *fixed here* or *needs a decision*.

## Blocking

**B1. Promotion and the 2027 declaration contradict each other.**
Section 2 says promotion needs no migration because a store may hold more than
one family. Section 5 says that from 2027-06-01 a nonce-less key reads only when
the store declares `id.family: human`. A `solo` store promoted to `team` is
`serial` and holds `T001` rows - so its own rows stop reading on that date.
*Fix:* `id.family` is what the store **mints**; `id.accepts` is what it **reads**,
defaulting to every family present in its own rows. The end state is then
"declared families only", which is checkable and survives promotion.

**B2. Cancellation has no path that does not require `.this`.**
`STATUSES` is `todo | in progress | blocked | done`. The only way out of the board
is deletion, which leaves no trace (and frees the number), or `done`, which is a
lie. `.this` tombstones are optional, so they cannot be the answer.
*Fix:* v2 adds `cancelled` to `STATUSES`. A cancelled row stays, consumes its
number, and is not counted as open. A tombstone is for true deletion - a row that
should never have existed - and is only available where `.this` is.

**B3. The default profile is a silent behaviour change.**
Absent config today means `serial` plus a nonce. If "no profile" resolves to
`solo` (`human`), every existing adopter starts minting a different key shape the
day this ships.
*Fix:* absent config resolves to `team` - today's behaviour. `init` writes
`profile: solo` for a new store. A profile is never inferred from size.

**B4. Phase 2 depends on phase 4.**
Relations say the grammar is tresridge's, read through a lane-file reader that
lands in phase 4. Either phase 2 waits, or phase 2 writes a second reader that
phase 4 replaces - which is the drift the plan exists to prevent.
*Fix:* the reader lands in phase 2 (it is small), and phase 4 keeps the backstruct
`store` kind and the CI wiring.

## Accuracy

**A1. The segment grammar is wrong.** The document says `[A-Z]{2,8}`. The code
says `LANE_RE = /^[A-Z][A-Z0-9]{1,11}$/` - lanes carry digits and run to twelve
characters. This makes the segment/nonce ambiguity worse than the document
admits: a lane can be exactly five base32 characters. `ambiguous-lane` is
load-bearing, not an edge case.

**A2. The nonce alphabet is wrong.** The document says `[0-9A-Z]{5}`. The code
excludes I, L, O and U (base32): `[0-9A-HJKMNP-TV-Z]{5}`. As written, the
document accepts `T052-PAY-IL0OU` as a key, and the parser refuses it.

**A3. `numbers` is listed for `slot`.** A slot number is derived from the epoch,
not counted, so the knob does nothing there. The profile table implies otherwise.

**A4. "a bare `T001` is ambiguous outside its lane" cannot happen.** A bare
`T001` is not a key - `parseKey` requires a lane. The warning specified for it
can never fire. The real cross-store ambiguity is `T001-PAY` meaning different
rows in two repos, which cross-repo opacity already covers.

## Gaps

**G1. `migrate --to v2` collides with `migrate`.** The command already means
"legacy `TASKS.md` into a store". Two meanings on one verb is how a CLI becomes
unreadable. Use `upgrade --to v2`.

**G2. Mixed formats in one store.** The document says v2 reads both, never that a
store may hold both, and never what `check` reports for it. Without that, the
migration is all-or-nothing per store - which is not a migration.

**G3. `id.mode` and `id.family` both set.** No precedence rule. A store that sets
both has two answers, and picking one silently is the failure mode this family
refuses.

**G4. A cross-repo blocker cannot resolve.** `blocked_by: vant:T009-PAY-11111`
is a reference, not a claim - the same rule `dangling-link` already applies. The
document says every `blocked_by` resolves or is refused, which makes a
cross-repo blocker unmergeable.

**G5. `reserved.json` is absent from v2.** Under `human` it is the *only*
concurrency safety, and its keys must accept lane paths. Not mentioned anywhere.

**G6. New codes are undocumented.** `ambiguous-lane`, `number-collision`,
`cycle`, `blocked-unsatisfied`, `wrong-lane` exist only in code. There is no code
table today - only changelog entries - and `AGENTS.md` requires docs in sync.

**G7. A tombstoned or cancelled number must never be re-minted.** Nothing in the
document says `mint` considers them. With `.this` optional, the answer has to be
B2's `cancelled` rows.

**G8. `snapshot` scope is undefined.** A lane file, or the store? `.this` rule 3
says a record names artifacts with hashes, so a snapshot should name every file
in the store with its hash - not embed them.

**G9. The config parser is strict only inside `id`.** `parseIdConfig` refuses an
unknown key under `id`; the top level is read leniently, so `"proflie": "solo"` is
silently an absent key. v2 adds `profile`, `this`, `enforcement` and `id.accepts`
and should make the top level strict at the same time - a typo that changes
nothing is the failure mode this family refuses everywhere else.

## Clarity

**C1. "`links` ... gains a declared edge."** It does not. `blocked_by` is the
edge; `links` stays a bag.

**C2. `enforcement: structural` is undefined.** Define all three: *advisory* -
only lies are errors; *structural* - structure is an error, references are
warnings; *strict* - both are errors.

**C3. The A/B section still reads as undecided.** It says "A declares... B adds..."
while the document now takes B. It should read as considered and rejected.

## Naming collisions

- `.this` `claim` is a handle claimed for an identity, not work taken by an
  agent. Already handled by declaring `task-claim`; keep it.
- `migrate` (G1).
- `family` / `mode` (G3) - an alias that is registered and must be refused when
  both are set, not resolved.

## What is right, and should not be touched

- Rows are state, records are history. Every attempt to content-address the board
  breaks `git diff`, which is the one feature a markdown board has.
- The truth test - a rule is on by default only if its absence lets the store say
  something false - is what keeps the config surface from growing.
- One writer per fact, one resolver. Both are rules the family already holds;
  v2 inherits rather than reinvents.
- One migration date for all three entries. Three dates is three decisions.

## Disposition

All of B1-B4, A1-A4, G1-G9 and C1-C3 are fixed in `labs/prd-tasks-v2.md` this
pass; none is deferred. One choice is left open, and it is small: whether the code
table lives in `docs/check-codes.md` (as written) or as a section of
`lib/tasks/README.md`. Everything else the review raised is now a sentence in the
design, which is where a rule belongs.
