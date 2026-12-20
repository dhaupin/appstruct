# srv

Assembly. `srv` turns a resolved schema into a running process: it builds the
services, injects the transports, and starts listening. It contains no domain
logic — if a rule matters, it lives in a component or a service, not here.

`appstruct check` refuses `srv` importing `node:child_process`; spawning belongs
to `sidecar/`, which is the only layer allowed to start another process.

See [prd-appstruct.md §3](../labs/prd-appstruct.md).
