# sidecar

The boundary for code we did not write. A third-party component runs here, out
of process, with nothing but the calls we hand it — no ambient filesystem, no
ambient network, no inherited environment.

Two transports, one protocol:

| Transport | When |
|---|---|
| **stdio JSON-RPC** (default) | the normal case: no port, no listener, dies with the parent |
| **HTTP loopback** (opt-in) | when the host wants to observe or attach to a sidecar it did not start |

The sidecar is a process boundary, not a sandbox object in the same heap. That
is the whole point: an untrusted component that can read `process.env` from
inside our process is not contained at all.

See [prd-appstruct.md §6](../labs/prd-appstruct.md).
