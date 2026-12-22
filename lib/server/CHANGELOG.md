# Changelog

## [Unreleased]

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
