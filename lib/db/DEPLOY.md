# DEPLOY — @creadev.org/db

Ships on its own. `npm install @creadev.org/db` pulls this package and nothing
else — there are no dependencies to pull.

## How it ships

1. A version bump with a dated receipt in `CHANGELOG.md` (`## [0.1.0] - YYYY-MM-DD`).
2. A tag `db@<version>`.
3. The `publish.yml` workflow builds every declared package in dependency order,
   then publishes with npm trusted publishing (OIDC).

## Runtime needs

None beyond a driver the host supplies. No environment variables, no files, no
network of its own.
