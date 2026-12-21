---
permalink: /
layout: default
title: creadev-config docs
description: Values resolved in a fixed order - runtime, defaults, environment - with the environment read as strings and never coerced.
nav_order: 1
---

# creadev-config docs

`@creadev.org/config` resolves a key from three places in a fixed order and
returns a default when none of them has it. That is the whole package: no schema,
no validation, no coercion.

```bash
npm install @creadev.org/config
```

The [README](https://github.com/dhaupin/appstruct/tree/main/lib/config#readme)
carries install and the three calls. This page carries the precedence, because
that is where a surprising value comes from.

## Precedence

`get(key, fallback?)` answers from the first of these that has the key:

| Order | Source | Written by |
| --- | --- | --- |
| 1 | runtime values | `set(key, value)` |
| 2 | `defaults` passed to `createConfig` | the host, at construction |
| 3 | `process.env.<PREFIX>_<KEY>` | the environment, upper-cased |
| 4 | the `fallback` argument | the caller, at the call site |

The prefix is `CREADEV` unless you pass one, so `get('databaseUrl')` reads
`CREADEV_DATABASEURL`. The name is upper-cased, not split: `databaseUrl` becomes
`DATABASEURL`, and `DATABASE_URL` would need the key spelled `database_url`.

## The environment is a string

An environment variable is text, and this package does not convert it. `get` is
typed, not validated: `get<number>('port')` returns `"8080"` when the value came
from the environment, and `8080` when it came from `set` or `defaults`.

Parse at the boundary, in one place, with a real check:

```typescript
const raw = config.get<string>('port') ?? '3000';
const port = Number.parseInt(raw, 10);
if (!Number.isInteger(port)) throw new Error(`port is not a number: ${raw}`);
```

`has(key)` looks at runtime values and defaults only. A key that exists solely as
an environment variable is `false`, and `keys()` does not list it - so `has` is
"did someone declare this here", not "will `get` find something".

## The rest of the surface

`set`, `get`, `has`, `delete`, `keys`, `all`, `reset`. `reset()` clears runtime
values and leaves defaults and the environment alone, which makes it the right
call between tests. `all()` resolves every known key, and like `has` it knows only
about the keys someone declared.

`getDefault()` returns the module-level instance that `get` and `set` use; the
instance you built is the one to pass around.
