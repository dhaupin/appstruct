# adapters

Translation only. An adapter turns one shape into another and holds nothing.

An adapter may not dial, may not read a file, may not schedule. If it needs any
of those, the work belongs in `connectors/` or `services/`, and the adapter
should call into it instead of doing it.

`appstruct check` refuses an adapter that imports `node:net`, `node:fs`,
`node:timers` or `node:child_process`. A rule that lives only in a README is a
suggestion; this one is a gate.

See [prd-appstruct.md §3](../labs/prd-appstruct.md).
