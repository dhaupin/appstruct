---
permalink: /
layout: default
title: creadev-security docs
description: Shared security utilities for the Creadev family - rate limiting, sanitizers, a request firewall, CORS allowlists, and validation.
nav_order: 1
---

# creadev-security docs

`@creadev.org/security` is the security half of the Creadev libraries. It is
the code that sits between a request and your handler: a rate limiter, input
sanitizers, a request firewall, CORS allowlists, and validators for the
identifiers a repository deals in.

```bash
npm install @creadev.org/security
```

The root [README](https://github.com/dhaupin/appstruct/tree/main/lib/security#readme) carries
install and quick start. These pages carry the contracts: what each helper
promises, what it refuses, and which decisions stay with the caller.

| Page | Covers |
|---|---|
| [Trust model]({{ '/security/trust-model/' | relative_url }}) | What these helpers promise, and what they do not |
| [Firewall]({{ '/security/firewall/' | relative_url }}) | Threat detection, actions, custom patterns, whitelists |
| [Sanitizers and WAF]({{ '/security/sanitize/' | relative_url }}) | Paths, URLs, filenames, HTML, headers, client IP |
| [Rate limiting]({{ '/security/rate-limit/' | relative_url }}) | The per-key limiter and the throttle helpers |
| [CORS]({{ '/security/cors/' | relative_url }}) | Origin allowlists and the null-origin rule |
| [Validation]({{ '/security/validation/' | relative_url }}) | UUID, branch, path, SHA, repo name, commit message |
| [Pattern safety]({{ '/security/regex-safety/' | relative_url }}) | Operator-supplied regular expressions, and the shapes that become an outage |

Exports are additive across minor versions. A changed return type is a release
note item, because a caller that read `string` and now gets `string | null` has
a bug whether or not the type checker noticed.
