# schemas

Composition, as data. A schema names components, binds each to a namespace with
`as`, and carries config. It resolves to a graph — never to a `require` of
appstruct, and never to a re-export of the components.

`as` is mandatory because the family collides: `get` (api, config),
`getStatus` (network, runtime), `withRetry`/`withTimeout`/`CircuitBreaker`
(network, qos). A schema binding two components to one name is refused at
resolve time.

`everything.json` is the retired `@creadev.org/framework`, as data: every
first-party component, one namespace each.

## Resolving

```
node bin/appstruct.js resolve              # everything.json
node bin/appstruct.js resolve edge-api.json --imports
```

The resolver is `services/resolver.js` and it is pure: it reads no file and
dials nothing, so the caller passes what it knows (`available`: name -> dir,
version, built) and gets back a graph or every reason it is not one. That is
what lets it live in `services/` under the layer law, and what makes the
hostile cases testable without a disk.

What it refuses, each with the fix:

| Refusal | Why |
|---|---|
| a component with no `as` | the family collides on five names; an implicit namespace is a runtime coin flip |
| one `as` bound twice | two components would shadow each other |
| the same component composed twice | it composes once; a second binding is a typo |
| `as` that is not an identifier, or is reserved | `import * as <as>` is a binding, not a string |
| a component that is not installed | the graph points at a directory that must exist |
| a component with no `dist/` | only when `requireBuilt` is set: `resolve` demands artifacts, `check` must pass on a fresh clone |
| `bind` naming an undeclared namespace | a typo in a wiring pair is a resolve error, not a runtime one |

`check` runs every schema through the structural half, so CI refuses a broken
schema on the commit that breaks it. `resolve` adds the artifact half.

Not wired yet: config is carried as data but not validated against the
component's types (T050-CORE-Y23MM), and `bind` member names are checked only
for their namespace (same task). `appstruct lock` (T047) is what freezes a
graph.

See [prd-appstruct.md §5](../labs/prd-appstruct.md).
