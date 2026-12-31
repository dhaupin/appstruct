# Changelog

All notable changes to this package. Format: [Keep a Changelog](https://keepachangelog.com/).
Versions follow the repo release lane: one tag per package, `<name>@<version>`.

## [Unreleased]

## [0.1.1] - 2026-12-31

### Changed

- The same frame, cut again so the release carries provenance. `0.1.0` had to be
  published with an access token, because a name has to exist on the registry
  before npm will accept a trusted publisher for it - and a token upload is not
  attested, which `verify-release` refuses by name. The trusted publisher is now
  registered against this repo's `publish.yml`, so this version is cut by the tag
  lane over OIDC. No API change: `0.1.0` and `0.1.1` are the same code.

### Known requirement

- `runner.next()` needs a `@creadev.org/tasks` that exports `nextTasks`. The
  copy on the registry at 0.4.0 does not: the export is in this tree and arrived
  after that version was cut, so `tasks` needs a release before `next()` works
  for a consumer. Everything else runs against 0.4.0, and `next()` refuses with a
  message that says so rather than failing at import, because a named import of
  an absent export is a link-time `SyntaxError` that takes the whole frame down.

## [0.1.0] - 2026-12-31

### Added

- The frame, as five parts with one job each. A guide is four plain files
  (`persona`, `scope`, `style`, `rules`) loaded by `loadGuide`, validated by
  `validateGuide`, and rendered by `renderGuide` into the text a model is given.
  An empty part is refused by name rather than read as empty, and a
  `- allow: memory.*` bullet in the scope narrows the toolbelt as well as
  instructing the model.

- `createInbox` takes sources as plain functions (`() => Wake | Wake[] | null`)
  and applies one dedupe rule: an event's identity is `kind:id`, and every
  identity it has drained is remembered. Two sources reporting one event wake the
  assistant once, and a poll that repeats wakes it not at all. A wake with no id
  is refused, because minting one would make every poll a new event.

- `createToolbelt` gives every tool a dry-run `plan(args)` and a `commit(args)`
  as two calls on one object, so the dry run cannot drift from the real one. A
  refusal comes back as `{ ok: false, reason }` instead of a throw, because a
  runner has to log it and carry on. Two tools with one name are refused at
  construction, and a call for a tool the belt does not have names the belt.

- `createMemory` is a key-value store with a deterministic word search: same
  store and query, same order, and each hit reports the words that matched. A key
  match scores above the same word buried in a paragraph. `snapshot()` and
  `restore()` are the persistence seam. `createScratchpad(memory, thread)` keeps
  one pad per thread under `thread:<id>`.

- `createRunner` does one turn: receive a wake or claim a row, think with the
  caller's model function, act through the toolbelt, answer. One turn is one
  model call on purpose - a loop is a policy every adopter wants to set. A turn
  stops at the first tool that refuses, and `stopped` says which ending it was:
  `answer`, `question` or `refused`.

- Work comes from `@creadev.org/tasks` through a `TaskBoard` port, so what
  "claimable" means stays that package's rule. `createFileBoard(dir)` reads and
  writes lane files and appends to `log/<date>.md`; a lane that will not parse is
  refused rather than written over. `createMemoryBoard` is the reference
  implementation, not durable.

- A question parks the row. A turn that ends in a question moves it to `blocked`,
  because `blocked` is a real status in the store and a row that reads as in
  progress while nobody is on it is a lie the table tells.

- `dayOf(wall)` files a log entry under the day a timestruct stamp names, not the
  UTC day an ISO slice gives: at 02:26Z a session in New York is dated the day
  before.

- `probePeers()` reports `bridgestruct`, `pipestruct` and `vant` as present or
  absent at runtime, through a dynamic import of a variable specifier, so an
  absent peer is a caught error and never a build failure. `peerPolicy(report, {
  traveller, allow })` refuses a tool whose peer is absent, then applies the
  traveller, then the guide's scope.

- `bridgeTools(bridge)` attaches a `bridgestruct` bridge as one tool per
  declared capability (`bridge.<service>.list|read|send|start|status`), each
  marked `peer: 'bridgestruct'`. `bridgeSource(bridge, id)` turns a conversation
  into an inbox source, one wake per message, with the cursor advancing only
  after a read that succeeded.

- No npm `peerDependencies`. `vant` on the public registry is a Vue component
  library rather than the org and travellers package, so declaring it would pull
  a UI framework into a server-side assistant; and a declared peer that is
  missing still resolves nothing, so presence is decided at runtime anyway.
