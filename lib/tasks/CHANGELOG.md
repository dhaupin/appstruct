# Changelog

## [Unreleased]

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
