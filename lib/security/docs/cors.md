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

- No `allowedOrigins` (or `*`) keeps the historical wildcard.
- An allowed origin is echoed back.
- A disallowed origin omits `Access-Control-Allow-Origin` entirely. Never
  return the literal `null` origin: sandboxed iframes have origin `null` and
  would be allowed to read the response.

## Caching

Responses that echo an allowlisted origin include `Vary: Origin`, so shared
caches do not serve one origin's CORS headers to another.
