---
permalink: /
layout: default
title: creadev-encrypt docs
description: A versioned, authenticated envelope that carries its own algorithm and key id, so raising the work factor does not orphan yesterday's data.
nav_order: 1
---

# creadev-encrypt docs

`@creadev.org/encrypt` is ids, tokens, hashing, and two ways to encrypt. The first
way writes `salt | iv | ciphertext` and nothing else: enough to decrypt, not
enough to evolve. The second, `seal`/`open`, is the one to use for anything you
must read later.

```bash
npm install @creadev.org/encrypt
```

The [README](https://github.com/dhaupin/appstruct/tree/main/lib/encrypt#readme)
carries the API table and the envelope's shape. This page carries the reasoning
that decides which call to reach for.

## Pick `seal`, not `encrypt`

| | `encrypt` / `decrypt` | `seal` / `open` |
| --- | --- | --- |
| Format | `salt`, `iv`, `ciphertext` in one blob | `enc.v2.<header>.<ciphertext>` |
| Carries its algorithm | no | yes |
| Carries a key id | no | yes |
| Authenticates its parameters | no | yes - the header is AES-GCM AAD |
| Rotation | re-encrypt everything to change anything | `kid` selects the key; the ring holds old and new |

A blob that does not say how it was made can only be read by the version of the
code that made it. `seal` puts the version, the algorithm, the key id, the IV and
the KDF parameters in the header, so raising the work factor later leaves
yesterday's data readable.

`encrypt`/`decrypt` are unchanged and additive: `open` refuses a legacy blob
rather than guessing at it.

## What the envelope refuses

- **A tampered header.** It is authenticated as additional data, so flipping a
  byte fails decryption instead of changing how decryption is attempted. A
  downgrade to a cheaper KDF is not a thing an attacker can ask for.
- **A hostile header.** Unknown fields, unknown versions, out-of-range work
  factors and short salts are refused, not ignored.
- **A wrong password, a tampered body, a tampered header.** One message, `did not
  authenticate`. Telling them apart is an oracle, so the package does not.
- **A mismatched `aad`.** Caller context - a tenant, a purpose - is bound into
  the tag, and a mismatch is refused before the KDF runs.

## Rotation, and the nonce budget

Seal new data with `kid: 'k2'` and open with a ring `{ k1: old, k2: new }`
until everything has been re-sealed. The ring is what lets that re-seal run as a
background job instead of an outage.

A 96-bit GCM nonce collides eventually, and a long-lived process drifts toward it
faster than a restart-based one. `setNonceBudget(max)` lowers the per-key budget
(default 2^31 per process) and `nonceUsage()` reports against it, so a process
that has sealed a lot of data can recycle its key rather than trust the odds.
