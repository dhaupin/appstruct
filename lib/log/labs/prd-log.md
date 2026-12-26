# PRD — @creadev.org/log

Status: 0.1.1 · 2026-12-21 · lane `LOG`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [LOG.md](../../labs/tasks/LOG.md)

## What it is for

Structured logging that redacts before it writes. A key like `password` or `apiKey` is replaced by name, a token in a message or in a URL is replaced by shape, and the entry a sink receives has already been through it - so a sink cannot leak what it was never given. Levels are a threshold; `child()` carries context; a log call never throws, whatever it is handed.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`EmittedLevel`, `LogEntry`, `LogLevel`, `Logger`, `LoggerOptions`, `REDACTED`, `createConsoleSink`, `createLogger`, `createMemorySink`, `isLevelEnabled`, `isSecretKey`, `redact`, `redactString`, `serialiseError`

47 test(s).

## Depends on

- none

## What it refuses to do

- A transport: a file, rotation, a `fetch` to a collector. A sink is a function, and shipping is the caller's.
- Sampling, tracing or metrics. This is one line per event, not a platform.
- Formatting for humans: entries are JSON, and a pretty printer belongs in a terminal, not in a library.
- Guessing at an unlabelled secret: a credential under a key called `id` is caught only if its shape says so.

## Open work

- **decide whether the console sink should pretty-print on a TTY** — JSON is right for a drain and hard to read in a terminal. The answer today is a `write` override, which every caller has to know about.
- **prove the redaction list against a real incident log** — The patterns are the ones this family has met. A sweep over a week of production lines would say whether they are the right ones.
- **decide whether `child()` may override redaction per scope** — It inherits today. A per-scope `allow` has not come up yet, and inventing an escape hatch early is how it becomes a habit.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
