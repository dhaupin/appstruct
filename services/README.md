# services

The only layer that holds state across events. A service may remember, queue,
retry and decide; it reaches the world through a connector and shapes data
through an adapter, rather than doing either itself.

`appstruct check` refuses a service that imports `node:fs` or
`node:child_process`. A service that needs either has found a connector's job.

See [prd-appstruct.md §3](../labs/prd-appstruct.md).
