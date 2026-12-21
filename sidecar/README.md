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

## The protocol

JSON-RPC 2.0, one message per line, on both transports. Same methods, same
errors, same framing - the transport is how you reach it, not what it is.

| File | What |
|---|---|
| `protocol.js` | the wire: framing, validation, error codes. Pure - no stream, no socket |
| `stdio.js` | `serveStdio({ input, output, handlers })` - streams are arguments, so a test needs no process |
| `http.js` | `serveHttp({ handlers, token })` - loopback only, ephemeral port |
| `client.js` | `stdioClient` (spawns) and `httpClient` (attaches) |

```js
import { serveStdio } from './sidecar/stdio.js'

serveStdio({
  input: process.stdin,
  output: process.stdout,
  handlers: { 'qos.retry': (params) => retry(params.fn, params.options) },
})
```

## Trust tiers

A process boundary contains a crash and a stray `process.env` read. It does not
by itself say *which* methods this sidecar may call, or how much of the machine
one request may take. That is the second half:

```js
const handle = createHandler(
  {
    ping: () => 'pong',
    'files.read': { capabilities: ['fs:read'], handler: ({ path }) => read(path) },
  },
  {
    granted: ['fs:read'],              // what this sidecar was started with
    limits: { maxConcurrent: 4, timeoutMs: 5_000 },
  },
)
```

| Tier | Gate |
|---|---|
| first party, in process | nothing: it is our code |
| verified, in process | a capability check before the call |
| untrusted | the sidecar, and only the sidecar |

| Refusal | Code | Meaning |
|---|---|---|
| method not registered | `-32601` | registering a method *is* the allowlist |
| capability not granted | `-32001` | the handler never ran; `data.missing` lists what to grant |
| concurrency exhausted | `-32002` | `data.maxConcurrent` says the ceiling |
| handler over its deadline | `-32003` | `context.signal` is aborted first |

A capability typo is refused when the handler is built, not when a request
arrives: a gate that silently never opens is worse than one that fails loudly.

The timeout frees the caller, not the CPU. A promise has no kill, so a handler
that ignores `context.signal` keeps running; the deadline stops it holding a
slot, and `maxConcurrent` stops it taking every slot. Memory and CPU ceilings
are the spawner's business (`stdioClient` owns `execArgv`), because they are
process flags and not something a message handler can promise.

| Behaviour | Rule |
|---|---|
| a request | `{ "jsonrpc": "2.0", "id": 1, "method": "x", "params": {} }` -> one response, same id |
| a notification | no `id` -> no response. Over HTTP: `204` |
| parse failure | `-32700`, and the conversation stays open |
| unknown method | `-32601`. A `Map` lookup, so `__proto__` is a miss, not a walk |
| a throwing handler | `-32603` with the message and **no stack** - a stack maps the host |
| a frame | one JSON object per line, ceiling 1 MiB (`maxFrame`). A peer that never sends a newline is a memory leak |
| HTTP surface | `POST /` carries JSON-RPC, `GET /health` answers. Everything else is `404` |
| HTTP binding | loopback only; `serveHttp` **throws** for any other host. A public listener that runs third-party code is a remote execution service, not a sidecar |
| HTTP auth | optional bearer token, compared with `timingSafeEqual`. Loopback is not a trust boundary on a shared machine |
| ordering | serial. One pipe carries one conversation, and an out-of-order answer is indistinguishable from a wrong one |
| lifecycle | `stdioClient` kills the child on host exit, and `close()` reaps it |

What it does **not** do yet: no method allowlist beyond what `handlers` holds, no
per-method capability check, no resource limits inside the child. Those are T046
(trust tiers), and they are the difference between a boundary and a sandbox.

See [prd-appstruct.md §6](../labs/prd-appstruct.md).
