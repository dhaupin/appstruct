---
nav_order: 2
permalink: discussions/announcing-v1.0.0/
layout: default
title: Announcing appstruct v1.0.0
description: appstruct v1.0.0 - eighteen components published, documented and cut from one lane, with the README and the site agreeing on all three.
version: 1.0.0
---

# Announcing appstruct v1.0.0

The components are published, documented and cut from one lane. That is the
whole release: not a feature, a claim that survives a check.

```bash
npx appstruct@1.0.0 check
```

## What landed

**A docs page per component, owned by the package.** Eighteen pages live at
`lib/<name>/docs/index.md`, beside the code that has to keep them true, and
`coreforge sync` projects them into the one docs site. The README table had
lost db, payments and tasks; those three went first. Each page states what the
README's API table cannot: what a call refuses, what it retries, what it does
not persist, and which option does nothing. The pages ship in the tarball, so
the npm page and the site say the same thing.

**Every package README carries the same link bar** - Creadev, the appstruct
site, its own docs page, its npm page, appstruct on npm, and the source - so a
component found on npm reaches its documentation in one click.

**A tag trigger on the publish lane.** `v<version>` cuts the root package and
`<name>@<version>` cuts a component. One tag, one package, and the lane refuses
a tag that names two.

## Fixed

**`@creadev.org/auth` ended a lockout when the clock said so.** `lockoutDuration`
was accepted and never consulted, so `isLockedOut` stayed true until
`clearFailure` - a permanent lockout for the account it protects, and a denial
of service anyone could aim at a user. The failure count now resets with the
window.

**The published CLI answered a raw `ENOENT`.** `check`, `list` and `readme`
read `site.config.js` and `lib/`, and the tarball carries neither. They name
what is missing and the fix, exit 1, and `--version` answers from the package's
own manifest. Found by packing 1.0.0 and running it from the tarball - the one
check a source checkout cannot do.

## Known limits

- `@creadev.org/escrow`: `execute` refuses every operation on `approvalRequired`
  and never consults the approval records, so an approval never reaches it;
  `creditMode` and `holdTimeout` are accepted and never read. Documented on the
  package's own page rather than fixed, because the fix is a decision about what
  an approval should be scoped to.
- `@creadev.org/runtime` and `@creadev.org/server` are scaffolds: `think` and
  `act` are placeholders, and `listen()` opens no port. Both pages say so.

## Verification

- `npm run check` - `coreforge check` plus `appstruct check` over 18
  components, one schema.
- `npm run release:check` - 20/20 packages ready to tag.
- `appstruct readme` re-derives the README table, and `appstruct check` refuses
  a stale one.
