# PRD — @creadev.org/security

Status: 0.3.4 · 2026-12-21 · lane `SECURITY`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [SECURITY.md](../../labs/tasks/SECURITY.md)

## What it is for

The guards: path and URL sanitizers, a request firewall, rate limiting, CORS allowlists, CSP, and validation for the shapes the family passes around.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`RateLimiter`, `SECURITY_ACTIVE_AREAS`, `buildCorsHeaders`, `createFirewall`, `createWaf`, `debounce`, `firewall`, `getClientIP`, `getCsp`, `getSecurityHeaders`, `isAreaActive`, `parseRepoFullName`, `rafThrottle`, `safeBranchName`, `sanitize`, `sanitizeFilename`, `sanitizeHtml`, `sanitizeInput`, `sanitizeJson`, `sanitizePath`, `sanitizeQueryParam`, `sanitizeRepoName`, `sanitizeText`, `sanitizeUrl`, `secureValidators`, `securityConfig`, `throttle`, `validateBranchName`, `validateCommitMessage`, `validateFilePath`, `validateFilePaths`, `validateRepoFullName`, `validateSHA`, `validateShortSHA`, `validateUUID`, `validateUUIDs`

69 test(s).

## Depends on

- none

## What it refuses to do

- Being optional at the edge: a sanitizer that returns `null` must be handled.
- Trusting proxy headers without a trusted proxy.
- Weakening a check to make a caller pass — fix the caller.

## Open work

- **keep a hostile-input test per sanitizer** — Every new sanitizer ships with a bypass attempt, not a happy path.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
