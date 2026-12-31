# Changelog

All notable changes to `@creadev.org/security` are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- `sanitizeUrl` refused a control character in the value instead of laundering
  it. The URL parser deletes a tab or a newline and percent-encodes the rest, so
  `https://good/a\0b` came back as `https://good/a%00b` - a truncation payload
  that reaches the server intact - and a relative path came back holding the NUL
  itself. Both are `null` now; `trim()` still removes the ones at either end.

## [0.6.0] - 2026-12-28

`buildCorsHeaders` no longer sends a wildcard nobody asked for.

- With no `allowedOrigins`, the response carries no `Access-Control-Allow-Origin`
  at all. It used to send `*`, which lets any page a user visits read the
  response to a request it can make. `allowedOrigins: '*'`, or a list containing
  `*`, is the explicit opt-in and behaves exactly as before.
- An empty allowlist (`''`, whitespace, `[]`) is treated as no allowlist rather
  than as an allowlist that matches nothing; both send no origin, and only the
  second sent `Vary`.
- The header set no longer depends on `Origin` when there is no allowlist, so
  those responses do not send `Vary: Origin`.

This is a behaviour change, which is why the minor version moves: a caller that
omitted `allowedOrigins` and relied on the wildcard has to say `'*'`. Nothing in
the family did - the only caller is `@creadev.org/server`'s `cors()`, which is
closed by default in its own 0.6.0.

## [0.5.2] - 2026-12-28

Five answers that were right for the string and wrong for what a browser or a
cache does with it.

- **`sanitizeUrl` let a backslash through as an authority.** A browser reads `\`
  as `/` in an http(s) URL, so `sanitizeUrl('/\\evil.com')` returned a value that
  resolves to `https://evil.com/` - the same primitive the function already
  rejects as `//evil.com`. The `//` check now runs on the string the browser will
  parse, and a relative URL is returned with its slashes normalised.
- **`sanitizeHtml`'s fallback kept a named-entity scheme.** `href="javascript&colon;…"`
  is `javascript:` to the parser; only numeric references were decoded. The
  decoder now handles the named references that can assemble a scheme or an
  authority (`colon`, `Tab`, `NewLine`, `sol`, `bsol`, `period`, `amp`) in the
  same single pass, so `&#38;colon;` still decodes once and stays inert.
- **A protocol-relative attribute value survived the fallback.** `&sol;&sol;host`
  and `\\host` are `//host` to the parser and now become `href="#"`.
- **`sanitizeFilename` could return a name ending in a dot.** The 255-character
  cap ran after the trailing-dot trim, so a cut could restore one, and Windows
  drops it - two names, one file.
- **`buildCorsHeaders` sent no `Vary` on the refusal.** The header set depends on
  `Origin` on both branches, so a shared cache keyed on the URL could hand the
  allowlisted origin's answer, ACAO included, to the next caller.
- **The WAF read a parameter name as an event handler.** `on\w+=` matched
  anywhere, so `?online=1`, `?only=x` and `?once=true` were blocked as XSS. The
  handler pattern now needs the delimiter it has in markup and is tested against
  parameter values; `<img onerror=1>` is still blocked.
- `CorsOptions.allowedOrigins` is typed `string | string[]`, which it has always
  accepted.

## [0.5.1] - 2026-12-22

The D1 binding types come from `@creadev.org/db/d1` instead of being declared
here. This package and `payments/store-d1` had two copies of the same shape, and
they had drifted: `success` was required here and optional there, `run()` was
generic here and not there.

- `D1Database`, `D1PreparedStatement` and `D1Result` are re-exported, so an
  import of `rate-limit-d1` is unchanged.
- New dependency on `@creadev.org/db` (types only at this call site).
- `tsconfig.cjs.json` no longer sets `baseUrl`: TypeScript 7 removed it, and
  `paths` resolve against the config's directory without one since 4.1. This
  package pins TypeScript 7, so the old form was a build failure waiting for the
  next `npm run build`.
- The publish gate builds the workspace before this package. The old script
  built only `security`, so a clean tag checkout had no `@creadev.org/db` dist
  and `npm publish` failed before it reached the registry.


## [0.5.0] - 2026-12-22

`@creadev.org/security/rate-limit-d1`: the D1 `RateLimitStore` that every edge
consumer was rewriting, with the four rules those rewrites kept rediscovering.

- `createD1RateLimitStore(db)` - one upsert with a `CASE` on `window_start`, so
  two isolates cannot both read `0` and both admit. Two concurrent `increment`
  calls on one key return 1 and 2, never 1 and 1.
- A stored `window_start` in the future is treated as absent, because a PoP can
  be seconds ahead of the clock that is asking.
- `read` reports the row for the requested window or `null`; `reset` deletes.
- `RATE_LIMIT_DDL` as data, never applied on construction.
- `pruneRateLimits(db, before)` for a sampled sweep, not a per-request delete. A
  window ending exactly at the cutoff is kept.
- The database is typed structurally, so no `@cloudflare/workers-types`. Policy
  stays in `createRateLimiter`; the store only counts. No scopes, endpoint names
  or breaker state in the package.
- Tests run on real SQLite through `node:sqlite`: 15 cases, no network.

The standalone `creadev-security` repository was folded into this monorepo and
deleted, so its links are gone.

- The `compare` and `releases/tag` link definitions at the foot of this file
  pointed at `github.com/dhaupin/creadev-security`, which now returns 404. They
  are removed; the entries above keep their dates and their text.
- The package docs render at https://docs.creadev.org/appstruct/security/ - the
  old `docs.creadev.org/creadev-security` address is a 404. The 0.4.0 note below
  recorded the site as it stood then; the address in it is historical, not
  current.

## [0.4.0] - 2026-12-22

Edge defaults, and a limiter that can be a budget across instances.

- `getClientIP` reads `CF-Connecting-IP` only. `X-Forwarded-For`, `X-Real-IP` and
  `True-Client-IP` are client-controlled unless your own proxy overwrites them,
  so they are an opt-in: `getClientIP(headers, { headers: [...] })`, with
  `FORWARDED_IP_HEADERS` exported for the call site that means it. A value that
  is not shaped like an address is refused instead of returned.
- `getCsp()` no longer defaults to `'unsafe-inline'` in `style-src`, and no
  longer defaults `connect-src` to an application host. Every directive starts
  at `'self'`; callers add what the app needs.
- `getSecurityHeaders()` no longer sends `X-XSS-Protection`. The legacy auditor
  has its own XSS bugs and the browsers that ship it honour CSP.
- `createRateLimiter({ store })`: the same policy over a `RateLimitStore`, so a
  D1, Redis or Durable Object store enforces one budget across instances.
  `memoryRateLimitStore()` is the reference store and the right one for a test.
  Windows are aligned to `windowStart` so instances agree without coordinating.
- `RateLimiter` is unchanged and is documented as per-process: it is not an
  abuse boundary behind more than one instance or across a restart.

Breaking: a caller that relied on the old `getClientIP` reading
`X-Forwarded-For`, on the old CSP default, or on `X-XSS-Protection` has to say
so now. Each is a one-line change at the call site.


### Added

- `regex-safety`: `validatePattern`, `compilePattern`, `isSafePattern`,
  `globToRegExp`, `validateFilterExpression`, `UnsafePatternError` and the three
  ceilings. An operator-supplied pattern is refused at load when it can backtrack
  exponentially (`(a+)+`, `(a|aa)+`, `(a)\1`), with the rule that fired on the
  error; `{ unsafe: true }` is the only way to compile one knowingly, and it
  still cannot accept an unparseable or over-long pattern. Ported from vant's
  `lib/regex-safety.js`, where the same shapes stalled a pod's only thread.
- The `./regex-safety` subpath export.

## [0.3.7] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states what each sanitizer refuses and what the firewall
  matches, which the README's table cannot carry.

### Fixed

- The HTML fallback judged an attribute value against its literal text, so
  `java\nscript:` and `&#106;avascript:` were neutralised only by a partial match
  that left the tail of the payload behind as stray markup. It now decodes
  numeric references, drops the whitespace a browser drops, and replaces the
  whole value.


## [0.3.6] - 2026-12-21

Released from the appstruct monorepo, which is now this package's home.
The API is unchanged.

## [0.3.5] - 2026-12-21

### Added

- A docs site at https://docs.creadev.org/creadev-security: the Jekyll rig from
  `dhaupin/coreforge` (docs-only profile), with every page carrying frontmatter
  and a `docs/_data/nav.yml` entry.
- `npm run site:check` and `npm run site:doctor` (the coreforge gate battery over
  this tree), and `npm run site:sync` / `npm run site:sync:check` for the derived
  docs config.
- A "Use with Vant" page covering the VAF pod view and the Vant security chain.

### Changed

- `publish.yml` is generated by `coreforge publish declare` and publishes with
  npm trusted publishing (OIDC). The `NPM_TOKEN` flow is gone; the lane now
  packs, publishes, cuts the release, and verifies the served tarball.
- CI runs on `staging` as well as `main`, pins every action by SHA, and gates on
  `sync:check` and `check`.
- `prepublishOnly` runs the build, the tests, and `sync:check`.

### Fixed

- ESM and CommonJS entrypoints resolve every relative module; the package now ships a `dist/cjs` build with matching declarations.
- The published tarball excludes `src/`, tests, CI workflows, and repo-only config.

### Changed

- Development tooling is on Vitest 5.1.2 and TypeScript 7.1.2; CI uses Node 26 LTS and current GitHub Actions.

## [0.3.4] - 2026-12-16

### Security

- Threat matching resets `lastIndex` for custom `g`/`y` regexes, so a prior request cannot change the next verdict.
- `sanitize('header')` strips CRLF; `sanitizeText` also removes bidi controls.
- `sanitizeUrl` rejects credentials in the authority (`http://good@evil`) and preserves path spaces as `%20`.
- `sanitizeFilename` prefixes Windows reserved stems (`CON`, `PRN`, `AUX`, `NUL`, `COM1-9`, `LPT1-9`).
- The HTML fallback removes `svg`/`math`/`template`/form/embed tags, `\s/on*` handlers, `xlink:href`/`srcset`/`formaction`, and `style` payloads.
- The firewall honours `enabled: false` and coerces non-string input.
- `createWaf` is stateless, decodes query strings before matching, accepts `Content-Length` in any case, and matches any `on*=` handler.
- CORS responses that echo an allowlisted origin send `Vary: Origin`.
- Validation rejects trailing-slash branches, drive-letter paths, and trailing-dot or `.git` repo names.
- CSP adds `object-src 'none'`, `base-uri 'self'`, and `form-action 'self'`.

### Added

- 16 regression tests covering the fixes above.

### Changed

- `CHANGELOG.md` is now published with the package.

## [0.3.3] - 2026-12-16

### Fixed

- `sanitizeUrl` allowlists `http:`, `https:`, `mailto:`, and `tel:`; rejects `javascript:`, `data:`, `vbscript:`, `file:`, unknown schemes, protocol-relative URLs, and whitespace-padded schemes.
- `sanitizeFilename` keeps only the basename, strips traversal and leading dots, and normalizes whitespace.
- Whitelists are exact-match in both the default firewall and `createFirewall`.
- The default firewall delegates to `createFirewall`, so custom patterns and actions apply and configuration is read per call.
- CORS no longer echoes the literal `null` origin for a disallowed origin.
- The rate limiter validates `maxRequests`, handles a zero limit, unrefs its timer, and fixes the throttle/debounce helpers.
- Percent-encoded path traversal is rejected.
- `sanitizeHtml` escapes more characters, `getCsp` drops localhost, `createWaf` rejects negative content lengths, and repo-name/input validation is hardened.

### Added

- Documentation lane under `docs/`.

## [0.3.2] - 2026-12-16

### Added

- Export the `cors` helpers from the package root.

## [0.3.1] - 2026-12-16

### Added

- `cors` export.

### Fixed

- Validate the npm token before publishing.

## [0.1.0] - 2026-12-14

### Added

- Initial release: sanitizers, request firewall, rate limiter, CORS helpers, and input validation.

## [0.0.2] - 2026-12-14

### Added

- Early scaffolding.

## [0.0.1] - 2026-12-14

### Added

- Initial package skeleton.
