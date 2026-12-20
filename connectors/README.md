# connectors

The only layer that dials. A connector shapes a request and hands it to the
transport the caller injected. It never opens a socket itself, never reads a
credential off disk, and never keeps one between calls.

A connector may not read a file and may not schedule. Holding state across
events is a `services/` job.

`appstruct check` refuses a connector that imports `node:fs`, `node:timers`,
`node:child_process` or `node:net` — the transport arrives as an argument, which
is also what makes a connector testable without a network.

See [prd-appstruct.md §3](../labs/prd-appstruct.md).
