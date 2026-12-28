---
permalink: cors/
layout: default
title: CORS
description: Origin allowlists, the null-origin rule, and why a disallowed origin gets no header at all rather than an echo.
nav_order: 6
---

# CORS

```ts
const headers = buildCorsHeaders(request, {
  allowedOrigins: 'https://app.example.com,https://staging.example.com',
});
```

- No `allowedOrigins` sends no `Access-Control-Allow-Origin` at all, so a
  browser on another origin cannot read the response. The wildcard is opt-in:
  `allowedOrigins: '*'`, or a list that contains `*`.
- An allowed origin is echoed back.
- A disallowed origin omits `Access-Control-Allow-Origin` entirely. Never
  return the literal `null` origin: sandboxed iframes have origin `null` and
  would be allowed to read the response.

## Why the default is closed

`*` on every response is what this helper did before 0.6.0, and it is what most
CORS middleware does by default. It means any page a user visits can read the
response to a request it can make, and nobody who mounted the helper without
thinking about origins ever decided that. The wildcard still exists; it has to
be written down.

## Caching

Every response built from an allowlist carries `Vary: Origin`, the refusal as
well as the echo. The header set depends on `Origin` on both branches, so a cache
that keys only on the URL would hand the allowlisted origin's answer, ACAO
included, to the next caller.
