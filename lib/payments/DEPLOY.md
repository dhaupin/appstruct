# DEPLOY — @creadev.org/payments

Ships on its own, with no dependencies: `npm install @creadev.org/payments`
pulls this package and nothing else.

## How it ships

1. A version bump with a dated receipt in `CHANGELOG.md`.
2. A tag `payments@<version>`.
3. The `publish.yml` workflow builds in dependency order, then publishes with
   npm trusted publishing (OIDC).

## Not a runtime concern

`schema.sql` is shipped as a file and never executed. The host applies it.
