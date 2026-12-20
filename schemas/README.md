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

See [prd-appstruct.md §5](../labs/prd-appstruct.md).
