# Changelog

## [Unreleased]

### Added

- A store can declare lane TAGS, so a key carries the work as well as the lane.
  `{"id":{"tags":["SCALE","ART"]}}` lets `T0G2MM-SYN-SCALE-TVBTF` sit in
  `SYN.md`; `wrong-lane` now compares against the lane the key's path extends
  rather than the path itself. The tag is a DECLARED word and not a shape,
  because a shape rule cannot tell `SCALE` from the truncated nonce in
  `T052-PAY-EJ2D` - which stays refused, tag list or not. A store that declares
  nothing reads byte for byte as before.

## [0.5.1] - 2026-12-31

The adoption is the test, and it failed three ways. synmergia migrated a 19,555
line notebook into a store, ran the gate the README tells you to run, and got 600
errors about receipts that predate the store, 124 dead links in the prose the
migration carried, and then, through `npx`, a green exit for all of it.

### Fixed

- The bin shim runs. npm installs a `bin` as a symlink named after the bin and
  `npx` runs that shim, so `process.argv[1]` is `.../creadev-tasks`, not
  `cli.js`. The entry guard matched the typed path, so every documented
  invocation loaded the module, exported `main` and exited 0 having done nothing:
  `npx @creadev.org/tasks check --strict` was green on a store with a duplicate
  key, and `add` and `close` wrote nothing. The guard now resolves the argument
  first, so a symlink to the entry is the entry (#133).

- A migrated store can say which receipts are history. `tasks.config.json` takes
  `{"reports": {"archive": ["../reports/archive"]}}`; a receipt under a declared
  archive is counted, not read, and `check` prints how many it counted out. A
  store that declares nothing grades exactly as before, an archive that is not
  there is an error rather than an empty archive, and an unknown key in the block
  is refused by name. There is no `--reports-since`: a receipt is named for its
  key, carries no frontmatter and its mtime in CI is the checkout, so the
  boundary has to be a declared place rather than a date (#134).

- `migrate` re-expresses the links in the prose it carries. The prose moves from
  the notebook's directory into `log/`, one level deeper, so `./reports/x.md`
  became a dead link; a relative link is relative to the file holding it and now
  moves with it. Titles, `#anchors` and angle brackets are kept, and absolute
  paths, URLs, protocol-relative paths and fragments are left alone (#134).

### Changed

- `check` reads the receipts directory as a tree. A receipt filed in
  `reports/2026-12/` used to be invisible to the gate, which is the same silence
  the archive declaration exists to end. The `--json` summary gained
  `reports: { graded, archived }`.

- The README's rules section had unresolved merge markers in it, from the
  `cd9824a` merge. Both paragraphs were true and both are now there.

## [0.5.0] - 2026-12-31

The board becomes something a program can drive: a queue with one answer, a
journal a runner can resume from, and `nextTasks` exported so the orchestrator
that needs it does not write a second copy of the rule. The writers got the
honest refusals this pass, too - a claim on a tombstone, a release of a row
nobody held, and a `--blocked-by` with nowhere to land.

### Added

- `--journal <path>` on every writer appends what the board did to a
  `@creadev.org/event` journal (`task.added`, `task.claimed`, `task.released`,
  `task.changed`, `task.closed`, `log.appended`). A reader keeps `lastSeq()` and
  resumes with `read({ from: checkpoint + 1 })`, so a runner that was down catches
  up instead of polling and guessing. Opt-in: no flag, no file.

- `--json` on `add`, `claim`, `release`, `set` and `close` prints the row that was
  written, rather than a line about it.

- The index gives `cancelled` a column once a lane has one. It used to count
  nothing: a lane of abandoned rows summed to zero in every column and read as an
  empty lane. A store with no cancelled rows keeps the same index byte for byte.
- Every write now refreshes the store's generated index, so `check --strict` does
  not fail on a README the writer left behind. A new store gets one on its first
  write.

- `next [dir] [--lane L] [--limit n] [--json] [--claim owner]` - the queue view
  an orchestrator pulls from. Claimable means `todo`, unowned, and every blocker
  `done`; `--json` also lists the rows still waiting and what they wait on.
  `--claim` takes the first row under the lock `claim` uses.

- `release <KEY> --status todo` requeues a row whose run died after claiming it.

- `blocked_by` accepts a sibling store's key (`vant:T009-PAY-11111`), so a row can
  wait on work this store cannot walk. It is never claimable until that key is
  gone from the cell; an issue number is still refused.

- `migrate --lane <LANE>` adopts a session log: the prose lands in
  `log/<date>.md` and the named lane opens empty, so the repos that never had a
  table can come across without a hand copy. Without the flag the refusal stands
  and now names it. `migrate` also writes the index, so its output passes
  `check --strict` with nothing else run.

- `isRealDate(value)` - the predicate the store applies everywhere a
  `YYYY-MM-DD` is accepted, next to the `DATE_RE` that only checks the shape.

- `dangling-link` - a row that cites a key in one of this store's own lanes has
  to land on a row. It is a warning, not an error, because a renumbered key
  leaves a trail only a person can decide about; `check --strict` fails on it.
  A sibling repo's key (`vant:T009-PAY-11111`) is a reference, not a claim, and
  is not graded.

- `probes/` - the hostile inputs this package has been hardened against, one
  case each, committed. `npm run probes` runs the corpus alone and the unit
  suite includes it.

- **`nextTasks(tasks, { lane, limit })`** is the exported rule, next to the CLI
  that uses it: `{ claimable, waiting }`, where a waiting row names the blockers
  it waits on. `@creadev.org/assistant`'s `runner.next()` reads it through the
  board port rather than deciding for itself what "ready" means, and
  `scripts/consumer-check.mjs` proves a consumer can claim through the published
  export on both loaders - and that the row it wrote still passes `check`.
  A `release` that found nobody holding the row now says so and writes nothing,
  instead of reporting a release that did not happen.

### Fixed

- `set --blocked-by` on a v1 lane printed the row with the blocker in it and
  wrote nothing, because the column is v2. The dependency a caller recorded was
  gone on the next read, and `--json` reported it as if it were on disk. It
  refuses now and names `upgrade --to v2`.

- A claim on a `cancelled` row succeeded, which un-tombstoned it: the row came
  back `in progress` with a new owner and nothing recording that somebody
  reopened it. `done` was already refused; `cancelled` is refused the same way.

- A flag that takes a value and was given none arrived as the string `true`, so
  `next --claim` with nothing after it could claim a row for an owner named
  `true`, and `set --owner ""` wrote one. A value-taking flag refuses now, and an
  empty value is a value: `set --owner ""` means nobody owns the row.
- A `--journal` that cannot be written names the path instead of failing with a
  bare `ENOENT`. The lane is still written first, so the row is on disk for the
  next reader and only the journal is behind.

- Prose above the first heading is carried into the log instead of dropped. Every
  repo that keeps a session log opens with a paragraph saying what the file is
  for, and memstruct's was being lost silently.

- `--link` given twice (`--link a --link b`) kept only `b` and exited 0, so a
  caller who asked for two references got one with no word about it. A repeated
  flag is refused now; `set` already merges links across calls.

- A lane file with a byte-order mark read as broken: the mark is what a Windows
  editor writes at the start of the file, and left in place it failed the
  heading and hid the table header. It is stripped before the file is read.

- An owner of `-` was written into the row and read back as nobody, because `-`
  is what the table uses for an empty cell: a claim that vanishes on the next
  read. `add`, `set` and `claim` refuse it now.

- A log heading with a newline in it wrote a second line into the file and split
  one entry into two; a heading is one line.

- Two entries sharing a `seq` in `reserved.json` failed `check` as an error. That
  is a merge, not a broken store - the file's own header asks a person to keep
  both sides - so it is a `duplicate-seq` warning now, and `nextSeq` reads past
  both.

- A date the calendar does not have is refused wherever one is written or read:
  a row's `updated`, `add --updated`, a `log/<date>.md` name, `migrate --date`
  and a `## <date>` section in the file it converts, and a reservation's `at`.
  `Date` rolls `2026-02-30` over to March 2, so a shape check accepted a day
  nobody had; the value is now checked by round trip.

- `slotFor` names an invalid clock instead of encoding `NaN` into a slot - the
  error used to arrive as `slot undefinedundefined... is all digits` - and
  refuses an epoch the calendar does not have, which `parseIdConfig` already did.

- `mintSlotKeys` refuses a key that does not parse back, the check `mintKeys`
  already made.

- `reserve` refuses a key that is already reserved. Two `held` entries for one
  key meant the second `release` found the first already released.

- `parseReserved` reports two entries that share a `seq`: `seq` is the allocation
  order, so a tie is two branches writing the same file at once.

- `cellIsClean` refuses the format characters that reorder or hide but sit
  outside the C ranges: U+061C (Arabic letter mark), U+2028/U+2029 (line and
  paragraph separators), U+00AD and U+180E (invisible in a terminal).

## [0.4.0] - 2026-12-20

The board stops being a markdown table that happens to parse. Ids are minted,
relations are walked, and the rows leave the store as memory a second reader can
check: tresridge reads the board, and memstruct takes it as records.

### Changed (breaking, 0.4.0)

- **The families are `slot`, `serial` and `human`.** `diff` was the old name for
  `slot`, and a nonce-less key - called `legacy` - is the `human` family, which
  this release can mint. `parseKey` returns `family: 'slot' | 'serial' | 'human'`,
  and the exports follow: `formatSlotKey`, `formatHumanKey`, `mintSlotKeys`.
  `formatDiffKey`, `formatLegacyKey` and `mintDiffKeys` are gone. Ids did not
  change, so every store keeps reading every row.
- **`id.family` replaces `id.mode`**, and both at once is refused instead of one
  silently winning. `mode` still reads for one release (`diff` maps to `slot`) and
  is registered in `back.json`.
- **`id.epoch` is refused unless the store mints `slot`**, rather than ignored: a
  counter has no use for an origin, and a knob that does nothing is a knob that
  lies about being set.
- **`id.numbers` gains `path`**: `lane` counts under a root lane, `path` per leaf,
  so `PAY-STRIPE` and `PAY-CORE` share a counter only when you say so.

### Added

- **Lane paths.** A lane is one or more segments (`PAY-STRIPE-CHARGE`), and a key
  in one parses back. `ambiguous-lane` refuses a lane whose last segment is five
  base32 characters - `PAY-ZMZJX` would read as lane `PAY` plus nonce `ZMZJX` -
  and `mint` refuses to mint into one.
- **`id.accepts`**, what a store reads as opposed to what it mints, so a store
  promoted from human keys to serial keys keeps reading its own history. Defaults
  to the minted family, and the 2027 tolerance will widen it from the declaration
  rather than a blanket rule.
- Exports `LANE_PATH_RE`, `NONCE_RE`, `isAmbiguousLane`, `rootLane`, and
  `--family` on `mint` (`--mode` still reads).

- **`cancelled`** joins the statuses as a tombstone: the row keeps its key, and
  counts tell abandonment from completion.
- **`id.profile`** - `solo`, `team` or `fleet` resolves to the id knobs, and a
  knob set beside it wins.
- **Relations are walked.** A key in `links` is an edge: a loop is `cycle`, and a
  `blocked` row naming no key at all is `external-blocker` (a warning, said once).
  A sibling's key is a named blocker that cannot be walked, which is not the same
  as naming nothing.
- **`undeclared-family`** - a store holding a family its `id.accepts` does not
  list gets one warning per family, not per row, with the 2027-06-01 date in it.
  This store's own board drew it (75 serial rows under `family: slot`) and now
  declares `"accepts": ["slot", "serial"]`.

- **The v2 columns.** `created` and `blocked_by` join the lane file, and both
  sets read: a v1 file parses as v1 and a v2 file as v2, so a store migrates lane
  by lane. `creadev-tasks upgrade --to v2` rewrites them, refuses a file a rewrite
  cannot repair, and reports how many rows have no creation date. `add` writes
  `created`, `set --blocked-by` fills the new column, `fmt` keeps each file's
  shape instead of downgrading it, and two shapes in one store is `mixed-shape`.
  `blocked_by` holds keys only; an issue number in it is `bad-blocked-by`, because
  a blocker the store cannot walk is a blocker the store cannot check.
  This board migrated in the same pass: 25 lanes, 90 rows, all 90 without a
  creation date, which the upgrade said out loud.

- **tresridge reads the board.** `creadev-tasks export --tres <dir>` writes one
  `.tres` record per row plus a `relations.json` declaring
  `tasks.blocked_by -> tasks`, so `npx tresridge lint <dir>` proves every blocker
  resolves. `--check` exits 1 on a stale tree. The reader seam was tried first and
  refused virtual paths, so the export is the honest shape; ids are the key
  lowercased (tresridge's id law) with the key kept in `key`, and a sibling repo's
  blocker goes to `external_blocked_by` rather than posing as a dangling one.
- **`dangling-blocker`** - `check` refuses a `blocked_by` naming a key no row
  declares, in a lane this store owns. A sibling's key stays a reference: it is
  elsewhere, and this store cannot say whether it resolves.
- `tresridge@1.3.0` joins the devDependencies for the integration test, which
  proves both gates agree: clean store exit 0, dangling blocker exit 1 from each.

- **memstruct reads the board.** `creadev-tasks export --records <file>` writes
  the rows as a memstruct store: `cancelled` becomes `deletedAt`, `blocked_by`
  becomes `links` (a sibling's key goes to `meta.externalBlockedBy`), and the body
  is the row itself. `createdAt` borrows `updatedAt` for rows older than the
  column and declares it (`meta.createdAtApproximate`). `memstruct lint` passes on
  the export; `--check` exits 1 when the store has drifted from the board.
  `memstruct@1.0.0` joins the devDependencies for that test.

### Known consequence

- A truncated nonce (`T052-PAY-EJ2D`) is now a *shape-valid* human key in lane
  `PAY-EJ2D`. The grammar cannot refuse it; the store does, as `wrong-lane` when
  it is a row and `dangling-link` when it is a reference. A reference is not a
  claim.

## [0.3.0] - 2026-12-28

A pass over every rule that had a wrong answer when a store was larger than the
one it was written against: three adopters, 366 numbered rows, four agents.

### Added

- **`creadev-tasks mint` now records the allocation** in
  `labs/tasks/reserved.json` (`{ id, lane, owner, at, seq, state }`). The
  protocol every adopter runs is "allocate the key before the branch"; `mint`
  printed a key and wrote nothing, so four agents minting before their rows
  existed all got the same number and the duplicate surfaced at merge, where the
  cure - renumbering - is forbidden. `add --key <KEY>` adopts a reservation and
  marks it `released`, so the number is never handed out again.
- **`creadev-tasks claim <KEY> --owner x` / `release <KEY>`.** A claim is
  refused when somebody else holds the row, `--force` takes it over and reports
  the previous owner, and a `done` row has to be reopened before it can be
  claimed. `release` drops the owner and leaves the status alone.
- **`numbers: "global" | "lane"`** in `tasks.config.json`. `global` (default)
  keeps the existing rule - a number belongs to one task in the store. `lane`
  scopes it per lane, which is what mycelium has always run (29 numbers in two
  lanes each); without it, migrating mycelium means renumbering keys that are
  already in branch names.
- **`check --strict`** fails on warnings as well as errors, and `check --json`
  reports `errors` and `warnings` separately.
- **`check --reports <dir>`**, defaulting to `reports/` beside the store
  (`labs/reports` for `labs/tasks`).
- `isLink`, `LINK_RE`, `formatLegacyKey`, `cellIsClean`, `isError`,
  `claimTask`, `releaseTask`, `validateReservations`, `parseReserved`,
  `formatReserved`, `reserve`, `releaseReservation`, `reservedKeys`,
  `RESERVED_FILE`, and the `IdConfig` / `NumbersPolicy` / `Reservation` types.

### Fixed

- **Serial mint over a store holding a diff key produced `TNaN-…`.** The
  counter took `Math.max` over `Number(undefined)`; it now counts only keys that
  carry a number, and the key it returns is parsed before it is returned.
- **Two serial mints without a reservation both returned `T001`.** Fixed by the
  reservation file; `mint` also reads reservations as taken keys.
- **A serial mint beside diff rows restarted a counter.** `addTask` refuses a
  serial mint over a store that holds diff keys, and names the config line that
  fixes it, instead of writing `T001` next to `T0FW24`.
- **The serial regex stopped at three digits**, so `T1000`, `T1002` and `T1003`
  (vant) were invisible: not counted, not ordered, not duplicate-checked.
- **`add` wrote rows its own `check` refused.** A lane is now formatted, parsed
  back and refused before it is written, so `TNaN-…` cannot land again.
- **Concurrent writers lost rows.** `add`, `set`, `close`, `log`, `fmt`,
  `index` and `mint` read a file, changed it and wrote it back with no lock;
  eight parallel adds left five rows. Every writer now takes `<store>/.lock`
  (a directory, atomic `mkdir`, stale after 30s) and writes through a temp file
  and `rename`. `scripts/concurrency-check.mjs` runs the race in CI.
- **`list --owner` returned every row.** It is a filter now, and `list` prints
  the owner.
- **A link could not name a task.** `links` accepted only `#25`, `vant#809` and
  `dhaupin/appstruct#26`, so `T052-PAY-EJ2DK` and `vant:T052-PAY-EJ2DK` - how
  one task blocks another - were refused as `bad-link`.
- **Keys with no nonce (`T052-PAY`) were unreadable.** Three adopters wrote them;
  they now parse as the `legacy` family, keep their number, sort with the
  serial keys, and are a single `legacy-key` **warning** rather than one error
  per row.
- **A `.MD` lane file was skipped in silence**, and so was a symlinked lane;
  `check` answered `PASS (0 task(s))` for a store whose rows were all present.
  Both are named now (`lane-case`, `lane-symlink`), and a store with no lane file
  at all is `no-lanes`.
- **Report checking depended on the working directory.** `check` read
  `labs/reports` relative to the process, so running it from anywhere but the
  root missed every report problem (19 in mycelium) or graded another repo's.
- **A report citing a sibling repo failed.** `T316-SYN-P0QY8` in a mycelium
  report is a reference to synmergia's runtime, not a claim that mycelium owns
  it; keys in lanes the store does not have are skipped.
- **A report that cited its task without the nonce failed.** Every mycelium
  report is `T421_SQL_…` and cites `T421-SQL`; the row is `T421-SQL-2K9VD`. A
  citation with no nonce now resolves against the number in its lane, which took
  mycelium's report findings from 35 to the 5 that name a number no row claims.
- **A key named in prose was graded as a row.** `T461-OPS-63WPQ` appears four
  times in mycelium's ledger and is listed once; duplicates and number claims are
  now read from the rows, so a citation in a title is a citation.
- **A stale generated index failed the gate.** It is a warning: two branches
  that each refresh it conflict, and `fmt` repairs it in one command.
- **An unknown flag was ignored.** `add --ownr openhands` wrote a row with no
  owner and said nothing; each command now lists the flags it takes and exits 2
  on anything else. `--version` answers before parsing.
- **The migration reported success on a file it could not convert.** synmergia's
  11k-line ledger cites 43 keys in prose and has no table: it migrated to zero
  lanes and the result passed every check because it held nothing. `migrate`
  now refuses, says the file is a session log, and exits 1.
- **`landed` and `prd-written` were not statuses.** vant writes `landed` for
  done and mycelium writes `prd-written` for not-started; both were recorded as
  `todo` with a problem. `merged`, `closed`, `resolved`, `fixed`, `verified`,
  `active`, `started`, `claimed`, `on hold`, `paused` and `stalled` are mapped too.
- **Suffixed session headings were not dated sections.** `## 2026-12-14b --
  round 117` kept the whole log undated; the suffix is a session id inside the
  day, so the day is `2026-12-14` and the heading is preserved verbatim.
- **`slotFor` refused an all-digit slot with the wrong reason** ("the epoch must
  be at least 10 minutes before the clock" - untrue for minute 32). It names the
  slot and the minute, and `mintDiffKeys` steps to the next minute instead of
  failing one allocation in 335.

### Security

- **A cell cannot hold a control or bidi character.** `list` prints titles to a
  terminal and every docs site renders them, so `\u001b]0;pwned\u0007` was a
  terminal hijack and `\u202e` was a filename that read backwards. Refused on
  write (`mutate`), on format (`formatLane`) and reported on read
  (`control-char`).

## [0.2.1] - 2026-12-28

### Changed

- **`updated` is the day in the row's own zone.** The CLI read the clock as
  `new Date().toISOString().slice(0, 10)`, which answers the UTC day: a row filed
  at 20:30 in New York was dated the 28th while the person filing it was having
  dinner on the 27th. It now reads the clock as a
  [timestruct](https://timestruct.creadev.org) stamp and takes `parseStamp(wall).date`,
  the calendar day in the zone the stamp names.
- `--wall "<stamp>"` pins the reading on `add`, `set`, `close`, `log` and
  `migrate`; `--date YYYY-MM-DD` stays the literal day for a backfill. A wall
  that is not a stamp is refused with the stamp's own reason - a bare ISO instant
  is not the two-half format, so it cannot answer a zoned day.

### Added

- **`timestruct` is a runtime dependency**, and the package declares
  `engines.node >= 20.19`: the CJS lane `require()`s an ES module, which Node
  allows from 20.19 on. Both lanes are built and shipped.

## [0.2.0] - 2026-12-28

### Added

- **Diff ids** (`T<slot>-<LANE>-<nonce>`), selected by
  `labs/tasks/tasks.config.json` (`{ "id": { "mode": "diff", "epoch": "2026-01-01" } }`).
  The slot is five base32 characters of minutes since the epoch, so two agents
  minting from disjoint clones cannot pick the same key and nothing needs
  renumbering after a merge. Serial stays the default and both families are
  legal forever, including mixed in one lane file.
- `mintDiffKeys`, `slotFor`, `formatDiffKey`, `keyOrder`, `parseIdConfig`,
  `SLOT_LEN`, `SLOT_MINUTES`, `DEFAULT_EPOCH`, and the `IdFamily` type.
- `creadev-tasks show <prefix>` resolves a key or a unique prefix (git-style),
  because diff keys are longer than serial ones.

### Changed

- `parseKey` returns `family` (`'serial' | 'diff'`) and `number`/`slot` are now
  optional and family-specific. A consumer reading `.number` off every key is a
  compile error, which is the point: a slot is not a number.
- `number-collision` is a serial-family rule. Two diff keys in one slot are
  peers, not a collision, and the validator no longer calls them one.
- `add` and `mint` mint in the family the store's config names, defaulting to
  serial.

## [0.1.3] - 2026-12-21

### Fixed

- `creadev-tasks --version` answers with the package version. The release
  ladder probes an installed bin for its version, so 0.1.2 published and then
  failed the verify leg: the CLI read `--version` as a command name and printed
  usage instead.

## [0.1.2] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states the store layout, and what the validator catches,
  which the README's API table cannot carry.

## [0.1.1] - 2026-12-21

The commands that make a row an edit rather than a careful transcription.

- **`add`, `close`, `set`**: mint the key, append the row, move its status. They
  refuse what the table cannot represent - a title with a pipe or a newline, a
  status outside the four, a date that is not `YYYY-MM-DD`, a ref that is not a
  ref - so the failure happens at the command instead of at the next `check`.
  Both adopters hand-wrote their first rows and one minted `T001` twice in one
  lane; nothing in the format could catch that, and a command can.
- **`log`**: append to `log/<date>.md`, creating the file with its `# <date>`
  heading. Existing text is never rewritten.
- **`fmt`**: rewrite rows and the README canonically. On appstruct's own store it
  is a no-op, which is the point: it is safe to run after any edit.
- **`list`**: open rows, as text or `--json`.
- **`stale-index`**: `check` compares `README.md` against what the rows render to.
  A summary that outlives the rows it summarises is worse than none: the next
  reader trusts the counts. `fmt` rewrites it.
- **`row-order`**: a row below a higher number is a problem now, because the only
  way to get one is to edit by hand. `fmt` repairs it, and refuses only the
  problems a rewrite cannot fix - the first version refused this one too, which
  made check's advice ("run fmt") impossible to follow.
- **`formatLane` refuses a cell it cannot round-trip** rather than escaping the
  pipe. The old escape produced a row that split into the wrong number of cells
  and failed to read back.
- **`addTask`/`updateTask`/`appendLog`** are exported, so a caller does not have
  to shell out to keep a store.

Released from the appstruct monorepo, which is now this package's home.

## [0.1.0] - 2026-12-21

The format, the rules, and the migration off a single `TASKS.md`.

- **Lane files**: `labs/tasks/<LANE>.md`, one table each, fixed column order
  (`id | title | status | owner | updated | links`), rows sorted by task number.
  The order is checked because a guessed column turns a misplaced pipe into a
  silently wrong status.
- **Dated log**: `labs/tasks/log/<date>.md` for what a row cannot say. The only
  append point, which is what keeps two branches from editing one line.
- **Keys**: `T<number>-<LANE>-<nonce>`, minted after the highest number visible
  so a parallel allocator cannot reuse one; Crockford Base32 nonce, five
  characters, because I/L/O/U are how a hand misreads 1 and 0.
- **`validateStore`**: duplicate keys, one number claimed by two lanes, a key in
  the wrong lane's file, a status outside the four, a short key written in prose,
  a report naming a task no lane lists.
- **`migrateLegacy`**: `TASKS.md` → lane files. The note column moves to the log
  rather than being dropped; `In Progress`, `WIP` and `done ✅` normalise, and an
  unknown status is reported and recorded as `todo` rather than invented.
- **`creadev-tasks`**: `check`, `mint`, `index`, `migrate`.
- **Undated sections survive**: `## Initial stamp` is carried into the run-date
  log with its heading, because a repo's undated section is often the one that
  says why it exists. Only the retired file's own intro prose is dropped.
- **Every key is scanned**: `KEY_RE` is not global, so scanning a document with
  `.match()` saw one key per file - a duplicate in row three was invisible while
  the check reported clean. `scanKeys` uses a global pattern with `matchAll`
  (which clones it, so no `lastIndex` survives between documents). Found by the
  first adopter's own store.
- **One number, one task**: a number claimed by two keys is a collision even
  inside one lane, not only across two.
- 27 tests.
