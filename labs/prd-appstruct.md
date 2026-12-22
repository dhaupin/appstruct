# PRD — appstruct

Status: draft · 2026-12-20 · lane `CORE`
Companions: [tasks/](./tasks/) · [prd-repo.md](./prd-repo.md) · `docs/` (site)

## 1. The shape of the thing

Two products, one repo.

**The components** are sixteen npm packages under `@creadev.org/*`. Each is a
la-carte: `npm install @creadev.org/cache` and you have a cache, with no
appstruct anywhere in the dependency tree. A component may depend on another
component — `sandbox` needs `qos`, `escrow` needs `qos`, `framework` needs all
fifteen — and that is the whole of the coupling. Components compose into
schemas; they never compose into appstruct.

**appstruct** is the top-level npm package that assembles and manages them, and
anything else a project wants to register. It owns the CLI, the schema
resolver, the pack format, the runtime server and the sidecar. It is a manager,
not a meta-package: installing `appstruct` must not hand you sixteen components
you did not ask for, and no component may ever import it.

The rule that keeps this honest: **a component is a product, a schema is a
decision, appstruct is the thing that reads decisions.**

## 2. Three rings

| Ring | Lives in | What it is | Depends on |
|---|---|---|---|
| 1. Components | `lib/<name>/` | Standalone packages, published individually | Other components only |
| 2. Composition | `schemas/`, `packs/` | Declarations of which components, in what order, with what config | Components |
| 3. Extension | `adapters/`, `connectors/`, `services/`, `srv/`, `sidecar/` | How appstruct talks to the world and hosts code it did not write | appstruct |

Ring 1 must be useful with ring 2 and 3 deleted. That is the test: `git rm -r
schemas adapters connectors services srv sidecar && npm install
@creadev.org/cache` still works, because npm never sees this repo.

## 3. The layer law

Borrowed from `pipestruct`, where a gate already enforces it. The law is about
*who is allowed to touch the world*:

| Layer | May | May not | Why |
|---|---|---|---|
| `adapters/` | Translate one shape into another, pure | Dial, read a file, schedule, import `node:net`/`node:fs`/`node:timers`/`node:child_process` | Translation is testable without a network; the moment it dials it stops being a translation |
| `connectors/` | Shape a request and hand it to an injected transport — the only layer that dials | Open a socket itself, read a credential off disk, keep one between calls, schedule | One place to audit egress, one place to inject a fake |
| `services/` | Hold state across events | Dial directly (call a connector), translate (call an adapter) | State belongs here precisely because the other two layers refuse it |
| `srv/` | Assemble services into a running process | Contain business logic that belongs in a component | The server is wiring |
| `sidecar/` | Run code appstruct did not write, out of process | Be trusted by default | Third-party code is not first-party code |
| `lib/` | Anything — it is the product | Import appstruct, import a sibling's internals | `network` dials and `server` serves on purpose; the law applies to *our* extension layers, not to the components' own job |

The law is enforced, not documented: `appstruct check` fails a tree whose
adapters import `node:fs`, or whose connectors schedule. A rule that only lives
in a README is a suggestion.

## 4. The component contract

A package qualifies as a component when all of this is true. `appstruct check
--components` verifies it, and the per-package gates already cover most of it.

| Requirement | Why |
|---|---|
| `@creadev.org/<name>`, published individually | a-la-carte is the product |
| ESM with types; CJS where it already exists | `require()` still happens |
| Tarball carries `dist/` and docs, never `src/` or tests | the last publish shipped compiled tests; `release:check` refuses it now |
| A dated `CHANGELOG` receipt matching the version | the release lane reads it |
| Tests that can fail | `sandbox` shipped `expect(true).toBe(true)` for months |
| `README.md` with crosslinks, `AGENTS.md`, `DEPLOY.md`, `labs/prd-<name>.md` | a component renders as its own repo |
| Declared `@creadev.org/*` dependencies at the range it was tested against | `framework` listed two of fifteen |
| No import of `appstruct` | the dependency arrow only ever points up |
| No reading of a sibling's `src/` | the published surface is the contract |

## 5. Composition: schemas

A schema is data, not code. It names components, binds them to roles, and
carries config. It resolves to a graph, never to a `require` of appstruct.

```json
{
  "$schema": "https://appstruct.creadev.org/schemas/schema-1.json",
  "name": "edge-api",
  "components": [
    { "use": "@creadev.org/server",   "as": "http" },
    { "use": "@creadev.org/security", "as": "guard", "config": { "cors": { "origins": ["https://creadev.org"] } } },
    { "use": "@creadev.org/network",  "as": "egress", "config": { "allow": ["api.creadev.org"] } }
  ],
  "bind": [{ "http.rateLimit": "guard.createWaf" }]
}
```

Three rules the resolver enforces:

1. **Namespaces are explicit.** `as` is mandatory. The family already collides
   on five names (`get`, `getStatus`, `withRetry`, `withTimeout`,
   `CircuitBreaker`); a schema that binds two components to one name is refused
   at resolve time, not at runtime.
2. **Config is validated against the component's own types.** A typo in a key
   is a resolve error. *Not wired:* the resolver carries config as data and
   refuses a non-object; typed validation needs the component's declarations
   (T050-CORE-Y23MM).
3. **Version ranges are resolved once and locked.** `appstruct lock` writes the
   graph; `appstruct run` uses the lock, never re-resolves. *Not wired:* T047.

Rule 1 is implemented (`services/resolver.js`, `appstruct resolve`), and
`appstruct check` runs it over every schema so a broken schema fails CI. The
resolver is pure: it takes what the caller knows about each component, which is
what keeps it inside the layer law and lets the hostile cases be tested without
a filesystem.

## 6. Registry and third parties

*Sidecar, implemented (T043/T044):* one JSON-RPC 2.0 protocol, newline-framed,
on stdio (default) and loopback HTTP (opt-in, bearer token, `GET /health`). The
protocol is pure and the streams are arguments, so the wire is tested without a
process - except the one test that spawns a real child, which is the only way to
prove the lifecycle. `-32603` carries the message and never the stack: a stack
trace is a map of the host. What is still missing is T046: a method allowlist
and per-method capability checks inside the child.

`appstruct.json` at a project root is the whole registry:

```json
{
  "components": ["@creadev.org/cache@^0.3.1", "./vendor/acme-audit", "git+https://github.com/acme/audit#v1"],
  "registries": ["https://registry.npmjs.org", "https://appstruct.creadev.org/registry.json"],
  "trust": { "untrusted": ["*"] }
}
```

Resolution order: local path, then npm spec, then pack, then a registry entry.
Every source produces the same shape — a directory with a `package.json` and a
`dist/` — so the resolver does not care where a component came from.

**Trust tiers**, because "someone else's lib" is the point of this section:

| Tier | How it earns it | How it runs |
|---|---|---|
| first-party | published from this repo | in process |
| verified | in a registry we sign, with a receipt | in process, with a capability check |
| untrusted | everything else | **sidecar only** |

An untrusted component never gets a socket, a file handle or a clock without
asking. That is what `sidecar/` is for, and it is why the sidecar is a process
boundary rather than a sandbox object in the same heap.

## 7. CLI surface

| Command | Does | State |
|---|---|---|
| `appstruct check` | The layer law, the component contract, the schema bindings | **shipped 0.1.0** |
| `appstruct list` | Every declared package, its version and its tag | **shipped 0.1.0** |
| `appstruct init` | Write `appstruct.json` and a first schema | T002 |
| `appstruct add <spec>` | Resolve, verify the component contract, record it | T002 |
| `appstruct lock` / `run` | Freeze the graph / start the assembled server | T002, T003 |
| `appstruct pack` / `publish` | Build a distributable pack | T003 |
| `appstruct doctor` | Environment, versions, drift, the release lane | T003 |

`appstruct check` is the gate, and `npm run check` runs it after the coreforge
gates so CI enforces it. Everything else is convenience, and none of it is worth
shipping before the gate is trustworthy.

## 8. Each component renders as its own repo

`lib/<name>/` is a repo root that happens to live in a monorepo. It carries
what a repo carries:

```
lib/<name>/
  README.md      crosslinks: creadev.org, appstruct.creadev.org, docs site, npm
  AGENTS.md      how to work in this package
  DEPLOY.md      how this package ships
  CHANGELOG.md   the receipt the lane reads
  SECURITY.md    where components that guard things say so
  labs/
    prd-<name>.md  what it is for, what it refuses to do
  src/, docs/, dist/, package.json, tsconfig.json
```

`appstruct check --components` refuses a package missing any of them. The same
generator that writes the root docs writes these, so a new component arrives
with a repo, not a directory.

## 9. Non-goals

- **appstruct will not re-export components.** That was `framework`'s job and
  it could not compile; appstruct assembles, it does not flatten.
- **No component may depend on appstruct.** If one needs assembly, it is a
  schema, not a component.
- **No vendored forks.** A fix goes upstream or into an adapter.
- **The site is not the product.** `web/` and `docs/` present the components;
  deleting them changes nothing about what npm installs.

## 10. Decisions

Settled 2026-12-20.

1. **`framework` is retired.** It re-exported fifteen packages behind five
   colliding names and could not compile. Nothing depended on it. Its value —
   one import, every component — is `schemas/everything.json`: a namespace is
   now declared rather than compiled. The collision list moved to §5, where the
   resolver enforces it.
2. **Sidecar: stdio by default, HTTP opt-in.** One protocol, two transports.
   stdio is the default because it needs no port, no listener and no cleanup —
   the sidecar dies with its parent. Loopback HTTP exists for the case the host
   wants to observe or attach to a sidecar it did not start. `sidecar/` states
   both; the transport is an implementation detail of the boundary, not of the
   protocol.
3. **Versions: one per component, plus a master.** Each component moves on its
   own clock (`@creadev.org/cache@0.3.1`), and appstruct carries its own
   (`v0.1.0`). Bumping one component triggers nothing else. Coreforge 1.10
   already models this: `release.packages` declares every package dir, a tag
   resolves to exactly one package, `{ dir: '.' }` is the root and keeps the
   `v<version>` shape, and the lane refuses a tag that names two.
   `appstruct list` prints the whole mapping.

   Note: `coreforge sync` does not re-render the publish lane. `coreforge
   publish declare` does, and `publish declare --check` is the drift check.

4. **Version trajectory.** appstruct is `0.1.0` and the first manual npm publish
   is `0.9.0` - the version at which the manager actually manages (resolver,
   sidecar, CLI). Components are unaffected by that number and keep their own.
   Nothing bumps appstruct until the resolver and the sidecar land; a version
   that outruns the features is a claim, not a release.

5. **`db` and `payments` are two concerns, and the arrow between them runs
   one way.** They intertwine at the persistence boundary, not in their logic:
   payments knows a payment's state machine, its invariants and its provider;
   it knows nothing about connections. So:

   | Owner | What it owns |
   |---|---|
   | `payments` | the model: state machine, money in integer minor units, the provider port, the store port |
   | `db` | the mechanism: connections, pooling, transactions, statements. It never learns what a payment is |
   | the app | the schema: it writes the DDL and owns the files. `db/migrate` applies them, which is mechanism; the decision about what a table means stays with the app |

   `payments` ships the DDL as data (`schema.sql`), never auto-applied. A library
   that migrates your production database on upgrade is a dependency you cannot
   roll back, and two products (Gistory, railyard) will want different
   reconciliation columns on the same tables.

   The single permitted arrow is a separate entry point,
   `@creadev.org/payments/store` -> `@creadev.org/db`. Core `payments` imports
   neither `db` nor a driver, which is what keeps it runnable where `db` cannot
   go: tests, an edge runtime, or a hosted ledger.

   What replaces "payments owns the tables" as the correctness story is a
   **conformance suite**: any store must pass the same cases - an idempotency
   key that races is rejected, the ledger is append-only, ordering holds under
   concurrent writers. Invariants live in the port's contract, where every
   implementation inherits them, rather than in one implementation's schema,
   where only that one does.

   More than one product uses `payments`, and possibly many. That makes the
   store port a public contract, versioned separately from the provider port:
   additions are minor, and a change to what an existing method means is major
   and needs a conformance case that fails on the old implementation. The suite
   ships with the port, so the tenth store inherits the invariants instead of
   rediscovering them.

## 11. Still open

1. **Where the registry lives.** A static JSON on `appstruct.creadev.org` is
   enough to start and has no runtime; signing is the part that matters.
2. **A deprecation path.** If `security` or `qos` ever need a shape that breaks
   callers, the intended route is a shim published under the old name, with the
   new implementation behind it — `backstruct` is the candidate, not on npm yet.
   Until then: additive changes only, and a changed return type is a release
   note item.
