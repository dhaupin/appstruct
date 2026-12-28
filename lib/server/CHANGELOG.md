# Changelog

## [Unreleased]

## [0.6.0] - 2026-12-28

- `cors()` with no `origin` sends no `Access-Control-Allow-Origin`, so a browser
  on another origin cannot read the response. It used to send `*`. `origin: '*'`
  is the explicit opt-in. This follows `@creadev.org/security` 0.6.0, which made
  the wildcard opt-in at the builder, and the range moves to `^0.6.0`.

## [0.5.0] - 2026-12-22

The middleware stop being a second, weaker copy of `security`'s.

`cors()`, `helmet()` and `rateLimit()` now call `@creadev.org/security`:

- `cors()` uses `buildCorsHeaders`, so an allowlisted origin is matched exactly
  and gets `Vary: Origin`, and an origin that is not on the list gets **no**
  `Access-Control-Allow-Origin` header instead of an echo. `cors()` with no
  options still answers `*`: that is the old default, and changing a default is a
  release note, not a fix. New: `CorsMiddlewareOptions`.
- `helmet()` ships the CSP it never had (`getCsp`), from `security`'s defaults,
  with `object-src 'none'`, `base-uri 'self'` and `form-action 'self'`, and adds
  no CSP when `csp: false`. `X-XSS-Protection` is gone, which is `security`'s
  decision: the legacy auditor it enables has its own XSS bugs. New:
  `HelmetOptions`.
- `rateLimit()` uses `security`'s `RateLimiter` instead of an array it never
  bounded. The old one counted per path in a fresh entry per URL, so a scanner
  with a thousand paths kept a thousand arrays alive and one client got a fresh
  budget on every route. The new one counts per key with a window that resets and
  reports `Retry-After` on the refusal.

Breaking for callers, all of it deliberate:

- `rateLimit({ max, windowMs })` becomes
  `rateLimit({ maxRequests, windowMs, clientIpHeaders?, key? })`.
- `rateLimit()`'s middleware returns `Response | undefined` and counts per client
  IP by default. `X-Forwarded-For` is not trusted unless you name it in
  `clientIpHeaders`: a limiter keyed on a header the client writes has no limit.
  With no trusted header it falls back to the path.
- `cors()`'s header set is `security`'s, so the defaults for
  `Access-Control-Allow-Headers` and `-Methods` changed with it.

Tests: 15 in `index.test.ts`, replacing two `typeof` assertions. The hostile
cases are covered: an origin that is not on the allowlist, a forged
`X-Forwarded-For`, and a body that is not JSON.


## [0.4.0] - 2026-12-22

The transport lands, as the shape the runtimes actually call.

- `@creadev.org/server/fetch`: `createFetchHandler(app, { basePath? })` returns
  `(request, env, ctx) => Promise<Response>`, the Web Fetch signature Workers,
  Pages Functions, Bun and Deno use. It parses a JSON body, builds the query and
  params, and converts the package's plain response into a real one. A handler
  may also return a `Response` directly, which passes through untouched.
- Routing now matches `:params` in `handle()` as well as in the transport, and a
  path that exists for another method answers 405 with `Allow` instead of 404.
  A trailing slash is ignored.
- `OPTIONS` answers a preflight without invoking a handler. It sends `Allow`,
  and `Access-Control-Allow-Methods`/`-Headers` only when the request is a
  preflight. It never sends `Access-Control-Allow-Origin`: origin policy is
  `@creadev.org/security`'s decision, not the transport's.
- A handler that throws answers 500 with a fixed body. The message and stack are
  not echoed to the caller.
- No Node-only dependency: the transport uses `Request`, `Response` and `URL`,
  which every target runtime has.

`listen()` is unchanged and still opens nothing.

## [0.3.3] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states that listen() opens nothing, which the README's API
  table cannot carry.

## [0.3.2] - 2026-12-21

Released from the appstruct monorepo, which is now this package's home.

### Fixed

- The published tarball carries `dist/`. The cut before this one shipped without a
  build output, so `npm install @creadev.org/server` gave a package with no code in
  it. `prepublishOnly` now builds the workspace and runs the suite before any pack.

## [0.3.1] - 2026-05-11

Carried over from the standalone `creadev-server` repo. That release predates this home, so the entry records the version and the day it shipped, not a written account of it.
