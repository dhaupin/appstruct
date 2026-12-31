---
permalink: sanitize/
layout: default
title: Sanitizers and WAF
description: "Paths, URLs, filenames, HTML, headers, and the WAF - what each sanitizer returns and where it refuses."
nav_order: 4
---

# Sanitizers and WAF

## Paths

`sanitizePath` returns `null` for absolute paths, Windows drives, `..`, and
anything outside `[A-Za-z0-9_./-]`. `sanitizeRepoName` rejects `.` and `..`
and allows GitHub-style names up to 100 chars.

## URLs

`sanitizeUrl` allowlists `http:`, `https:`, `mailto:`, and `tel:`. Relative
paths are returned unchanged. `javascript:`, `data:`, `vbscript:`, `file:`,
unknown schemes, and `//host` return `null`. A control character anywhere in the
value also returns `null`: the URL parser deletes a tab and percent-encodes the
rest, so `a\0b` would leave as `a%00b` - a truncation payload that arrives at the
server intact - and a relative path would keep the NUL itself.

## Filenames

`sanitizeFilename` takes the basename, collapses `..`, strips leading dots and
control characters, turns whitespace into `-`, and keeps `[A-Za-z0-9._-]`.
`my file.txt` becomes `my-file.txt`; `../../etc/passwd` becomes `passwd`.

## HTML

`sanitizeHtml` uses the supplied DOMPurify instance when present. The fallback
removes script/iframe/object/embed/style/link/meta elements, inline `on*`
handlers, and dangerous `href`/`src` protocols. It is not a replacement for
DOMPurify on untrusted HTML.

## WAF

`createWaf({ maxBodySize })` checks `Content-Length` and query patterns. A
missing `Content-Length` is allowed; a negative, non-numeric, or oversized
value is rejected.

## Headers and client IP

`getCsp()` defaults every directive to `'self'`: no `'unsafe-inline'`, no
application host, and no localhost in `connect-src`. Add what the app needs at
the call site.

`getClientIP()` reads `CF-Connecting-IP` and nothing else by default, because a
Cloudflare edge strips inbound copies and everything else is client-controlled.
A proxy you control can be named explicitly, which is an assertion that it
overwrites the header:

```ts
getClientIP(headers, { headers: ['CF-Connecting-IP', ...FORWARDED_IP_HEADERS] });
```

A value that is not shaped like an address is refused rather than returned.

`getSecurityHeaders()` does not send `X-XSS-Protection`. The legacy auditor it
switches on has its own bugs, and the browsers that ship it honour CSP.

## Hardening in 0.3.4

`sanitizeUrl` rejects URL credentials and control characters, and preserves
path spaces as `%20`;
`sanitizeFilename` prefixes Windows reserved stems; `sanitize('header')`
strips CRLF and `sanitizeText` drops bidi controls; `createWaf` is stateless,
decodes queries before matching, and matches any `on*=` handler; the CSP adds
`object-src 'none'`, `base-uri 'self'`, and `form-action 'self'`.
