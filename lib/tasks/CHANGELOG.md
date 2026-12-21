# Changelog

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
- 25 tests.
