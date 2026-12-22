# PRD — @creadev.org/security

Status: 0.5.1 · 2026-12-21 · lane `SECURITY`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [SECURITY.md](../../labs/tasks/SECURITY.md)

## What it is for

The guards: path and URL sanitizers, a request firewall, rate limiting, CORS allowlists, CSP, and validation for the shapes the family passes around.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`FORWARDED_IP_HEADERS`, `MAX_GLOB_LENGTH`, `MAX_PATTERN_LENGTH`, `MAX_REPEAT`, `RateLimiter`, `SECURITY_ACTIVE_AREAS`, `UnsafePatternError`, `buildCorsHeaders`, `compilePattern`, `createFirewall`, `createRateLimiter`, `createWaf`, `debounce`, `firewall`, `getClientIP`, `getCsp`, `getSecurityHeaders`, `globToRegExp`, `isAreaActive`, `isSafePattern`, `memoryRateLimitStore`, `parseRepoFullName`, `rafThrottle`, `safeBranchName`, `sanitize`, `sanitizeFilename`, `sanitizeHtml`, `sanitizeInput`, `sanitizeJson`, `sanitizePath`, `sanitizeQueryParam`, `sanitizeRepoName`, `sanitizeText`, `sanitizeUrl`, `secureValidators`, `securityConfig`, `throttle`, `validateBranchName`, `validateCommitMessage`, `validateFilePath`, `validateFilePaths`, `validateFilterExpression`, `validatePattern`, `validateRepoFullName`, `validateSHA`, `validateShortSHA`, `validateUUID`, `validateUUIDs`

123 test(s).

## Depends on

- `@creadev.org/db`

## What it refuses to do

- Being optional at the edge: a sanitizer that returns `null` must be handled.
- Trusting proxy headers without a trusted proxy.
- Weakening a check to make a caller pass — fix the caller.
- Compiling an operator-supplied pattern blind: `validatePattern` refuses the shapes that backtrack exponentially, and the opt-in still cannot accept an unparseable or over-long one.

## Open work

- **keep a hostile-input test per sanitizer** — Every new sanitizer ships with a bypass attempt, not a happy path.
- **`AMBIGUOUS_ALTERNATION` is literal-only** — The scan compares alternatives as text, so `(a[0-9]|a1)+` passes it. Widening it means a real parser, not a longer regex; until then the ceiling on input length is the second line of defence.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
