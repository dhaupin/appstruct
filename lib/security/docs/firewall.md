---
permalink: firewall/
layout: default
title: Firewall
description: Threat detection, the action model, custom patterns, and the whitelist rules that keep a pattern from being a bypass.
nav_order: 3
---

# Firewall

`createFirewall(config)` returns an isolated instance. The exported `firewall`
is the shared instance; it reads `securityConfig` on every call, so
`securityConfig.setConfig()` takes effect immediately.

## Actions

| `threatAction` | Behaviour |
|---|---|
| `block` (default) | Any detected threat returns `safe: false`, `action: "blocked"`, and the original text. |
| `sanitize` | Critical/high threats block. Medium/low threats return sanitized text with `action: "sanitized"`. |
| `log` | Threats are logged and returned with `action: "log"`; the text is not rewritten. |

## Whitelist

`whitelist` entries are exact matches against the whole input. Do not use a
prefix or substring: `"allowed"` does not whitelist `"allowed<script>..."`.

## Custom patterns

`customPatterns` are merged with the defaults. The shared `firewall` reads them
from `securityConfig` per call; `createFirewall` instances keep their own list
and can add more with `addPattern()`.

## URLs and filenames

`sanitizeUrl` returns `null` for dangerous or unknown schemes and for
protocol-relative URLs, including the forms a browser reads as one: `//host`,
`/\host`, `\/host`, and `&sol;&sol;host` inside an attribute. A relative value
comes back with its slashes normalised, so what the caller emits is what the
browser parses.

`sanitizeFilename` returns a basename-only ASCII name of at most 255 characters
that does not end in a dot or a hyphen; it is not a path sanitizer. Use
`sanitizePath` for paths.
